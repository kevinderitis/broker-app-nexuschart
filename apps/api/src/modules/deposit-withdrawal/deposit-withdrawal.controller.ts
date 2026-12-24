import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { DepositWithdrawalService } from './deposit-withdrawal.service';
import { CreateDepositWithdrawalRequestDto, ApproveDepositWithdrawalRequestDto, RejectDepositWithdrawalRequestDto, DepositWithdrawalQueryDto } from './deposit-withdrawal.dto';

@Controller('deposit-withdrawal')
@UseGuards(SessionAuthGuard, RolesGuard)
export class DepositWithdrawalController {
  constructor(private readonly service: DepositWithdrawalService) {}

  @Post('requests') @RequireRoles(Role.CUSTOMER)
  create(@Body() dto: CreateDepositWithdrawalRequestDto, @CurrentUser() actor: TokenClaims) {
    return this.service.createRequest(actor.sub, dto, actor);
  }

  @Get('requests') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  list(@Query() query: DepositWithdrawalQueryDto, @CurrentUser() actor: TokenClaims) {
    return this.service.listRequests(query, actor);
  }

  @Patch('requests/:id/approve') @RequireRoles(Role.MANAGER, Role.OPERATOR)
  approve(@Param('id') id: string, @Body() dto: ApproveDepositWithdrawalRequestDto, @CurrentUser() actor: TokenClaims) {
    return this.service.approveRequest(id, dto, actor);
  }

  @Patch('requests/:id/reject') @RequireRoles(Role.MANAGER, Role.OPERATOR)
  reject(@Param('id') id: string, @Body() dto: RejectDepositWithdrawalRequestDto, @CurrentUser() actor: TokenClaims) {
    return this.service.rejectRequest(id, dto, actor);
  }
}
