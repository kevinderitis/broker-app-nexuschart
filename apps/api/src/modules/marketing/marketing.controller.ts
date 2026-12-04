import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { MarketingService } from './marketing.service';
import { UpsertPromoBannerDto } from './marketing.dto';

@Controller('marketing/promos')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Get()
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  list() { return this.marketing.list(); }

  @Get('active')
  @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR, Role.CUSTOMER)
  active() { return this.marketing.active(); }

  @Post()
  @RequireRoles(Role.MANAGER)
  create(@Body() dto: UpsertPromoBannerDto) { return this.marketing.create(dto); }

  @Patch(':id')
  @RequireRoles(Role.MANAGER)
  update(@Param('id') id: string, @Body() dto: UpsertPromoBannerDto) { return this.marketing.update(id, dto); }

  @Delete(':id')
  @RequireRoles(Role.MANAGER)
  remove(@Param('id') id: string) { return this.marketing.remove(id); }
}
