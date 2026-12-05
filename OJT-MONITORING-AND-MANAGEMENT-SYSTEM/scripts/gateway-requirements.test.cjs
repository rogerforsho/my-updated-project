const test = require('node:test');
const assert = require('node:assert/strict');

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

test('one combined Pre-deployment Requirements file replaces the four uploads', async () => {
  const { PRE_DEPLOYMENT_BUNDLE_TYPE, getGatewayStatus, STUDENT_REPORT_TYPES, isCoordinatorReviewType, isBundleType, BUNDLE_MAX_BYTES, BUNDLE_EXTENSIONS } = await import('../shared/gateway.ts');
  assert.ok(STUDENT_REPORT_TYPES.includes(PRE_DEPLOYMENT_BUNDLE_TYPE));
  assert.equal(isCoordinatorReviewType(PRE_DEPLOYMENT_BUNDLE_TYPE), true);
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
  assert.deepEqual(STUDENT_REPORT_TYPES, ['Pre-deployment Requirements', 'Weekly Journal', 'Incident Report', 'final_report']);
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
