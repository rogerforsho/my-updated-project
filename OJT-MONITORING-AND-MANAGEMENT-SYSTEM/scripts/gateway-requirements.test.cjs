const test = require('node:test');
const assert = require('node:assert/strict');
const { loadShared } = require('./ts-load.cjs');

test('four documents gate scheduling and placement (ADR 0012)', async () => {
  const { GATEWAY_DOCUMENT_SPECS, getGatewayStatus, normalizeDocType, STUDENT_REPORT_TYPES, isCoordinatorReviewType } = await import('../shared/gateway.ts');
  assert.deepEqual(GATEWAY_DOCUMENT_SPECS.map(s => s.name), [
    'OJT Resume', 'OJT Placement Form', 'Endorsement Letter', 'Parent/Guardian Consent Waiver',
  ]);

  const two = getGatewayStatus([{ report_type: 'OJT Resume' }, { report_type: 'OJT Placement Form' }]);
  assert.equal(two.isCleared, false);
  assert.deepEqual(two.missing, ['Endorsement Letter', 'Parent/Guardian Consent Waiver']);
  assert.equal(two.approvedCount, 2);

  const all = getGatewayStatus([
    { report_type: 'OJT Resume' }, { report_type: 'OJT Placement Form' },
    { report_type: 'Endorsement Letter' }, { report_type: 'Parent/Guardian Consent Waiver' },
  ]);
  assert.equal(all.isCleared, true);

  // Loose spellings count; an MOA is not an endorsement letter.
  assert.equal(normalizeDocType('My Resume'), 'OJT Resume');
  assert.equal(normalizeDocType('placement form'), 'OJT Placement Form');
  assert.equal(normalizeDocType('Medical Clearance'), 'Medical Certificate');
  assert.equal(normalizeDocType('parental consent'), 'Parent/Guardian Consent Waiver');
  assert.equal(getGatewayStatus([{ report_type: 'MOA' }]).missing.includes('Endorsement Letter'), true);

  // The four legacy documents still clear a student and stay reviewable, but cannot be submitted on their own.
  const legacy = getGatewayStatus([
    { report_type: 'Parent/Guardian Consent Waiver' }, { report_type: 'Medical Certificate' },
    { report_type: 'Pre-OJT Orientation Certificate' }, { report_type: 'Endorsement Letter' },
  ]);
  assert.equal(legacy.isCleared, true, 'legacy-cleared students stay cleared');
  assert.equal(getGatewayStatus([
    { report_type: 'Parent/Guardian Consent Waiver' }, { report_type: 'Medical Certificate' }, { report_type: 'Endorsement Letter' },
  ]).isCleared, false, 'three legacy documents are not enough');
  for (const name of ['Medical Certificate', 'Pre-OJT Orientation Certificate', 'OJT Resume', 'OJT Placement Form']) {
    assert.equal(isCoordinatorReviewType(name), true, `${name} is reviewed by the Coordinator`);
  }
  assert.equal(STUDENT_REPORT_TYPES.includes('Medical Certificate'), false);
});

test('requirement steps unlock in order and the latest row decides', async () => {
  const { getRequirementSteps, canSubmitRequirement } = await import('../shared/gateway.ts');
  const row = (report_type, status, submission_date = '2026-12-01T00:00:00Z', extra = {}) => ({ report_type, status, submission_date, ...extra });
  const states = rows => getRequirementSteps(rows).map(s => s.state);

  assert.deepEqual(states([]), ['pending', 'locked', 'locked', 'locked']);
  assert.deepEqual(states([row('OJT Resume', 'submitted')]), ['for_review', 'pending', 'locked', 'locked']);
  // Step 3 needs steps 1 AND 2 approved, not just sent.
  assert.deepEqual(states([row('OJT Resume', 'approved'), row('OJT Placement Form', 'submitted')]), ['approved', 'for_review', 'locked', 'locked']);
  assert.deepEqual(states([row('OJT Resume', 'approved'), row('OJT Placement Form', 'approved')]), ['approved', 'approved', 'pending', 'locked']);
  assert.deepEqual(states([row('OJT Resume', 'approved'), row('OJT Placement Form', 'approved'), row('Endorsement Letter', 'approved')]),
    ['approved', 'approved', 'approved', 'pending']);

  // Rejected: remarks come through and the student may resubmit; a newer row beats an older rejected one.
  const rejected = getRequirementSteps([row('OJT Resume', 'rejected', '2026-12-01T00:00:00Z', { remarks: 'Add your address' })]);
  assert.equal(rejected[0].state, 'rejected');
  assert.equal(rejected[0].remarks, 'Add your address');
  assert.equal(canSubmitRequirement(rejected, 'resume'), true);
  assert.deepEqual(states([row('OJT Resume', 'rejected', '2026-12-01T00:00:00Z'), row('OJT Resume', 'submitted', '2026-12-02T00:00:00Z')]).slice(0, 1), ['for_review']);
  // An approved row is never replaced by a newer one.
  assert.equal(states([row('OJT Resume', 'approved', '2026-12-01T00:00:00Z'), row('OJT Resume', 'submitted', '2026-12-05T00:00:00Z')])[0], 'approved');

  // Submission is accepted only for an open step that is empty or rejected.
  const fresh = getRequirementSteps([]);
  assert.equal(canSubmitRequirement(fresh, 'resume'), true);
  assert.equal(canSubmitRequirement(fresh, 'placement'), false, 'locked');
  assert.equal(canSubmitRequirement(getRequirementSteps([row('OJT Resume', 'submitted')]), 'resume'), false, 'already for review');
  assert.equal(canSubmitRequirement(getRequirementSteps([row('OJT Resume', 'approved')]), 'resume'), false, 'already approved');
  assert.equal(canSubmitRequirement(fresh, 'nope'), false);
});

test('an approved combined Pre-deployment Requirements file still clears a student', async () => {
  const { PRE_DEPLOYMENT_BUNDLE_TYPE, getGatewayStatus, STUDENT_REPORT_TYPES, isCoordinatorReviewType, isBundleType, BUNDLE_MAX_BYTES, BUNDLE_EXTENSIONS } = await import('../shared/gateway.ts');
  assert.equal(STUDENT_REPORT_TYPES.includes(PRE_DEPLOYMENT_BUNDLE_TYPE), false, 'ADR 0012: the combined file is no longer submitted');
  assert.equal(isCoordinatorReviewType(PRE_DEPLOYMENT_BUNDLE_TYPE), true, 'but an old one is still reviewed');
  assert.equal(isBundleType(PRE_DEPLOYMENT_BUNDLE_TYPE), true);
  assert.equal(isBundleType('Medical Certificate'), false);
  assert.equal(BUNDLE_MAX_BYTES, 25 * 1024 * 1024);
  assert.deepEqual(BUNDLE_EXTENSIONS, ['.pdf']);

  // Callers pass approved reports only, so one approved bundle clears the student.
  const cleared = getGatewayStatus([{ report_type: PRE_DEPLOYMENT_BUNDLE_TYPE }]);
  assert.equal(cleared.isCleared, true);
  assert.equal(cleared.approvedCount, 4);
  assert.deepEqual(cleared.missing, []);

  // No approved reports (a rejected or pending bundle is filtered out by the caller) means not cleared.
  assert.equal(getGatewayStatus([]).isCleared, false);
  // Three legacy documents are still not enough.
  assert.equal(getGatewayStatus([
    { report_type: 'Parent/Guardian Consent Waiver' }, { report_type: 'Medical Certificate' }, { report_type: 'Endorsement Letter' },
  ]).isCleared, false);
});

test('students submit Weekly Journal, not Daily Journal; every type says who reviews it', async () => {
  const { STUDENT_REPORT_TYPES, SUPERVISOR_REVIEW_REPORT_TYPES, COMPILED_JOURNALS_TYPE, describeReportType, isCoordinatorReviewType } = await import('../shared/gateway.ts');
  assert.deepEqual(STUDENT_REPORT_TYPES, ['Weekly Journal', 'Incident Report', 'final_report']);
  // Retired types stay reviewable so pending old rows are not stranded.
  for (const legacy of ['Daily Journal', 'Accomplishment Report']) {
    assert.ok(SUPERVISOR_REVIEW_REPORT_TYPES.includes(legacy));
    assert.equal(describeReportType(legacy).legacy, true);
  }
  assert.equal(describeReportType('Weekly Journal').reviewer, 'Supervisor');
  assert.equal(describeReportType('weekly progress').label, 'Weekly Journal');
  assert.equal(describeReportType('final_report').label, 'Final Report');
  assert.equal(describeReportType(COMPILED_JOURNALS_TYPE).reviewer, 'Coordinator');
  assert.equal(isCoordinatorReviewType(COMPILED_JOURNALS_TYPE), true);
  assert.equal(isCoordinatorReviewType('Weekly Journal'), false);
  for (const type of STUDENT_REPORT_TYPES) assert.ok(describeReportType(type).label && !describeReportType(type).label.includes('_'));
});

test('requirement wording follows the program, not BSIT; file names and inputs are checked', async () => {
  const r = loadShared('requirements');
  const it = r.programWording('BSIT');
  assert.deepEqual([it.department, it.hours, it.institute], ['ICS', 486, 'Institute of Computing Studies']);
  const biz = r.programWording('BSBA-HRM');
  assert.deepEqual([biz.department, biz.hours, biz.institute], ['IBE', 300, 'Institute of Business and Entrepreneurship']);
  assert.match(biz.programName, /Human Resource/);
  assert.equal(r.programWording('BSIT', 500).hours, 500, 'the student\'s own hours win');

  assert.equal(r.lastNameOf('Dela Cruz, Juan'), 'DelaCruz');
  assert.equal(r.lastNameOf('Juan Santos'), 'Santos');
  assert.equal(r.lastNameOf('Niño Peña'), 'Pena');
  assert.equal(r.requirementFileName('Juan Santos', 'BSIT', 'resume'), 'Santos_ICS-OJT-Resume.pdf');
  assert.equal(r.requirementFileName('Ana Reyes', 'BSENTREP', 'placement'), 'Reyes_IBE-OJT-Placement-Form.pdf');

  const ok = { mobile_number: '+63 917 123 4567', address: '12 Rizal St', skills: 'SQL', certifications: '',
    education: [{ level: 'Senior High School', school: 'Montalban NHS', address: '', year_graduated: '2022' }] };
  assert.equal(r.checkResumeInput(ok).error, null);
  assert.ok(r.checkResumeInput({ ...ok, mobile_number: 'call me' }).error);
  assert.ok(r.checkResumeInput({ ...ok, education: [] }).error);
  assert.ok(r.checkResumeInput({ ...ok, education: [{ ...ok.education[0], year_graduated: '22' }] }).error);
  assert.ok(r.checkResumeInput({ ...ok, education: [{ ...ok.education[0], level: 'College' }] }).error);
  assert.ok(r.checkResumeInput({ ...ok, skills: 'x'.repeat(601) }).error);
  const form = { company_name: 'Acme', address: 'Manila', supervisor_name: 'J. Doe', position: 'Manager', supervisor_email: 'JDoe@Acme.com', supervisor_number: '0917 123 4567' };
  assert.equal(r.checkPlacementDetails(form).error, null);
  assert.equal(r.checkPlacementDetails(form).value.supervisor_email, 'jdoe@acme.com');
  assert.ok(r.checkPlacementDetails({ ...form, supervisor_email: undefined }).error, 'email is required');
  assert.ok(r.checkPlacementDetails({ ...form, supervisor_email: 'not-an-email' }).error);
  assert.ok(r.checkPlacementDetails({ ...form, supervisor_number: '' }).error, 'number is required');
  assert.ok(r.checkPlacementDetails({ company_name: 'Acme' }).error);
});

test('placement form matches companies and supervisors exactly, and reports differences', () => {
  const r = loadShared('requirements');
  const form = { company_name: 'ABC Corporation', address: 'x', supervisor_name: 'Juan Dela Cruz', position: 'Mgr', supervisor_email: 'juan@abc.com', supervisor_number: '09171234567' };
  const sup = (id, full_name, email) => ({ supervisor_id: id, full_name, email });
  assert.deepEqual(r.matchCompanies(form, [{ company_id: 'a', company_name: 'ABC Corp.' }, { company_id: 'b', company_name: 'ABD Corp' }]), ['a']);
  assert.deepEqual(r.matchCompanies(form, []), []);
  // email wins over a different name; same name twice stays ambiguous so the Coordinator chooses
  assert.deepEqual(r.matchSupervisors(form, [sup('1', 'Someone Else', 'JUAN@abc.com'), sup('2', 'Juan Dela Cruz', 'other@abc.com')]).map(s => s.supervisor_id), ['1']);
  const old = { ...form, supervisor_email: undefined };
  assert.deepEqual(r.matchSupervisors(old, [sup('1', 'juan  dela cruz', null), sup('2', 'Juan Dela Cruz', null)]).map(s => s.supervisor_id), ['1', '2']);
  assert.deepEqual(r.placementDifferences(form, { company_name: 'ABC Corp', supervisor: sup('1', 'Juan Dela Cruz', 'juan@abc.com') }), []);
  assert.equal(r.placementDifferences(form, { company_name: 'XYZ Inc', supervisor: sup('9', 'Pedro', 'p@x.com') }).length, 2);
});
