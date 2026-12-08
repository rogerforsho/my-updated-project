// Video Call window (ADR 0014): the Rejoin bug and the full-screen window.
// Bug 1: when the other person answered, the caller's panel flipped to "Video call in progress - Rejoin" while they were IN the call.
// Bug 2: the window used position:fixed inside <main class="page-fade-in">, whose transform makes it fixed to <main>, not the screen,
//        so the chat and the panel showed around and behind it. It must render in a portal on document.body.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ui = () => import('../apps/web/src/lib/video-call-ui.ts');
const src = file => fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', file), 'utf8');

test('the panel never offers Rejoin to someone who is in the call', async () => {
  const { videoCallStripMode } = await ui();
  const open = state => ({ state, mine: true });
  assert.equal(videoCallStripMode({ open: open('active'), eligible: true, inThisCall: true }), 'in-call');
  assert.equal(videoCallStripMode({ open: open('active'), eligible: true, inThisCall: false }), 'rejoin');
  assert.equal(videoCallStripMode({ open: open('ringing'), eligible: true, inThisCall: true }), 'calling');
});

test('every state maps to one panel mode', async () => {
  const { videoCallStripMode } = await ui();
  const mode = (state, mine, over = {}) => videoCallStripMode({ open: state ? { state, mine } : null, eligible: true, inThisCall: false, ...over });
  assert.equal(mode(null, false), 'idle');
  assert.equal(mode(null, false, { eligible: false }), 'unavailable');
  assert.equal(mode('ringing', true), 'calling');
  assert.equal(mode('ringing', false), 'incoming');
  assert.equal(mode('requested', true), 'waiting');
  assert.equal(mode('requested', false), 'respond');
  assert.equal(mode('scheduled', true), 'scheduled');
  assert.equal(mode('scheduled', false), 'scheduled');
  assert.equal(mode('active', false), 'rejoin');
  assert.equal(mode('active', false, { inThisCall: true }), 'in-call');
  assert.equal(mode('active', false, { eligible: false }), 'rejoin', 'a call already in progress can be rejoined even after the placement ended');
});

test('the call timer reads mm:ss, then h:mm:ss', async () => {
  const { formatCallTime } = await ui();
  assert.equal(formatCallTime(0), '00:00');
  assert.equal(formatCallTime(65), '01:05');
  assert.equal(formatCallTime(3600 + 62), '1:01:02');
  assert.equal(formatCallTime(-5), '00:00');
});

test('the call window renders on document.body, outside any transformed ancestor', () => {
  const overlay = src('src/components/chat/VideoCallOverlay.tsx');
  assert.match(overlay, /from 'react-dom'/);
  assert.match(overlay, /createPortal\([\s\S]*document\.body,?\s*\)/);
});

test('the call controls are labelled, show their state, and have keyboard shortcuts', () => {
  const overlay = src('src/components/chat/VideoCallOverlay.tsx');
  for (const label of ['Mute microphone', 'Unmute microphone', 'Turn camera off', 'Turn camera on', 'End call']) assert.ok(overlay.includes(label), label);
  assert.match(overlay, /aria-pressed/);
  assert.match(overlay, /key === 'm'/);
  assert.match(overlay, /key === 'v'/);
  assert.match(overlay, /Not recorded/);
});
