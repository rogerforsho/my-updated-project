export type UserRole =
  | 'Student'
  | 'Coordinator'
  | 'Supervisor'
  | 'Advisor'
  | 'Admin';

export type AccountCategory = 'OJT Student' | 'OJT Advisor' | 'OJT Coordinator' | 'Supervisor' | 'Super Admin';

export const ACCOUNT_ROLE_LABEL: Record<UserRole, AccountCategory> = {
  Student: 'OJT Student',
  Advisor: 'OJT Advisor',
  Coordinator: 'OJT Coordinator',
  Supervisor: 'Supervisor',
  Admin: 'Super Admin',
};

export function accountRoleLabel(role: UserRole): AccountCategory {
  return ACCOUNT_ROLE_LABEL[role];
}

export type AccountStatus = 'pending' | 'active' | 'rejected' | 'inactive';
