import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { AuditActor } from '../audit/audit.service';
import { CancelPositionDto, ClosePositionDto, CreatePositionDto, PartialCloseDto, PositionListQueryDto, UpdatePositionDto } from './positions.dto';
import { PositionsService } from './positions.service';

const ALL = [Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER];
const STAFF = [Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR];

@Controller('positions')
@UseGuards(SessionAuthGuard, RolesGuard)
export class PositionsController {
  constructor(private readonly positions: PositionsService) {}

  @Get() @RequireRoles(...STAFF) list(@Query() query: PositionListQueryDto, @CurrentUser() actor: TokenClaims) { return this.positions.list(query, toAudit(actor)); }

  @Get('me') @RequireRoles(Role.CUSTOMER) own(@Query() query: PositionListQueryDto, @CurrentUser() actor: TokenClaims) { return this.positions.listForCustomer(query, actor.sub, actor); }

  @Get('me/history') @RequireRoles(Role.CUSTOMER) ownHistory(@CurrentUser() actor: TokenClaims) { return this.positions.listForCustomer({ page: 1, pageSize: 100, status: 'CLOSED' }, actor.sub, actor); }

  @Get(':id') @RequireRoles(...ALL) get(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.positions.get(id, toAudit(actor)); }

  @Get(':id/history') @RequireRoles(...ALL) history(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.positions.history(id, toAudit(actor)); }

  // Customer + CRM. Same backend logic.
  @Post() @RequireRoles(...ALL) create(@Body() dto: CreatePositionDto, @CurrentUser() actor: TokenClaims) { return this.positions.create(dto, toAudit(actor)); }

  @Patch(':id') @RequireRoles(...ALL) update(@Param('id') id: string, @Body() dto: UpdatePositionDto, @CurrentUser() actor: TokenClaims) { return this.positions.update(id, dto, toAudit(actor)); }

  @Post(':id/close') @RequireRoles(...ALL) close(@Param('id') id: string, @Body() dto: ClosePositionDto, @CurrentUser() actor: TokenClaims) { return this.positions.close(id, dto, toAudit(actor)); }

  @Post(':id/partial-close') @RequireRoles(...ALL) partialClose(@Param('id') id: string, @Body() dto: PartialCloseDto, @CurrentUser() actor: TokenClaims) { return this.positions.partialClose(id, dto, toAudit(actor)); }

  @Post(':id/cancel') @RequireRoles(...ALL) cancel(@Param('id') id: string, @Body() dto: CancelPositionDto, @CurrentUser() actor: TokenClaims) { return this.positions.cancel(id, dto.reason, toAudit(actor)); }
}

function toAudit(actor: TokenClaims): AuditActor { return { sub: actor.sub, role: actor.role, ...(actor.imp ? { imp: actor.imp } : {}), ...(actor.demo ? { demo: actor.demo } : {}) }; }
