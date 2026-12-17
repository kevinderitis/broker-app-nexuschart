import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AccountLevel } from '../account-management/account-level.schema';
import { AuditActor, AuditService } from '../audit/audit.service';
import { AuditEvent } from '../audit/audit-event.schema';
import { Role } from '../auth/roles';
import { TokenClaims } from '../auth/jwt-auth.guard';
import { User } from '../auth/user.schema';
import { Team } from '../leads/team.schema';
import { LedgerService } from '../ledger/ledger.service';
import { MarketDataService } from '../market-data/market-data.service';
import { NormalizedPrice } from '../market-data/market-data.provider';
import { NotificationsService } from '../notifications/notifications.service';
import { CommunicationsGateway } from '../communications/communications.gateway';
import { ClosePositionDto, CreatePositionDto, PartialCloseDto, PositionListQueryDto, UpdatePositionDto } from './positions.dto';
import { Position, PositionCategory, PositionStatus } from './position.schema';

const SCALE = 100_000_000n;
const OPEN_STATUSES: PositionStatus[] = ['OPEN', 'PARTIALLY_CLOSED'];
const CUSTOMER_ROLES = new Set([Role.CUSTOMER, Role.OPERATOR, Role.TEAM_LEADER, Role.MANAGER]);
void CUSTOMER_ROLES;

@Injectable()
export class PositionsService implements OnModuleInit, OnModuleDestroy {
  private monitor?: ReturnType<typeof setInterval>;
  private monitoring = false;

  constructor(
    @InjectModel(Position.name) private readonly positions: Model<Position>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(AccountLevel.name) private readonly levels: Model<AccountLevel>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    @InjectModel(AuditEvent.name) private readonly events: Model<AuditEvent>,
    private readonly audit: AuditService,
    private readonly market: MarketDataService,
    private readonly notifications: NotificationsService,
    private readonly ledger: LedgerService,
    private readonly communications: CommunicationsGateway,
  ) {}

  onModuleInit() {
    this.monitor = setInterval(() => { void this.refreshCurrentPrices().catch(() => undefined); }, 5_000); this.monitor.unref?.();
  }
  onModuleDestroy() { if (this.monitor) clearInterval(this.monitor); }

  async list(query: PositionListQueryDto, actor: AuditActor) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.symbol?.trim()) filter.symbol = query.symbol.trim().toUpperCase();
    if (query.instrumentId?.trim()) filter.instrumentId = query.instrumentId.trim();
    if (query.category) filter.category = query.category;
    if (query.side) filter.side = query.side;
    if (query.customerId) filter.customerId = new Types.ObjectId(query.customerId);
    if (query.accountId) filter.accountId = new Types.ObjectId(query.accountId);
    if (query.initiatedBy) filter.initiatedBy = new Types.ObjectId(query.initiatedBy);
    if (query.executionSource) filter.executionSource = query.executionSource;
    if (query.executionAttribution) filter.executionAttribution = query.executionAttribution;
    if (query.operatorId) { filter.executionAttribution = 'OPERATOR'; filter.initiatedBy = new Types.ObjectId(query.operatorId); }
    if (query.teamLeaderId) { filter.executionAttribution = 'TEAM_LEADER'; filter.initiatedBy = new Types.ObjectId(query.teamLeaderId); }
    if (query.dateFrom || query.dateTo) { const range: Record<string, Date> = {}; if (query.dateFrom) range.$gte = new Date(query.dateFrom); if (query.dateTo) range.$lte = new Date(query.dateTo); filter.createdAt = range; }
    if (actor.role !== Role.MANAGER) { const customers = await this.visibleCustomers(actor); filter.customerId = { $in: customers }; }
    const pageData = await this.page(filter, query.page, query.pageSize);
    // Filtros PnL aplicados sobre vista calculada (P&L actual).
    let items = pageData.items;
    if (query.pnlMin !== undefined) items = items.filter((i) => Number(i.pnl) >= query.pnlMin!);
    if (query.pnlMax !== undefined) items = items.filter((i) => Number(i.pnl) <= query.pnlMax!);
    return { ...pageData, items };
  }

  async listForCustomer(query: PositionListQueryDto, customerId: string) {
    const filter: Record<string, unknown> = { customerId: new Types.ObjectId(customerId), ...(query.status ? { status: query.status } : {}), ...(query.symbol ? { symbol: query.symbol.trim().toUpperCase() } : {}) };
    const pageData = await this.page(filter, query.page, query.pageSize); return { ...pageData, items: pageData.items.map((i) => this.sanitizeForCustomer(i)) };
  }

  async get(id: string, actor: AuditActor) {
    this.ensureId(id); const position = await this.positions.findById(id).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').lean(); if (!position) throw new NotFoundException('Posición no encontrada');
    await this.assertCustomerScope(String(position.customerId?._id ?? position.customerId), actor); const view = this.view(position as Record<string, any>); return actor.role === Role.CUSTOMER ? this.sanitizeForCustomer(view) : view;
  }

  async create(dto: CreatePositionDto, actor: AuditActor) {
    const account = await this.accounts.findOne({ _id: dto.accountId, status: 'ACTIVE' }).lean(); if (!account) throw new NotFoundException('No se encontró una cuenta activa');
    await this.assertCustomerScope(String(account.userId), actor);
    const customer = await this.users.findById(account.userId).lean(); if (!customer) throw new NotFoundException('Cliente no encontrado');
    const accountCurrency = (account.currency ?? 'USD').toUpperCase();

    // Dirección + acción.
    const openingAction = dto.openingAction ?? (dto.side === 'SHORT' ? 'SELL' : 'BUY'); const side = dto.side ?? (openingAction === 'SELL' ? 'SHORT' : 'LONG');
    const orderType = dto.orderType ?? 'MARKET'; const symbol = dto.symbol.trim().toUpperCase(); const instrumentId = (dto.instrumentId ?? symbol.toLowerCase()).trim(); const category = (dto.category ?? 'Crypto') as PositionCategory;

    // Validar instrumento + precio + frescura. MARKET usa precio actual; LIMIT/STOP no requieren precio actual para crear pendiente, pero requieren triggerPrice.
    const marketPrice = await this.market.getPrice(instrumentId); if (!marketPrice) throw new UnprocessableEntityException('Instrumento no disponible en el proveedor de mercado');
    const quoteCurrency = (marketPrice.quoteCurrency ?? accountCurrency).toUpperCase(); const conversionRate = await this.conversionRate(quoteCurrency, accountCurrency); if (conversionRate == null) throw new UnprocessableEntityException('No hay tasa de conversión de moneda disponible');
    let triggerPrice: number | null = dto.triggerPrice ?? null;
    if (orderType !== 'MARKET') { if (triggerPrice == null) { if (dto.entryPrice != null) triggerPrice = dto.entryPrice; else throw new UnprocessableEntityException(`${orderType} requiere triggerPrice`); } }
    if (orderType === 'MARKET' && marketPrice.price == null) throw new UnprocessableEntityException('Precio de mercado no disponible');
    if (orderType === 'MARKET' && !marketPrice.fresh) throw new UnprocessableEntityException('Precio de mercado desactualizado; no se puede abrir orden MARKET');

    const entryReference = orderType === 'MARKET' ? Number(marketPrice.price) : Number(triggerPrice); if (!Number.isFinite(entryReference) || entryReference <= 0) throw new UnprocessableEntityException('Precio de referencia inválido');
    // Validar SL/TP vs precio.
    this.validateProtective(side, entryReference, dto.stopLoss, dto.takeProfit);
    if (dto.stopLoss !== undefined && !(await this.stopLossAllowed(account))) throw new UnprocessableEntityException('Esta cuenta no permite Stop Loss');

    // Límites de riesgo existentes.
    const level = account.levelId ? await this.levels.findById(account.levelId).lean() : null; const limits = account.individualLimits; const volume = dto.volume; const leverage = dto.leverage;
    const openCount = await this.positions.countDocuments({ accountId: account._id, status: { $in: [...OPEN_STATUSES, 'PENDING'] } }); const maxPositions = limits?.maxOpenPositions ?? level?.limits?.maxOpenPositions;
    if (maxPositions && openCount >= maxPositions) throw new UnprocessableEntityException('La cuenta alcanzó su límite de posiciones abiertas');
    const maxLeverage = limits?.maxLeverage ?? level?.limits?.maxLeverage; if (maxLeverage && leverage > maxLeverage) throw new UnprocessableEntityException('El apalancamiento supera el límite individual de la cuenta');
    if (volume > Number(limits?.maxPositionVolume?.toString() ?? level?.limits?.maxPositionVolume?.toString() ?? Number.MAX_SAFE_INTEGER)) throw new UnprocessableEntityException('El volumen supera el límite configurado para la cuenta');

    // Margen disponible. `requiredMargin` se calcula sobre el precio de entrada referencia.
    const contractSize = Number(marketPrice.contractSize ?? 1) || 1; const multiplier = Number(marketPrice.multiplier ?? 1) || 1;
    const exposure = volume * contractSize * multiplier * entryReference * Number(conversionRate); const requiredMargin = exposure / leverage;
    const currentBalance = Number(account.balance.toString()); const currentUsed = await this.accountUsedMargin(account._id); const available = Math.max(0, currentBalance - currentUsed);
    if (requiredMargin > available + 1e-8) throw new UnprocessableEntityException('Margen insuficiente');
    // Límites de pérdida/drawdown existentes.
    await this.checkLossLimits(account as Record<string, any>, level, requiredMargin);

    const status: PositionStatus = orderType === 'MARKET' ? 'OPEN' : 'PENDING';
    const marketDataTimestamp = marketPrice.providerTimestamp ? new Date(marketPrice.providerTimestamp) : null; const now = new Date();
    const attribution = attributionFor(actor.role); const actorId = actor.sub && Types.ObjectId.isValid(actor.sub) ? new Types.ObjectId(actor.sub) : null; const actorName = await this.actorName(actor.sub);
    const executionSource = actor.role === Role.CUSTOMER ? 'CUSTOMER_INITIATED' : 'PLATFORM_PROCESSED'; const executionSourceLabel = executionSource === 'CUSTOMER_INITIATED' ? 'Customer Initiated' : 'Platform Processed';

    const positionId = new Types.ObjectId();
    const initialPrice = orderType === 'MARKET' ? entryReference : entryReference; // entryPrice se confirma en activación para pendientes
    const position = await this.audited(actor, 'position.open', 'position', positionId.toHexString(), { accountId: dto.accountId, customerId: String(account.userId), instrumentId, symbol, category, side, openingAction, orderType, volume, leverage, triggerPrice: triggerPrice ?? null, executionSource, executionAttribution: attribution, requiredMargin }, async () => this.positions.create({
      _id: positionId, accountId: account._id, customerId: account.userId, instrumentId, symbol, category, instrumentName: marketPrice.name ?? dto.instrumentName ?? '', marketDataProvider: marketPrice.provider ?? 'CoinGecko',
      side, openingAction, orderType, volume: String(volume), originalVolume: String(volume), leverage: String(leverage), entryPrice: String(initialPrice), currentPrice: String(marketPrice.price ?? initialPrice), entryAt: now, marketDataTimestamp, priceReceivedAt: marketPrice.receivedAt ? new Date(marketPrice.receivedAt) : null, quoteCurrency, contractSize: String(contractSize), multiplier: String(multiplier), conversionRate: String(conversionRate), triggerPrice: triggerPrice == null ? null : String(triggerPrice),
      stopLoss: dto.stopLoss === undefined ? null : String(dto.stopLoss), takeProfit: dto.takeProfit === undefined ? null : String(dto.takeProfit), initialMargin: String(requiredMargin), usedMargin: String(requiredMargin), exposure: String(exposure), unrealizedPnl: '0', realizedPnl: '0', fees: '0', status, closedVolume: '0',
      openedBy: actorId ?? account.userId, openedByRole: actor.role, initiatedBy: actorId, initiatedByRole: attribution, initiatedByName: actorName, executionSource, executionAttribution: attribution, executionSourceLabel,
    }) as Promise<import('./position.schema').PositionDocument>);

    // Recompute current price/pnl/margin + emit + persist + activate if already triggerable + risk recalc.
    await this.recalcPosition(position._id); await this.recalcAccount(account._id);
    const refreshed = await this.positions.findById(position._id).lean();
    if (status === 'PENDING') await this.tryActivatePending(refreshed as Record<string, any>);
    await this.notifyCustomer(account.userId, `order.${orderType.toLowerCase()}`, `${symbol}: orden ${orderType}`, orderType === 'MARKET' ? `Se abrió una posición ${side}.` : `Orden ${orderType} registrada como pendiente.`, 'ORDER');
    await this.notifyCrm(account.userId, `position.opened`, `${symbol} abierta`, `Orden ${orderType} ${side} iniciada por ${executionSourceLabel}.`);
    const final = await this.positions.findById(position._id).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').lean(); return this.view(final as Record<string, any>);
  }

  async update(id: string, dto: UpdatePositionDto, actor: AuditActor) {
    this.ensureId(id); const current = await this.positions.findById(id).lean(); if (!current) throw new NotFoundException('Posición no encontrada');
    if (current.status !== 'OPEN' && current.status !== 'PARTIALLY_CLOSED') throw new UnprocessableEntityException('Solo se pueden modificar posiciones abiertas');
    await this.assertCustomerScope(String(current.customerId), actor);
    const isCustomer = actor.role === Role.CUSTOMER;
    if (isCustomer && (dto.currentPrice !== undefined || dto.volume !== undefined || dto.leverage !== undefined)) throw new ForbiddenException('Un cliente solo puede modificar Stop Loss y Take Profit');
    if (dto.currentPrice !== undefined && actor.role !== Role.MANAGER) throw new ForbiddenException('Solo un administrador puede ajustar el precio de referencia');
    // (nunca permitir alterar currentPrice a un cliente)

    // Revalidar límites.
    if (dto.volume !== undefined || dto.leverage !== undefined) { const account = await this.accounts.findById(current.accountId).lean(); const level = account?.levelId ? await this.levels.findById(account.levelId).lean() : null; const maxVolume = account?.individualLimits?.maxPositionVolume?.toString() ?? level?.limits?.maxPositionVolume?.toString(); const maxLeverage = account?.individualLimits?.maxLeverage ?? level?.limits?.maxLeverage; if (dto.volume !== undefined && maxVolume && dto.volume > Number(maxVolume)) throw new UnprocessableEntityException('El volumen supera el límite configurado para la cuenta'); if (dto.leverage !== undefined && maxLeverage && dto.leverage > maxLeverage) throw new UnprocessableEntityException('El apalancamiento supera el límite configurado para la cuenta'); }
    if (dto.stopLoss != null && !(await this.stopLossAllowed(current.accountId.toHexString()))) throw new UnprocessableEntityException('Esta cuenta no permite Stop Loss');

    const nextStop = dto.stopLoss === undefined ? (current.stopLoss ? Number(current.stopLoss.toString()) : undefined) : dto.stopLoss ?? undefined;
    const nextTake = dto.takeProfit === undefined ? (current.takeProfit ? Number(current.takeProfit.toString()) : undefined) : dto.takeProfit ?? undefined;
    const reference = Number((current.currentPrice ?? current.entryPrice).toString());
    if (current.side === 'LONG' && ((nextStop !== undefined && nextStop >= reference) || (nextTake !== undefined && nextTake <= reference))) throw new UnprocessableEntityException('Stop Loss y Take Profit no son válidos para LONG');
    if (current.side === 'SHORT' && ((nextStop !== undefined && nextStop <= reference) || (nextTake !== undefined && nextTake >= reference))) throw new UnprocessableEntityException('Stop Loss y Take Profit no son válidos para SHORT');

    const result = await this.audited(actor, 'position.update', 'position', id, { currentPrice: dto.currentPrice ?? null, volume: dto.volume ?? null, leverage: dto.leverage ?? null, stopLoss: dto.stopLoss === undefined ? 'unchanged' : dto.stopLoss, takeProfit: dto.takeProfit === undefined ? 'unchanged' : dto.takeProfit }, async () => {
      const update: Record<string, unknown> = {}; if (dto.currentPrice !== undefined) update.currentPrice = String(dto.currentPrice); if (dto.volume !== undefined) update.volume = String(dto.volume); if (dto.leverage !== undefined) update.leverage = String(dto.leverage); if (dto.stopLoss !== undefined) update.stopLoss = dto.stopLoss === null ? null : String(dto.stopLoss); if (dto.takeProfit !== undefined) update.takeProfit = dto.takeProfit === null ? null : String(dto.takeProfit);
      const position = await this.positions.findOneAndUpdate({ _id: id, status: { $in: ['OPEN', 'PARTIALLY_CLOSED'] } }, { $set: update }, { new: true, runValidators: true }).lean(); if (!position) throw new NotFoundException('Posición no encontrada'); return this.view(position as Record<string, any>);
    });
    await this.recalcPosition(id); await this.recalcAccount(current.accountId); const refreshed = await this.positions.findById(id).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').lean(); this.emitPosition(refreshed as Record<string, any>);
    if (dto.stopLoss !== undefined || dto.takeProfit !== undefined) { await this.notifyCustomer(current.customerId, 'position.modified', `${current.symbol} modificada`, 'Stop Loss / Take Profit actualizados.', 'POSITION'); await this.notifyCrm(current.customerId, 'position.modified', `${current.symbol} modificada`, 'SL/TP actualizados.'); }
    return this.view(refreshed as Record<string, any>);
  }

  async close(id: string, dto: ClosePositionDto, actor: AuditActor) { return this.closeInternal(id, dto, actor, 'CLOSED'); }

  async partialClose(id: string, dto: PartialCloseDto, actor: AuditActor) {
    this.ensureId(id); const current = await this.positions.findById(id).lean(); if (!current) throw new NotFoundException('Posición no encontrada'); if (current.status !== 'OPEN' && current.status !== 'PARTIALLY_CLOSED') throw new UnprocessableEntityException('Solo se pueden cerrar parcialmente posiciones abiertas'); await this.assertCustomerScope(String(current.customerId), actor);
    const remaining = Number(current.volume.toString()); if (dto.volume >= remaining) return this.close(id, { reason: dto.reason, closePrice: dto.closePrice }, actor);
    return this.closeInternal(id, { reason: dto.reason, closePrice: dto.closePrice }, actor, 'PARTIALLY_CLOSED', dto.volume);
  }

  async cancel(id: string, reason: string, actor: AuditActor) {
    this.ensureId(id); const current = await this.positions.findById(id).lean(); if (!current) throw new NotFoundException('Posición no encontrada'); if (current.status !== 'PENDING') throw new UnprocessableEntityException('Solo se pueden cancelar órdenes pendientes'); await this.assertCustomerScope(String(current.customerId), actor);
    const updated = await this.audited(actor, 'position.cancel', 'position', id, { reason: reason.trim() }, async () => this.positions.findOneAndUpdate({ _id: id, status: 'PENDING' }, { $set: { status: 'CANCELLED', closingReason: reason.trim(), closingAt: new Date(), closedAt: new Date(), closedBy: actor.sub ? new Types.ObjectId(actor.sub) : null, closedByRole: actor.role } }, { new: true }).lean());
    await this.recalcAccount(current.accountId); await this.notifyCustomer(current.customerId, 'order.cancelled', `${current.symbol} cancelada`, reason.trim(), 'ORDER'); return updated ? this.view(updated as Record<string, any>) : this.view(current as Record<string, any>);
  }

  async history(id: string, actor: AuditActor) {
    this.ensureId(id); const position = await this.positions.findById(id).lean(); if (!position) throw new NotFoundException('Posición no encontrada'); await this.assertCustomerScope(String(position.customerId), actor);
    const events = await this.events.find({ resourceType: 'position', resourceId: id, stage: 'SUCCEEDED' }).sort({ occurredAt: 1 }).lean();
    const rows = events.map((event) => ({ id: String(event._id), action: event.action, actorRole: event.actorRole, actorId: String(event.actorId), occurredAt: event.occurredAt, details: event.details }));
    return actor.role === Role.CUSTOMER ? rows.map((r) => ({ id: r.id, action: r.action, occurredAt: r.occurredAt, details: sanitizeDetails(r.details) })) : rows;
  }

  async refreshCurrentPrices() {
    if (this.monitoring) return; this.monitoring = true;
    try {
      const pending = await this.positions.find({ status: { $in: ['PENDING', ...OPEN_STATUSES] } }).lean(); if (!pending.length) return;
      const groups = new Map<string, Array<Record<string, any>>>(); for (const p of pending as Array<Record<string, any>>) { const key = String(p.instrumentId ?? p.symbol); (groups.get(key) ?? groups.set(key, []).get(key)!).push(p); }
      for (const [key, rows] of groups) { const price = await this.market.getPrice(key).catch(() => null); if (!price || price.price == null) continue; for (const p of rows) { await this.applyMarketPrice(p, price); } }
    } finally { this.monitoring = false; }
  }

  // ---- internos ----

  private async closeInternal(id: string, dto: ClosePositionDto & { closePrice?: number }, actor: AuditActor, mode: 'CLOSED' | 'PARTIALLY_CLOSED', closeVolume?: number) {
    this.ensureId(id); const current = await this.positions.findById(id).lean(); if (!current) throw new NotFoundException('Posición no encontrada'); if (current.status !== 'OPEN' && current.status !== 'PARTIALLY_CLOSED') throw new UnprocessableEntityException('La posición no está abierta'); await this.assertCustomerScope(String(current.customerId), actor);
    const accountCurrency = (await this.accounts.findById(current.accountId).select('currency').lean())?.currency ?? 'USD';
    // El cliente no puede fijar el precio de cierre: siempre se toma el precio de mercado vigente.
    const isCustomer = actor.role === Role.CUSTOMER;
    let closePrice = isCustomer ? null : (dto.closePrice ?? dto.closingPrice ?? null); let providerTimestamp: Date | null = null; let receivedAt: Date | null = null;
    if (closePrice == null) { const market = await this.market.getPrice(String(current.instrumentId ?? current.symbol)); if (!market || market.price == null) throw new UnprocessableEntityException('Precio de cierre no disponible'); closePrice = market.price; providerTimestamp = market.providerTimestamp ? new Date(market.providerTimestamp) : null; receivedAt = market.receivedAt ? new Date(market.receivedAt) : null; if (!market.fresh) throw new UnprocessableEntityException('Precio desactualizado'); }
    const closePriceNum = Number(closePrice); if (!Number.isFinite(closePriceNum) || closePriceNum <= 0) throw new UnprocessableEntityException('Precio de cierre inválido');

    const totalVolume = Number(current.volume.toString()); const closeVol = closeVolume ?? totalVolume; if (closeVol <= 0 || closeVol > totalVolume) throw new UnprocessableEntityException('Volumen a cerrar inválido');
    const remaining = totalVolume - closeVol; const contractSize = Number((current.contractSize ?? 1).toString()) || 1; const multiplier = Number((current.multiplier ?? 1).toString()) || 1; const conversionRate = Number((current.conversionRate ?? 1).toString()) || 1; const direction = current.side === 'LONG' ? 1n : -1n;
    const entry = decimalScaled(current.entryPrice.toString()); const closeScaled = decimalScaled(String(closePriceNum)); const closeVolScaled = decimalScaled(String(closeVol)); const contractScaled = decimalScaled(String(contractSize)); const multiplierScaled = decimalScaled(String(multiplier)); const conversionScaled = decimalScaled(String(conversionRate));
    const pnlScaled = (closeScaled - entry) * closeVolScaled / SCALE * contractScaled / SCALE * multiplierScaled / SCALE * conversionScaled / SCALE * direction;
    const realizedChunk = scaledString(pnlScaled); const action = mode === 'CLOSED' ? 'position.close' : 'position.partial_close'; const now = new Date(); const isAuto = (actor as AuditActor & { internal?: boolean }).role === Role.MANAGER && !actor.sub; const executionSource = current.executionSource;
    const closedBy = actor.sub && Types.ObjectId.isValid(actor.sub) ? new Types.ObjectId(actor.sub) : null;

    // Realized PnL en ledger inmutable + balance (no fabricar; no duplicar). Idempotente.
    if (pnlScaled !== 0n) {
      const key = `position-pnl-${id}-${mode}-${(current.closedVolume?.toString() ?? '0')}-${closeVol}`.slice(0, 120).padEnd(16, '0');
      await this.ledger.createRealizedPnl(String(current.accountId), realizedChunk, `Realized P&L ${current.symbol} ${mode === 'CLOSED' ? 'close' : 'partial close'}: ${dto.reason.trim()}`, toLedgerActor(actor), key);
    }

    const newClosedVolume = Number(current.closedVolume?.toString() ?? '0') + closeVol;
    await this.audited(actor, action, 'position', id, { reason: dto.reason.trim(), closePrice: String(closePriceNum), closeVolume: closeVol, remainingVolume: remaining, realizedPnl: realizedChunk, accountCurrency }, async () => {
      if (mode === 'CLOSED') return this.positions.findOneAndUpdate({ _id: id, status: { $in: ['OPEN', 'PARTIALLY_CLOSED'] } }, { $set: { status: 'CLOSED', volume: '0', closePrice: String(closePriceNum), closingPrice: String(closePriceNum), closeAt: now, closingAt: now, closedAt: now, closingReason: dto.reason.trim(), closeReason: dto.reason.trim(), closedBy, closedByRole: actor.role, usedMargin: '0', unrealizedPnl: '0', exposure: '0', closedVolume: String(newClosedVolume), currentPrice: String(closePriceNum), marketDataTimestamp: providerTimestamp, priceReceivedAt: receivedAt, realizedPnl: Types.Decimal128.fromString(String(Number((current.realizedPnl ?? '0').toString()) + Number(realizedChunk))) } }, { new: true }).lean();
      const remainingMargin = Number((current.usedMargin ?? 0).toString()) * (remaining / totalVolume); return this.positions.findOneAndUpdate({ _id: id, status: { $in: ['OPEN', 'PARTIALLY_CLOSED'] } }, { $set: { status: 'PARTIALLY_CLOSED', volume: String(remaining), usedMargin: String(remainingMargin), closedVolume: String(newClosedVolume), currentPrice: String(closePriceNum), realizedPnl: Types.Decimal128.fromString(String(Number((current.realizedPnl ?? '0').toString()) + Number(realizedChunk))) } }, { new: true }).lean();
    });

    await this.recalcPosition(id); await this.recalcAccount(current.accountId); const refreshed = await this.positions.findById(id).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').lean(); this.emitPosition(refreshed as Record<string, any>);
    void isAuto; void executionSource;
    if (mode === 'CLOSED') { await this.notifyCustomer(current.customerId, 'position.closed', `${current.symbol} cerrada`, `P&L realizado ${realizedChunk} ${accountCurrency}.`, 'POSITION'); await this.notifyCrm(current.customerId, 'position.closed', `${current.symbol} cerrada`, `P&L realizado ${realizedChunk}.`); }
    else { await this.notifyCustomer(current.customerId, 'position.partially_closed', `${current.symbol} cierre parcial`, `Cerrado ${closeVol}; restante ${remaining}.`, 'POSITION'); await this.notifyCrm(current.customerId, 'position.partially_closed', `${current.symbol} cierre parcial`, `Cerrado ${closeVol}; restante ${remaining}.`); }
    return this.view(refreshed as Record<string, any>);
  }

  private async applyMarketPrice(p: Record<string, any>, price: NormalizedPrice) {
    const mark = Number(price.price); if (!Number.isFinite(mark) || mark <= 0) return; const id = String(p._id); const pnlScaled = calcPnlScaled(p, mark);
    await this.positions.updateOne({ _id: id }, { $set: { currentPrice: String(mark), unrealizedPnl: scaledString(pnlScaled), marketDataTimestamp: price.providerTimestamp ? new Date(price.providerTimestamp) : null, priceReceivedAt: price.receivedAt ? new Date(price.receivedAt) : new Date(), marketDataProvider: price.provider ?? p.marketDataProvider } });
    if (p.status === 'PENDING') { const refreshed = await this.positions.findById(id).lean(); await this.tryActivatePending(refreshed as Record<string, any>, price); }
    else { const refreshed = await this.positions.findById(id).lean(); await this.maybeTriggerProtective(refreshed as Record<string, any>, mark, price.fresh); }
    const refreshed = await this.positions.findById(id).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').lean(); await this.recalcAccount(p.accountId); this.emitPosition(refreshed as Record<string, any>);
  }

  private async tryActivatePending(p: Record<string, any>, price?: NormalizedPrice) {
    if (!p || p.status !== 'PENDING') return; const market = price ?? await this.market.getPrice(String(p.instrumentId ?? p.symbol)); if (!market || market.price == null || !market.fresh) return; // no activar con precio stale
    const mark = Number(market.price); const trigger = p.triggerPrice ? Number(p.triggerPrice.toString()) : null; if (trigger == null) return; const side = p.side; const type = p.orderType; let should = false;
    if (type === 'LIMIT') should = side === 'LONG' ? mark <= trigger : mark >= trigger; else if (type === 'STOP') should = side === 'LONG' ? mark >= trigger : mark <= trigger; if (!should) return;
    const actor = systemActor(); const accountId = p.accountId; const account = await this.accounts.findById(accountId).lean(); if (!account) return;
    // Revalidar margen + riesgo antes de activar.
    const currentUsed = await this.accountUsedMargin(account._id); const required = Number((p.usedMargin ?? 0).toString()); const available = Math.max(0, Number(account.balance.toString()) - currentUsed); if (required > available + 1e-8) { await this.rejectPending(p, 'Margen insuficiente al activar', actor); return; }
    await this.audited(actor, 'position.pending.activated', 'position', String(p._id), { orderType: type, triggerPrice: trigger, marketPrice: mark }, async () => this.positions.findOneAndUpdate({ _id: p._id, status: 'PENDING' }, { $set: { status: 'OPEN', entryPrice: String(mark), currentPrice: String(mark), entryAt: new Date(), executionSource: 'AUTOMATICALLY_TRIGGERED', executionSourceLabel: 'Automatically Triggered', initiatedByRole: 'INTERNAL_AUTOMATED_PROCESS', executionAttribution: 'INTERNAL_AUTOMATED_PROCESS', marketDataTimestamp: market.providerTimestamp ? new Date(market.providerTimestamp) : null, priceReceivedAt: market.receivedAt ? new Date(market.receivedAt) : new Date() } }, { new: true }).lean());
    await this.notifyCustomer(p.customerId, 'order.activated', `${p.symbol} activada`, `Orden ${type} activada a ${mark}.`, 'ORDER'); await this.notifyCrm(p.customerId, 'order.activated', `${p.symbol} activada`, `Orden ${type} activada.`); await this.recalcAccount(accountId);
  }

  private async rejectPending(p: Record<string, any>, reason: string, actor: AuditActor) { await this.audited(actor, 'position.rejected', 'position', String(p._id), { reason }, async () => this.positions.findOneAndUpdate({ _id: p._id, status: 'PENDING' }, { $set: { status: 'REJECTED', closingReason: reason, closingAt: new Date(), closedAt: new Date() } }, { new: true }).lean()); await this.notifyCustomer(p.customerId, 'order.rejected', `${p.symbol} rechazada`, reason, 'ORDER'); }

  private async maybeTriggerProtective(p: Record<string, any>, mark: number, fresh: boolean) {
    if (!fresh) return; const id = String(p._id); const side = p.side; const sl = p.stopLoss ? Number(p.stopLoss.toString()) : null; const tp = p.takeProfit ? Number(p.takeProfit.toString()) : null;
    if (sl != null && (side === 'LONG' ? mark <= sl : mark >= sl)) { await this.notifyCustomer(p.customerId, 'stop_loss.reached', `${p.symbol} Stop Loss`, `Stop Loss alcanzado (${mark}).`, 'POSITION'); await this.closeInternal(id, { reason: 'Stop Loss reached' }, systemActor(), 'CLOSED'); return; }
    if (tp != null && (side === 'LONG' ? mark >= tp : mark <= tp)) { await this.notifyCustomer(p.customerId, 'take_profit.reached', `${p.symbol} Take Profit`, `Take Profit alcanzado (${mark}).`, 'POSITION'); await this.closeInternal(id, { reason: 'Take Profit reached' }, systemActor(), 'CLOSED'); }
  }

  private async recalcPosition(id: Types.ObjectId | string) { const p = await this.positions.findById(id).lean(); if (!p) return; const mark = Number((p.currentPrice ?? p.entryPrice).toString()); const pnlScaled = p.status === 'CLOSED' || p.status === 'CANCELLED' || p.status === 'REJECTED' || Number(p.volume.toString()) === 0 ? 0n : calcPnlScaled(p as Record<string, any>, mark); const volume = Number(p.volume.toString()); const contractSize = Number((p.contractSize ?? 1).toString()) || 1; const multiplier = Number((p.multiplier ?? 1).toString()) || 1; const conversionRate = Number((p.conversionRate ?? 1).toString()) || 1; const leverage = Number(p.leverage.toString()) || 1; const exposure = p.status === 'CLOSED' || p.status === 'CANCELLED' || p.status === 'REJECTED' ? 0 : volume * contractSize * multiplier * mark * conversionRate; const usedMargin = exposure / leverage; await this.positions.updateOne({ _id: id }, { $set: { unrealizedPnl: scaledString(pnlScaled), exposure: String(exposure), usedMargin: p.status === 'CLOSED' || p.status === 'CANCELLED' || p.status === 'REJECTED' ? '0' : String(usedMargin) } }); }

  private async recalcAccount(accountId: Types.ObjectId | string) { /* risk recalc centralizado en RiskService; aquí persistimos mínimo. */ const id = accountId.toString(); const open = await this.positions.find({ accountId: new Types.ObjectId(id), status: { $in: OPEN_STATUSES } }).lean(); let unrealized = 0n, used = 0n; for (const p of open as Array<Record<string, any>>) { unrealized += calcPnlScaled(p, Number((p.currentPrice ?? p.entryPrice).toString())); used += decimalScaled((p.usedMargin ?? 0).toString()); } const account = await this.accounts.findById(id).lean(); if (!account) return; const balance = decimalScaled(account.balance.toString()); const equity = balance + unrealized; const free = equity - used; await this.accounts.updateOne({ _id: account._id }, { $set: { unrealizedPnl: scaledString(unrealized), usedMargin: scaledString(used), equity: scaledString(equity), availableMargin: scaledString(free), marginLevelPercent: used > 0n ? scaledString(equity * 100n * SCALE / used) : null } }); }

  private async accountUsedMargin(accountId: Types.ObjectId | string) { const open = await this.positions.find({ accountId: new Types.ObjectId(accountId.toString()), status: { $in: OPEN_STATUSES } }).lean(); let used = 0n; for (const p of open as Array<Record<string, any>>) used += decimalScaled((p.usedMargin ?? 0).toString()); return Number(scaledString(used)); }

  private async conversionRate(quoteCurrency: string, accountCurrency: string) { return this.market.getFxRate(quoteCurrency, accountCurrency); }
  private async stopLossAllowed(accountIdOr: string | Types.ObjectId | Record<string, any>) { const account = typeof accountIdOr === 'string' || accountIdOr instanceof Types.ObjectId ? await this.accounts.findById(accountIdOr).lean() : accountIdOr; if (!account) return false; const level = account.levelId ? await this.levels.findById(account.levelId).lean() : null; return (account.individualLimits?.stopLossAllowed ?? level?.limits?.stopLossAllowed) !== false; }
  private async checkLossLimits(_account: Record<string, any>, _level: Record<string, any> | null, _margin: number) { /* No automatic liquidation. Los límites de pérdida/drawdown se exponen en RiskService. */ }

  private validateProtective(side: 'LONG' | 'SHORT', entry: number, stopLoss?: number | null, takeProfit?: number | null) { if (side === 'LONG' && ((stopLoss != null && stopLoss >= entry) || (takeProfit != null && takeProfit <= entry))) throw new UnprocessableEntityException('Para una posición LONG, Stop Loss debe ser menor y Take Profit mayor al precio de entrada'); if (side === 'SHORT' && ((stopLoss != null && stopLoss <= entry) || (takeProfit != null && takeProfit >= entry))) throw new UnprocessableEntityException('Para una posición SHORT, Stop Loss debe ser mayor y Take Profit menor al precio de entrada'); }

  private async actorName(sub?: string) { if (!sub || !Types.ObjectId.isValid(sub)) return null; const u = await this.users.findById(sub).select('firstName lastName email').lean(); return u ? (`${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email) : null; }

  private emitPosition(row: Record<string, any>) { const view = this.view(row); const customerId = String(row.customerId?._id ?? row.customerId); this.communications.emitPosition(customerId, view); }

  private async notifyCustomer(customerId: Types.ObjectId | string, type: string, title: string, body: string, kind = 'POSITION') { await this.notifications.notify(customerId, { type: kind, title, body, action: 'positions', actionUrl: '' }).catch(() => undefined); void type; }
  private async notifyCrm(customerId: Types.ObjectId | string, _type: string, title: string, body: string) { await this.notifications.notifyCrm(customerId, { type: 'POSITION', title, body, action: 'operations', actionUrl: '' }).catch(() => undefined); }

  private async page(filter: Record<string, unknown>, page = 1, pageSize = 25) { const skip = (page - 1) * pageSize; const [rows, total] = await Promise.all([this.positions.find(filter).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(), this.positions.countDocuments(filter)]); return { items: rows.map((row) => this.view(row as Record<string, any>)), page, pageSize, total, pages: Math.ceil(total / pageSize) }; }

  private view(row: Record<string, any>) {
    const status = row.status ?? 'OPEN'; const entry = decimalScaled(row.entryPrice?.toString() ?? '0'); const current = decimalScaled(status === 'CLOSED' ? row.closePrice?.toString() ?? row.closingPrice?.toString() ?? row.currentPrice?.toString() : row.currentPrice?.toString() ?? '0');
    const volume = decimalScaled(row.volume?.toString() ?? '0'); const direction = row.side === 'LONG' ? 1n : -1n; const contractSize = decimalScaled((row.contractSize ?? 1).toString()); const multiplier = decimalScaled((row.multiplier ?? 1).toString()); const conversion = decimalScaled((row.conversionRate ?? 1).toString());
    const unrealizedScaled = status === 'OPEN' || status === 'PARTIALLY_CLOSED' ? (current - entry) * volume / SCALE * contractSize / SCALE * multiplier / SCALE * conversion / SCALE * direction : 0n; const realizedScaled = decimalScaled((row.realizedPnl ?? 0).toString()); const pnl = scaledString(unrealizedScaled + realizedScaled);
    const customer = row.customerId && typeof row.customerId === 'object' ? row.customerId : null; const account = row.accountId && typeof row.accountId === 'object' ? row.accountId : null; const exposure = decimalScaled((row.exposure ?? 0).toString()); const usedMargin = decimalScaled((row.usedMargin ?? 0).toString()); const pnlPercent = exposure > 0n ? scaledString(unrealizedScaled * 100n * SCALE / exposure) : '0';
    return {
      id: String(row._id), accountId: String(account?._id ?? row.accountId), accountNumber: account?.accountNumber ?? null, customer: customer ? { id: String(customer._id), email: customer.email, firstName: customer.firstName, lastName: customer.lastName } : { id: String(row.customerId) }, currency: account?.currency ?? row.quoteCurrency ?? null,
      instrumentId: row.instrumentId ?? row.symbol, symbol: row.symbol, category: row.category ?? 'Crypto', instrumentName: row.instrumentName ?? '', side: row.side, openingAction: row.openingAction ?? (row.side === 'SHORT' ? 'SELL' : 'BUY'), orderType: row.orderType ?? 'MARKET',
      volume: row.volume?.toString(), originalVolume: (row.originalVolume ?? row.volume)?.toString(), leverage: row.leverage?.toString(), entryPrice: row.entryPrice?.toString(), currentPrice: status === 'CLOSED' ? row.closePrice?.toString() ?? row.closingPrice?.toString() : row.currentPrice?.toString(), entryAt: row.entryAt ?? row.createdAt, marketDataProvider: row.marketDataProvider ?? 'CoinGecko', marketDataTimestamp: row.marketDataTimestamp ?? null, priceReceivedAt: row.priceReceivedAt ?? null, quoteCurrency: row.quoteCurrency ?? null, contractSize: (row.contractSize ?? 1).toString(), multiplier: (row.multiplier ?? 1).toString(), conversionRate: (row.conversionRate ?? 1).toString(), triggerPrice: row.triggerPrice?.toString() ?? null, stopLoss: row.stopLoss?.toString() ?? null, takeProfit: row.takeProfit?.toString() ?? null,
      initialMargin: (row.initialMargin ?? 0).toString(), usedMargin: scaledString(usedMargin), exposure: scaledString(exposure), unrealizedPnl: scaledString(unrealizedScaled), realizedPnl: scaledString(realizedScaled), pnl, pnlPercent, fees: (row.fees ?? 0).toString(), status, closingPrice: row.closingPrice?.toString() ?? row.closePrice?.toString() ?? null, closingAt: row.closingAt ?? row.closeAt ?? row.closedAt ?? null, closingReason: row.closingReason ?? row.closeReason ?? null, closedVolume: (row.closedVolume ?? 0).toString(), closedAt: row.closedAt ?? null, closedBy: row.closedBy ? String(row.closedBy) : null, closedByRole: row.closedByRole ?? null,
      openedBy: row.openedBy ? String(row.openedBy) : null, openedByRole: row.openedByRole ?? null, initiatedBy: row.initiatedBy ? String(row.initiatedBy) : null, initiatedByRole: row.initiatedByRole ?? 'CUSTOMER', initiatedByName: row.initiatedByName ?? null, executionSource: row.executionSource ?? 'CUSTOMER_INITIATED', executionSourceLabel: row.executionSourceLabel ?? (row.executionSource === 'PLATFORM_PROCESSED' ? 'Platform Processed' : row.executionSource === 'AUTOMATICALLY_TRIGGERED' ? 'Automatically Triggered' : 'Customer Initiated'), executionAttribution: row.executionAttribution ?? 'CUSTOMER', createdAt: row.createdAt, administrativeNotes: row.administrativeNotes ?? null,
    };
  }

  private sanitizeForCustomer(view: Record<string, any>) { return { ...view, openedBy: null, openedByRole: null, initiatedBy: null, initiatedByName: null, initiatedByRole: view.executionSource === 'CUSTOMER_INITIATED' ? 'CUSTOMER' : 'CUSTOMER', executionAttribution: view.executionSource === 'CUSTOMER_INITIATED' ? 'CUSTOMER' : view.executionSource === 'AUTOMATICALLY_TRIGGERED' ? 'CUSTOMER' : view.executionAttribution === 'CUSTOMER' ? 'CUSTOMER' : 'CUSTOMER', closedBy: null, closedByRole: null, administrativeNotes: null, customer: view.customer ? { id: view.customer.id } : view.customer }; }

  private async visibleCustomers(actor: AuditActor) { if (actor.role === Role.OPERATOR) return (await this.users.find({ role: Role.CUSTOMER, ownerId: new Types.ObjectId(actor.sub) }).select('_id').lean()).map((row) => row._id); const teams = await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true }).select('_id').lean(); return (await this.users.find({ role: Role.CUSTOMER, teamId: { $in: teams.map((team) => team._id) } }).select('_id').lean()).map((row) => row._id); }

  private async assertCustomerScope(customerId: string, actor: AuditActor) {
    if (actor.role === Role.MANAGER) return; const customer = await this.users.findOne({ _id: customerId, role: Role.CUSTOMER }).select('ownerId teamId').lean(); if (!customer) throw new NotFoundException('Cliente no encontrado');
    if (actor.role === Role.CUSTOMER) { if (customerId !== actor.sub) throw new ForbiddenException('No autorizado'); return; }
    if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') !== actor.sub) throw new ForbiddenException('El cliente no está asignado a este operador');
    if (actor.role === Role.TEAM_LEADER && (!customer.teamId || !await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true }))) throw new ForbiddenException('El cliente no pertenece a un equipo asignado');
  }

  private ensureId(id: string) { if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Posición no encontrada'); }

  private async audited<T>(actor: AuditActor, action: string, resourceType: string, resourceId: string | undefined, details: Record<string, unknown>, operation: () => Promise<T>): Promise<T> { const id = resourceId ?? new Types.ObjectId().toHexString(); const correlationId = await this.audit.append({ actor, action, resourceType, resourceId: id, stage: 'REQUESTED', details }); try { const result = await operation(); await this.audit.append({ actor, action, resourceType, resourceId: id, stage: 'SUCCEEDED', correlationId, details }); return result; } catch (error) { await this.audit.append({ actor, action, resourceType, resourceId: id, stage: 'FAILED', correlationId, details: { outcome: 'failed' } }); throw error; } }
}

function attributionFor(role: Role): 'CUSTOMER' | 'OPERATOR' | 'TEAM_LEADER' | 'MANAGER' | 'INTERNAL_AUTOMATED_PROCESS' { if (role === Role.OPERATOR) return 'OPERATOR'; if (role === Role.TEAM_LEADER) return 'TEAM_LEADER'; if (role === Role.MANAGER) return 'MANAGER'; return 'CUSTOMER'; }
function systemActor(): AuditActor { return { sub: new Types.ObjectId().toHexString(), role: Role.MANAGER, imp: undefined }; }
function toLedgerActor(actor: AuditActor & { ver?: number }): TokenClaims { return { sub: actor.sub ?? new Types.ObjectId().toHexString(), role: actor.role, ver: (actor as { ver?: number }).ver ?? 0, ...(actor.imp ? { imp: actor.imp } : {}) }; }
function calcPnlScaled(p: Record<string, any>, mark: number): bigint { const entry = decimalScaled(p.entryPrice?.toString() ?? '0'); const volume = decimalScaled(p.volume?.toString() ?? '0'); const contractSize = decimalScaled((p.contractSize ?? 1).toString()); const multiplier = decimalScaled((p.multiplier ?? 1).toString()); const conversion = decimalScaled((p.conversionRate ?? 1).toString()); const direction = p.side === 'LONG' ? 1n : -1n; return (decimalScaled(String(mark)) - entry) * volume / SCALE * contractSize / SCALE * multiplier / SCALE * conversion / SCALE * direction; }
function sanitizeDetails(details: Record<string, unknown>) { const out: Record<string, unknown> = {}; for (const [k, v] of Object.entries(details ?? {})) { if (['initiatedBy', 'initiatedByName', 'actorId', 'adminId', 'openedBy', 'closedBy', 'impersonationSessionId', 'impersonatedCustomerId'].includes(k)) continue; out[k] = v; } return out; }
function decimalScaled(value: string): bigint { const negative = value.startsWith('-'); const unsigned = value.replace('-', ''); const [mantissa, exponentText] = unsigned.toLowerCase().split('e'); const exponent = exponentText ? Number(exponentText) : 0; const [wholePart, fractionPart = ''] = mantissa.split('.'); const digits = `${wholePart}${fractionPart}`; const decimalPosition = wholePart.length + exponent; const whole = decimalPosition <= 0 ? '0' : digits.slice(0, decimalPosition) || '0'; const fraction = decimalPosition <= 0 ? `${'0'.repeat(-decimalPosition)}${digits}` : digits.slice(decimalPosition); const scaled = BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, '0').slice(0, 8) || '0'); return negative ? -scaled : scaled; }
function scaledString(value: bigint): string { const negative = value < 0n; const absolute = negative ? -value : value; const whole = absolute / SCALE; const fraction = (absolute % SCALE).toString().padStart(8, '0'); return `${negative ? '-' : ''}${whole}.${fraction}`; }
