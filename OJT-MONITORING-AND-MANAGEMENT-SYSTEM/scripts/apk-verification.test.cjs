const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../apps/web/src/components/landing/MobileAppSection.tsx'), 'utf8');

test('the Android download publishes its file checksum and signing fingerprint', () => {
  for (const name of ['APK_SHA256', 'APK_SIGNING_SHA256']) {
    assert.match(source, new RegExp(`const ${name} = '[0-9a-f]{64}';`), `${name} must be a 64-hex SHA-256`);
    assert.ok(source.includes(`{${name}}`), `${name} must be rendered on the page`);
  }
});

test('install steps tell students to verify the checksum before bypassing warnings', () => {
  assert.match(source, /check the checksum/i);
  assert.match(source, /Only continue if the checksum matched/);
});
