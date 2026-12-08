// Profile Photo rules and service gating (ADR 0016).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lib = () => import('../apps/web/src/lib/profile-photo.ts');
const shared = () => import('../shared/profilePhoto.ts');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

test('only Coordinators, Supervisors and Advisors set a photo on the web', async () => {
  const { canSetProfilePhoto } = await lib();
  for (const role of ['Coordinator', 'Supervisor', 'Advisor']) assert.equal(canSetProfilePhoto(role), true, role);
  for (const role of ['Student', 'Admin', '', null, undefined, 'Staff']) assert.equal(canSetProfilePhoto(role), false, String(role));
});

test('the path is fixed per person and only a real JPEG passes', async () => {
  const { looksLikeJpeg } = await lib();
  const { profilePhotoPath } = await shared();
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
  assert.ok(settings.includes('canSetProfilePhoto(user.role)') && settings.includes('<ProfilePhotoPicker userId={user.user_id}'));
  const picker = read('apps', 'web', 'src', 'components', 'ProfilePhotoPicker.tsx');
  assert.ok(picker.includes('URL.createObjectURL(blob)'), 'the chosen picture shows at once, before the upload finishes');
  assert.ok(picker.includes('onDrop='), 'a picture can be dropped on the avatar');
});

const U1 = '00000000-0000-4000-8000-000000000001', U2 = '00000000-0000-4000-8000-000000000002', U3 = '00000000-0000-4000-8000-000000000003';

test('only people not cached, or expired, are looked up; duplicates and bad ids are dropped', async () => {
  const { idsToFetch } = await shared();
  const cache = new Map([[U1, { url: 'a', expiresAt: 2000 }], [U2, { url: null, expiresAt: 500 }]]);
  assert.deepEqual(idsToFetch([U1, U2, U3, U3, 'nope', null, undefined], cache, 1000), [U2, U3]);
  assert.deepEqual(idsToFetch([], cache, 1000), []);
});

test('a lookup answer becomes cache entries; a missing or hidden photo is cached shortly as no photo', async () => {
  const { cacheEntriesFromSigned, profilePhotoPath, PHOTO_URL_TTL_MS, PHOTO_MISSING_TTL_MS } = await shared();
  const entries = cacheEntriesFromSigned([U1, U2], [
    { path: profilePhotoPath(U1), signedUrl: 'https://x/u1' }, { path: profilePhotoPath(U2), signedUrl: null },
  ], 1000);
  assert.deepEqual(entries.get(U1), { url: 'https://x/u1', expiresAt: 1000 + PHOTO_URL_TTL_MS });
  assert.deepEqual(entries.get(U2), { url: null, expiresAt: 1000 + PHOTO_MISSING_TTL_MS });
  assert.equal(cacheEntriesFromSigned([U3], null, 1000).get(U3).url, null, 'a failed lookup shows initials');
});

test('every chat and call screen asks for photos in one batch and falls back to the initial', () => {
  const comp = (...p) => read('apps', 'web', 'src', 'components', ...p);
  for (const file of [['chat', 'ChatWorkspace.tsx'], ['chat', 'GroupChatWorkspace.tsx'], ['chat', 'IncomingVideoCallBanner.tsx']]) {
    const text = comp(...file);
    assert.ok(text.includes('useProfilePhotos(supabase') && text.includes('<Avatar'), file.join('/'));
  }
  assert.ok(comp('chat', 'VideoCallOverlay.tsx').includes('peerPhotoUrl') && comp('chat', 'VideoCallPanel.tsx').includes('peerPhotoUrl={counterpartPhotoUrl}'));
  const advisorPage = read('apps', 'web', 'app', '(dashboard)', 'advisor', 'messages', 'page.tsx');
  assert.ok(advisorPage.includes('useProfilePhotos(supabase, items.map((item) => item.user_id))'));
  assert.ok(read('apps', 'web', 'src', 'services', 'advisorChat.ts').includes("select('student_id, user_id, student_number"));
  const avatar = comp('Avatar.tsx');
  assert.ok(avatar.includes('onError={() => setBroken(true)}'), 'a failed image falls back to the initial');
});

test('the phone shows linked people\'s photos in group chat and advisor chat through one cached lookup', () => {
  const m = (...p) => read('apps', 'mobile', 'src', ...p);
  const hook = m('lib', 'personPhotos.ts');
  assert.ok(hook.includes('createSignedUrls') && hook.includes('idsToFetch') && hook.includes('cacheEntriesFromSigned'));
  assert.ok(m('screens', 'group', 'GroupScreen.tsx').includes('usePersonPhotos(messages.map') && m('screens', 'group', 'GroupScreen.tsx').includes('<PersonAvatar'));
  assert.ok(m('screens', 'advisor', 'AdvisorChatScreen.tsx').includes('usePersonPhotos(messages.map') && m('screens', 'advisor', 'AdvisorChatScreen.tsx').includes('<PersonAvatar'));
  assert.ok(m('components', 'PersonAvatar.tsx').includes('onError={() => setFailed(true)}'), 'a failed image falls back to the initial');
});
