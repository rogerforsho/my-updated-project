# Video Calls: go-live checklist

Companion to `video-calls.md` (what the settings mean) and ADR 0014. This file is the order to do things in. Tick as you go.
The migration and the code are already in production; Video Calls stay hidden until `VIDEO_CALLS_ENABLED=true`.

## 1a. Relay with Cloudflare (no server; skip 1b)

- [ ] Cloudflare dashboard > Realtime > TURN Server > Create a TURN key. Save the key ID and the secret now (the secret is shown once).
- [ ] Vercel (Preview first): `VIDEO_CALL_CF_TURN_KEY_ID` = the key ID, `VIDEO_CALL_CF_TURN_API_TOKEN` = the secret (Sensitive). Leave the three coturn variables unset.
- [ ] After a test call, `chrome://webrtc-internals` shows a candidate pair of type `relay` for a call that needs it, and the Vercel function log has no "Cloudflare TURN credentials failed" lines.

## 1b. Relay of your own (coturn, about 1 hour)

- [ ] A small Linux VPS (Ubuntu 22.04 or newer, 1 GB is enough) with a public IP.
- [ ] A DNS **A record** for the relay, for example `turn.<your-domain>`, pointing at that IP. Wait until `nslookup turn.<your-domain>` shows it.
- [ ] The provider's firewall / security group allows: UDP+TCP 3478, TCP 5349, UDP 49152-49252, TCP 80.
- [ ] Copy `docs/operations/setup-turn-relay.sh` to the server and run:
      `sudo bash setup-turn-relay.sh turn.<your-domain> <your-email>`
- [ ] The script prints `coturn is running` and a block of Vercel values. **Save the secret now** (password manager). It is not stored anywhere else.
- [ ] Trickle ICE test (the URL and credentials are printed by the script) shows a candidate of type **relay**.

## 2. Supabase Realtime (must be done before any call)

The migration's Realtime policies were never run by the automated checks (they only exist where Realtime does).

- [ ] Supabase dashboard (staging, then production) > Realtime settings: **turn "Allow public access" off**.
- [ ] On staging, with a Coordinator, a Supervisor of the same placement, and a third account: the two participants can use a call's channel; the third cannot subscribe to it.

## 3. Test on Preview and staging

- [ ] Vercel > Environment Variables, environment **Preview** only: `VIDEO_CALL_TURN_URLS`, `VIDEO_CALL_TURN_SECRET` (Sensitive), optional `VIDEO_CALL_STUN_URLS`, and `VIDEO_CALLS_ENABLED=true`.
- [ ] Redeploy `loop/integration` (variables apply only to new deployments). Use the preview URL with the staging project.
- [ ] Run the test matrix in `video-calls.md` with a Coordinator and a Supervisor who share an active placement. The cases that decide go-live:
  - [ ] Home Wi-Fi to home Wi-Fi connects.
  - [ ] Phone hotspot to Wi-Fi connects.
  - [ ] A firewalled campus or office network connects (this proves the relay).
  - [ ] Start a call nobody answers: it becomes missed after 60 seconds with a notice.
  - [ ] Schedule, accept, and join: joining earlier than 10 minutes is refused.
  - [ ] Student, Advisor and Super Admin see no Video Call anywhere.
  - [ ] Packaged desktop app: camera and microphone prompts appear and the call works.

## 4. Housekeeping cron

- [ ] The workflow job `video-call-housekeeping` (every 5 minutes) only runs from the repository's **default branch**, which is `main` and stale. Either put `.github/workflows/cron.yml` on `main`, or change the default branch (GitHub > Settings > Branches). Changing it also changes where new pull requests point.
- [ ] GitHub > Actions > run the workflow manually: the housekeeping job succeeds (HTTP 200, no 401/404). Secrets `CRON_BASE_URL` and `CRON_SECRET` exist.

## 5. Production

- [ ] Vercel environment **Production**: add the same three TURN variables, then `VIDEO_CALLS_ENABLED=true` **last**.
- [ ] Redeploy Production (variables apply only to new deployments).
- [ ] Repeat the three decisive tests on production with real accounts: Wi-Fi to Wi-Fi, firewalled network, missed call.
- [ ] Tell Coordinators and Supervisors: calls are one to one, never recorded, need the portal open to ring, and 10 minutes early is the earliest join.

## Rollback

Remove `VIDEO_CALLS_ENABLED` (or set it to anything but `true`) in Vercel and redeploy. Calls in progress end when their window closes. The relay can stay running; it costs a few dollars a month and does nothing unless the app asks it for credentials.

## Running costs and upkeep

- The VPS (a few USD per month) and the domain. The relay forwards encrypted media only; it cannot see or record calls.
- Let's Encrypt certificates renew by themselves; the script installs a hook that copies the new certificate to coturn.
- To rotate the secret: change `static-auth-secret` in `/etc/turnserver.conf`, restart coturn (`sudo systemctl restart coturn`), set the same value in Vercel, redeploy.
