import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { AccountManagementService } from './account-management.service';
import { AccountLimitsDto, AssignLevelDto, ChangeCustomerPasswordDto, ChangeOwnPasswordDto, CreateAccountLevelDto, CreateCustomerAccountDto, CreateCustomerDto, CustomerListQueryDto, UpdateCustomerProfileDto, UpdateCustomerStatusDto, UpdateIndividualLimitsDto, UpdateOwnProfileDto } from './dto';

@Controller()
@UseGuards(SessionAuthGuard, RolesGuard)
export class AccountManagementController {
  constructor(private readonly service: AccountManagementService) {}

  @Get('account-levels')
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER)
  listLevels(@CurrentUser() actor: TokenClaims) { return this.service.listLevels(true, actor); }

  @Post('account-levels')
  @RequireRoles(Role.MANAGER)
  createLevel(@Body() dto: CreateAccountLevelDto, @CurrentUser() actor: TokenClaims) { return this.service.createLevel(dto, actor); }

  @Patch('account-levels/:id')
  @RequireRoles(Role.MANAGER)
  updateLevel(@Param('id') id: string, @Body() dto: CreateAccountLevelDto, @CurrentUser() actor: TokenClaims) { return this.service.updateLevel(id, dto, actor); }

  @Delete('account-levels/:id')
  @RequireRoles(Role.MANAGER)
  deleteLevel(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.service.deleteLevel(id, actor); }

  @Get('customers')
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  listCustomers(@Query() query: CustomerListQueryDto, @CurrentUser() actor: TokenClaims) { return this.service.listCustomers(query, actor); }

  @Post('customers')
  @RequireRoles(Role.MANAGER)
  createCustomer(@Body() dto: CreateCustomerDto, @CurrentUser() actor: TokenClaims) { return this.service.createCustomer(dto, actor); }

  @Post('customers/:id/account')
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER)
  createCustomerAccount(@Param('id') id: string, @Body() dto: CreateCustomerAccountDto, @CurrentUser() actor: TokenClaims) { return this.service.createCustomerAccount(id, dto, actor); }

  @Get('customers/:id')
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  getCustomer(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.service.getCustomer(id, actor); }

  @Patch('customers/:id/profile')
  @RequireRoles(Role.MANAGER)
  updateCustomerProfile(@Param('id') id: string, @Body() dto: UpdateCustomerProfileDto, @CurrentUser() actor: TokenClaims) { return this.service.updateCustomerProfile(id, dto, actor); }

  @Patch('customers/:id/password')
  @RequireRoles(Role.MANAGER)
  changeCustomerPassword(@Param('id') id: string, @Body() dto: ChangeCustomerPasswordDto, @CurrentUser() actor: TokenClaims) { return this.service.changeCustomerPassword(id, dto, actor); }

  @Patch('customers/:id/status')
  @RequireRoles(Role.MANAGER)
  updateCustomerStatus(@Param('id') id: string, @Body() dto: UpdateCustomerStatusDto, @CurrentUser() actor: TokenClaims) { return this.service.updateCustomerStatus(id, dto.status, actor); }

  @Patch('customers/:id/level')
  @RequireRoles(Role.MANAGER)
  assignLevel(@Param('id') id: string, @Body() dto: AssignLevelDto, @CurrentUser() actor: TokenClaims) { return this.service.assignLevel(id, dto.levelId, actor); }

  @Patch('customers/:id/limits')
  @RequireRoles(Role.MANAGER)
  updateLimits(@Param('id') id: string, @Body() dto: UpdateIndividualLimitsDto, @CurrentUser() actor: TokenClaims) { return this.service.updateIndividualLimits(id, dto.limits, actor); }

  @Get('accounts/me')
  @RequireRoles(Role.CUSTOMER)
  ownAccount(@CurrentUser() user: TokenClaims) { return this.service.getOwnAccount(user.sub, user); }

  @Get('accounts/me/profile')
  @RequireRoles(Role.CUSTOMER)
  ownProfile(@CurrentUser() user: TokenClaims) { return this.service.getOwnProfile(user.sub, user); }

  @Patch('accounts/me/profile')
  @RequireRoles(Role.CUSTOMER)
  updateOwnProfile(@Body() dto: UpdateOwnProfileDto, @CurrentUser() actor: TokenClaims) { return this.service.updateOwnProfile(actor.sub, dto, actor); }

  @Patch('accounts/me/password')
  @RequireRoles(Role.CUSTOMER)
  changeOwnPassword(@Body() dto: ChangeOwnPasswordDto, @CurrentUser() actor: TokenClaims) { return this.service.changeOwnPassword(actor.sub, dto, actor); }
}
