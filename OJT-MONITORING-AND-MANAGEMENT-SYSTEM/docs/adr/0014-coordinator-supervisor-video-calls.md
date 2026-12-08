# ADR 0014: Coordinator–Supervisor Video Calls

## Status
Accepted

## Context
Coordinators and Supervisors already coordinate by text in one Conversation per Eligible OJT Coordinator–Supervisor Pair (ADR 0002). They also need to talk face to face, and one of them is often busy, so a call must be schedulable. Video conferencing was outside the approved scope and the nine increments, so this ADR records it as an approved extension. Research on Jitsi (`docs/research/jitsi-video-conferencing.md`) showed that its SFU, Jicofo and Prosody exist to serve group calls; this feature only ever has two people.

## Decision
- A **Video Call** (see `GLOSSARY.md`) is one-to-one between the two members of an Eligible OJT Coordinator–Supervisor Pair. Students, OJT Advisors and Super Admins cannot start, join or read one. Eligibility is enforced in PostgreSQL with the same `chat_pair_is_eligible` rule as messages, not only in page routing.
- A call is started from the pair's Conversation, either **Start now** or **Schedule**. Either member may request a time; the other accepts, declines or proposes another time. Times are Manila time.
- States: `requested`, `scheduled`, `declined`, `cancelled`, `ringing`, `active`, `ended`, `missed`. A "Start now" call rings for 60 seconds, then becomes `missed`. A scheduled call can be joined from 10 minutes before to 30 minutes after its start, then becomes `missed`. Either member can cancel before it starts. A pair has at most one open (`requested`, `scheduled`, `ringing`, `active`) Video Call at a time.
- Eligibility is checked when a call is requested and again when it is joined. If the placement ends, new calls are disabled and existing rows stay readable as history.
- Media is browser WebRTC, peer to peer. Signalling uses Supabase Realtime, authorised by the same participant rule. A TURN relay (coturn, self-hosted, with short-lived credentials minted by the server) is required for networks that block direct connections. No SFU, no third-party conferencing service, and no new framework.
- Nothing is recorded and no call content is stored. The `video_calls` row keeps only the pair, state, requested/scheduled time, `started_at` and `ended_at`. Only the two participants can read it; it follows the existing account-deletion cascades.
- Notifications are generic with no preview (request, acceptance, decline, reminder 15 minutes before, incoming call, missed call).
- Web and Electron desktop only; online only. The feature is behind an environment flag until the TURN relay is configured.

## Consequences
- Call quality is the browser's WebRTC quality, which is good for two people on ordinary connections. On firewalled networks the call fails to connect unless the TURN relay works, so the relay is a launch requirement, not an optional extra.
- Reminders and the persisted `missed` transition run from the existing GitHub-scheduled cron, which is at best every 5 minutes. Ring and join expiry are therefore also derived at read and join time, so a stale row never lets someone join late.
- A refused join (late, or the pair no longer eligible) rolls back its own write, so the cron job is what saves `missed`; screens apply the same rules to the raw row (`effectiveVideoCallState`) so a dead call never shows as open. A call nobody ends is closed after 2 hours.
- We own call reliability (reconnect, device switching, sleep/wake) that a hosted service would handle. Screen sharing is out of v1.
- The TURN relay adds one operational dependency and a small recurring cost.
- AGENTS.md scope is amended to include this feature.

## Alternatives Considered
- **Hosted Jitsi (JaaS) embed:** works on hard networks out of the box, but adds a vendor, a signing key, a 25-active-user free limit, and sends call traffic through a third party. Rejected for a two-person call.
- **Self-hosted Jitsi:** five services to run and patch and a UDP port to open, built for group calls. Rejected.
- **Stored Google Meet / Zoom link:** cheapest, but not in-portal and not governed by our eligibility rule. Rejected.
- **Recording calls:** rejected to avoid Data Privacy Act obligations; revisit only with legal review.
- **Open to Advisors or Students:** rejected; the request limited this to Coordinators and Supervisors.
