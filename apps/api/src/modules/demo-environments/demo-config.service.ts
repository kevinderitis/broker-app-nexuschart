import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseDemoConfig, DemoConfig } from './demo.config';

@Injectable()
export class DemoConfigService {
  constructor(private readonly config: ConfigService) {}

  // Read through ConfigService so startup validation and runtime use the same values.
  get(): DemoConfig {
    const keys = ['DEMO_ENABLED', 'DEMO_DEFAULT_DURATION_MINUTES', 'DEMO_MAX_DURATION_MINUTES', 'DEMO_CLEANUP_INTERVAL_MINUTES', 'DEMO_TOKEN_LENGTH_BYTES', 'CRM_URL', 'PORTAL_URL'];
    const source: Record<string, unknown> = {};
    for (const key of keys) {
      const value = this.config.get<string | number | boolean>(key);
      if (value !== undefined) source[key] = value;
    }
    return parseDemoConfig(source);
  }
}
