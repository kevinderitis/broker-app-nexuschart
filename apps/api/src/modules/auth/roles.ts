export enum Role {
  MANAGER = 'MANAGER',
  TEAM_LEADER = 'TEAM_LEADER',
  OPERATOR = 'OPERATOR',
  CUSTOMER = 'CUSTOMER',
}

export const RolePermissions: Record<Role, string[]> = {
  [Role.MANAGER]: ['*'],
  [Role.TEAM_LEADER]: ['customers:assigned:read', 'leads:assigned:manage', 'operations:assigned:read'],
  [Role.OPERATOR]: ['customers:assigned:read', 'customers:assigned:comment', 'leads:assigned:manage', 'support:assigned:manage'],
  [Role.CUSTOMER]: ['account:self:read', 'positions:self:read', 'support:self:manage'],
};
