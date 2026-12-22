import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DemoClaims, DemoLinkKind } from './demo.types';

export interface DemoTokenPayload {
  sub: string;
  role: string;
  ver: number;
  demo: DemoClaims;
  iat: number;
  exp: number;
}

const b64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

export function hashDemoToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateDemoToken(bytes = 32): string {
  return randomBytes(Math.max(32, bytes)).toString('base64url');
}

// Demo access tokens are signed with a key derived from JWT_ACCESS_SECRET using a
// domain-separated HMAC. Real JWT endpoints verify with the raw secret, so a demo
// token can never authenticate as a real user (and vice versa).
export function deriveDemoSecret(jwtSecret: string): Buffer {
  if (!jwtSecret || jwtSecret.length < 16) throw new Error('JWT_ACCESS_SECRET is required to derive demo token keys');
  return createHmac('sha256', jwtSecret).update('nexuschart:demo-access:v1').digest();
}

function sign(input: string, secret: Buffer): string {
  return createHmac('sha256', secret).update(input).digest('base64url');
}

export function signDemoToken(payload: DemoTokenPayload, jwtSecret: string): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', xdemo: 1 }));
  const body = b64url(JSON.stringify(payload));
  const input = `${header}.${body}`;
  return `${input}.${sign(input, deriveDemoSecret(jwtSecret))}`;
}

export interface VerifyDemoResult { payload?: DemoTokenPayload; error?: 'INVALID' }

export function verifyDemoToken(token: string, jwtSecret: string, options: { ignoreExpiration?: boolean } = {}): VerifyDemoResult {
  if (!token || typeof token !== 'string' || token.length > 4096) return { error: 'INVALID' };
  const parts = token.split('.');
  if (parts.length !== 3) return { error: 'INVALID' };
  let header: { alg?: string; xdemo?: number };
  let payload: DemoTokenPayload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { return { error: 'INVALID' }; }
  if (header.alg !== 'HS256' || header.xdemo !== 1) return { error: 'INVALID' };
  const expected = Buffer.from(sign(`${parts[0]}.${parts[1]}`, deriveDemoSecret(jwtSecret)));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { error: 'INVALID' };
  if (!options.ignoreExpiration && typeof payload.exp !== 'number') return { error: 'INVALID' };
  const demo = payload.demo;
  if (!demo || !demo.demoSessionId || !demo.sessionId || (demo.kind !== 'CRM' && demo.kind !== 'PORTAL') || !payload.sub || !payload.role) return { error: 'INVALID' };
  return { payload };
}

export function isDemoKind(value: unknown): value is DemoLinkKind { return value === 'CRM' || value === 'PORTAL'; }
