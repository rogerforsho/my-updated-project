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

const ui = () => import('../apps/web/src/lib/video-call-ui.ts');

test('the picker starts on the next quarter hour in Manila time, rolling the date over midnight', async () => {
  const { nextQuarterHourManila } = await ui();
  // 2026-12-08 02:07 UTC = 10:07 Manila -> 10:15
  assert.deepEqual(nextQuarterHourManila(Date.UTC(2026, 11, 8, 2, 7)), { date: '2026-12-08', time: '10:15' });
  assert.deepEqual(nextQuarterHourManila(Date.UTC(2026, 11, 8, 2, 15)), { date: '2026-12-08', time: '10:15' }, 'exactly on a quarter stays');
  // 2026-12-08 15:50 UTC = 23:50 Manila -> 00:00 the next Manila day
  assert.deepEqual(nextQuarterHourManila(Date.UTC(2026, 11, 8, 15, 50)), { date: '2026-12-09', time: '00:00' });
});

test('a picked time is refused only when empty or already passed; any hour of any day is fine', async () => {
  const { scheduleTimeProblem } = await ui();
  const now = Date.UTC(2026, 11, 8, 2, 0); // 10:00 Manila, a Tuesday
  assert.match(scheduleTimeProblem('', '10:00', now), /Choose a date and a time/);
  assert.match(scheduleTimeProblem('2026-12-08', '', now), /Choose a date and a time/);
  assert.match(scheduleTimeProblem('2026-12-08', '09:00', now), /has not passed yet/);
  assert.equal(scheduleTimeProblem('2026-12-08', '09:59', now), null, 'one minute of grace, like the database');
  assert.equal(scheduleTimeProblem('2026-12-09', '06:10', now), null, 'early morning');
  assert.equal(scheduleTimeProblem('2026-12-13', '19:45', now), null, 'Sunday evening');
  assert.equal(scheduleTimeProblem('2026-12-09', '23:59', now), null, 'late night');
});

test('the picker is a free time field, not a fixed list of office hours', () => {
  const panel = src('src/components/chat/VideoCallPanel.tsx');
  assert.ok(panel.includes('type="time"'));
  assert.ok(!panel.includes('TIMES'), 'no fixed hour list');
  assert.ok(panel.includes('scheduleTimeProblem(date, time, Date.now())'), 'a passed time is refused on the screen');
});
