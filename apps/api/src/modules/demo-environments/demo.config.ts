export interface DemoConfig {
  enabled: boolean;
  defaultDurationMinutes: number;
  maxDurationMinutes: number;
  cleanupIntervalMinutes: number;
  tokenLengthBytes: number;
  crmUrl: string;
  portalUrl: string;
}

type EnvSource = Record<string, unknown>;

function text(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed === '' ? undefined : trimmed;
}

function booleanValue(source: EnvSource, key: string, fallback: boolean): boolean {
  const raw = text(source[key]);
  if (raw === undefined) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${key} must be either "true" or "false"`);
}

function integerValue(source: EnvSource, key: string, fallback: number, min: number, max: number): number {
  const raw = text(source[key]);
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${key} must be an integer`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${key} must be an integer between ${min} and ${max}`);
  return value;
}

function urlValue(source: EnvSource, keys: string | string[], fallback: string): string {
  const list = Array.isArray(keys) ? keys : [keys];
  let raw: string | undefined;
  for (const key of list) {
    raw = text(source[key]);
    if (raw !== undefined) break;
  }
  const value = raw ?? fallback;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
    return value.replace(/\/+$/, '');
  } catch {
    throw new Error(`${list[0]} must be a valid http(s) URL`);
  }
}

// Single source of truth for parsing + startup validation of all demo environment variables.
export function parseDemoConfig(source: EnvSource): DemoConfig {
  const enabled = booleanValue(source, 'DEMO_ENABLED', true);
  const maxDurationMinutes = integerValue(source, 'DEMO_MAX_DURATION_MINUTES', 1440, 1, 10080);
  const defaultDurationMinutes = integerValue(source, 'DEMO_DEFAULT_DURATION_MINUTES', 120, 1, maxDurationMinutes);
  if (defaultDurationMinutes > maxDurationMinutes) throw new Error('DEMO_DEFAULT_DURATION_MINUTES must be less than or equal to DEMO_MAX_DURATION_MINUTES');
  const cleanupIntervalMinutes = integerValue(source, 'DEMO_CLEANUP_INTERVAL_MINUTES', 5, 1, 1440);
  const tokenLengthBytes = integerValue(source, 'DEMO_TOKEN_LENGTH_BYTES', 32, 32, 128);
  return {
    enabled,
    defaultDurationMinutes,
    maxDurationMinutes,
    cleanupIntervalMinutes,
    tokenLengthBytes,
    crmUrl: urlValue(source, ['DEMO_CRM_URL', 'CRM_URL', 'CRM_BASE_URL', 'CRM_APP_URL'], 'http://localhost:5173'),
    portalUrl: urlValue(source, ['DEMO_PORTAL_URL', 'PORTAL_URL', 'PORTAL_BASE_URL', 'PORTAL_APP_URL'], 'http://localhost:5174'),
  };
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  parseDemoConfig(config);
  return config;
}
