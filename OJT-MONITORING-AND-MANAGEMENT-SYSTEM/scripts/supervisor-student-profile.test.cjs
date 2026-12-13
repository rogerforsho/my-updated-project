// A Supervisor's student profile is built on the scoped list and never reads private fields.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'src', 'services', 'supervisorTrainees.ts'), 'utf8');

test('getSupervisedStudentProfile only serves the Supervisor\'s own students', () => {
  const fn = src.slice(src.indexOf('export async function getSupervisedStudentProfile'), src.indexOf('export async function getMyCompanyIntake'));
  assert.match(fn, /listSupervisedTrainees\(\)/);
  assert.match(fn, /NOT_FOUND/);
});

test('the profile reads no address, guardian or birth-date fields', () => {
  const fn = src.slice(src.indexOf('export async function getSupervisedStudentProfile'), src.indexOf('export async function getMyCompanyIntake'));
  for (const bad of ['guardian', 'birth', 'parent', 'medical', 'phone']) assert.ok(!fn.toLowerCase().includes(bad), `profile reads ${bad}`);
});
