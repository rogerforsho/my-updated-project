# 0017. Selfie and GPS privacy: notice, consent, retention, access

Status: accepted (2026-12-12)

## Context
Attendance selfies and GPS coordinates are sensitive personal data under RA 10173. The footer policy promised a purge that did not exist, consent was a client-side checkbox that was never stored, the DPO contact was a personal address, and an Advisor could read raw coordinates through the `attendance` row policy.

## Decision
- **Notice.** One component (`PrivacyNoticeContent`) renders at `/privacy` and in the footer modal. It names the DPO, retention, processors, rights and who can view photos.
- **Who can view** selfies and GPS: the student (own), the assigned Supervisor, and a Coordinator within granted ICS/IBE departments. Advisors see hours and times only, through `advisor_advisee_attendance()`; the broad Advisor row policy was dropped because RLS cannot hide columns. Super Admin sees neither.
- **Consent.** `students.privacy_consent_at` and `privacy_notice_version` are set by `registerStudent`, which rejects a registration without `privacy_consent: true`. Bump `PRIVACY_NOTICE_VERSION` when the notice changes materially.
- **Retention.** Selfie files and raw GPS are deleted 12 months after a student's last attendance record (`MEDIA_RETENTION_MONTHS`). A weekly job (`/api/internal/privacy-purge`, GitHub cron) removes the storage objects first, then clears the paths and coordinates. Credited Hours and times stay.
- **DPO.** Placeholder constants until the school designates one.

## Consequences
- "OJT ended" is approximated by the last attendance date; there is no end-of-OJT column. A student who resumes attendance later restarts the clock.
- Students registered before this change have no stored consent.
- Backups and Supabase point-in-time recovery may hold deleted media for their own retention window.
