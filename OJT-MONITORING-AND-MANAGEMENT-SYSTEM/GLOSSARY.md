# Colegio de Montalban OJT Monitoring

This system coordinates the practicum activities of eligible fourth-year ICS and IBE students and the staff who support their placements.

## Language

**Practicum Schedule**:
A planned work arrangement for a student's OJT placement, including work days, shift times, lunch interval, work modality, and date range.
_Avoid_: Shift plan, work schedule (when referring specifically to the student proposal)

**Attendance Record**:
A student's daily record of time in, time out, and the evidence used to review attendance.
_Avoid_: Timesheet (unless referring to an external document)

**Attendance Exception**:
An attendance record that needs human review to resolve a flagged issue or correction. The Supervisor reviews assigned students' records; an OJT Coordinator may adjudicate an exception when the Supervisor cannot.
_Avoid_: Pending attendance (a pending record may not need staff intervention)

**Overdue Attendance Review**:
A pending attendance record with a Time Out that the server received 3 or more days ago and that no Supervisor has decided. It earns no Credited Hours until decided, so an OJT Coordinator may adjudicate it as an Attendance Exception, with a recorded reason.
_Avoid_: Stale attendance, unverified attendance

**Credited Hours**:
Verified attendance time counted toward a student's required practicum hours, excluding only the portion that overlaps the approved schedule's lunch interval.
_Avoid_: Raw hours, elapsed hours (when referring to the amount counted toward completion)

**Active Account**:
A system account enabled to use the workflows allowed by its assigned role.
_Avoid_: Approved user (approval may refer to an individual request or record)

**OJT Coordinator**:
A school account responsible for academic OJT workflows within its granted department scope.
_Avoid_: OJT Staff, Program Head

**OJT Advisor**:
A faculty account in charge of assigned students (advisees). It monitors their pre-deployment documents, Credited Hours and attendance, leaves document feedback, and messages them; it cannot approve documents or attendance (ADR 0013). A student has one active advisor, assigned by an OJT Coordinator.
_Avoid_: Adviser, Program Head, Supervisor (the Supervisor is the company-side mentor)

**Program Access**:
What the Super Admin grants an OJT Coordinator inside a department: the whole department (ICS or IBE), or only some of its programs (e.g. BSIT). A program-only Coordinator sees, notifies and sends to those programs' students only; the department group chat and the department's non-working days stay shared by the whole department.
_Avoid_: Sub-department, track

**Super Admin**:
A system account responsible for account provisioning, system settings, and backup and audit metadata.
_Avoid_: Admin, System Administrator

**OJT Student**:
A fourth-year ICS or IBE student whose OJT activity is managed by the system.
_Avoid_: Trainee (when referring to the account role)

**HTE Branch**:
A specific approved work location belonging to a Host Training Establishment.
_Avoid_: Geofence (a geofence is location evidence configured for a branch)

**Supervisor Onboarding Invitation**:
A request for a company Supervisor to acknowledge their system account before students are assigned to them.
_Avoid_: MOA (an onboarding invitation is not a mutual agreement)

**HTE Verification Request**:
A student's request for an OJT Coordinator to verify and add an unlisted Host Training Establishment and its proposed branch.
_Avoid_: Company request

**Student Account Registration**:
A student's request to create a system account using identity and academic eligibility details.
_Avoid_: OJT application (when referring to account creation)

**Account Review**:
A review of a student's registration that determines whether their system account may become active.
_Avoid_: OJT requirements review

**Pre-deployment Requirements**:
The four documents an active student needs approved, in order, before proposing a schedule or being placed: Resume, Placement Form, Endorsement Letter, and Parent/Guardian Consent Waiver (ADR 0012). The app builds the Resume, and unsigned drafts of the Endorsement Letter and the waiver; the student has the printed forms signed and uploads them as PDF. The OJT Coordinator approves or rejects each one, and a later step unlocks only after the earlier one is approved. A student with an approved combined file or the four legacy documents (consent, medical, orientation, endorsement) stays cleared. Students already placed with an active assignment are exempt.
_Avoid_: Student account registration (when referring to pre-deployment submissions); Gateway credentials; MOA (out of scope); Medical Certificate and Orientation Certificate as requirements (legacy only)

**Weekly Journal**:
The only routine journal a student submits, as a PDF (max 3 MB). The HTE Supervisor approves it or returns it with a comment.
_Avoid_: Daily Journal, Weekly Progress, Accomplishment Report (retired names; old rows stay reviewable)

**Compiled Weekly Journals**:
One PDF, with a cover page, that merges every Supervisor-approved Weekly Journal in date order. The student sends it to the OJT Coordinator once Required Hours are complete.
_Avoid_: Journal bundle

**HTE Evaluation**:
The form a student fills in once after completing Required Hours to rate their Host Training Establishment (11 criteria, rated 1 to 5, weighted to 100, plus comments). Only the student and the department's OJT Coordinator can read it; the Supervisor cannot.
_Avoid_: HTE feedback form, Supervisor evaluation (that is the Supervisor's rating of the student)

**Required Hours**:
The practicum hours a student must complete, set by program: BSIT 486, BS-CPE 240, BSBA-HRM 300, BSENTREP 300. A student's own `required_hours` wins, otherwise the program's value applies.
_Avoid_: Target hours, 486-hour track (only BSIT is 486)

**Practicum Window**:
The start-to-end date range of a schedule or assignment. It needs an end date, lasts at most 5 calendar months, and must leave room to reach the Required Hours.
_Avoid_: Open-ended practicum

**Pre-deployment Review**:
A review of a student's submitted pre-deployment requirements to determine whether they are ready for placement.
_Avoid_: Account review

**Eligible OJT Coordinator–Supervisor Pair**:
An active OJT Coordinator and an active Supervisor who jointly support at least one active student placement within the Coordinator's department scope.
_Avoid_: OJT Staff–Supervisor pair

**Conversation**:
The single ongoing private message thread shared by one eligible OJT Coordinator–Supervisor pair. It remains available as read-only history while the pair has no active matching placement.
_Avoid_: Trainee-specific chat

**Video Call**:
A live one-to-one audio and video session between the two members of an Eligible OJT Coordinator–Supervisor Pair, started from their Conversation. It is never recorded, and Students, OJT Advisors and Super Admins cannot take part.
_Avoid_: Meeting, conference, consultation

**Profile Photo**:
An optional picture a person sets for their own account and that appears next to their name in chats and Video Calls. It is visible only to the people that person is linked to in the system (their Conversation counterpart, advisees and Advisor, linked Supervisor and Coordinator, and members of the same department group chat); to everyone else the person shows as a coloured initial. It is never required.
_Avoid_: Avatar, display picture, ID photo (the ID card upload for pre-deployment is a different document)

**Collapsed Group**:
A titled group of related records on an OJT Coordinator screen that can be folded down to its header and expanded again. Folding only hides the records from view; it never removes or changes them.
_Avoid_: Archive, hide, delete (those imply the records are gone or changed)

**Privacy Notice**:
The public statement at `/privacy` of what personal data the portal collects (including attendance selfies and GPS), who can see it, how long it is kept and who the Data Protection Officer is. A student agrees to it at registration; the agreement date and the notice version are stored on the student.
_Avoid_: Privacy policy (the footer link still says this), disclaimer

**Retention Period**:
How long attendance selfies and raw GPS coordinates are kept: 12 months after the student's last attendance record, then deleted. Dates, times and Credited Hours stay.
_Avoid_: Archive, expiry (nothing is archived)

**Data Protection Officer (DPO)**:
The person the school designates under RA 10173 to receive privacy requests and complaints. Named in the Privacy Notice from `DPO_NAME` and `DPO_EMAIL` in `apps/web/src/lib/contact.ts`.
_Avoid_: Privacy admin
