import { BadRequestException, ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { Account, AccountDocument } from '../account-management/account.schema';
import { AuditService } from '../audit/audit.service';
import { TokenClaims } from '../auth/jwt-auth.guard';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { Team } from '../leads/team.schema';
import { CreateLedgerMovementDto, CorrectLedgerEntryDto } from './ledger.dto';
import { LedgerEntry, LedgerEntryDocument } from './ledger-entry.schema';

const SCALE = 100_000_000n;

@Injectable()
export class LedgerService {
  constructor(
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(LedgerEntry.name) private readonly entries: Model<LedgerEntry>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    @InjectConnection() private readonly connection: Connection,
    private readonly audit: AuditService,
  ) {}

  async createMovement(accountId: string, type: 'DEPOSIT' | 'WITHDRAWAL', dto: CreateLedgerMovementDto, key: string, actor: TokenClaims) {
    this.ensureId(accountId, 'Cuenta'); this.ensureKey(key);
    const amount = this.parseAmount(dto.amount);
    if (amount <= 0n) throw new BadRequestException('El monto debe ser mayor a cero');
    const direction = type === 'DEPOSIT' ? 'CREDIT' : 'DEBIT';
    return this.execute(key, accountId, type, amount, dto.reason.trim(), actor, async (session) => {
      const account = await this.accounts.findById(accountId).session(session);
      if (!account) throw new NotFoundException('Cuenta no encontrada');
      if (account.status !== 'ACTIVE') throw new ConflictException('Solo se pueden mover fondos en cuentas activas');
      await this.assertActorCanAccessAccount(account._id, actor, session);
      return this.apply(account, type, direction, amount, dto.reason.trim(), actor, key, session);
    });
  }

  async createRealizedPnl(accountId: string, amountRaw: string, reason: string, actor: TokenClaims, key: string) {
    this.ensureId(accountId, 'Cuenta'); this.ensureKey(key);
    const amount = this.parseAmount(amountRaw.startsWith('-') ? amountRaw.slice(1) : amountRaw);
    if (amount === 0n) return this.view({ _id: new Types.ObjectId(), accountId, accountNumber: '', type: 'REALIZED_PNL', direction: 'CREDIT', amount: '0', balanceAfter: '0', currency: '', reason, actorId: new Types.ObjectId(actor.sub), actorRole: actor.role, idempotencyKey: key, createdAt: new Date() });
    const negative = amountRaw.startsWith('-');
    const direction = negative ? 'DEBIT' : 'CREDIT';
    return this.execute(key, accountId, 'REALIZED_PNL', amount, reason.trim(), actor, async (session) => {
      const account = await this.accounts.findById(accountId).session(session); if (!account) throw new NotFoundException('Cuenta no encontrada');
      return this.apply(account, 'REALIZED_PNL', direction, amount, reason.trim(), actor, key, session);
    });
  }

  async correct(accountId: string, entryId: string, dto: CorrectLedgerEntryDto, key: string, actor: TokenClaims) {
    this.ensureId(accountId, 'Cuenta'); this.ensureId(entryId, 'Movimiento'); this.ensureKey(key);
    const reason = dto.reason.trim();
    return this.execute(key, accountId, 'CORRECTION', null, reason, actor, async (session) => {
      const account = await this.accounts.findById(accountId).session(session);
      const original = await this.entries.findOne({ _id: entryId, accountId }).session(session);
      if (!account || !original) throw new NotFoundException('Cuenta o movimiento no encontrado');
      if (account.status !== 'ACTIVE') throw new ConflictException('Solo se pueden corregir movimientos en cuentas activas');
      await this.assertActorCanAccessAccount(account._id, actor, session);
      if (original.type === 'CORRECTION') throw new BadRequestException('No se puede corregir una corrección');
      if (await this.entries.exists({ correctionOf: original._id }).session(session)) throw new ConflictException('Este movimiento ya fue corregido');
      return this.apply(account, 'CORRECTION', original.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT', this.parseAmount(original.amount.toString()), reason, actor, key, session, original._id);
    });
  }

  async list(options: { accountId?: string; page?: string; pageSize?: string }) {
    if (options.accountId) this.ensureId(options.accountId, 'Cuenta');
    const page = this.pageNum(options.page, 1, 1_000_000); const pageSize = this.pageNum(options.pageSize, 50, 100);
    const filter = options.accountId ? { accountId: new Types.ObjectId(options.accountId) } : {};
    const [items, total] = await Promise.all([this.entries.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(), this.entries.countDocuments(filter)]);
    return { items: items.map((item) => this.view(item as Record<string, any>)), page, pageSize, total, pages: Math.ceil(total / pageSize) };
  }

  async listForAccount(accountId: string, page: string | undefined, pageSize: string | undefined, actor: TokenClaims) {
    this.ensureId(accountId, 'Cuenta');
    if (actor.role !== Role.MANAGER) {
      const account = await this.accounts.findById(accountId).select('userId').lean();
      const customer = account && await this.users.findOne({ _id: account.userId, role: Role.CUSTOMER }).select('teamId ownerId').lean();
      const isOperatorOwner = actor.role === Role.OPERATOR && customer && String(customer.ownerId ?? '') === actor.sub;
      const isTeamLeader = actor.role === Role.TEAM_LEADER && customer?.teamId && await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true });
      if (!isOperatorOwner && !isTeamLeader) throw new NotFoundException('Cuenta no encontrada');
    }
    return this.list({ accountId, page, pageSize });
  }

  async listForAssignedCustomers(pageValue: string | undefined, pageSizeValue: string | undefined, actor: TokenClaims) {
    const page = this.pageNum(pageValue, 1, 1_000_000);
    const pageSize = this.pageNum(pageSizeValue, 25, 100);
    const customerFilter: Record<string, unknown> = { role: Role.CUSTOMER, status: { $ne: 'CLOSED' } };
    if (actor.role === Role.OPERATOR) customerFilter.ownerId = new Types.ObjectId(actor.sub);
    else if (actor.role === Role.TEAM_LEADER) {
      const teams = await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true }).select('_id').lean();
      customerFilter.teamId = { $in: teams.map((team) => team._id) };
    } else throw new NotFoundException('No se encontraron movimientos');

    const customers = await this.users.find(customerFilter as never).select('_id email firstName lastName').lean();
    const accounts = customers.length
      ? await this.accounts.find({ userId: { $in: customers.map((customer) => customer._id) } }).select('_id userId accountNumber').lean()
      : [];
    const accountIds = accounts.map((account) => account._id);
    if (!accountIds.length) return { items: [], page, pageSize, total: 0, pages: 0 };

    const customerByAccount = new Map(accounts.map((account) => {
      const customer = customers.find((item) => String(item._id) === String(account.userId));
      return [String(account._id), { accountNumber: account.accountNumber, customer: customer ? { id: String(customer._id), email: customer.email, firstName: customer.firstName, lastName: customer.lastName } : null }] as const;
    }));
    const filter = { accountId: { $in: accountIds } };
    const [entries, total] = await Promise.all([
      this.entries.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      this.entries.countDocuments(filter),
    ]);
    return {
      items: entries.map((entry) => {
        const account = customerByAccount.get(String(entry.accountId));
        return { ...this.view(entry as Record<string, any>), customer: account?.customer ?? null };
      }),
      page, pageSize, total, pages: Math.ceil(total / pageSize),
    };
  }

  async listForCustomer(userId: string, page?: string, pageSize?: string) {
    const account = await this.accounts.findOne({ userId: new Types.ObjectId(userId) }).select('_id').lean();
    if (!account) throw new NotFoundException('No se encontró una cuenta asociada a este cliente');
    return this.list({ accountId: String(account._id), page, pageSize });
  }

  private async execute(key: string, accountId: string, type: string, amount: bigint | null, reason: string, actor: TokenClaims, work: (session: ClientSession) => Promise<LedgerEntryDocument>) {
    if (!reason || reason.length > 500) throw new BadRequestException('Indica un motivo de hasta 500 caracteres');
    const prior = await this.entries.findOne({ idempotencyKey: key }).lean();
    if (prior) return this.replay(prior as Record<string, any>, accountId, type, amount, reason);
    try {
      let result!: LedgerEntryDocument;
      const session = await this.connection.startSession();
      try {
        await session.withTransaction(async () => {
          const priorInTransaction = await this.entries.findOne({ idempotencyKey: key }).session(session).lean();
          if (priorInTransaction) { result = priorInTransaction as unknown as LedgerEntryDocument; return; }
          result = await work(session);
        });
      } finally { await session.endSession(); }
      const document = result as LedgerEntryDocument & { toObject?: () => Record<string, any> };
      return this.view(typeof document.toObject === 'function' ? document.toObject() : document as unknown as Record<string, any>);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        const priorRetry = await this.entries.findOne({ idempotencyKey: key }).lean();
        if (priorRetry) return this.replay(priorRetry as Record<string, any>, accountId, type, amount, reason);
        throw new ConflictException('El movimiento entra en conflicto con otra operación');
      }
      throw error;
    }
  }

  private replay(prior: Record<string, any>, accountId: string, type: string, amount: bigint | null, reason: string) {
    if (String(prior.accountId) !== accountId || prior.type !== type || (amount !== null && this.parseAmount(prior.amount.toString()) !== amount) || prior.reason !== reason) throw new ConflictException('La clave de idempotencia ya se usó para otra operación');
    return this.view(prior);
  }

  private async assertActorCanAccessAccount(accountId: Types.ObjectId, actor: TokenClaims, session: ClientSession) {
    if (actor.role === Role.MANAGER) return;
    const account = await this.accounts.findById(accountId).session(session).lean();
    if (!account) throw new NotFoundException('Cuenta no encontrada');
    const customer = await this.users.findOne({ _id: account.userId, role: Role.CUSTOMER }).session(session).select('teamId ownerId').lean();
    if (!customer) throw new NotFoundException('Cliente no encontrado');
    if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') === actor.sub) return;
    if (actor.role === Role.TEAM_LEADER && customer.teamId && await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true })) return;
    throw new NotFoundException('Cuenta no encontrada');
  }

  private async apply(account: AccountDocument & { _id: Types.ObjectId }, type: string, direction: string, amount: bigint, reason: string, actor: TokenClaims, key: string, session: ClientSession, correctionOf?: Types.ObjectId) {
    const before = this.parseAmount(account.balance.toString());
    const after = before + (direction === 'CREDIT' ? amount : -amount);
    if (after < 0n && type !== 'REALIZED_PNL') throw new UnprocessableEntityException('Saldo insuficiente');
    account.balance = Types.Decimal128.fromString(this.formatAmount(after));
    account.balanceUpdatedAt = new Date();
    // Mantener la proyección de margen libre alineada con el saldo del ledger.
    const usedMargin = this.parseAmount(account.usedMargin?.toString() ?? '0');
    const freeMargin = after - usedMargin;
    account.availableMargin = Types.Decimal128.fromString(this.formatAmount(freeMargin > 0n ? freeMargin : 0n));
    await account.save({ session });
    const [entry] = await this.entries.create([{
      accountId: account._id, accountNumber: account.accountNumber, type, direction,
      amount: Types.Decimal128.fromString(this.formatAmount(amount)), balanceAfter: Types.Decimal128.fromString(this.formatAmount(after)),
      currency: account.currency, reason, actorId: new Types.ObjectId(actor.sub), actorRole: actor.role,
      idempotencyKey: key, ...(correctionOf ? { correctionOf } : {}),
    }], { session });
    await this.audit.append({ actor, action: `ledger.${type.toLowerCase()}`, resourceType: 'ledger_entry', resourceId: entry._id.toHexString(), stage: 'SUCCEEDED', details: { accountId: account._id.toHexString(), direction, amount: this.formatAmount(amount), currency: account.currency, balanceAfter: this.formatAmount(after), reason } }, session);
    return entry as LedgerEntryDocument;
  }

  private parseAmount(value: string) {
    if (!/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/.test(value)) throw new BadRequestException('Monto decimal inválido (máximo 8 decimales)');
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, '0'));
  }
  private formatAmount(value: bigint) {
    const whole = value / SCALE; const fraction = (value % SCALE).toString().padStart(8, '0').replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : whole.toString();
  }
  private view(item: Record<string, any>) {
    return { id: String(item._id), accountId: String(item.accountId), accountNumber: item.accountNumber, type: item.type, direction: item.direction, amount: item.amount.toString(), balanceAfter: item.balanceAfter.toString(), currency: item.currency, reason: item.reason, actorId: String(item.actorId), actorRole: item.actorRole, correctionOf: item.correctionOf ? String(item.correctionOf) : null, createdAt: item.createdAt };
  }
  private ensureId(id: string, label: string) { if (!Types.ObjectId.isValid(id)) throw new NotFoundException(`${label} no encontrado`); }
  private ensureKey(key?: string) { if (!key || key.length < 16 || key.length > 128) throw new BadRequestException('Se requiere Idempotency-Key de 16 a 128 caracteres'); }
  private pageNum(value: string | undefined, fallback: number, max: number) { const n = value === undefined ? fallback : Number(value); if (!Number.isInteger(n) || n < 1 || n > max) throw new BadRequestException('Paginación inválida'); return n; }
}
