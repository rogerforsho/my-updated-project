const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..', 'apps', 'web');
const read = (file) => fs.readFileSync(path.join(web, file), 'utf8');

// Each hard-to-undo action must ask through the shared dialog before it calls the service.
const guarded = [
  ['app/(dashboard)/coordinator/assignments/page.tsx', ['updateAssignmentStatus(assignment_id, status)', 'reopenAssignment(assignment_id', 'updateStudentStatus(student_id','createAssignment({', 'reviewPracticumSchedule(selectedProposal']],
  ['src/components/coordinator/ClearanceActionModal.tsx', ['recordFinalOjtGrade(']],
  ['app/(dashboard)/coordinator/approvals/page.tsx', ['updateStudentAccountStatus(user_id, status', 'updateStudentAccountStatus(id,']],
  ['app/(dashboard)/coordinator/submissions/page.tsx', ['reviewReport(']],
  ['app/(dashboard)/coordinator/companies/page.tsx', ['setCompanyStatus(']],
  ['app/(dashboard)/admin/AdminClient.tsx', ['updateUserAccountStatus(']],
  ['src/components/NonWorkingDaysPanel.tsx', ['deleteNonWorkingDay(']],
  ['src/components/coordinator/TargetHoursPanel.tsx', ['setProgramTargetHours(']],
];

for (const [file, calls] of guarded) {
  test(`${file} asks before acting`, () => {
    const source = read(file);
    assert.match(source, /useConfirm\(\)/, 'uses the shared dialog hook');
    assert.match(source, /\{confirmDialog\}/, 'renders the dialog');
    assert.doesNotMatch(source, /window\.confirm|[^.\w]confirm\(`|[^.\w]confirm\('/, 'no browser confirm');
    for (const call of calls) {
      const at = source.indexOf(call);
      assert.ok(at > 0, `${call} exists`);
      assert.ok(source.lastIndexOf('await confirm(', at) !== -1, `${call} is preceded by a confirmation`);
    }
  });
}
