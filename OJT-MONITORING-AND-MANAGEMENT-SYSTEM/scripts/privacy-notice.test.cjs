// Source-level checks: the Privacy Notice, consent enforcement and the purge route stay wired together (ADR 0017).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('notice names the DPO, retention, and who can and cannot see photos', () => {
  const notice = read('apps/web/src/components/layout/PrivacyNoticeContent.tsx');
  for (const text of ['DPO_NAME', 'MEDIA_RETENTION_MONTHS', 'Super Admin:</strong> cannot see', 'OJT Advisor:</strong> can see hours', 'granted']) assert.ok(notice.includes(text), text);
  assert.match(read('shared/privacy.ts'), /MEDIA_RETENTION_MONTHS = 12/);
});

test('registration rejects missing consent and stores it with the notice version', () => {
  const reg = read('apps/web/src/services/auth/registration.ts');
  assert.match(reg, /input\.privacy_consent !== true/);
  assert.match(reg, /privacy_consent_at/);
  assert.match(reg, /privacy_notice_version: PRIVACY_NOTICE_VERSION/);
  assert.match(read('apps/mobile/src/screens/auth/RegisterScreen.tsx'), /privacy_consent: dataPrivacyConsent/);
});

test('/privacy and the purge route are reachable and the purge is scheduled', async () => {
  // Signed out, both are served instead of redirected to sign-in.
  assert.equal((await require('./web-fixture.cjs').webFixture()('http://localhost/privacy')).headers.get('x-middleware-next'), '1');
  assert.equal((await require('./web-fixture.cjs').webFixture()('http://localhost/api/internal/privacy-purge')).headers.get('x-middleware-next'), '1');
  assert.match(read('../.github/workflows/cron.yml'), /api\/internal\/privacy-purge/); // workflow lives at the git root
  assert.match(read('apps/web/app/api/internal/privacy-purge/route.ts'), /storage\.from\('attendance-selfies'\)\.remove[\s\S]*scrub_attendance_media/);
});
