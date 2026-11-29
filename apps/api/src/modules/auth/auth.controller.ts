import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { BootstrapDto, InviteUserDto, LoginDto, RegisterCustomerDto } from './dto';
import { CurrentUser, JwtAuthGuard, TokenClaims } from './jwt-auth.guard';
import { RequireRoles, RolesGuard } from './roles.guard';
import { Role } from './roles';

const COOKIE = 'nexus_refresh';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly config: ConfigService) {}

  @Post('bootstrap')
  async bootstrap(@Body() dto: BootstrapDto) { return this.auth.bootstrap(dto); }

  @Post('register')
  async register(@Body() dto: RegisterCustomerDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.registerCustomer(dto);
    this.setRefreshCookie(response, result.refreshToken);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.login(dto);
    this.setRefreshCookie(response, result.refreshToken);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.refresh(request.cookies?.[COOKIE]);
    this.setRefreshCookie(response, result.refreshToken);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(request.cookies?.[COOKIE]);
    response.clearCookie(COOKIE, this.cookieOptions());
    return { status: 'ok' };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: TokenClaims) { return this.auth.publicProfile(user.sub); }

  @Post('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRoles(Role.MANAGER)
  invite(@Body() dto: InviteUserDto) { return this.auth.invite(dto); }

  private setRefreshCookie(response: Response, token: string) {
    const days = this.config.get<number>('REFRESH_TOKEN_TTL_DAYS', 14);
    response.cookie(COOKIE, token, { ...this.cookieOptions(), maxAge: days * 86400000 });
  }

  private cookieOptions() {
    return { httpOnly: true, secure: this.config.get<string>('COOKIE_SECURE') === 'true' || this.config.get<string>('NODE_ENV') === 'production', sameSite: 'strict' as const, path: '/api/v1/auth', ...(this.config.get<string>('COOKIE_DOMAIN') ? { domain: this.config.get<string>('COOKIE_DOMAIN') } : {}) };
  }
}
