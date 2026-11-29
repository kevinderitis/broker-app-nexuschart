import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, TokenClaims } from '../auth/jwt-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { ClosePositionDto, CreatePositionDto, PositionListQueryDto, UpdatePositionDto } from './positions.dto';
import { PositionsService } from './positions.service';

@Controller('positions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PositionsController {
  constructor(private readonly positions: PositionsService) {}

  @Get() @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  list(@Query() query: PositionListQueryDto, @CurrentUser() actor: TokenClaims) { return this.positions.list(query, actor); }

  @Get('me') @RequireRoles(Role.CUSTOMER)
  own(@Query() query: PositionListQueryDto, @CurrentUser() actor: TokenClaims) { return this.positions.listForCustomer(query, actor.sub); }

  @Get(':id/history') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  history(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.positions.history(id, actor); }

  @Post() @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  create(@Body() dto: CreatePositionDto, @CurrentUser() actor: TokenClaims) { return this.positions.create(dto, actor); }

  @Patch(':id') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  update(@Param('id') id: string, @Body() dto: UpdatePositionDto, @CurrentUser() actor: TokenClaims) { return this.positions.update(id, dto, actor); }

  @Post(':id/close') @RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
  close(@Param('id') id: string, @Body() dto: ClosePositionDto, @CurrentUser() actor: TokenClaims) { return this.positions.close(id, dto, actor); }
}
