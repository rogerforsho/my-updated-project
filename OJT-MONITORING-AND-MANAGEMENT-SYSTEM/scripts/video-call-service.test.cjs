// Video Call service layer (ADR 0014): feature flag, error wording, TURN credentials, and that every action is gated.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const lib = () => import('../apps/web/src/lib/video-calls.ts');
const service = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'src', 'services', 'videoCalls.ts'), 'utf8');

test('video calls are off unless VIDEO_CALLS_ENABLED is exactly "true"', async () => {
  const { videoCallsEnabled } = await lib();
  assert.equal(videoCallsEnabled({}), false);
  assert.equal(videoCallsEnabled({ VIDEO_CALLS_ENABLED: '1' }), false);
  assert.equal(videoCallsEnabled({ VIDEO_CALLS_ENABLED: 'true' }), true);
});

test('database errors become actionable wording and never leak internals', async () => {
  const { videoCallErrorMessage } = await lib();
  assert.match(videoCallErrorMessage({ code: '55006', message: 'x' }), /already an open video call/);
  assert.match(videoCallErrorMessage({ code: '42501', message: 'permission denied for table users' }), /cannot use video calls/);
  assert.equal(videoCallErrorMessage({ code: '55000', message: 'This video call has not opened yet' }), 'This video call has not opened yet.');
  assert.equal(videoCallErrorMessage({ code: '22023', message: 'Choose a time within the next 60 days' }), 'Choose a time within the next 60 days.');
  assert.match(videoCallErrorMessage({ code: '55000', message: 'relation "x" does not exist' }), /could not be updated/);
  assert.match(videoCallErrorMessage({ code: 'XX000', message: 'boom' }), /could not be updated/);
  assert.match(videoCallErrorMessage(null), /could not be updated/);
});

test('TURN credentials follow coturn REST auth and expire', async () => {
  const { buildIceServers } = await lib();
  const env = { VIDEO_CALL_TURN_URLS: 'turn:relay.example:3478?transport=udp, turns:relay.example:5349', VIDEO_CALL_TURN_SECRET: 's3cret' };
  const now = Date.UTC(2026, 11, 8, 2, 0, 0);
  const [stun, turn] = buildIceServers('user-1', env, now, 600);
  assert.deepEqual(stun.urls, ['stun:stun.l.google.com:19302']);
  assert.equal(stun.credential, undefined);
  assert.equal(turn.username, `${now / 1000 + 600}:user-1`);
  assert.equal(turn.credential, crypto.createHmac('sha1', 's3cret').update(turn.username).digest('base64'));
  assert.deepEqual(turn.urls, ['turn:relay.example:3478?transport=udp', 'turns:relay.example:5349']);
});

test('without a configured relay only STUN is offered, and STUN can be overridden', async () => {
  const { buildIceServers } = await lib();
  assert.equal(buildIceServers('u', {}).length, 1);
  assert.equal(buildIceServers('u', { VIDEO_CALL_TURN_URLS: 'turn:x' }).length, 1, 'a URL without a secret adds nothing');
  assert.deepEqual(buildIceServers('u', { VIDEO_CALL_STUN_URLS: 'stun:a:3478,stun:b:3478' })[0].urls, ['stun:a:3478', 'stun:b:3478']);
});

test('every video call action checks the flag and the role before touching the database', () => {
  assert.match(service, /^'use server';/);
  const actions = [...service.matchAll(/export async function (\w+)/g)].map(m => m[1]);
  assert.deepEqual(actions.sort(), ['cancelVideoCall', 'endVideoCall', 'joinVideoCall', 'requestVideoCall', 'respondVideoCall']);
  for (const name of actions) {
    const body = service.slice(service.indexOf(`export async function ${name}`)).split(/\nexport async function /)[0];
    assert.ok(body.includes('await staffActor()'), `${name} must gate on staffActor`);
  }
  assert.ok(service.includes("profile?.role !== 'Coordinator' && profile?.role !== 'Supervisor'"));
  assert.ok(service.includes('videoCallsEnabled()'));
  assert.ok(!service.includes('getServiceClient'), 'calls run as the signed-in user, never the service role');
});
