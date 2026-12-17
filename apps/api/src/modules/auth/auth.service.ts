import { Injectable, UnauthorizedException, ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { LoginDto, BootstrapDto, InviteUserDto, RegisterCustomerDto } from './dto';
import { RefreshSession } from './refresh-session.schema';
import { Role, RolePermissions } from './roles';
import { User, UserDocument } from './user.schema';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(RefreshSession.name) private readonly sessions: Model<RefreshSession>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async bootstrap(dto: BootstrapDto) {
    const setupToken = this.config.get<string>('INITIAL_MANAGER_SETUP_TOKEN');
    if (!setupToken || !this.constantTimeEqual(dto.setupToken, setupToken)) throw new ForbiddenException('Setup is unavailable');
    if (await this.users.exists({})) throw new ConflictException('Initial manager has already been created');
    const email = dto.email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(dto.password, 12);
    try {
      const user = await this.users.create({ email, passwordHash, role: Role.MANAGER, bootstrapMarker: 'initial_manager' });
      return { id: user.id, email: user.email, role: user.role };
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new ConflictException('Account already exists');
      throw error;
    }
  }

  async registerCustomer(dto: RegisterCustomerDto) {
    if (dto.password !== dto.confirmPassword) throw new BadRequestException('Passwords do not match');
    const email = dto.email.trim().toLowerCase();
    try {
      const user = await this.users.create({
        email,
        passwordHash: await bcrypt.hash(dto.password, 12),
        role: Role.CUSTOMER,
        status: 'PROVISIONING',
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        leadSource: 'Client portal',
        crmStatus: 'NEW',
        teamId: null,
        ownerId: null,
      });
      return this.issueSession(user);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new ConflictException('An account with that email already exists');
      throw error;
    }
  }

  async login(dto: LoginDto) {
    const user = await this.users.findOne({ email: dto.email.trim().toLowerCase() }).select('+passwordHash');
    const canLogin = user?.status === 'ACTIVE' || (user?.role === Role.CUSTOMER && user.status === 'PROVISIONING');
    if (!user || !canLogin || !(await bcrypt.compare(dto.password, user.passwordHash))) throw new UnauthorizedException('Invalid email or password');
    user.lastLoginAt = new Date();
    await user.save();
    return this.issueSession(user);
  }

  async refresh(rawToken?: string) {
    if (!rawToken) throw new UnauthorizedException('Session expired');
    const oldHash = hashToken(rawToken);
    const session = await this.sessions.findOne({ tokenHash: oldHash, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } }).select('+tokenHash');
    if (!session) throw new UnauthorizedException('Session expired');
    const user = await this.users.findOne({ _id: session.userId, status: { $in: ['ACTIVE', 'PROVISIONING'] } });
    if (!user || (user.status === 'PROVISIONING' && user.role !== Role.CUSTOMER)) throw new UnauthorizedException('Session expired');
    const nextRaw = randomBytes(48).toString('base64url');
    const nextHash = hashToken(nextRaw);
    const now = new Date();
    const ttlDays = this.config.get<number>('REFRESH_TOKEN_TTL_DAYS', 14);
    const claimed = await this.sessions.updateOne(
      { _id: session._id, revokedAt: { $exists: false } },
      { $set: { revokedAt: now, replacedByHash: nextHash } },
    );
    if (claimed.modifiedCount !== 1) throw new UnauthorizedException('Session expired');
    await this.sessions.create({ userId: user._id, tokenHash: nextHash, expiresAt: new Date(now.getTime() + ttlDays * 86400000) });
    return { ...(await this.accessPayload(user)), refreshToken: nextRaw };
  }

  async logout(rawToken?: string) {
    if (rawToken) await this.sessions.updateOne({ tokenHash: hashToken(rawToken), revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
  }

  async invite(dto: InviteUserDto) {
    const email = dto.email.trim().toLowerCase();
    try {
      const user = await this.users.create({ email, passwordHash: await bcrypt.hash(dto.temporaryPassword, 12), role: dto.role });
      return { id: user.id, email: user.email, role: user.role, status: user.status };
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new ConflictException('Account already exists');
      throw error;
    }
  }

  async publicProfile(userId: string) {
    const user = await this.users.findOne({ _id: userId, status: { $in: ['ACTIVE', 'PROVISIONING'] } });
    if (!user || (user.status === 'PROVISIONING' && user.role !== Role.CUSTOMER)) throw new UnauthorizedException();
    return { id: user.id, email: user.email, role: user.role, permissions: RolePermissions[user.role] };
  }

  private async issueSession(user: UserDocument) {
    const raw = randomBytes(48).toString('base64url');
    const ttlDays = this.config.get<number>('REFRESH_TOKEN_TTL_DAYS', 14);
    await this.sessions.create({ userId: user._id, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + ttlDays * 86400000) });
    return { ...(await this.accessPayload(user)), refreshToken: raw };
  }

  async accessTokenForUser(user: { id: string; role: Role; tokenVersion?: number }) {
    return this.jwt.signAsync({ sub: user.id, role: user.role, ver: user.tokenVersion ?? 0 });
  }

  private async accessPayload(user: UserDocument) {
    const accessToken = await this.accessTokenForUser({ id: user.id, role: user.role, tokenVersion: user.tokenVersion });
    return { accessToken, user: { id: user.id, email: user.email, role: user.role, permissions: RolePermissions[user.role] } };
  }

  private constantTimeEqual(a: string, b: string) {
    const first = Buffer.from(a);
    const second = Buffer.from(b);
    return first.length === second.length && timingSafeEqual(first, second);
  }
}
