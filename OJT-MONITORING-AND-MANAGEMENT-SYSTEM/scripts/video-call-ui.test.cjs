// Video Call UI wiring (ADR 0014): hidden unless the flag is on, and only Coordinator and Supervisor surfaces carry it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = file => fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', file), 'utf8');

test('the call panel only renders when the server turned video calls on', () => {
  const chat = src('src/components/chat/ChatWorkspace.tsx');
  assert.match(chat, /videoCalls = false/);
  assert.match(chat, /\{videoCalls && <VideoCallPanel/);
  assert.match(src('app/(dashboard)/coordinator/chat/page.tsx'), /videoCalls=\{videoCallsEnabled\(\)\}/);
  assert.match(src('app/(dashboard)/supervisor/messages/page.tsx'), /videoCalls=\{videoCallsEnabled\(\)\}/);
  assert.match(src('app/(dashboard)/layout.tsx'), /videoCalls=\{videoCallsEnabled\(\)\}/);
});

test('the incoming-call banner is mounted only for Coordinators and Supervisors', () => {
  const shell = src('src/components/layout/DashboardShell.tsx');
  assert.match(shell, /videoCalls && \(user\.role === 'Coordinator' \|\| user\.role === 'Supervisor'\) && <IncomingVideoCallBanner/);
  for (const role of ['Student', 'Advisor', 'Admin']) assert.ok(!src('src/components/chat/IncomingVideoCallBanner.tsx').includes(`'${role}'`));
});

test('the call window is private, recorded nowhere, and always releases the camera', () => {
  const hook = src('src/components/chat/useVideoCall.ts');
  assert.match(hook, /private: true/);
  assert.ok(!/MediaRecorder/.test(hook + src('src/components/chat/VideoCallOverlay.tsx')), 'calls are never recorded');
  assert.match(hook, /stream\?\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(src('src/components/chat/VideoCallOverlay.tsx'), /Not recorded/);
});

test('the panel applies the same expiry rules as the database before showing a call', () => {
  const panel = src('src/components/chat/VideoCallPanel.tsx');
  assert.match(panel, /effectiveVideoCallState\(call, now\)/);
  assert.match(panel, /canJoinScheduledVideoCall/);
  assert.match(panel, /timeZone: 'Asia\/Manila'/);
  assert.match(panel, /\+08:00/);
});

test('the site header lets the portal itself use the microphone and camera, and no one else', () => {
  // With microphone=() the browser refuses getUserMedia without ever showing an Allow prompt.
  const header = src('next.config.ts').match(/key: 'Permissions-Policy',\s*value: '([^']*)'/)[1];
  assert.match(header, /microphone=\(self\)/);
  assert.match(header, /camera=\(self\)/);
  assert.doesNotMatch(header, /(camera|microphone)=\*/);
  assert.match(header, /geolocation=\(\)/, 'other powers stay off');
});

test('closing a call that never connected also cancels it, so it does not sit "in progress"', () => {
  const hook = src('src/components/chat/useVideoCall.ts');
  assert.match(hook, /endVideoCall\(callId\)[\s\S]{0,200}cancelVideoCall\(callId\)/);
});
