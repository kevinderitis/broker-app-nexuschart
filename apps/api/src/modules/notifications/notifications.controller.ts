import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, TokenClaims } from '../auth/jwt-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { NotificationsService } from './notifications.service';
import { BroadcastNotificationDto } from './notifications.dto';

@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get() @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  list(@Query('status') status: string | undefined, @CurrentUser() actor: TokenClaims) { return this.notifications.list(actor, status); }

  @Get('unread-count') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  unread(@CurrentUser() actor: TokenClaims) { return this.notifications.unreadCount(actor).then((count) => ({ count })); }

  @Post(':id/read') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  read(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.notifications.markRead(id, actor); }

  @Post(':id/dismiss') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  dismiss(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.notifications.dismiss(id, actor); }

  @Post(':id/claim') @RequireRoles(Role.CUSTOMER)
  claim(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.notifications.claim(id, actor); }

  @Post('broadcast') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  broadcast(@Body() dto: BroadcastNotificationDto, @CurrentUser() actor: TokenClaims) { return this.notifications.broadcast(actor, dto); }

  @Get('campaigns') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  campaigns(@CurrentUser() actor: TokenClaims) { return this.notifications.listCampaigns(actor); }
}
