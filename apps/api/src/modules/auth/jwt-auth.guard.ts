import { CanActivate, createParamDecorator, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User } from './user.schema';
import { Role } from './roles';

export interface TokenClaims { sub: string; role: Role; ver: number; }
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): TokenClaims => ctx.switchToHttp().getRequest().user);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, @InjectModel(User.name) private readonly users: Model<User>) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    try {
      const claims = await this.jwt.verifyAsync<TokenClaims>(token);
      const active = await this.users.exists({ _id: claims.sub, status: 'ACTIVE', role: claims.role, tokenVersion: claims.ver });
      if (!active) throw new UnauthorizedException();
      request.user = claims;
      return true;
    } catch { throw new UnauthorizedException(); }
  }
}
