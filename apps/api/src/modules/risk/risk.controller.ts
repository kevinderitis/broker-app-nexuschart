import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { RiskQueryDto } from './risk.dto';
import { RiskService } from './risk.service';

@Controller('risk')
@UseGuards(SessionAuthGuard, RolesGuard)
export class RiskController {
  constructor(private readonly risk: RiskService) {}

  @Get('accounts') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  accounts(@Query() query: RiskQueryDto, @CurrentUser() actor: TokenClaims) { return this.risk.listAccounts(query, actor); }

  @Get('alerts') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  alerts(@Query() query: RiskQueryDto, @CurrentUser() actor: TokenClaims) { return this.risk.listAlerts(query, actor); }

  @Get('me') @RequireRoles(Role.CUSTOMER)
  own(@CurrentUser() actor: TokenClaims) { return this.risk.getOwn(actor.sub, actor); }

  @Get('alerts/me') @RequireRoles(Role.CUSTOMER)
  ownAlerts(@Query() query: RiskQueryDto, @CurrentUser() actor: TokenClaims) { return this.risk.listOwnAlerts(query, actor.sub, actor); }
}
