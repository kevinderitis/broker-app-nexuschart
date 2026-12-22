import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { OperationsService } from './operations.service';

@Controller('operations')
@UseGuards(SessionAuthGuard, RolesGuard)
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get('summary')
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  summary(@CurrentUser() actor: TokenClaims) {
    return this.operations.summary(actor);
  }
}
