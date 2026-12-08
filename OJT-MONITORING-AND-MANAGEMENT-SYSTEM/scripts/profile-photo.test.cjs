// Profile Photo rules and service gating (ADR 0016).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lib = () => import('../apps/web/src/lib/profile-photo.ts');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

test('only Coordinators, Supervisors and Advisors set a photo on the web', async () => {
  const { canSetProfilePhoto } = await lib();
  for (const role of ['Coordinator', 'Supervisor', 'Advisor']) assert.equal(canSetProfilePhoto(role), true, role);
  for (const role of ['Student', 'Admin', '', null, undefined, 'Staff']) assert.equal(canSetProfilePhoto(role), false, String(role));
});

test('the path is fixed per person and only a real JPEG passes', async () => {
  const { profilePhotoPath, looksLikeJpeg } = await lib();
  assert.equal(profilePhotoPath('u-1'), 'u-1/avatar.jpg');
  assert.equal(looksLikeJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])), true);
  assert.equal(looksLikeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false, 'PNG renamed to jpg');
  assert.equal(looksLikeJpeg(new Uint8Array([])), false);
});

test('a wide or tall picture is cropped to its centred square', async () => {
  const { centredSquare } = await lib();
  assert.deepEqual(centredSquare(1600, 900), { sx: 350, sy: 0, side: 900 });
  assert.deepEqual(centredSquare(600, 1000), { sx: 0, sy: 200, side: 600 });
  assert.deepEqual(centredSquare(512, 512), { sx: 0, sy: 0, side: 512 });
});

test('every photo action is gated, rate limited and audited', () => {
  const service = read('apps', 'web', 'src', 'services', 'profilePhoto.ts');
  assert.ok(service.startsWith("'use server'"));
  assert.equal((service.match(/getTrustedActor\(\)/g) || []).length, 3, 'each action resolves the actor itself');
  assert.ok(service.includes("authActionLimit('avatar_upload'"), 'upload is rate limited');
  assert.ok(service.includes('looksLikeJpeg(bytes)') && service.includes('PROFILE_PHOTO_MAX_BYTES'), 'bytes are checked on the server');
  assert.ok(service.includes("profile?.role !== 'Admin'"), 'moderation removal is Super Admin only');
  assert.ok(service.includes('PROFILE_PHOTO_REMOVED'), 'moderation removal is audited');
});

test('the Settings page shows the card only to roles that can set a photo', () => {
  const settings = read('apps', 'web', 'app', '(dashboard)', 'settings', 'SettingsClient.tsx');
  assert.ok(settings.includes('canSetProfilePhoto(user.role) && <ProfilePhotoCard'));
});
