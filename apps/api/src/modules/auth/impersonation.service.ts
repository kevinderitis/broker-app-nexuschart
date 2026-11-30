import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { AuditService, AuditActor } from '../audit/audit.service';
import { Role, RolePermissions } from './roles';
import { User, UserDocument } from './user.schema';
import { ExchangeImpersonationDto, StartImpersonationDto } from './impersonation.dto';
import { ImpersonationSession, ImpersonationSessionDocument } from './impersonation-session.schema';
import { ImpersonationClaims } from './impersonation.types';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface ImpersonationRequestMeta { ip?: string; userAgent?: string; }

@Injectable()
export class ImpersonationService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(ImpersonationSession.name) private readonly sessions: Model<ImpersonationSession>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async startForCustomer(admin: AuditActor & { ver?: number }, customerId: string, dto: StartImpersonationDto, meta: ImpersonationRequestMeta = {}) {
    const reason = dto.reason.trim();
    if (reason.length < 3) throw new BadRequestException('El motivo es obligatorio (mínimo 3 caracteres)');
    if (!Types.ObjectId.isValid(admin.sub)) throw new UnauthorizedException();
    if (!Types.ObjectId.isValid(customerId)) throw new NotFoundException('Cliente no encontrado');

    const adminUser = await this.users.findOne({ _id: new Types.ObjectId(admin.sub), role: Role.MANAGER, status: 'ACTIVE' });
    if (!adminUser) throw new ForbiddenException('No autorizado');

    const customer = await this.users.findOne({ _id: new Types.ObjectId(customerId), role: Role.CUSTOMER });
    if (!customer) throw new NotFoundException('Cliente no encontrado');
    if (customer.status !== 'ACTIVE') throw new BadRequestException('Solo se puede acceder a una cuenta de cliente activa');

    const now = new Date();
    const maxTtl = this.config.get<number>('IMPERSONATION_MAX_TTL_MINUTES', 120);
    const defaultTtl = this.config.get<number>('IMPERSONATION_TTL_MINUTES', 30);
    const requested = dto.ttlMinutes ?? defaultTtl;
    const ttlMinutes = Math.max(5, Math.min(maxTtl, requested));
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60000);
    const adminId = new Types.ObjectId(adminUser.id);
    const customerObjectId = new Types.ObjectId(customer.id);

    // Cerrar cualquier sesión activa previa del mismo admin sobre el mismo cliente para evitar duplicados.
    await this.sessions.updateMany(
      { adminId, customerId: customerObjectId, endedAt: { $exists: false } },
      { $set: { endedAt: now, endReason: 'REVOKED', endedBy: adminId } },
    );

    const rawCode = randomBytes(32).toString('base64url');
    const session = await this.sessions.create({
      adminId,
      customerId: customerObjectId,
      reason,
      readOnly: false,
      startedAt: now,
      expiresAt,
      adminTokenVersion: adminUser.tokenVersion ?? 0,
      customerTokenVersion: customer.tokenVersion ?? 0,
      handoffHash: hashToken(rawCode),
      handoffExpiresAt: new Date(now.getTime() + 120000),
      actionCount: 0,
      ...(meta.ip ? { adminIp: meta.ip } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent.slice(0, 500) } : {}),
    });

    await this.audit.append({
      actor: { sub: adminUser.id, role: adminUser.role },
      action: 'impersonation.start',
      resourceType: 'impersonation_session',
      resourceId: session.id,
      stage: 'SUCCEEDED',
      details: {
        customerId: customer.id,
        impersonationSessionId: session.id,
        impersonatedCustomerId: customer.id,
        impersonation: true,
        reason,
        ttlMinutes,
        expiresAt: expiresAt.toISOString(),
        readOnly: false,
      },
    });

    return {
      session: await this.sessionView(session, adminUser, customer),
      // Código de un solo uso y vida corta para abrir el portal; no es la contraseña del cliente.
      handoffCode: rawCode,
      handoffExpiresAt: session.handoffExpiresAt,
      portalUrl: this.config.get<string>('PORTAL_URL', 'http://localhost:5174'),
    };
  }

  async exchange(dto: ExchangeImpersonationDto) {
    const session = await this.sessions.findOne({ handoffHash: hashToken(dto.code) })
      .select('+handoffHash +handoffExpiresAt +handoffUsedAt');
    if (!session || session.handoffUsedAt || !session.handoffExpiresAt || session.handoffExpiresAt.getTime() <= Date.now()) throw new UnauthorizedException('Código de acceso inválido o expirado');
    if (!this.isActive(session)) throw new UnauthorizedException('La sesión de impersonación no está activa');

    const [admin, customer] = await Promise.all([
      this.users.findOne({ _id: session.adminId, role: Role.MANAGER, status: 'ACTIVE' }),
      this.users.findOne({ _id: session.customerId, role: Role.CUSTOMER, status: 'ACTIVE' }),
    ]);
    if (!admin || !customer) throw new UnauthorizedException('La sesión de impersonación no es válida');
    if ((admin.tokenVersion ?? 0) !== session.adminTokenVersion || (customer.tokenVersion ?? 0) !== session.customerTokenVersion) throw new UnauthorizedException('La sesión de impersonación no es válida');

    const claimed = await this.sessions.updateOne(
      { _id: session._id, handoffUsedAt: { $exists: false }, endedAt: { $exists: false } },
      { $set: { handoffUsedAt: new Date() } },
    );
    if (claimed.modifiedCount !== 1) throw new UnauthorizedException('Código de acceso inválido o expirado');

    const accessToken = await this.issueToken(session, customer);
    const view = await this.sessionView(session, admin, customer);

    await this.audit.append({
      actor: { sub: admin.id, role: admin.role },
      action: 'impersonation.exchange',
      resourceType: 'impersonation_session',
      resourceId: session.id,
      stage: 'SUCCEEDED',
      details: { customerId: customer.id, impersonationSessionId: session.id, impersonatedCustomerId: customer.id, impersonation: true },
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresAt: session.expiresAt,
      session: view,
      user: {
        id: customer.id,
        email: customer.email,
        role: Role.CUSTOMER,
        permissions: RolePermissions[Role.CUSTOMER],
        impersonation: { sessionId: session.id, adminId: admin.id, readOnly: false },
      },
    };
  }

  async context(claims: { sub: string; imp?: ImpersonationClaims }) {
    const imp = claims.imp;
    if (!imp) throw new ForbiddenException('No hay sesión de impersonación');
    const session = await this.sessions.findById(imp.sessionId);
    if (!session || !this.isActive(session)) throw new UnauthorizedException('La sesión de impersonación no está activa');
    const [admin, customer] = await Promise.all([
      this.users.findOne({ _id: session.adminId, status: 'ACTIVE' }),
      this.users.findOne({ _id: session.customerId, status: 'ACTIVE' }),
    ]);
    if (!admin || !customer) throw new UnauthorizedException('La sesión de impersonación no es válida');
    return this.sessionView(session, admin, customer);
  }

  async end(sessionId: string, actor: AuditActor & { imp?: ImpersonationClaims }) {
    if (!Types.ObjectId.isValid(sessionId)) throw new NotFoundException('Sesión no encontrada');
    const session = await this.sessions.findById(sessionId);
    if (!session) throw new NotFoundException('Sesión no encontrada');

    // Seguridad: con token de impersonación solo se puede cerrar la propia sesión.
    if (actor.imp && actor.imp.sessionId !== session.id) throw new ForbiddenException('No autorizado');

    if (session.endedAt) return this.sessionView(session);

    const endedAt = new Date();
    const endedById = actor.imp?.adminId ?? actor.sub;
    await this.sessions.updateOne({ _id: session._id, endedAt: { $exists: false } }, { $set: { endedAt, endReason: 'MANUAL', endedBy: new Types.ObjectId(endedById) } });
    session.endedAt = endedAt;
    session.endReason = 'MANUAL';

    await this.audit.append({
      actor: { sub: endedById, role: actor.imp?.adminRole ?? actor.role },
      action: 'impersonation.end',
      resourceType: 'impersonation_session',
      resourceId: session.id,
      stage: 'SUCCEEDED',
      details: { customerId: session.customerId.toHexString(), impersonationSessionId: session.id, impersonatedCustomerId: session.customerId.toHexString(), impersonation: true },
    });

    return this.sessionView(session);
  }

  async list(actor: AuditActor, filter: 'active' | 'ended' | 'all' = 'all') {
    const query: Record<string, unknown> = {};
    const now = new Date();
    if (filter === 'active') { query.endedAt = { $exists: false }; query.expiresAt = { $gt: now }; }
    if (filter === 'ended') query.$or = [{ endedAt: { $exists: true } }, { expiresAt: { $lte: now } }];

    const sessions = await this.sessions.find(query)
      .populate('adminId', 'email firstName lastName role')
      .populate('customerId', 'email firstName lastName status')
      .sort({ startedAt: -1 })
      .limit(300)
      .lean();

    const ids = sessions.map((s) => String(s._id));
    const counts = await this.audit.impersonationSummary(ids);
    const items = sessions.map((s) => this.viewFromLean(s, counts.get(String(s._id))));
    return { items, active: items.filter((i) => i.status === 'ACTIVE').length, total: items.length };
  }

  async get(sessionId: string, actor: AuditActor) {
    if (!Types.ObjectId.isValid(sessionId)) throw new NotFoundException('Sesión no encontrada');
    const session = await this.sessions.findById(sessionId)
      .populate('adminId', 'email firstName lastName role')
      .populate('customerId', 'email firstName lastName status')
      .lean();
    if (!session) throw new NotFoundException('Sesión no encontrada');
    const counts = await this.audit.impersonationSummary([String(session._id)]);
    const actions = await this.audit.listImpersonationActions(String(session._id));
    void actor;
    return { session: this.viewFromLean(session, counts.get(String(session._id))), actions };
  }

  // ---- internos ----

  private async issueToken(session: ImpersonationSessionDocument, customer: UserDocument) {
    const now = Date.now();
    const remainingMinutes = Math.max(1, Math.ceil((session.expiresAt.getTime() - now) / 60000));
    const claims = {
      sub: customer.id,
      role: Role.CUSTOMER,
      ver: customer.tokenVersion ?? 0,
      imp: {
        sessionId: session.id,
        adminId: session.adminId.toHexString(),
        adminRole: Role.MANAGER,
        adminVer: session.adminTokenVersion ?? 0,
      } satisfies ImpersonationClaims,
    };
    return this.jwt.signAsync(claims, { expiresIn: `${remainingMinutes}m` });
  }

  private isActive(session: { endedAt?: Date; expiresAt: Date }) {
    return !session.endedAt && session.expiresAt.getTime() > Date.now();
  }

  private statusOf(session: { endedAt?: Date; expiresAt: Date }): 'ACTIVE' | 'ENDED' | 'EXPIRED' {
    if (session.endedAt) return 'ENDED';
    if (session.expiresAt.getTime() <= Date.now()) return 'EXPIRED';
    return 'ACTIVE';
  }

  private async sessionView(session: ImpersonationSessionDocument, admin?: UserDocument | null, customer?: UserDocument | null) {
    const [adminUser, customerUser] = await Promise.all([
      admin ?? this.users.findOne({ _id: session.adminId }),
      customer ?? this.users.findOne({ _id: session.customerId }),
    ]);
    const summary = await this.audit.impersonationSummary([session.id]);
    return this.baseView(session.id, session, adminUser, customerUser, summary.get(session.id));
  }

  private viewFromLean(session: Record<string, any>, summary?: { count: number; lastActionAt?: Date }) {
    const admin = session.adminId && typeof session.adminId === 'object' ? session.adminId : null;
    const customer = session.customerId && typeof session.customerId === 'object' ? session.customerId : null;
    return this.baseView(String(session._id), session, admin, customer, summary);
  }

  private baseView(id: string, session: Record<string, any>, admin: Record<string, any> | null, customer: Record<string, any> | null, summary?: { count: number; lastActionAt?: Date }) {
    const status = this.statusOf({ endedAt: session.endedAt, expiresAt: new Date(session.expiresAt) });
    const startedAt = new Date(session.startedAt);
    const expiresAt = new Date(session.expiresAt);
    const endedAt = session.endedAt ? new Date(session.endedAt) : null;
    const endMs = endedAt?.getTime() ?? Math.min(expiresAt.getTime(), Date.now());
    return {
      id,
      status,
      readOnly: false,
      reason: session.reason,
      startedAt,
      expiresAt,
      endedAt,
      endReason: session.endReason ?? null,
      durationMinutes: Math.max(0, Math.round((endMs - startedAt.getTime()) / 60000)),
      actionCount: summary?.count ?? 0,
      lastActionAt: summary?.lastActionAt ?? null,
      admin: admin ? { id: String(admin._id ?? admin.id), email: admin.email, firstName: admin.firstName ?? null, lastName: admin.lastName ?? null, role: admin.role } : null,
      customer: customer ? { id: String(customer._id ?? customer.id), email: customer.email, firstName: customer.firstName ?? null, lastName: customer.lastName ?? null, status: customer.status ?? null } : null,
    };
  }
}
