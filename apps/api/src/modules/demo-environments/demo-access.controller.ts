import { Body, Controller, Get, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { DemoAccessService } from './demo-access.service';
import { ExchangeDemoTokenDto } from './demo.dto';

@Controller('demo/access')
export class DemoAccessController {
  constructor(private readonly access: DemoAccessService) {}

  @Post('exchange')
  @HttpCode(200)
  exchange(@Body() dto: ExchangeDemoTokenDto, @Req() request: Request) {
    const forwarded = (request.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim();
    return this.access.exchange(dto, { ip: forwarded || request.ip, userAgent: request.headers['user-agent'] });
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Headers('authorization') authorization?: string) {
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : undefined;
    return this.access.logout(token);
  }

  @Get('status')
  status(@Headers('authorization') authorization?: string) {
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : undefined;
    return this.access.status(token);
  }
}
