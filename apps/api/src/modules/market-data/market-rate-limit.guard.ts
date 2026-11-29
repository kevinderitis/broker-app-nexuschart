import { CanActivate, ExecutionContext, Injectable, HttpException, HttpStatus } from '@nestjs/common';

interface Bucket { timestamps: number[]; }

@Injectable()
export class MarketRateLimitGuard implements CanActivate {
  private static readonly buckets = new Map<string, Bucket>();
  private static readonly WINDOW_MS = 60_000;
  private static readonly MAX = 60;

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ ip?: string; headers?: Record<string, string | string[] | undefined> }>();
    const ip = request.ip ?? (Array.isArray(request.headers?.['x-forwarded-for']) ? request.headers?.['x-forwarded-for']?.[0] : request.headers?.['x-forwarded-for']) ?? 'unknown';
    const now = Date.now();
    let bucket = MarketRateLimitGuard.buckets.get(ip);
    if (!bucket) {
      bucket = { timestamps: [] };
      MarketRateLimitGuard.buckets.set(ip, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < MarketRateLimitGuard.WINDOW_MS);
    if (bucket.timestamps.length >= MarketRateLimitGuard.MAX) {
      throw new HttpException('Demasiadas solicitudes. Intenta más tarde.', HttpStatus.TOO_MANY_REQUESTS);
    }
    bucket.timestamps.push(now);
    return true;
  }
}
