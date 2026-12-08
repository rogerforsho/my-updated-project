# Plan: Profile Photos in Chat and Video Calls

Status: planned, not started. Decisions settled in a grilling session on 2026-12-08. Recorded in ADR 0016.

## What we are building
Coordinators, Supervisors and OJT Advisors set a Profile Photo on the web Settings page. It shows next to their name in chats and calls. Student photos (already uploaded from the mobile app) show in the chats of the people linked to them.

## Settled decisions
| # | Decision |
|---|---|
| 1 | Coordinator, Supervisor, Advisor upload, change and remove their own photo on web and desktop Settings. Super Admin gets none. |
| 2 | Visibility follows links only: Conversation counterpart, advisor and advisee, linked student and staff, same department group chat. Anyone else sees the initial. |
| 3 | Shown in: chat contact list and header, group chat and advisor–student message bubbles, incoming-call banner, Video Call panel, call window (ringing and camera-off tile), and the same chat screens in the mobile app. Dashboard tables are out of v1. |
| 4 | Bucket stays private; one SQL function `profile_photo_visible_to` gates reads. |
| 5 | Browser crops to a 512 px square JPEG; upload via a rate-limited server route, reusing `avatar_upload`. |
| 6 | Everyone can remove their own photo; the Super Admin can remove any. No auto moderation. |
| 7 | Glossary term **Profile Photo** added; ADR 0016 written. |

## Build steps
1. Migration: `profile_photo_visible_to`, storage read policy for linked viewers, an admin remove function, db check `scripts/check-profile-photo-visibility.cjs` (own, linked, unlinked, ended link, group member, Admin cannot read).
2. Web upload route and Settings card (pick, square crop, preview, save, remove) with `canvas` JPEG resize; unit tests.
3. Shared `Avatar` component and a batch hook that returns signed URLs for a list of user ids (with the initial fallback and a short cache).
4. Use it in the web chat list, header, group chat, advisor chat, incoming-call banner, call panel and call window.
5. Mobile: the same batch lookup in the chat screens (group chat, advisor chat).
6. Docs: ERD/DFD notes, `docs/system-features.md`, test matrix; staging migration only after the db check passes.

## Open items for the build
- The Advisor–Supervisor pair joins the visibility function when that chat ships.
- Signed-URL length (1 h for now) and a refresh on focus.
