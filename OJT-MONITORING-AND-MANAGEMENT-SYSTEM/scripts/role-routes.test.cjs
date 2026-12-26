// The Role Route table is the one list of portal pages; these tests check it against the page folders,
// the Coordinator section tabs and the real middleware.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loadTs } = require('./ts-load.cjs');
const { webFixture, signedIn } = require('./web-fixture.cjs');

const web = path.join(__dirname, '../apps/web');
const { ROLE_ROUTES, SHARED_ROUTES, PORTAL_PATHS, routeFor, requiredRole, sidebarRoutes } = loadTs('apps/web/src/lib/role-routes.ts');
const ROLES = ['Coordinator', 'Supervisor', 'Advisor', 'Admin'];

function pagePaths(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return pagePaths(path.join(dir, entry.name), `${prefix}/${entry.name}`);
    return entry.name === 'page.tsx' ? [prefix || '/'] : [];
  });
}

test('every portal page folder is in the table, so none can skip its guard or title', () => {
  for (const page of pagePaths(path.join(web, 'app/(dashboard)'))) {
    const concrete = page.replace(/\[[^\]]+\]/g, '00000000-0000-0000-0000-000000000000');
    assert.ok(routeFor(concrete), `${page} has no Role Route entry`);
  }
});

test('every table entry has a page folder', () => {
  const pages = new Set(pagePaths(path.join(web, 'app/(dashboard)')));
  for (const href of PORTAL_PATHS) assert.ok(pages.has(href), `${href} is listed but has no page.tsx`);
});

test('each role lists only pages under its own prefix or shared pages', () => {
  const shared = new Set(SHARED_ROUTES.map((r) => r.href));
  for (const role of ROLES) {
    for (const { href } of ROLE_ROUTES[role]) {
      assert.ok(shared.has(href) || requiredRole(href) === role, `${role} lists ${href}`);
    }
  }
});

test('Coordinator section tabs only link to listed Coordinator pages', () => {
  for (const section of ['partners', 'evaluations', 'progress']) {
    const nav = loadTs('apps/web/src/components/coordinator/CoordinatorSectionNav.tsx', {
      'next/navigation': { usePathname: () => '/' },
      'next/link': ({ children, ...props }) => React.createElement('a', props, children),
    }, { jsx: true });
    const html = renderToStaticMarkup(React.createElement(nav.default, { section }));
    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      assert.ok(ROLE_ROUTES.Coordinator.some((r) => r.href === href), `${section} tab ${href} is not in the table`);
    }
  }
});

test('sidebar entries come in table order and every one has an icon', () => {
  assert.deepEqual(sidebarRoutes('Advisor').map((r) => r.label), ['My Advisees', 'Messages']);
  for (const role of ROLES) for (const r of sidebarRoutes(role)) assert.ok(r.icon, `${r.href} has no icon`);
  assert.deepEqual(sidebarRoutes('Student'), []);
});

test('nested pages take the title and section of their parent', () => {
  assert.equal(routeFor('/supervisor/students/00000000-0000-0000-0000-000000000000').section, 'Monitor');
  assert.equal(routeFor('/advisor/messages').title, 'Messages');
  assert.equal(routeFor('/administrator'), undefined);
  assert.equal(requiredRole('/administrator'), null);
});

const isSignIn = (res) => res.status === 307 && new URL(res.headers.get('location')).pathname === '/auth/sign-in';
const isUnauthorized = (res) => res.status === 307 && res.headers.get('location').endsWith('/dashboard?reason=unauthorized');
const passes = (res) => res.headers.get('x-middleware-next') === '1';

test('middleware: every listed role page needs sign-in and the right role', async () => {
  const signedOut = webFixture();
  const as = Object.fromEntries(ROLES.map((role) => [role, signedIn(role)]));
  for (const role of ROLES) {
    for (const { href } of ROLE_ROUTES[role]) {
      const needed = requiredRole(href);
      if (!needed) continue; // shared page
      assert.ok(isSignIn(await signedOut(`http://localhost${href}`)), `${href} signed out`);
      assert.ok(passes(await as[needed](`http://localhost${href}`)), `${href} as ${needed}`);
      const other = ROLES.find((r) => r !== needed);
      assert.ok(isUnauthorized(await as[other](`http://localhost${href}`)), `${href} as ${other}`);
    }
  }
});

test('middleware: an unlisted page under a role prefix is still guarded; other unknown URLs pass through', async () => {
  assert.ok(isSignIn(await webFixture()('http://localhost/coordinator/not-a-page')));
  assert.ok(isUnauthorized(await signedIn('Supervisor')('http://localhost/coordinator/not-a-page')));
  assert.ok(passes(await webFixture()('http://localhost/not-a-real-page')));
});

test('middleware: a Student is sent to the mobile-only page from any role page', async () => {
  const res = await signedIn('Student')('http://localhost/coordinator/attendance');
  assert.equal(new URL(res.headers.get('location')).pathname, '/auth/mobile-only');
});
