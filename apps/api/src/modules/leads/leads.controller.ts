import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { CreateLeadDto, CreateStaffDto, CreateTeamDto, LeadQueryDto, UpdateLeadDto, UpdateTeamDto } from './leads.dto';
import { LeadsService } from './leads.service';

@Controller()
@UseGuards(SessionAuthGuard, RolesGuard)
export class LeadsController {
  constructor(private readonly service: LeadsService) {}

  @Get('teams/staff') @RequireRoles(Role.MANAGER)
  listStaff(@CurrentUser() actor: TokenClaims) { return this.service.listStaff(actor); }

  @Post('teams/staff') @RequireRoles(Role.MANAGER)
  createStaff(@Body() dto: CreateStaffDto, @CurrentUser() actor: TokenClaims) { return this.service.createStaff(dto, actor); }

  @Get('teams') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  listTeams(@CurrentUser() actor: TokenClaims) { return this.service.listTeams(actor); }

  @Post('teams') @RequireRoles(Role.MANAGER)
  createTeam(@Body() dto: CreateTeamDto, @CurrentUser() actor: TokenClaims) { return this.service.createTeam(dto, actor); }

  @Patch('teams/:id') @RequireRoles(Role.MANAGER)
  updateTeam(@Param('id') id: string, @Body() dto: UpdateTeamDto, @CurrentUser() actor: TokenClaims) { return this.service.updateTeam(id, dto, actor); }

  @Get('leads') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  listLeads(@Query() query: LeadQueryDto, @CurrentUser() actor: TokenClaims) { return this.service.listLeads(query, actor); }

  @Post('leads') @RequireRoles(Role.MANAGER)
  createLead(@Body() dto: CreateLeadDto, @CurrentUser() actor: TokenClaims) { return this.service.createLead(dto, actor); }

  @Patch('leads/:id') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  updateLead(@Param('id') id: string, @Body() dto: UpdateLeadDto, @CurrentUser() actor: TokenClaims) { return this.service.updateLead(id, dto, actor); }
}
