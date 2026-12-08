// Video Call housekeeping worker (ADR 0014): cron-only, registered, scheduled every 5 minutes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('the route needs the cron secret and calls only the housekeeping function', () => {
  const route = read('apps/web/app/api/internal/video-call-housekeeping/route.ts');
  assert.match(route, /process\.env\.CRON_SECRET/);
  assert.match(route, /timingSafeEqual/);
  assert.match(route, /status: 401/);
  assert.match(route, /rpc\('process_video_call_housekeeping'\)/);
  assert.match(route, /status: 503/);
});

test('the route is an allowed path that skips the session redirect, like the other cron routes', () => {
  const middleware = read('apps/web/middleware.ts');
  assert.equal(middleware.split("'/api/internal/video-call-housekeeping'").length - 1, 2, 'KNOWN_PATHS and the no-session bypass');
});

test('the scheduled workflow calls it every 5 minutes, same as the email queue', () => {
  const workflow = read('../.github/workflows/cron.yml');
  const job = workflow.split('video-call-housekeeping:')[1].split('\n\n')[0];
  assert.match(job, /github\.event\.schedule == '\*\/5 \* \* \* \*'/);
  assert.match(job, /\/api\/internal\/video-call-housekeeping/);
  assert.match(job, /CRON_SECRET/);
});
