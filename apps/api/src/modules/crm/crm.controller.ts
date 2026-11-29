import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, TokenClaims } from '../auth/jwt-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { CreateCustomerNoteDto } from './crm.dto';
import { CrmService } from './crm.service';

@Controller('customers')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireRoles(Role.MANAGER)
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get(':id/notes') listNotes(@Param('id') id: string) { return this.crm.listNotes(id); }
  @Post(':id/notes') createNote(@Param('id') id: string, @Body() dto: CreateCustomerNoteDto, @CurrentUser() actor: TokenClaims) { return this.crm.addNote(id, dto, actor); }
  @Get(':id/activity') activity(@Param('id') id: string) { return this.crm.activity(id); }
}
