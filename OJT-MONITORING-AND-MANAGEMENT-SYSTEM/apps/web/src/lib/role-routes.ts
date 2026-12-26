// The one list of portal pages: which role may open each, its Sidebar entry and its top-bar title.
// Read by middleware.ts (edge), Sidebar and Navbar. Keep it free of React and next/* imports.
import type * as IconSet from '@/src/components/ui/Icons';

export type PortalRole = 'Coordinator' | 'Supervisor' | 'Advisor' | 'Admin';
type IconName = Exclude<keyof typeof IconSet, 'IconProps'>;

export interface RoleRoute {
  href: string;
  /** Top-bar title; without one the bar shows the last path segment. */
  title?: string;
  /** Shown in the Sidebar only when set. */
  label?: string;
  section?: string;
  icon?: IconName;
}

/** Everything under these prefixes needs this role, listed below or not. */
const ROLE_PREFIXES: [string, PortalRole | 'Student'][] = [
  ['/admin', 'Admin'],
  ['/advisor', 'Advisor'],
  ['/coordinator', 'Coordinator'],
  ['/program-head', 'Coordinator'],
  ['/supervisor', 'Supervisor'],
  ['/student', 'Student'],
];

const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export function requiredRole(path: string) {
  return ROLE_PREFIXES.find(([prefix]) => under(path, prefix))?.[1] ?? null;
}

const DASHBOARD: RoleRoute = { href: '/dashboard', title: 'Dashboard Overview', label: 'Dashboard', icon: 'LayoutDashboard' };

/** Signed-in pages open to every portal role. */
export const SHARED_ROUTES: RoleRoute[] = [
  { href: '/dashboard', title: 'Dashboard Overview' },
  { href: '/settings', title: 'Account & Security Settings' },
  { href: '/map', title: 'Partner Companies' },
];

export const ROLE_ROUTES: Record<PortalRole, RoleRoute[]> = {
  Coordinator: [
    DASHBOARD,
    { href: '/coordinator/approvals', title: 'Trainee Approvals', label: 'Approvals', icon: 'UserCheck', section: 'Students' },
    { href: '/coordinator/students', title: 'Trainee Roster', label: 'Students', icon: 'Users', section: 'Students' },
    { href: '/coordinator/advisors', title: 'Advisors', label: 'Advisors', icon: 'GraduationCap', section: 'Partners' },
    { href: '/coordinator/companies', title: 'Partner Companies (HTEs)', label: 'Companies', icon: 'Building2', section: 'Partners' },
    { href: '/coordinator/supervisors', title: 'Company Supervisors', label: 'Supervisors', icon: 'User', section: 'Partners' },
    { href: '/coordinator/assignments', title: 'Student Placements', label: 'Placements', icon: 'FileSignature', section: 'Monitoring' },
    { href: '/coordinator/submissions', title: 'Document Review', label: 'Document Review', icon: 'ClipboardCheck', section: 'Monitoring' },
    { href: '/coordinator/attendance', label: 'Attendance', icon: 'Clock', section: 'Monitoring' },
    { href: '/coordinator/progress', title: 'Cohort Monitoring', label: 'Progress & Reports', icon: 'TrendingUp', section: 'Monitoring' },
    { href: '/coordinator/target-hours', label: 'Target Hours', icon: 'Hourglass', section: 'Monitoring' },
    { href: '/coordinator/non-working-days', label: 'Holidays & Days Off', icon: 'CalendarCheck', section: 'Monitoring' },
    { href: '/coordinator/incident-reports', title: 'Incident Reports', label: 'Incident Reports', icon: 'ShieldAlert', section: 'Monitoring' },
    { href: '/coordinator/supervisor-evaluations', title: 'Evaluations', label: 'Evaluations', icon: 'Star', section: 'Evaluation' },
    { href: '/coordinator/chat', title: 'Chat', label: 'Chat', icon: 'MessagesSquare', section: 'Inbox' },
    { href: '/coordinator/documents', title: 'Documents', label: 'Documents', icon: 'FileText', section: 'Inbox' },
    // Reached from tabs and links, not the Sidebar.
    { href: '/coordinator/messages', title: 'Chat' },
    { href: '/coordinator/group-chat', title: 'Group Chat' },
    { href: '/coordinator/notifications', title: 'Notifications' },
    { href: '/coordinator/reports', title: 'Progress & Reports' },
    { href: '/coordinator/what-if', title: 'Cohort Monitoring' },
    { href: '/coordinator/import', title: 'Import Students' },
    { href: '/coordinator/branches', title: 'Partner Companies (HTEs)' },
    { href: '/coordinator/company-requests', title: 'Partner Companies (HTEs)' },
    { href: '/coordinator/map', title: 'Partner Companies (HTEs)' },
    { href: '/coordinator/evaluations', title: 'Evaluations' },
    { href: '/coordinator/hte-evaluations' },
    { href: '/program-head' },
    { href: '/program-head/reports' },
  ],
  Supervisor: [
    DASHBOARD,
    { href: '/supervisor/students', title: 'My Students', label: 'My Students', icon: 'Users', section: 'Monitor' },
    { href: '/supervisor/attendance', title: 'Attendance Verification', label: 'Attendance', icon: 'Clock', section: 'Monitor' },
    { href: '/supervisor/reports', title: 'Weekly Journals', label: 'Weekly Journals', icon: 'FileText', section: 'Monitor' },
    { href: '/supervisor/evaluations', title: 'Performance Evaluations', label: 'Evaluations', icon: 'Star', section: 'Review' },
    { href: '/supervisor/messages', title: 'Messages', label: 'Messages', icon: 'MessagesSquare', section: 'Communicate' },
    { href: '/supervisor/notifications', title: 'Notifications' },
  ],
  Advisor: [
    { href: '/advisor', title: 'My Advisees', label: 'My Advisees', icon: 'Users', section: 'Advisees' },
    { href: '/advisor/messages', title: 'Messages', label: 'Messages', icon: 'MessagesSquare', section: 'Advisees' },
  ],
  Admin: [
    { href: '/admin', title: 'Administrative Console', label: 'Administration', icon: 'ShieldCheck' },
  ],
};

const ALL_ROUTES = [...SHARED_ROUTES, ...Object.values(ROLE_ROUTES).flat()];

/** Every listed portal path, for the middleware's known-path check. */
export const PORTAL_PATHS = new Set(ALL_ROUTES.map((route) => route.href));

/** The most specific listed page containing this path (so /supervisor/students/<id> is My Students). */
export function routeFor(path: string): RoleRoute | undefined {
  return ALL_ROUTES.filter((route) => under(path, route.href))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** The role's Sidebar entries, in order. */
export function sidebarRoutes(role: string): RoleRoute[] {
  return (ROLE_ROUTES[role as PortalRole] ?? []).filter((route) => route.label);
}
