import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, TokenClaims } from '../auth/jwt-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { CommunicationsService } from './communications.service';

@Controller('conversations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CommunicationsController {
  constructor(private readonly comms: CommunicationsService) {}

  @Post() @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  create(@Body() body: { customerId?: string; subject?: string }, @CurrentUser() actor: TokenClaims) {
    const customerId = actor.role === Role.CUSTOMER ? actor.sub : (body.customerId as string);
    if (!customerId) throw new Error('customerId requerido');
    return this.comms.createConversation(customerId, body.subject ?? '', actor);
  }

  @Get() @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  list(@Query('status') status: string | undefined, @Query('assigned') assigned: string | undefined, @CurrentUser() actor: TokenClaims) {
    return this.comms.listConversations(actor, status, assigned);
  }

  @Get(':id') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  get(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.comms.getConversation(id, actor); }

  @Get(':id/messages') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  messages(@Param('id') id: string, @Query('limit') limit: string | undefined, @Query('before') before: string | undefined, @CurrentUser() actor: TokenClaims) { return this.comms.listMessages(id, actor, limit ? Number(limit) : 10, before); }

  @Post(':id/messages') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  send(@Param('id') id: string, @Body() body: { body: string; internal?: boolean }, @CurrentUser() actor: TokenClaims) {
    return this.comms.sendMessage(id, actor, body.body, body.internal ?? false);
  }

  @Patch(':id/assign') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  assign(@Param('id') id: string, @Body() body: { operatorId: string | null }, @CurrentUser() actor: TokenClaims) {
    return this.comms.assign(id, body.operatorId, actor);
  }

  @Patch(':id/status') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  status(@Param('id') id: string, @Body() body: { status: 'OPEN' | 'PENDING' | 'CLOSED' }, @CurrentUser() actor: TokenClaims) {
    return this.comms.updateStatus(id, body.status, actor);
  }
}
