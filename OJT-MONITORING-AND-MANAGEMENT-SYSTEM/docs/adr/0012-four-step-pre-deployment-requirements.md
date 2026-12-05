# ADR 0012: Four-Step Pre-deployment Requirements

**Status:** Accepted, 2026-12-05. Supersedes ADR 0010 (one combined file) and replaces ADR 0009 decision 2 (the four document types). ADR 0006's sentence naming the gateway documents is amended to match.

## Context

ADR 0010 asked students for one combined PDF, which the Coordinator approved or rejected as a whole. In practice the Coordinator cannot tell which document is wrong, students do not know what to prepare, and the college has four official forms that each need their own review: the Personal Data / resume, the OJT Placement Form, the Endorsement Letter and the Consent and Waiver of Liability Form. Medical and Orientation certificates are no longer part of the workflow.

## Decision

1. **Four documents, strictly in this order.** The stored `reports.report_type` values are department-neutral:

   | Step | Document | `report_type` | How the student produces it |
   |---|---|---|---|
   | 1 | Resume | `OJT Resume` | The app builds a one-page A4 PDF from registration data plus the resume details the student fills in. |
   | 2 | Placement Form | `OJT Placement Form` | The student enters company details (company name, address, supervisor name and position) and uploads the signed PDF. |
   | 3 | Endorsement Letter | `Endorsement Letter` | The app builds a pre-filled unsigned draft. The student has it signed and uploads the signed PDF. |
   | 4 | Consent and Waiver | `Parent/Guardian Consent Waiver` | The app builds a pre-filled unsigned draft. The student has it signed and uploads the signed PDF. |

   Steps 3 and 4 keep the existing stored type names so rows approved earlier still count.
2. **Unlock rules** (one shared function, `getRequirementSteps`, used by mobile, the mobile API and the Coordinator view):
   - Step 2 unlocks when Step 1 has been submitted.
   - Step 3 unlocks when Steps 1 and 2 are approved.
   - Step 4 unlocks when Step 3 is approved.
   - The latest row per type decides the state, but an approved row is never replaced by a newer one.
3. **Status mapping, no new status values.** Pending is no row, For Review is `submitted`, Approved is `approved`, Rejected is `rejected` with the Coordinator's remarks in `reports.remarks`. A rejected step is resubmitted as a new row.
4. **Clearance is computed, never stored.** `getGatewayStatus` clears a student when all four documents are approved, or when an approved combined file exists (ADR 0010 history), or when the four legacy documents (consent, medical, orientation, endorsement) are all approved. No existing student becomes uncleared and no backfill is needed. Legacy types stay reviewable but can no longer be submitted. Students already placed with an active assignment stay exempt.
5. **Unsigned drafts, no signatory.** The Endorsement Letter and the Consent and Waiver drafts are filled from the student's registration data, the Step 2 company details and the program. They carry a blank signature line with the caption "Signature over printed name" and never a hardcoded person. Required hours come from the student's program (ADR 0009 decision 1), not a fixed 486.
6. **Both institutes, no BSIT hardcoding.** The same flow applies to ICS and IBE students. The institute name and the file-name prefix (`ICS` or `IBE`) come from the student's course department (`course_department`), and the program name and hours come from the course.
7. **Resume fields.** Contact information (mobile number, email), address, education, skills and certifications. The system does not collect religion, civil status, birth date or place, citizenship or gender.
8. **Download names.** Stored files keep UUID paths, because the upload route validates that pattern. The friendly name `LastName_<ICS|IBE>-OJT-<Document>.pdf` is applied when the file is downloaded.
9. **Data additions.** One table `student_resume_details` (the fields registration does not hold) and a nullable `reports.details jsonb` for the Step 2 company details. The company details (company, address, supervisor name, position, and from 2026-12-05 the supervisor's email and number, required on new forms) are the review basis for the placement, not just advice. The Coordinator still verifies and assigns the placement (ADR 0006) and cannot edit the form: they approve or reject it. When the company or Supervisor they place a student with differs from the latest approved form, the placement (schedule approval, Direct Assignment or Reassign) needs a written reason of at least 10 characters, stored in the audit event. A student with no usable form (placed before this rule, or cleared earlier) is not checked. Matching is exact after normalizing names, and a supervisor without an account must be invited first.
10. **Attendance lock unchanged.** Attendance already needs an active assignment and an assignment needs a cleared gateway. No second lock is added.
11. **Coordinator review is per student.** One card per student with four status pills, filtered by Needs Review, Incomplete, Cleared or All, and by program. A drawer lists that student's four documents with Approve and Reject (remarks required). Coordinator scope by department and program grant (ADR 0006) is unchanged. Section was not a field when this ADR was accepted, so there was no section filter; ADR 0013 (2026-12-05) adds an optional `students.section`, used for advisor assignment and advisor filters only. The Coordinator review filter is unchanged.

## Alternatives considered

- **A new `student_requirements` table.** Rejected: `reports` already has RLS, review, remarks, notifications, audit and storage checks, and a second table would duplicate all of it.
- **A stored `is_cleared_for_ojt` flag.** Rejected: it can drift from the documents. The computed rule is one function.
- **Keeping the combined file as an alternative path for new students.** Rejected by the decision to use the four documents strictly. Old combined files still count for clearance.
- **Hardcoding the Program Chair as signatory.** Rejected: the person changes, and the signature belongs to the signer.

## Consequences

- ADR 0010 is superseded. The `Pre-deployment Requirements` combined type is no longer submittable (removed from `STUDENT_REPORT_TYPES`) but remains reviewable and still clears a student.
- Medical and Orientation certificates are no longer required. Their legacy types stay reviewable.
- Every place that lists the gateway documents changes together: `shared/gateway.ts`, mobile Reports and Attendance screens, the Coordinator submissions and assignments pages, the account-status email, the staging seed scripts and the tests that read those files.
- The Coordinator now makes up to four decisions per student instead of one, which the per-student card and drawer are meant to keep manageable.
- A new mobile build or update is needed before students see the stepper.
