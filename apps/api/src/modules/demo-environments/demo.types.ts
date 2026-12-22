export type DemoLinkKind = 'CRM' | 'PORTAL';

export interface DemoClaims {
  demoSessionId: string;
  sessionId: string;
  kind: DemoLinkKind;
}

export type DemoAccessErrorCode =
  | 'DEMO_DISABLED'
  | 'DEMO_EXPIRED'
  | 'DEMO_REVOKED'
  | 'DEMO_SESSION_INVALID'
  | 'DEMO_RATE_LIMITED'
  | 'DEMO_LINK_REVOKED'
  | 'DEMO_LINK_INVALID';

export type DemoStatus = 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'CLEANING' | 'CLEANED';
export type DemoCleanupStatus = 'IDLE' | 'RUNNING' | 'COMPLETED' | 'FAILED';
