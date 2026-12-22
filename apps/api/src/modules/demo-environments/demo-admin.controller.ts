import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, TokenClaims } from '../auth/jwt-auth.guard';
import { RequireRoles, RolesGuard } from '../auth/roles.guard';
import { Role } from '../auth/roles';
import { DemoAdminService } from './demo-admin.service';
import { CreateDemoSessionDto, ExtendDemoSessionDto } from './demo.dto';

// Real-user-only admin surface. JwtAuthGuard rejects demo tokens, and RequireRoles
// plus the explicit demo check below restrict access to real administrators.
@Controller('demo/admin/sessions')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireRoles(Role.MANAGER)
export class DemoAdminController {
  constructor(private readonly admin: DemoAdminService) {}

  @Get()
  list(@CurrentUser() actor: TokenClaims) {
    this.assertRealManager(actor);
    return this.admin.list(actor);
  }

  @Post()
  create(@Body() dto: CreateDemoSessionDto, @CurrentUser() actor: TokenClaims) { this.assertRealManager(actor); return this.admin.create(dto, actor); }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { this.assertRealManager(actor); return this.admin.get(id, actor); }

  @Patch(':id/extend')
  extend(@Param('id') id: string, @Body() dto: ExtendDemoSessionDto, @CurrentUser() actor: TokenClaims) { this.assertRealManager(actor); return this.admin.extend(id, dto, actor); }

  @Post(':id/revoke')
  @HttpCode(200)
  revoke(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { this.assertRealManager(actor); return this.admin.revokeDemo(id, actor); }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { this.assertRealManager(actor); return this.admin.deleteDemo(id, actor); }

  @Post(':id/links/:linkId/revoke')
  @HttpCode(200)
  revokeLink(@Param('id') id: string, @Param('linkId') linkId: string, @CurrentUser() actor: TokenClaims) { this.assertRealManager(actor); return this.admin.revokeLink(id, linkId, actor); }

  @Post(':id/links/:linkId/rotate')
  @HttpCode(200)
  rotateLink(@Param('id') id: string, @Param('linkId') linkId: string, @CurrentUser() actor: TokenClaims) { this.assertRealManager(actor); return this.admin.rotateLink(id, linkId, actor); }

  private assertRealManager(actor: TokenClaims) {
    if (!actor || actor.demo || actor.role !== Role.MANAGER) throw new ForbiddenException('Only real administrators can manage demo environments');
  }
}
