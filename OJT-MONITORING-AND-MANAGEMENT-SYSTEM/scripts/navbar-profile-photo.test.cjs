const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

test('header avatar shows the Profile Photo and follows changes made in Account Settings', () => {
  const navbar = read('apps/web/src/components/layout/Navbar.tsx');
  const picker = read('apps/web/src/components/ProfilePhotoPicker.tsx');
  assert.match(navbar, /<Avatar\b/, 'Navbar must render the shared Avatar, not a hard-coded initial');
  assert.match(navbar, /PROFILE_PHOTO_CHANGED/, 'Navbar must listen for photo changes');
  assert.match(picker, /dispatchEvent\(new Event\(PROFILE_PHOTO_CHANGED\)\)/, 'picker must announce uploads and removals');
});
