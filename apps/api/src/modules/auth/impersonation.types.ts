import { Role } from './roles';

// Additional token claims when an administrator is impersonating a customer.
// `sub`/`role` still identify the impersonated customer so data scoping works;
// `imp` always identifies the administrator who started the session.
export interface ImpersonationClaims {
  sessionId: string;
  adminId: string;
  adminRole: Role;
  adminVer: number;
}
