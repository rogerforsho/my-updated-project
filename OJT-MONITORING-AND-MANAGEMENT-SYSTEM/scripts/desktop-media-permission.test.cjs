// Desktop shell (ADR 0014): camera and microphone only for the portal origin; all other permissions unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDesktopSecurity } = require('../apps/desktop/src/security.js');

const security = createDesktopSecurity(() => null, 'https://portal.example.edu', path.join(__dirname, 'loader.html'));

test('camera and microphone are allowed for the portal origin only', () => {
  const url = 'https://portal.example.edu/coordinator/chat';
  assert.equal(security.allowPermission('media', url, { mediaTypes: ['video', 'audio'] }), true);
  assert.equal(security.allowPermission('media', url, { mediaType: 'audio' }), true);
  assert.equal(security.allowPermission('media', 'https://evil.example/', { mediaTypes: ['video'] }), false);
  assert.equal(security.allowPermission('media', 'http://portal.example.edu/', { mediaTypes: ['video'] }), false, 'a different scheme is a different origin');
  assert.equal(security.allowPermission('media', 'not a url', { mediaTypes: ['video'] }), false);
  assert.equal(security.allowPermission('media', url, {}), false, 'no declared media type');
  assert.equal(security.allowPermission('media', url, { mediaTypes: ['unknown'] }), false);
});

test('other permissions keep their existing behaviour', () => {
  assert.equal(security.allowPermission('geolocation', 'https://evil.example/', {}), true);
  assert.equal(security.allowPermission('notifications', 'https://portal.example.edu/', {}), true);
});

test('the main process installs both handlers and the macOS build explains camera use', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'apps', 'desktop', 'src', 'main.js'), 'utf8');
  assert.match(main, /setPermissionRequestHandler/);
  assert.match(main, /setPermissionCheckHandler/);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'desktop', 'package.json'), 'utf8'));
  assert.ok(pkg.build.mac.extendInfo.NSCameraUsageDescription);
  assert.ok(pkg.build.mac.extendInfo.NSMicrophoneUsageDescription);
});
