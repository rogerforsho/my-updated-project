# Selfie and GPS retention job

Weekly (Sunday 02:00 UTC) the `privacy-purge` job in the root `.github/workflows/cron.yml` calls `POST /api/internal/privacy-purge` with `CRON_SECRET`.

1. `list_expired_attendance_media(12, 200)` returns attendance rows whose student's last attendance is over 12 months old and that still hold media or coordinates.
2. The route deletes those objects from the private `attendance-selfies` bucket.
3. `scrub_attendance_media(ids)` nulls the paths and `time_in/out_lat/lng`.

Storage first, database second: a failure leaves the rows listed so the next run retries. Up to 1,000 rows per run; a larger backlog drains over later weeks. Run it by hand with the workflow's manual trigger. Response: `{ scrubbed, filesRemoved }`.

Setup: `CRON_SECRET` and `CRON_BASE_URL` GitHub secrets (shared with the other jobs). Scheduled workflows only run from the default branch. Before the first run on production, take a Storage backup per `production-data-reset.md`, since the deletion is permanent.
Set the Data Protection Officer in `apps/web/src/lib/contact.ts`.
