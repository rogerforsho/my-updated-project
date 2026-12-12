const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Direct Assignment must check the requirements and the practicum window before it writes, and must log the write.
test('createAssignment checks clearance and the window before the insert, then audits STUDENT_ASSIGNED', () => {
  const source = fs.readFileSync(path.join(__dirname, '../apps/web/src/services/assignments.ts'), 'utf8').replace(/\r\n/g, '\n');
  const start = source.indexOf('export async function createAssignment');
  const body = source.slice(start, source.indexOf('\nexport async function', start + 1));
  const at = needle => { const i = body.indexOf(needle); assert.ok(i >= 0, `createAssignment must contain ${needle}`); return i; };
  const insert = at(".from('student_assignments')\n    .insert(");
  assert.ok(at('practicumWindowError(') < insert, 'the 5-month window is checked before the insert');
  assert.ok(at('checkStudentGatewayStatus(') < insert, 'the 4/4 requirements are checked before the insert');
  assert.ok(at('!gateway.isCleared') < insert, 'an uncleared student returns before the insert');
  assert.ok(at("action: 'STUDENT_ASSIGNED'") > insert, 'the assignment is audited after it is written');
});
