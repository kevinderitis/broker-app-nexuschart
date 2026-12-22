import { Types } from 'mongoose';
import type { DemoClaims } from './demo.types';

export interface DemoScopedActor {
  demo?: DemoClaims;
}

export function demoSessionIdOf(actor?: DemoScopedActor | null): Types.ObjectId | null {
  const raw = actor?.demo?.demoSessionId;
  if (!raw || !Types.ObjectId.isValid(raw)) return null;
  return new Types.ObjectId(raw);
}

// Real records have no demoSessionId (or an explicit null). Matching null in MongoDB matches both.
export function demoScope(actor?: DemoScopedActor | null): { demoSessionId: Types.ObjectId | null } {
  return { demoSessionId: demoSessionIdOf(actor) };
}

// Scope for internal/background helpers that already know the owning demo session id.
export function demoIdScope(demoSessionId?: Types.ObjectId | null): { demoSessionId: Types.ObjectId | null } {
  return { demoSessionId: demoSessionId ?? null };
}

export function scopedFilter<T extends Record<string, unknown>>(filter: T, actor?: DemoScopedActor | null): T & { demoSessionId: Types.ObjectId | null } {
  return { ...filter, ...demoScope(actor) };
}
