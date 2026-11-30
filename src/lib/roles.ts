/** Roles that can speak for a team when arranging a friendly. */
export const MANAGEMENT_ROLES = ['tm', 'coach', 'captain', 'admin', 'superadmin'] as const

export const isManagementRole = (role?: string | null) =>
  MANAGEMENT_ROLES.includes((role ?? '').trim().toLowerCase() as (typeof MANAGEMENT_ROLES)[number])
