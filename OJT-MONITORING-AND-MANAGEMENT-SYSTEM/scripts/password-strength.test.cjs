const test = require('node:test');
const assert = require('node:assert/strict');

const load = async () => ({ validatePassword: (await import('../shared/password-policy.ts')).checkPasswordStrength });

test('rejects the guessable patterns that were shared in the manual', async () => {
  const { validatePassword } = await load();
  for (const weak of ['Coordinator4', 'Coordinator5!', 'Supervisor2026', 'Password123!', 'staff123!staff', 'student123!!!', 'Qwerty123456!', 'short1A!']) {
    assert.equal(validatePassword(weak).valid, false, weak);
  }
});

test('rejects a password built from the account email', async () => {
  const { validatePassword } = await load();
  assert.equal(validatePassword('Maria.Santos#2026x', 'maria.santos@cdm.edu.ph').valid, false);
});

test('rejects fewer than three character classes and over 128 characters', async () => {
  const { validatePassword } = await load();
  assert.equal(validatePassword('lowercaseonlyletters').valid, false);
  assert.equal(validatePassword('aB1!'.repeat(33)).valid, false);
});

test('accepts a strong password', async () => {
  const { validatePassword } = await load();
  assert.equal(validatePassword('tulip-Lantern-82-river', 'maria.santos@cdm.edu.ph').valid, true);
});

test('seeders and the web gate never fall back to a known password', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  for (const f of fs.readdirSync(__dirname).filter(n => /^seed-staging-demo-.*\.mjs$/.test(n))) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
    assert.doesNotMatch(src, /(staff123|student123|Password123)/, `${f} has a hard-coded password`);
    assert.doesNotMatch(src, /(?:PASSWORD|password)\s*=\s*'[^']+'/, `${f} assigns a literal password`);
  }
  assert.match(fs.readFileSync(path.join(root, 'apps/web/app/(dashboard)/layout.tsx'), 'utf8'), /must_change_password\) redirect\('\/auth\/set-password'\)/);
  const review = fs.readFileSync(path.join(root, 'apps/web/src/services/auth/account-review.ts'), 'utf8');
  assert.ok(review.indexOf('must_change_password: true') < review.indexOf('defaultStudentPassword(student.student_number)'), 'flag must be set before the default password is issued');
});

test('every place that sets a password uses the shared rule, not an inline length check', () => {
  const fs = require('node:fs');
  const read = p => fs.readFileSync(require('node:path').join(__dirname, '..', p), 'utf8');
  for (const p of [
    'apps/web/src/services/auth/session.ts',
    'apps/web/src/services/auth/registration.ts',
    'apps/web/app/(invitation)/auth/set-password/page.tsx',
    'apps/web/app/(dashboard)/settings/SettingsClient.tsx',
    'apps/mobile/src/services/auth.ts',
    'apps/mobile/src/screens/auth/ForcePasswordChangeScreen.tsx',
    'apps/mobile/src/screens/auth/RegisterScreen.tsx',
    'apps/mobile/src/screens/profile/ProfileScreen.tsx',
  ]) {
    const src = read(p);
    assert.match(src, /checkPasswordStrength\(/, p);
    assert.doesNotMatch(src, /[pP]assword\.length < (8|12)/, `${p} still has an inline length check`);
  }
});
