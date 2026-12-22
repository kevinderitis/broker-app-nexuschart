import { Body, Controller, Get, Headers, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { CreateLedgerMovementDto, CorrectLedgerEntryDto } from './ledger.dto';
import { LedgerService } from './ledger.service';

@Controller()
@UseGuards(SessionAuthGuard, RolesGuard)
export class LedgerController {
  constructor(private readonly ledger: LedgerService) {}

  @Post('accounts/:accountId/deposits') @RequireRoles(Role.MANAGER, Role.OPERATOR)
  deposit(@Param('accountId') id: string, @Body() dto: CreateLedgerMovementDto, @Headers('idempotency-key') key: string, @CurrentUser() actor: TokenClaims) { return this.ledger.createMovement(id, 'DEPOSIT', dto, key, actor); }

  @Post('accounts/:accountId/withdrawals') @RequireRoles(Role.MANAGER, Role.OPERATOR)
  withdraw(@Param('accountId') id: string, @Body() dto: CreateLedgerMovementDto, @Headers('idempotency-key') key: string, @CurrentUser() actor: TokenClaims) { return this.ledger.createMovement(id, 'WITHDRAWAL', dto, key, actor); }

  @Post('accounts/:accountId/transactions/:entryId/correction') @RequireRoles(Role.MANAGER, Role.OPERATOR)
  correct(@Param('accountId') id: string, @Param('entryId') entryId: string, @Body() dto: CorrectLedgerEntryDto, @Headers('idempotency-key') key: string, @CurrentUser() actor: TokenClaims) { return this.ledger.correct(id, entryId, dto, key, actor); }

  @Get('accounts/:accountId/transactions') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  forAccount(@Param('accountId') id: string, @Query('page') page: string | undefined, @Query('pageSize') size: string | undefined, @CurrentUser() actor: TokenClaims) { return this.ledger.listForAccount(id, page, size, actor); }

  @Get('transactions') @RequireRoles(Role.MANAGER)
  all(@Query('page') page: string | undefined, @Query('pageSize') size: string | undefined, @CurrentUser() actor: TokenClaims) { return this.ledger.list({ page, pageSize: size }, actor); }

  @Get('transactions/assigned') @RequireRoles(Role.TEAM_LEADER, Role.OPERATOR)
  assigned(@Query('page') page: string | undefined, @Query('pageSize') size: string | undefined, @CurrentUser() actor: TokenClaims) { return this.ledger.listForAssignedCustomers(page, size, actor); }

  @Get('transactions/me') @RequireRoles(Role.CUSTOMER)
  own(@CurrentUser() user: TokenClaims, @Query('page') page?: string, @Query('pageSize') size?: string) { return this.ledger.listForCustomer(user.sub, page, size, user); }
}
