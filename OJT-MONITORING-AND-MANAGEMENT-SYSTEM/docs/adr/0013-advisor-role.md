# ADR 0013: OJT Advisor Role

**Status:** Accepted, 2026-12-05

## Decision

The system presents five account roles: OJT Student, OJT Advisor, Supervisor, OJT Coordinator, and Super Admin. This amends ADR 0006, which listed four. In code and the database the role string is `Advisor`.

An OJT Advisor is the faculty member in charge of a set of students (advisees). Advisors use the web portal or desktop wrapper; students reach them from the mobile app.

- **Advisor:** read-only monitoring of their own advisees (the four pre-deployment documents, credited hours, attendance and last time-in, assigned company and Supervisor), written feedback remarks on a document, and messaging (1-on-1, broadcast, quick templates). An Advisor cannot change a document's status, attendance, companies, geofences, assignments, or final approvals.
- **OJT Coordinator:** unchanged (companies, geofences, Supervisor links, final institutional approvals). The Coordinator assigns advisors: when approving a registration, in the CSV import, individually, or in bulk by course and section.
- **Super Admin:** creates Advisor accounts with a single-use email setup invitation, like Coordinators.

Each student has at most one active advisor. Reassignment ends the previous link (`ended_at`); the former advisor loses read access, the student keeps the old messages. An Advisor with active advisees cannot be deactivated.

Section becomes an optional field (`students.section`), see the addendum to ADR 0012. Advisor messages are in-app threads only; remote push notifications are deferred.

## Consequences

Authorization is enforced by RLS (`private.advisor_has_student`), the web services layer, route guards, and middleware (`/advisor`). Advisor RLS is additive and SELECT-only; no existing role gains access. Migrations are forward-only (ADR 0006). Role lists in tests, the ERD, and diagrams must include Advisor.
