import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AccountLevel } from '../account-management/account-level.schema';
import { AuditActor, AuditService } from '../audit/audit.service';
import { AuditEvent } from '../audit/audit-event.schema';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { Team } from '../leads/team.schema';
import { ClosePositionDto, CreatePositionDto, PositionListQueryDto, UpdatePositionDto } from './positions.dto';
import { Position } from './position.schema';

@Injectable()
export class PositionsService {
  constructor(
    @InjectModel(Position.name) private readonly positions: Model<Position>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(AccountLevel.name) private readonly levels: Model<AccountLevel>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    @InjectModel(AuditEvent.name) private readonly events: Model<AuditEvent>,
    private readonly audit: AuditService,
  ) {}

  async list(query: PositionListQueryDto, actor: AuditActor) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.symbol?.trim()) filter.symbol = query.symbol.trim().toUpperCase();
    if (query.customerId) filter.customerId = new Types.ObjectId(query.customerId);
    if (actor.role !== Role.MANAGER) {
      const customers = await this.visibleCustomers(actor);
      filter.customerId = { $in: customers };
    }
    return this.page(filter, query.page, query.pageSize);
  }

  async listForCustomer(query: PositionListQueryDto, customerId: string) {
    return this.page({ customerId: new Types.ObjectId(customerId), ...(query.status ? { status: query.status } : {}), ...(query.symbol ? { symbol: query.symbol.trim().toUpperCase() } : {}) }, query.page, query.pageSize);
  }

  async create(dto: CreatePositionDto, actor: AuditActor) {
    const account = await this.accounts.findOne({ _id: dto.accountId, status: 'ACTIVE' }).lean();
    if (!account) throw new NotFoundException('No se encontró una cuenta activa');
    await this.assertCustomerScope(String(account.userId), actor);
    const level = account.levelId ? await this.levels.findById(account.levelId).lean() : null;
    const limits = account.individualLimits;
    const openCount = await this.positions.countDocuments({ accountId: account._id, status: 'OPEN' });
    const maxPositions = limits?.maxOpenPositions ?? level?.limits?.maxOpenPositions;
    if (maxPositions && openCount >= maxPositions) throw new UnprocessableEntityException('La cuenta alcanzó su límite de posiciones abiertas');
    const maxLeverage = limits?.maxLeverage ?? level?.limits?.maxLeverage;
    if (maxLeverage && dto.leverage > maxLeverage) throw new UnprocessableEntityException('El apalancamiento supera el límite individual de la cuenta');
    if (dto.volume > Number(limits?.maxPositionVolume?.toString() ?? level?.limits?.maxPositionVolume?.toString() ?? Number.MAX_SAFE_INTEGER)) throw new UnprocessableEntityException('El volumen supera el límite configurado para la cuenta');
    if (dto.stopLoss !== undefined && (limits?.stopLossAllowed ?? level?.limits?.stopLossAllowed) === false) throw new UnprocessableEntityException('Esta cuenta no permite Stop Loss');
    if (dto.side === 'LONG' && ((dto.stopLoss !== undefined && dto.stopLoss >= dto.entryPrice) || (dto.takeProfit !== undefined && dto.takeProfit <= dto.entryPrice))) throw new UnprocessableEntityException('Para una posición LONG, Stop Loss debe ser menor y Take Profit mayor al precio de entrada');
    if (dto.side === 'SHORT' && ((dto.stopLoss !== undefined && dto.stopLoss <= dto.entryPrice) || (dto.takeProfit !== undefined && dto.takeProfit >= dto.entryPrice))) throw new UnprocessableEntityException('Para una posición SHORT, Stop Loss debe ser mayor y Take Profit menor al precio de entrada');
    const positionId = new Types.ObjectId();
    const position = await this.audited(actor, 'position.open', 'position', positionId.toHexString(), { accountId: dto.accountId, symbol: dto.symbol.trim().toUpperCase(), side: dto.side, volume: dto.volume, leverage: dto.leverage, entryPrice: dto.entryPrice, stopLoss: dto.stopLoss ?? null, takeProfit: dto.takeProfit ?? null }, async () => this.positions.create({
      _id: positionId,
      accountId: account._id, customerId: account.userId, symbol: dto.symbol.trim().toUpperCase(), side: dto.side,
      volume: String(dto.volume), leverage: String(dto.leverage), entryPrice: String(dto.entryPrice), currentPrice: String(dto.entryPrice),
      stopLoss: dto.stopLoss === undefined ? null : String(dto.stopLoss), takeProfit: dto.takeProfit === undefined ? null : String(dto.takeProfit),
      status: 'OPEN', openedBy: new Types.ObjectId(actor.sub),
    }));
    return this.view(position.toObject());
  }

  async update(id: string, dto: UpdatePositionDto, actor: AuditActor) {
    this.ensureId(id);
    const current = await this.positions.findById(id).lean();
    if (!current) throw new NotFoundException('Posición no encontrada');
    if (current.status !== 'OPEN') throw new UnprocessableEntityException('Solo se pueden modificar posiciones abiertas');
    await this.assertCustomerScope(String(current.customerId), actor);
    if (dto.currentPrice !== undefined && actor.role !== Role.MANAGER) throw new ForbiddenException('Solo un administrador puede ajustar el precio de referencia');
    if (dto.volume !== undefined || dto.leverage !== undefined) {
      const account = await this.accounts.findById(current.accountId).lean();
      const level = account?.levelId ? await this.levels.findById(account.levelId).lean() : null;
      const limits = account?.individualLimits;
      const maxVolume = limits?.maxPositionVolume?.toString() ?? level?.limits?.maxPositionVolume?.toString();
      const maxLeverage = limits?.maxLeverage ?? level?.limits?.maxLeverage;
      if (dto.volume !== undefined && maxVolume && dto.volume > Number(maxVolume)) throw new UnprocessableEntityException('El volumen supera el límite configurado para la cuenta');
      if (dto.leverage !== undefined && maxLeverage && dto.leverage > maxLeverage) throw new UnprocessableEntityException('El apalancamiento supera el límite configurado para la cuenta');
    }
    if ((dto.stopLoss !== undefined && dto.stopLoss !== null) || (dto.takeProfit !== undefined && dto.takeProfit !== null)) {
      const account = await this.accounts.findById(current.accountId).lean();
      const level = account?.levelId ? await this.levels.findById(account.levelId).lean() : null;
      if ((account?.individualLimits?.stopLossAllowed ?? level?.limits?.stopLossAllowed) === false && dto.stopLoss !== undefined && dto.stopLoss !== null) throw new UnprocessableEntityException('Esta cuenta no permite Stop Loss');
    }
    const nextStop = dto.stopLoss === undefined ? (current.stopLoss ? Number(current.stopLoss.toString()) : undefined) : dto.stopLoss ?? undefined;
    const nextTake = dto.takeProfit === undefined ? (current.takeProfit ? Number(current.takeProfit.toString()) : undefined) : dto.takeProfit ?? undefined;
    if (current.side === 'LONG' && ((nextStop !== undefined && nextStop >= Number(current.entryPrice.toString())) || (nextTake !== undefined && nextTake <= Number(current.entryPrice.toString())))) throw new UnprocessableEntityException('Stop Loss y Take Profit no son válidos para LONG');
    if (current.side === 'SHORT' && ((nextStop !== undefined && nextStop <= Number(current.entryPrice.toString())) || (nextTake !== undefined && nextTake >= Number(current.entryPrice.toString())))) throw new UnprocessableEntityException('Stop Loss y Take Profit no son válidos para SHORT');
    return this.audited(actor, 'position.update', 'position', id, { currentPrice: dto.currentPrice ?? null, volume: dto.volume ?? null, leverage: dto.leverage ?? null, stopLoss: dto.stopLoss === undefined ? 'unchanged' : dto.stopLoss, takeProfit: dto.takeProfit === undefined ? 'unchanged' : dto.takeProfit }, async () => {
      const update: Record<string, unknown> = {};
      if (dto.currentPrice !== undefined) update.currentPrice = String(dto.currentPrice);
      if (dto.volume !== undefined) update.volume = String(dto.volume);
      if (dto.leverage !== undefined) update.leverage = String(dto.leverage);
      if (dto.stopLoss !== undefined) update.stopLoss = dto.stopLoss === null ? null : String(dto.stopLoss);
      if (dto.takeProfit !== undefined) update.takeProfit = dto.takeProfit === null ? null : String(dto.takeProfit);
      const position = await this.positions.findOneAndUpdate({ _id: id, status: 'OPEN' }, { $set: update }, { new: true, runValidators: true }).lean();
      if (!position) throw new NotFoundException('Posición no encontrada');
      return this.view(position as Record<string, any>);
    });
  }

  async close(id: string, dto: ClosePositionDto, actor: AuditActor) {
    this.ensureId(id);
    const current = await this.positions.findById(id).lean();
    if (!current) throw new NotFoundException('Posición no encontrada');
    if (current.status !== 'OPEN') throw new UnprocessableEntityException('La posición ya está cerrada');
    await this.assertCustomerScope(String(current.customerId), actor);
    return this.audited(actor, 'position.close', 'position', id, { reason: dto.reason.trim(), closePrice: dto.closePrice }, async () => {
      const position = await this.positions.findOneAndUpdate({ _id: id, status: 'OPEN' }, { $set: { status: 'CLOSED', closePrice: String(dto.closePrice), currentPrice: String(dto.closePrice), closedAt: new Date(), closedBy: new Types.ObjectId(actor.sub) } }, { new: true, runValidators: true }).lean();
      if (!position) throw new UnprocessableEntityException('La posición ya fue cerrada');
      return this.view(position as Record<string, any>);
    });
  }

  async history(id: string, actor: AuditActor) {
    this.ensureId(id);
    const position = await this.positions.findById(id).lean();
    if (!position) throw new NotFoundException('Posición no encontrada');
    await this.assertCustomerScope(String(position.customerId), actor);
    const events = await this.events.find({ resourceType: 'position', resourceId: id, stage: 'SUCCEEDED' }).sort({ occurredAt: 1 }).lean();
    return events.map((event) => ({ id: String(event._id), action: event.action, actorRole: event.actorRole, occurredAt: event.occurredAt, details: event.details }));
  }

  private async page(filter: Record<string, unknown>, page = 1, pageSize = 25) {
    const skip = (page - 1) * pageSize;
    const [rows, total] = await Promise.all([this.positions.find(filter).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(), this.positions.countDocuments(filter)]);
    return { items: rows.map((row) => this.view(row as Record<string, any>)), page, pageSize, total, pages: Math.ceil(total / pageSize) };
  }

  private view(row: Record<string, any>) {
    const entry = decimalScaled(row.entryPrice?.toString() ?? '0'), current = decimalScaled(row.status === 'CLOSED' ? row.closePrice?.toString() ?? row.currentPrice?.toString() : row.currentPrice?.toString() ?? '0');
    const volume = decimalScaled(row.volume?.toString() ?? '0'), direction = row.side === 'LONG' ? 1n : -1n;
    const pnl = ((current - entry) * volume / 100_000_000n) * direction;
    const customer = row.customerId && typeof row.customerId === 'object' ? row.customerId : null;
    const account = row.accountId && typeof row.accountId === 'object' ? row.accountId : null;
    return {
      id: String(row._id), accountId: String(account?._id ?? row.accountId), accountNumber: account?.accountNumber ?? null,
      customer: customer ? { id: String(customer._id), email: customer.email, firstName: customer.firstName, lastName: customer.lastName } : { id: String(row.customerId) }, currency: account?.currency ?? null,
      symbol: row.symbol, side: row.side, volume: row.volume?.toString(), leverage: row.leverage?.toString(),
      entryPrice: row.entryPrice?.toString(), currentPrice: row.status === 'CLOSED' ? row.closePrice?.toString() : row.currentPrice?.toString(),
      stopLoss: row.stopLoss?.toString() ?? null, takeProfit: row.takeProfit?.toString() ?? null,
      status: row.status, pnl: scaledString(pnl), closedAt: row.closedAt ?? null, createdAt: row.createdAt,
    };
  }

  private async visibleCustomers(actor: AuditActor) {
    if (actor.role === Role.OPERATOR) return (await this.users.find({ role: Role.CUSTOMER, ownerId: new Types.ObjectId(actor.sub) }).select('_id').lean()).map((row) => row._id);
    const teams = await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true }).select('_id').lean();
    return (await this.users.find({ role: Role.CUSTOMER, teamId: { $in: teams.map((team) => team._id) } }).select('_id').lean()).map((row) => row._id);
  }

  private async assertCustomerScope(customerId: string, actor: AuditActor) {
    if (actor.role === Role.MANAGER) return;
    const customer = await this.users.findOne({ _id: customerId, role: Role.CUSTOMER }).select('ownerId teamId').lean();
    if (!customer) throw new NotFoundException('Cliente no encontrado');
    if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') !== actor.sub) throw new ForbiddenException('El cliente no está asignado a este operador');
    if (actor.role === Role.TEAM_LEADER && (!customer.teamId || !await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true }))) throw new ForbiddenException('El cliente no pertenece a un equipo asignado');
  }

  private ensureId(id: string) { if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Posición no encontrada'); }

  private async audited<T>(actor: AuditActor, action: string, resourceType: string, resourceId: string | undefined, details: Record<string, unknown>, operation: () => Promise<T>): Promise<T> {
    const id = resourceId ?? new Types.ObjectId().toHexString();
    const correlationId = await this.audit.append({ actor, action, resourceType, resourceId: id, stage: 'REQUESTED', details });
    try { const result = await operation(); await this.audit.append({ actor, action, resourceType, resourceId: id, stage: 'SUCCEEDED', correlationId, details }); return result; }
    catch (error) { await this.audit.append({ actor, action, resourceType, resourceId: id, stage: 'FAILED', correlationId, details: { outcome: 'failed' } }); throw error; }
  }
}

function decimalScaled(value: string): bigint {
  const negative = value.startsWith('-');
  const unsigned = value.replace('-', '');
  const [mantissa, exponentText] = unsigned.toLowerCase().split('e');
  const exponent = exponentText ? Number(exponentText) : 0;
  const [wholePart, fractionPart = ''] = mantissa.split('.');
  const digits = `${wholePart}${fractionPart}`;
  const decimalPosition = wholePart.length + exponent;
  const whole = decimalPosition <= 0 ? '0' : digits.slice(0, decimalPosition) || '0';
  const fraction = decimalPosition <= 0 ? `${'0'.repeat(-decimalPosition)}${digits}` : digits.slice(decimalPosition);
  const scaled = BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, '0').slice(0, 8) || '0');
  return negative ? -scaled : scaled;
}

function scaledString(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 100_000_000n;
  const fraction = (absolute % 100_000_000n).toString().padStart(8, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}
