const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./ts-load.cjs');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function renderNavigation(section, pathname) {
  const nav = loadTs('apps/web/src/components/coordinator/CoordinatorSectionNav.tsx', {
    'next/navigation': { usePathname: () => pathname },
    'next/link': ({ children, ...props }) => React.createElement('a', props, children),
  }, { jsx: true });
  return renderToStaticMarkup(React.createElement(nav.default, { section }));
}

test('Partners tabs reach company, branch, request and map workflows and identify the current page', () => {
  const html = renderNavigation('partners', '/coordinator/branches');
  for (const href of ['companies', 'branches', 'company-requests', 'map']) {
    assert.ok(html.includes(`href="/coordinator/${href}"`));
  }
  assert.match(html, /href="\/coordinator\/branches" aria-current="page"/);
  // The old standalone /map sidebar page stays removed; the map is a Partners tab only.
  assert.ok(!html.includes('href="/map"'));
});

test('Evaluations tabs preserve both results and the appeal workflow', () => {
  const html = renderNavigation('evaluations', '/coordinator/evaluations');
  assert.match(html, /href="\/coordinator\/supervisor-evaluations"/);
  assert.match(html, /href="\/coordinator\/evaluations" aria-current="page"/);
});
