import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, TokenClaims } from '../auth/jwt-auth.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { CreateCustomerNoteDto, CustomerNoteQueryDto } from './crm.dto';
import { CrmService } from './crm.service';

@Controller('customers')
@UseGuards(SessionAuthGuard, RolesGuard)
@RequireRoles(Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR)
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get(':id/notes') listNotes(@Param('id') id: string, @Query() query: CustomerNoteQueryDto, @CurrentUser() actor: TokenClaims) { return this.crm.listNotes(id, query, actor); }
  @Post(':id/notes') createNote(@Param('id') id: string, @Body() dto: CreateCustomerNoteDto, @CurrentUser() actor: TokenClaims) { return this.crm.addNote(id, dto, actor); }
  @Get(':id/activity') activity(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.crm.activity(id, actor); }
}
