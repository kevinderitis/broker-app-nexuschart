import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards, ForbiddenException } from '@nestjs/common';
import { Request } from 'express';
import { CurrentUser, JwtAuthGuard, TokenClaims } from './jwt-auth.guard';
import { RequireRoles, RolesGuard } from './roles.guard';
import { Role } from './roles';
import { ExchangeImpersonationDto, StartImpersonationSessionDto } from './impersonation.dto';
import { ImpersonationService } from './impersonation.service';

@Controller('impersonation')
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireRoles(Role.MANAGER)
export class ImpersonationController {
  constructor(private readonly impersonation: ImpersonationService) {}

  // Crear sesión de impersonación auditada. Solo MANAGER. No requiere la contraseña del cliente.
  @Post('sessions')
  async start(@Body() body: StartImpersonationSessionDto, @CurrentUser() actor: TokenClaims, @Req() req: Request) {
    const { customerId, ...dto } = body;
    return this.impersonation.startForCustomer(actor, customerId, dto, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }

  @Get('sessions')
  list(@Query('status') status: 'active' | 'ended' | 'all' | undefined, @CurrentUser() actor: TokenClaims) {
    return this.impersonation.list(actor, status === 'active' ? 'active' : status === 'ended' ? 'ended' : 'all');
  }

  @Get('sessions/:id')
  get(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.impersonation.get(id, actor); }

  @Post('sessions/:id/end')
  @HttpCode(200)
  end(@Param('id') id: string, @CurrentUser() actor: TokenClaims) { return this.impersonation.end(id, actor); }
}

@Controller('auth/impersonation')
export class ImpersonationAuthController {
  constructor(private readonly impersonation: ImpersonationService) {}

  // Intercambio público de código de un solo uso por token de impersonación. No expone credenciales del cliente.
  @Post('exchange')
  @HttpCode(200)
  exchange(@Body() dto: ExchangeImpersonationDto) { return this.impersonation.exchange(dto); }

  @Get('context')
  @UseGuards(JwtAuthGuard)
  context(@CurrentUser() user: TokenClaims) { return this.impersonation.context(user); }

  @Post('end')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  end(@CurrentUser() user: TokenClaims) {
    const sessionId = user.imp?.sessionId;
    if (!sessionId) throw new ForbiddenException('No hay sesión de impersonación');
    return this.impersonation.end(sessionId, user);
  }
}
