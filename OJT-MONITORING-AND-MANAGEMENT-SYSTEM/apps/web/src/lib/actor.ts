import 'server-only';
import { getTrustedActor } from '@/src/lib/trusted-actor';
import { departmentScope } from '@/src/lib/department-scope';
import { resolveAdvisor, resolveCoordinator, resolveSuperAdmin } from '@/src/lib/actor-access';

/** Active OJT Advisor (ADR 0013). */
export async function getAdvisor() {
  return resolveAdvisor(await getTrustedActor());
}

/** Active OJT Coordinator with department scope attached. */
export async function getCoordinator(opts: { scoped?: boolean } = {}) {
  return resolveCoordinator(await getTrustedActor(), departmentScope, opts);
}

/** Active Super Admin; getTrustedActor already requires aal2 for Admins. */
export async function getSuperAdmin() {
  return resolveSuperAdmin(await getTrustedActor());
}
