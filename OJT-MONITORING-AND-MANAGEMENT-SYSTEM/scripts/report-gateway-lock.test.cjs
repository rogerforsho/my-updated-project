const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// Weekly Journal, Incident Report and Final Report stay locked until the four requirements are approved.
test('reports route refuses non-requirement types until the gateway is cleared', () => {
  const src = read('apps/web/app/api/mobile/reports/route.ts');
  assert.match(src, /getGatewayStatus\(/);
  assert.match(src, /eq\('status', 'approved'\)/, 'approved-only, same as the mobile app');
  assert.match(src, /assignment_status', 'active'/, 'placed students are exempt, same as the schedule route');
  assert.match(src, /Finish your pre-deployment requirements/);
  // The gate sits before the report row is written.
  assert.ok(src.indexOf('getGatewayStatus(') < src.indexOf(".from('reports').insert"));
});

test('Submit screen locks the form and Attendance no longer links to it', () => {
  const submit = read('apps/mobile/src/screens/submit/SubmitScreen.tsx');
  assert.match(submit, /getGatewayStatus\(/);
  assert.match(submit, /Finish your pre-deployment requirements/);
  assert.doesNotMatch(read('apps/mobile/src/screens/attendance/AttendanceScreen.tsx'), /Go to Document Submissions/);
});
