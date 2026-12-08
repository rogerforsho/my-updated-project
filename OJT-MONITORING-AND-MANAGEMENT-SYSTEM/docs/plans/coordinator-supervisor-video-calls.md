# Plan: Coordinator–Supervisor Video Calls

Decision record: `docs/adr/0014-coordinator-supervisor-video-calls.md`. Term: **Video Call** in `GLOSSARY.md`.

## Open before coding
- **TURN relay provider.** Not chosen and not priced. Pick one (a managed relay service or coturn on a small VPS) and record the choice. Without it the feature stays flagged off.
- Confirm Data Privacy Act position on call metadata (no recording, minimal log). Not researched.

## Slices (each ends green on `npm run typecheck` and its tests)

1. **Schema** — new migration after `20261206000200_*` (never edit an applied one).
   - `video_calls`: id, conversation_id → `chat_conversations`, requested_by, state, scheduled_for (nullable), room_id (random uuid), started_at, ended_at, created_at.
   - Partial unique index: one open call per conversation.
   - RLS: participants read via `chat_can_read_conversation`; no direct writes.
   - SECURITY DEFINER RPCs, each re-checking `chat_pair_is_eligible`: `request_video_call`, `respond_video_call` (accept / decline / propose time), `cancel_video_call`, `join_video_call` (derives `missed` if the ring or join window passed), `end_video_call`.
   - Notification triggers with generic wording, mirroring `create_chat_notification`.
   - Add `video_calls` to the `supabase_realtime` publication the same guarded way migration 035 does.
   - Test: `scripts/check-video-calls.cjs` (PGlite): Student / Advisor / Admin / outsider denied; ineligible pair denied; second open call rejected; late join becomes `missed`; ended placement blocks new calls but keeps history.

2. **Shared rules** — put the windows (60 s ring, 10 min before / 30 min after) and state list in `shared/` so SQL and TS match. Unit test the window maths. Dates via `apps/web/src/lib/manila-date.ts`.

3. **Service** — `apps/web/src/services/videoCalls.ts` wrapping the RPCs, following `groupChat.ts` / `advisorChat.ts`. Add API routes only if the pages need them.

4. **Signalling + media** — a hook (e.g. `useVideoCall`) in `apps/web/src/components/chat/`:
   - Signalling over a Realtime channel named by `room_id`, accepted only for the two participants (private channel + RLS on `realtime.messages`, or equivalent verified against the Supabase version in use).
   - `RTCPeerConnection` with STUN plus the TURN credentials; TURN credentials are minted server-side, short-lived, only after the eligibility check.
   - Pre-call camera/microphone check, mute / camera toggles, a "connection poor" indicator, audio-only fallback.

5. **UI** — chosen direction: prototype variant A, "thread-first" (`docs/prototypes/video-call/video-call-prototype.html`). The call lives in the Conversation: a Start now / Schedule button in the thread header, a call card in the thread, an incoming-call banner at the top, and a full-screen call window. Open: whether the call window should instead float so staff can keep using the portal (prototype variant B). In the existing `coordinator/messages` and `supervisor/messages` threads: Start now, Schedule (date/time in Manila), incoming-call banner, scheduled list with accept / decline / propose, call window. Reuse existing components and the SearchableSelect pattern; no new UI library.

6. **Reminders and expiry** — extend an existing cron route (not a new workflow) to send the 15-minute reminder and persist `missed`. Read-time derivation in slice 1 is the correctness guarantee; cron is only housekeeping.

7. **Desktop** — allow camera and microphone permission in `apps/desktop`; test in the packaged app.

8. **Flag and launch** — gate the UI and RPC entry points on an env flag; update `middleware.ts` `KNOWN_PATHS` only if a new top-level route is added; document the flag and TURN setup in `docs/operations/`.

## Tests beyond the DB check
- Unit: window maths, state transitions, one-open-call rule.
- Source-level security assertion in `scripts/security.test.cjs` style that no call route is reachable by Student / Advisor / Admin.
- Manual quality matrix before enabling: home Wi-Fi to home Wi-Fi, phone hotspot, a firewalled office or campus network (this one needs TURN), laptop sleep and wake mid-call, packaged Electron app.

## Out of scope for v1
Recording, screen sharing, group calls, mobile, calling Students or Advisors, recurring meetings.

## Risks
- No TURN, or a misconfigured one, means some real users cannot connect.
- GitHub-scheduled cron can run late; correctness must not depend on it.
- Realtime channel authorisation must be verified against our Supabase setup; do not assume private-channel behaviour.
