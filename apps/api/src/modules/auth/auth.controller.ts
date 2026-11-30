import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { BootstrapDto, InviteUserDto, LoginDto, RegisterCustomerDto } from './dto';
import { CurrentUser, JwtAuthGuard, TokenClaims } from './jwt-auth.guard';
import { RequireRoles, RolesGuard } from './roles.guard';
import { Role } from './roles';

// Cookies separadas por app: CRM y portal viven en `localhost` con puertos distintos, y las cookies no se aíslan por puerto.
// Si comparten nombre, la app de un puerto sobrescribe la sesión de la otra y `/auth/logout` revoca la sesión equivocada.
const CRM_COOKIE = 'nexus_refresh_crm';
const PORTAL_COOKIE = 'nexus_refresh_portal';
const LEGACY_COOKIE = 'nexus_refresh';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly config: ConfigService) {}

  @Post('bootstrap')
  async bootstrap(@Body() dto: BootstrapDto) { return this.auth.bootstrap(dto); }

  @Post('register')
  async register(@Body() dto: RegisterCustomerDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.registerCustomer(dto);
    this.setRefreshCookie(request, response, result.refreshToken);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.login(dto);
    this.setRefreshCookie(request, response, result.refreshToken);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const name = this.cookieName(request);
    const token = request.cookies?.[name];
    const result = await this.auth.refresh(token);
    this.setRefreshCookie(request, response, result.refreshToken, name);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const name = this.cookieName(request);
    const token = request.cookies?.[name];
    await this.auth.logout(token);
    response.clearCookie(name, this.cookieOptions());
    response.clearCookie(LEGACY_COOKIE, this.cookieOptions());
    return { status: 'ok' };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: TokenClaims) { return this.auth.publicProfile(user.sub); }

  @Post('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRoles(Role.MANAGER)
  invite(@Body() dto: InviteUserDto) { return this.auth.invite(dto); }

  private setRefreshCookie(request: Request, response: Response, token: string, name?: string) {
    const days = this.config.get<number>('REFRESH_TOKEN_TTL_DAYS', 14);
    response.cookie(name ?? this.cookieName(request), token, { ...this.cookieOptions(), maxAge: days * 86400000 });
  }

  // Determinar la app por `Origin`. En producción CRM y portal suelen tener dominios distintos; en local comparten `localhost`.
  private cookieName(request: Request): string {
    const origin = (request.headers.origin ?? '').replace(/\/$/, '');
    if (this.isPortalOrigin(origin)) return PORTAL_COOKIE;
    return CRM_COOKIE;
  }

  private isPortalOrigin(origin: string): boolean {
    if (!origin) return false;
    const portal = (this.config.get<string>('PORTAL_URL', 'http://localhost:5174') ?? '').replace(/\/$/, '');
    if (origin === portal) return true;
    // Fallback local: puerto 5174 = portal; 5173 = CRM.
    try {
      const u = new URL(origin);
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return u.port === '5174';
    } catch { /* ignore */ }
    return false;
  }

  private cookieOptions() {
    return { httpOnly: true, secure: this.config.get<string>('COOKIE_SECURE') === 'true' || this.config.get<string>('NODE_ENV') === 'production', sameSite: 'strict' as const, path: '/api/v1/auth', ...(this.config.get<string>('COOKIE_DOMAIN') ? { domain: this.config.get<string>('COOKIE_DOMAIN') } : {}) };
  }
}
