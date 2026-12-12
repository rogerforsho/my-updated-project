# OJT Monitoring System: Features by User Role

This lists what the code actually contains. Sources: `docs/system-overview.md`, `docs/testing/web-checklist-2026-11-02.md`, `AGENTS.md`, `apps/`, and `supabase/migrations/`. It is based on static reading plus the loop's browser checks; items the matrix still marks "partial" are called out. The earlier version of this file was a wish list; what it promised but the code lacks is in the last section.

Clients: Expo mobile app (students only), Next.js web portal (staff), a desktop wrapper that reuses the portal, and Supabase (Postgres, Auth, private Storage, RLS). Scope is 4th-year ICS and IBE students of Colegio de Montalban.

There are five roles: OJT Student, OJT Advisor, Supervisor, OJT Coordinator, Super Admin (ADR 0013 added Advisor). There is no Program Head or OJT Staff role (older `program-head` routes and migrations are historical).

## 1. Super Admin (web)

- Admin console: user/account management, OJT Coordinator invitations (one or more department scopes), announcements, audit-log viewer.
- Coordinator and Advisor accounts are created by email invite (`inviteUserByEmail`), not a temp password; a failed setup rolls the invited user back.
- Admin actions require an active Admin account and MFA level `aal2` (`AdminMfaGate`); MFA enrollment is explicit and resumable.
- An Advisor with active advisees cannot be deactivated.
- No access to chat content or routine academic records (matches `AGENTS.md`; chat RLS allows only the two participants).
- Can remove an inappropriate Profile Photo of any account (audited); has no way to browse photos.

## 2. OJT Coordinator (web, limited to granted ICS/IBE departments)

- **Registrations:** review, approve, or reject student self-registrations (including resubmissions and ID-card images).
- **Student accounts:** bulk import from CSV with a per-row error preview (all-or-nothing); one-click password reset to the student number, with a forced change at the next mobile sign-in.
- **Companies (HTEs):** create companies and multiple branches with a map pin and geofence radius (30–50 m); decide student-submitted company requests with evidence view; create Supervisor accounts.
- **Target Hours:** set the Required Hours of each program in their department once (Coordinator > Target Hours, e.g. BSIT 486). Students still on the old value follow a change; students with a completion certificate or a value set on purpose do not.
- **Placement:** assign students to company, branch, supervisor, and dates; review student schedule proposals; reassign students; set status (verified for DROPPED/INC/TERMINATED-type changes).
- **Monitoring:** department progress summary, attendance list, and submissions. Company and branch pages retain location and geofence setup.
- **Attendance exceptions:** adjudicate or override attendance with an audited reason (atomic).
- **Stuck document override:** decide a Weekly Journal or requirement left undecided for 7 days, from Document Review, with an audited reason (atomic; ADR 0006 amendment).
- **Reports and evaluation:** review reports; view Supervisor evaluations; read students' HTE evaluations per company ("HTE feedback"); review Compiled Weekly Journals; decide evaluation appeals as final arbiter; record the final OJT grade; clearance check (credited hours, approved final report, passing final evaluation); completion freezes attendance; issue certificates with public verification (`/verify-certificate`).
- **Messages:** chat with Supervisors, file attachments (PDF, DOCX, DOC, JPG, PNG, 10 MB) and tags for students of the shared placement; notifications.
- **Incident reports:** receive confidential student concern reports, acknowledge them, and close them with a response the student can read.
- Departmental reports page with export code (PDF/Excel output not fully verified).

## 3. Student (mobile app only)

- Registers with program details, privacy consent, and front/back ID images; waits for Coordinator approval; can resubmit; password recovery through the server.
- Selects an existing company or requests a new one (modal); proposes a schedule.
- **Attendance:** time-in/time-out with GPS and a selfie (native face detection, needs an Expo development build); out-of-bounds entries are flagged; a note can be added; offline queue with auto-sync (a queued record is kept up to 7 days, then blocked on the phone and rejected by the server; `OFFLINE_ATTENDANCE_MAX_DAYS`), and synced items are marked pending verification; server receipt time is stored separately from device time; future-dated and out-of-assignment credit is blocked; lunch overlap handling; forgotten time-out is closed server-side and held for review.
- **Pre-deployment Requirements (ADR 0012, in progress):** four ordered steps (Resume built in the app, Placement Form, Endorsement Letter, Parent/Guardian Consent Waiver), each approved by the OJT Coordinator before the next unlocks. Until the build ships, the combined-file flow below still applies.
- **Reports:** Pre-deployment Requirements (combined file, being replaced), Weekly Journals, Incident Report and Final Report, PDF only (validated), each labelled with its reviewer (HTE Supervisor or OJT Coordinator). After Required Hours are complete, one tap merges all approved Weekly Journals into one PDF for the OJT Coordinator.
- **HTE Evaluation:** a tab that unlocks after Required Hours; the student rates their Host Training Establishment (ICS form, 11 criteria) once and can download the filled-in form as a PDF. Only the OJT Coordinator can read it.
- **Report a concern:** confidential incident report readable only by the department OJT Coordinator (not anonymous).
- Progress and hours, evaluation results, appeals of evaluations (submission path not fully traced), notifications and announcements, profile/settings.
- Certificate view on the web side after clearance.

## 4. Supervisor (web)

- Dashboard of assigned students.
- Attendance review: Verify or mark Disputed (stored as Rejected).
- Weekly Journals: approve or return with required feedback (retired Daily Journals and Accomplishment Reports stay reviewable).
- One final **Evaluation Form for Practicum Trainees** per trainee (ICS form: A. Work Experience 5 × 10%, B. Personality Traits 10 × 5%, plus division, field of training and recommendations), each criterion rated 1–5 and weighted to 100; allowed only after the required hours are finished; a comment is required for any rating below 3. Evaluations saved with the older five-dimension rubric stay as legacy records. The filled-in form downloads as a PDF laid out like the paper form (Supervisor, and the department Coordinator).
- Text chat with the Coordinator, notifications.
- Off-site/schedule dates are finite (migration `finite_offsite_schedule_dates`); the approval UI is only partly traced.

## 5. OJT Advisor (web/desktop, ADR 0013)

- Faculty member in charge of a set of advisees; each student has at most one active advisor. The Coordinator assigns advisors (on registration approval, CSV import, individually, or in bulk by course and section). Reassignment ends the old link (`ended_at`); the former advisor loses read access and the student keeps the old messages.
- Read-only monitoring of own advisees: the four pre-deployment documents, credited hours, attendance and last time-in, assigned company and Supervisor. Cannot change document status, attendance, companies, geofences, assignments or final approvals.
- Written feedback remarks on a document.
- Messaging: 1-on-1, broadcast, quick templates; in-app threads only (remote push deferred). Students reach the Advisor from the mobile app.
- Enforced by RLS (`private.advisor_has_student`, SELECT-only), the services layer, route guards and middleware (`/advisor`).

## System-wide

- Row Level Security on all data, trusted-actor checks, server-mediated student writes, rate limits on auth and submissions, explicit API privileges.
- Audit logs written and viewable by Super Admin.
- Transactional email queue processed by an internal route.
- Private storage with signed URLs; reports and selfies are not public.
- Offline mode is limited to mobile attendance (per `AGENTS.md`).
- Health and readiness endpoints.
- **Profile Photo (ADR 0016):** Coordinators, Supervisors and OJT Advisors set, change or remove their photo on the web Settings page (square 512 px JPEG, rate limited); students set theirs in the mobile app. A photo shows next to the name in the Coordinator–Supervisor chat, department group chat, advisor chat, the incoming-call banner and the Video Call window, and only to linked people (`profile_photo_visible_to`; everyone else sees the initial).

## Described earlier but NOT in the system

Confirmed absent by code search, so do not present these as features:

- Excel (.xlsx) student import (CSV import exists).
- Auto-created student accounts with Student-ID usernames (imports use the student's email to sign in).
- Mock-location detection, WiFi SSID fallback, "OUTSIDE – INVALID" label, Emergency/Early Out, WFH mode, 5 km off-site expansion.
- Errand auto-approval, Supervisor geofence-adjustment request, Supervisor PIN (chat or offline approval).
- Auto-approval after 48 h, escalation reminders, SMS notifications or fallback, push-notification code.
- Primary/secondary geofences, 100–500 m radius rule (code allows 50–5,000 m).
- Chat extras: quick actions, templates, pins, search, broadcast, response-time red flags, mute/report, 5-minute recall, unassigned-student warning, tamper-proofing.
- Weekly auto-compiled reports, LATE flag, report revision requests, DRAFT watermark, version history and edit locking.
- Anonymous incident reports (reports are confidential but identify the student to the Coordinator).
- Seeded primary/backup Super Admin, in-app backups, soft delete with 30-day recovery (backups are done in the Supabase project).
- Multiple coordinators with auto-assigned backup; multi-supervisor score averaging is unverified.
- Super Admin chat viewing or flagged-chat review (deliberately dropped).
