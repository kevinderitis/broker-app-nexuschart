import { Role } from './roles';

// Claims adicionales del token cuando un administrador está impersonando a un cliente.
// `sub`/`role` siguen identificando al cliente impersonado para que el ámbito de datos funcione;
// `imp` siempre identifica al administrador que originó la sesión.
export interface ImpersonationClaims {
  sessionId: string;
  adminId: string;
  adminRole: Role;
  adminVer: number;
}

export const IMPERSONATION_READ_ONLY_MESSAGE = 'Sesión de impersonación de solo lectura: no se permiten operaciones sensibles.';
