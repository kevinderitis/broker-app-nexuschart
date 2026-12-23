import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { CommunicationsService } from './communications.service';
import { CommunicationsGateway } from './communications.gateway';

@Controller('conversations')
@UseGuards(SessionAuthGuard, RolesGuard)
export class CommunicationsController {
  constructor(private readonly comms: CommunicationsService, private readonly gateway: CommunicationsGateway) {}

  @Post() @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  create(@Body() body: { customerId?: string; subject?: string }, @CurrentUser() actor: TokenClaims) {
    const customerId = actor.role === Role.CUSTOMER ? actor.sub : (body.customerId as string);
    if (!customerId) throw new Error('customerId is required');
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
  async send(@Param('id') id: string, @Body() body: { body: string; internal?: boolean }, @CurrentUser() actor: TokenClaims) {
    const message = await this.comms.sendMessage(id, actor, body.body, body.internal ?? false);
    this.gateway.broadcastMessage(id, message);
    const conv = await this.comms.getConversation(id, actor);
    this.gateway.notifyConversationStatus(id, conv.status, conv.customer?.id ?? null, conv.assignedTo?.id ?? null);
    return message;
  }

  @Patch(':id/assign') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  assign(@Param('id') id: string, @Body() body: { operatorId: string | null }, @CurrentUser() actor: TokenClaims) {
    return this.comms.assign(id, body.operatorId, actor);
  }

  @Patch(':id/status') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  async status(@Param('id') id: string, @Body() body: { status: 'OPEN' | 'PENDING' | 'CLOSED' }, @CurrentUser() actor: TokenClaims) {
    const conversation = await this.comms.updateStatus(id, body.status, actor);
    this.gateway.notifyConversationStatus(id, body.status, conversation.customer?.id ?? null, conversation.assignedTo?.id ?? null);
    return conversation;
  }
}
