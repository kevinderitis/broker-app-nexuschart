import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { MarketingService } from './marketing.service';
import { UpsertPromoBannerDto } from './marketing.dto';

@Controller('marketing/promos')
@UseGuards(SessionAuthGuard, RolesGuard)
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Get()
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  list(@CurrentUser() actor: TokenClaims) { return this.marketing.list(actor); }

  @Get('active')
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  active(@CurrentUser() actor: TokenClaims) { return this.marketing.active(actor); }

  @Post()
  @RequireRoles(Role.MANAGER)
  create(@Body() dto: UpsertPromoBannerDto, @CurrentUser() actor: TokenClaims) { return this.marketing.create(dto, actor); }

  @Patch(':id')
  @RequireRoles(Role.MANAGER)
  update(@Param('id') id: string, @Body() dto: UpsertPromoBannerDto, @CurrentUser() actor: TokenClaims) { return this.marketing.update(id, dto, actor); }

  @Delete(':id')
  @RequireRoles(Role.MANAGER)
  remove(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.marketing.remove(id, actor); }
}
