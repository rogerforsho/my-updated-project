const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('public certificate verification is rate limited before it reads with the service role', () => {
  const service = read('apps/web/src/services/certificates.ts');
  const body = service.slice(service.indexOf('export async function verifyCertificatePublic'));
  const limit = body.indexOf("authActionLimit('certificate_verify'");
  assert.ok(limit > 0, 'verifyCertificatePublic calls authActionLimit');
  assert.ok(limit < body.indexOf('serviceClient()'), 'the limit runs before the service-role read');
  assert.match(read('apps/web/src/services/auth/internal.ts'), /certificate_verify: \{ max: \d+, seconds: \d+ \}/);
  assert.match(read('supabase/migrations/20261211000100_certificate_verify_rate_limit.sql'), /'certificate_verify'/);
  assert.match(read('apps/web/app/verify-certificate/[code]/page.tsx'), /RATE_LIMITED/, 'a limited visitor is not told the certificate is missing');
});
