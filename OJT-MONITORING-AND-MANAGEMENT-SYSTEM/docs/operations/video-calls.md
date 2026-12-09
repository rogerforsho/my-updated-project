# Video Calls: turning them on

Decision: `docs/adr/0014-coordinator-supervisor-video-calls.md`. Plan: `docs/plans/coordinator-supervisor-video-calls.md`.
Video Calls are between an Eligible OJT Coordinator-Supervisor Pair only, one to one, web and desktop, never recorded.

The feature ships **off**. Nothing is visible until `VIDEO_CALLS_ENABLED=true` is set on the web app (Vercel) and the app is redeployed.

## Order

1. Apply migration `20261208000100_coordinator_supervisor_video_calls.sql` (staging, then production; see `release-order.md`). It only adds a table and functions, so the previous web code keeps working.
2. Deploy the web app with the flag still off.
3. Set up the TURN relay and the environment variables below, then run the test matrix.
4. Set `VIDEO_CALLS_ENABLED=true` and redeploy. To roll back, unset it and redeploy; calls in progress end when their window closes.
5. Make sure the scheduled workflow is running from the default branch (`.github/workflows/cron.yml`, job `video-call-housekeeping`, every 5 minutes). Scheduled workflows only run from the default branch; this repo's default is `main`, which is stale (see the Vercel branch setup note), so check that the job actually fires.

## Environment (web app, server only)

| Variable | Purpose |
|---|---|
| `VIDEO_CALLS_ENABLED` | `true` to show Video Calls. Anything else hides them. |
| `VIDEO_CALL_CF_TURN_KEY_ID` | Cloudflare Realtime TURN key ID (the `uid` shown when you create the key). Preferred relay: no server of our own. |
| `VIDEO_CALL_CF_TURN_API_TOKEN` | The key's `secret` (shown only once, when the key is created). Server only. With both Cloudflare variables set, the app asks Cloudflare for ICE servers on every join and ignores the three coturn variables below; if Cloudflare fails it falls back to them (or STUN only). |
| `VIDEO_CALL_TURN_URLS` | Own coturn relay only. Comma-separated relay URLs, e.g. `turn:relay.example.edu:3478?transport=udp,turns:relay.example.edu:5349`. |
| `VIDEO_CALL_TURN_SECRET` | Shared secret with the relay (coturn `static-auth-secret`). The app mints credentials that expire after 10 minutes. |
| `VIDEO_CALL_STUN_URLS` | Optional. Defaults to `stun:stun.l.google.com:19302`, which sees each caller's IP address only. Set your own STUN (the relay can serve it) to avoid that. |

Without the TURN pair, only STUN is offered: calls work between ordinary home networks but fail behind strict firewalls (many offices and schools).

## TURN relay: Cloudflare (no server to run)

Dashboard: Cloudflare > Realtime > TURN Server > Create a TURN key. Save the key ID and the secret (shown once). Put them in
`VIDEO_CALL_CF_TURN_KEY_ID` and `VIDEO_CALL_CF_TURN_API_TOKEN` (the second one marked Sensitive). Cloudflare carries encrypted media only.
Free allowance and card requirements change; check Cloudflare's current Realtime pricing page before relying on them.
The coturn section below is only needed if you prefer to run your own relay.

## TURN relay (coturn)

Run coturn on a small VPS with a public IP and a DNS name. Relevant `turnserver.conf` settings (check them against the coturn documentation for your version; this was not verified in the build session):

```
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=<same value as VIDEO_CALL_TURN_SECRET>
realm=<your DNS name>
cert=/path/to/fullchain.pem
pkey=/path/to/privkey.pem
min-port=49152
max-port=49252
no-cli
```

Open UDP/TCP 3478, TCP 5349 and UDP 49152-49252. The relay forwards encrypted media only; it cannot see or record the call.

## Not verified yet (do these before enabling)

- **Realtime authorization.** The migration adds RLS policies on `realtime.messages` so only the two participants can use the private channel `video-call:<room_id>`. They are created only where Realtime exists, so the PGlite checks never ran them. On staging, confirm that a third account cannot subscribe to a call's channel, and that the two participants can. Private channels also need "Allow public access" turned off for Realtime in the Supabase dashboard.
- **Browsers and the packaged desktop app.** Nothing here has been run in a browser or in Electron.

## Test matrix before enabling

Run each with a Coordinator and a Supervisor who share an active placement, and check that Students, Advisors and Super Admins see nothing.

| Case | Expect |
|---|---|
| Start now, other person answers, both hear and see each other | connected, no echo |
| Start now, nobody answers for 60 s | call becomes missed, a "Missed video call" notice arrives |
| Schedule at an early or late hour (for example 06:10 or 19:45, or a Sunday), accept, join 10 minutes early | any time of day is offered; joining earlier than 10 minutes is refused |
| Pick a time that has already passed | the screen says so and nothing is sent |
| Schedule, propose another time, accept | the new time is used |
| Home Wi-Fi to home Wi-Fi | connected |
| Phone hotspot to home Wi-Fi | connected |
| Office or campus network (firewalled) | connected through the relay (this is the case that needs TURN) |
| Laptop sleeps and wakes mid-call | call ends cleanly; start a new one |
| Placement ends while a call is scheduled | join and accept are refused, history stays readable |
| Packaged Electron app | camera and microphone prompts appear, call works |
| Throttle one side to a poor connection | "Connection poor" shows; very poor pauses video |

## Known limits

- The incoming-call banner and the 60-second ring depend on the recipient having the portal open. Otherwise they get the in-app notice, and the call shows as missed.
- No screen sharing, no recording, no group calls, no mobile (ADR 0014).
- A call nobody ends is closed after 2 hours.
