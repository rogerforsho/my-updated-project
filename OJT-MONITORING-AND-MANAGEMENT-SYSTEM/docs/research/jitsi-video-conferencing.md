# Jitsi video conferencing and fit for this project

Reviewed: 2026-12-08

## Question

How is video conferencing implemented in Jitsi Meet, what can this project learn from it, and should the OJT portal or mobile app add video conferencing?

## Findings

### 1. Architecture

- **Components.** Jitsi Meet is the web client and uses Jitsi Videobridge for scalable conferences. Jicofo is the conference focus, Prosody is the XMPP server used for signalling, and Jibri records or streams by running Chrome in a virtual framebuffer and encoding with ffmpeg. ([Handbook: Architecture](https://jitsi.github.io/handbook/docs/architecture))
- **Jicofo** is a signalling server. It joins the conference MUC, starts a Jingle session with each participant, selects a videobridge for each participant, and manages bridges through Colibri (v2 is current; the XEP-0340 format is deprecated). It does not process audio or video. ([jicofo README](https://github.com/jitsi/jicofo))
- **Prosody** hosts the MUC rooms that Jicofo joins; Jicofo needs a Prosody account with admin rights to create them. ([jicofo README](https://github.com/jitsi/jicofo))
- **Jitsi Videobridge (JVB)** is described as a WebRTC-compatible Selective Forwarding Unit, "a multimedia router." ([jitsi-videobridge README](https://github.com/jitsi/jitsi-videobridge))
- **Join flow (partial).** The handbook says `conference.js` in the web client sets up the connection and joins the room, signalling goes through Prosody, and Jicofo coordinates sessions and bridges. The handbook does not give a step-by-step join sequence, so the detailed order is **unverified** here. ([Handbook: Architecture](https://jitsi.github.io/handbook/docs/architecture))
- **Not verified:** the lib-jitsi-meet role description and TURN/coturn role. The handbook names coturn only in the port list (see section 4). Colibri2 wire details are **unverified** beyond the Jicofo README summary.

### 2. Media

- **SFU, not MCU.** JVB forwards streams rather than mixing them, per the [videobridge README](https://github.com/jitsi/jitsi-videobridge). Mixing is what an MCU does; this is inferred from the SFU label, not from a Jitsi comparison page.
- **Last-N.** The handbook config documents `channelLastN`, where -1 means unlimited. ([Handbook: Configuration](https://jitsi.github.io/handbook/docs/dev-guide/dev-guide-configuration/)) The videobridge reference config says an endpoint takes the minimum of its own setting and the bridge's `jvb-last-n` limit. ([jitsi-videobridge reference.conf](https://github.com/jitsi/jitsi-videobridge/blob/stable/jitsi-meet_11248/jvb/src/main/resources/reference.conf))
- **Allocation.** Effective LastN comes from the client's signalled value, capped by static and dynamic bridge settings. Setting LastN to 0 stops a receiver's video by constraining maxHeight to 0. ([jitsi-videobridge allocation.md](https://github.com/jitsi/jitsi-videobridge/blob/master/doc/allocation.md))
- **Dominant speaker.** The reference config sets `recent-speakers-count = 10` for dominant-speaker notifications. ([reference.conf](https://github.com/jitsi/jitsi-videobridge/blob/stable/jitsi-meet_11248/jvb/src/main/resources/reference.conf))
- **Bandwidth estimation.** Receivers can override BWE with a value signalled over the bridge. Congestion-control defaults include `default-max-height-px = 180`. ([reference.conf](https://github.com/jitsi/jitsi-videobridge/blob/stable/jitsi-meet_11248/jvb/src/main/resources/reference.conf))
- **Simulcast.** **Unverified.** I found only a 2019-era gist, which is not authoritative.
- **Data channels.** **Unverified.** Only the reference to data-channel signalling in `reference.conf` was seen.
- **E2EE.** The design (lib-jitsi-meet `doc/e2ee.md`) follows SFrame with a trailer variant called JFrame, AES-GCM with a 128-bit key. Each participant has a random media key, shared over an Olm-based channel. Keys rotate when someone leaves and ratchet when someone joins. The SFU is meant to stay unaware of the content. The document calls the work "in progress" and limits it to browsers with insertable-streams support. ([lib-jitsi-meet e2ee.md](https://github.com/jitsi/lib-jitsi-meet/blob/master/doc/e2ee.md)) Config is an `e2ee` object with `externallyManagedKey`. ([Handbook: Configuration](https://jitsi.github.io/handbook/docs/dev-guide/dev-guide-configuration/))
- **Bandwidth/quality tuning** beyond the above: **unverified** for this review.

### 3. Auth and embedding

- **JWT.** lib-jitsi-meet's token doc defines claims: `iss` (application ID), `aud` (consuming service), `sub` (tenant or domain, or `*`), `room` (room name or `*`), `exp` (RFC 7519), and optional `context.user` (id, name, email, avatar). Validation is HS-family shared secret or RS-family public key via `kid`. The token travels as a `token` query parameter on the BOSH/WebSocket connection, and Prosody needs 0.11.6 or later. ([lib-jitsi-meet tokens.md](https://github.com/jitsi/lib-jitsi-meet/blob/master/doc/tokens.md))
- **Room lockdown.** JWT with `room` scoping and `allow_empty_token = false` is the documented mechanism for requiring tokens. Lobby behaviour: **unverified**.
- **Docker self-host setup.** `ENABLE_AUTH` and `AUTH_TYPE=jwt`, plus `JWT_APP_ID` and `JWT_APP_SECRET`. ([Handbook: Docker](https://jitsi.github.io/handbook/docs/devops-guide/devops-guide-docker/), found through search, not fetched directly)
- **IFrame API.** Load `https://<domain>/external_api.js`, then `new JitsiMeetExternalAPI(domain, options)` with `roomName`, `width`, `height`, `parentNode`, `configOverwrite`, `interfaceConfigOverwrite`, `jwt`, `userInfo`, and `lang`. Events are in a separate reference. ([Handbook: IFrame API](https://jitsi.github.io/handbook/docs/dev-guide/dev-guide-iframe))
- **meet.jit.si embedding.** The JaaS page says embedding on meet.jit.si "used to be possible" but "is no longer the case." ([JaaS](https://jitsi.org/jaas/)) Forum posts describe an earlier restriction and a 5-minute limit that were later reversed. The current meet.jit.si terms of use were **not retrieved** (the fetch failed), so treat the embedding status as **unverified** and do not rely on it.
- **JaaS (hosted by 8x8).** Free for unlimited minutes on up to 25 endpoints, with paid tiers above that. It offers the same IFrame API plus webhooks, recordings, analytics, and transcriptions. The JWT requirement for JaaS was not confirmed on the page. ([JaaS](https://jitsi.org/jaas/)) Pricing details are **unverified** beyond that summary.
- **React Native SDK.** The official package is `@jitsi/react-native-sdk`, installed with npm. It needs native project changes: `react-native-webrtc`, `react-native-svg-transformer` for Metro, iOS pods, Android `minSdkVersion = 26` and AGP 8.4.2 or later, camera and mic permissions, and an iOS 14+ device for screen share. The README does not mention Expo Go or managed Expo. ([react-native-sdk README](https://github.com/jitsi/jitsi-meet/blob/master/react-native-sdk/README.md)) An open issue reports Expo 51 pod and dependency problems. ([jitsi-meet issue #15149](https://github.com/jitsi/jitsi-meet/issues/15149))
- The React web SDK is `@jitsi/react-sdk`, for web React projects. Its page was fetched only in part. ([jitsi-meet-react-sdk](https://github.com/jitsi/jitsi-meet-react-sdk))

### 4. Self-host cost and operations

- **Ports (handbook quickstart).** TCP 80 (Let's Encrypt), TCP 443 (web), UDP 10000 (audio and video, required), TCP 22 (SSH), UDP 3478 (optional STUN via coturn), TCP 5349 (coturn TCP fallback when UDP is blocked). OpenJDK 17 is required. Supported OSes are Debian 12+ and Ubuntu 24.04+. ([Handbook: quickstart](https://jitsi.github.io/handbook/docs/devops-guide/devops-guide-quickstart))
- **Hardware.** The requirements page was not retrieved (404 on my URL), so CPU, RAM and bandwidth-per-participant figures are **unverified**.
- **VPS.** A minimal single-host setup is plausible (one VPS, Prosody, Jicofo, JVB, nginx, coturn), but sizing and cost are **unverified**. Expect real bandwidth use, a public domain with TLS, and UDP 10000 open through any NAT or firewall.
- **Ops burden.** Five server processes (Prosody, Jicofo, JVB, web, coturn), plus Jibri if recording, which needs a Chrome and ffmpeg setup.

## Fit for this project

**Scope and stack.** AGENTS.md lists video conferencing nowhere in the 9 increments or the approved stack, and says not to add frameworks or technologies without explicit instructions. Offline is limited to attendance and group chat. The four account roles (Student, Supervisor, OJT Advisor, OJT Coordinator) plus Super Admin would all need a meeting feature designed into the role model.

**Honest assessment of the options.**

- **Self-host Jitsi.** Too much for this project. It adds five or more server processes, UDP 10000, TLS, and an ops role nobody on the team has. It cannot be hosted on the 8 GB dev machine in any meaningful way, and it is a new stack component outside the approved list. Recording would add Jibri and personal data retention questions under the Philippine Data Privacy Act. The Data Privacy Act is **not researched here**; get a legal read before storing any recording.
- **Embed Jitsi via the IFrame API on meet.jit.si.** Not viable. The embedding status is unclear and the terms were not verified.
- **JaaS.** Possible but adds a third-party processor for student video, a JWT integration, and an extra vendor relationship. Free tier at 25 endpoints is probably enough for the cohort size, but the approved-stack rule still applies, and the Expo side needs native dev builds.
- **React Native SDK in the Expo app.** Requires native modules, pod installs, and Expo dev builds. The app already needs a dev build for face detection, so it is not a blocker, but it adds native weight to a mobile app that should stay light.
- **Plain meeting link (recommended).** Add an optional `meeting_url` field to a scheduled consultation or supervisor-advisor meeting, filled by the coordinator or supervisor with an existing Google Meet or Zoom link, and opened in the device browser. No new framework, no media handling, no recording, no new role logic beyond who can see the field.

**What to learn from Jitsi's design.** Even if we do not build video:

- Keep signalling separate from media. Our Supabase/BFF split already does this for data.
- Scope rooms with signed tokens. If we ever add meetings, map the JWT `room` and `sub` claims to our Supabase role and department grants, and reject tokens server-side, as the lib-jitsi-meet design does.
- Keep the forwarding server dumb. An SFU forwards without decrypting; that matches the RLS-first approach here.

**Risks of building it anyway.** Scope creep beyond the 9 increments, personal-data handling for recordings (Data Privacy Act, not researched), the 8 GB RAM dev machine, Expo Go cannot load native WebRTC modules, and an uncertain meet.jit.si embedding status.

**Recommendation.** Do not add video conferencing. Add a `meeting_url` link field on consultation or meeting records, which is a plain URL that the OJT Coordinator or Supervisor fills with an external meeting link and the student or advisor opens in the browser. Revisit only if the approved scope changes in writing.

## Summary

- Jitsi is an SFU stack (Jicofo, JVB, Prosody, optional Jibri and coturn). Self-hosting needs UDP 10000 and several processes.
- JWT rooms are well documented; IFrame embedding on meet.jit.si is no longer a dependable option; JaaS is the hosted alternative.
- The React Native SDK needs native builds, not Expo Go.
- For this project, add a plain meeting-link field and do not build or host video, because the scope and stack rules do not allow it.
- Unverified items: meet.jit.si terms, hardware sizing, simulcast, data channels, lobby, Colibri2 details, and the Data Privacy Act position.
