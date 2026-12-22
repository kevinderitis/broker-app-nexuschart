import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { DemoAuthService } from '../demo-environments/demo-auth.service';
import { DemoConfigService } from '../demo-environments/demo-config.service';

// Accepts either a real user access token or a demo access token. Real tokens are
// validated exactly as before; demo tokens are validated independently against demo
// state on every request. JwtAuthGuard remains real-user-only.
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly realGuard: JwtAuthGuard,
    private readonly demoAuth: DemoAuthService,
    private readonly demoConfig: DemoConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    // Try the real user guard first. Only fall back to demo authentication when the real
    // guard rejects the token; demo tokens are signed with a different derived key.
    try {
      return await this.realGuard.canActivate(context);
    } catch (realError) {
      delete request.user;
      const config = this.demoConfig.get();
      if (!config.enabled) throw new UnauthorizedException();
      try {
        const authenticated = await this.demoAuth.authenticate(request, token);
        if (authenticated) return true;
        throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });
      } catch (error) {
        if (error instanceof UnauthorizedException || (error as { status?: number })?.status === 401) throw error;
        throw error;
      }
    }
  }
}
