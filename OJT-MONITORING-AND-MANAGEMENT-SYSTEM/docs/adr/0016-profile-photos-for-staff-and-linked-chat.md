# ADR 0016: Profile Photos for Staff, Visible Only to Linked People

## Status
Accepted (numbered 0016 because 0015 is reserved for the Advisor–Supervisor chat plan)

## Context
Students already have a Profile Photo: one private JPEG per user at `profile-photos/<user_id>/avatar.jpg`, uploaded from the mobile app, readable only by its owner. Coordinators, Supervisors and OJT Advisors have none, and chat and Video Call screens show only a coloured initial. We want photos to appear in chats and calls so they look professional, including the Student's photo for the staff linked to them. A student photo is a face picture of a young person, so it must not become visible to anyone who is signed in.

## Decision
- Coordinators, Supervisors and OJT Advisors upload, change and remove their own Profile Photo on the web and desktop Settings page. Super Admin has none. Students keep using the mobile app.
- The same private bucket, path and limits are used for every role (JPEG, 2 MB, 512 px square made in the browser). The bucket stays private.
- One SQL function, `profile_photo_visible_to(owner, viewer)`, decides who may read a photo. The storage read policy and every screen use it, so web and mobile cannot disagree. A viewer may read the owner's photo when they are the owner, or are linked to them by: an Eligible Coordinator–Supervisor Pair or an existing Conversation; an active Advisor–advisee link; an active Student placement with that Supervisor or Coordinator; or membership of the same department group chat. When the Advisor–Supervisor chat ships, that pair is added to the function.
- Screens fetch short-lived signed URLs for the people shown, in one batch, and fall back to the initial when there is no photo or no link.
- Writes go through a rate-limited server route (existing `avatar_upload` limit); direct writes stay blocked.
- A user can remove their own photo. The Super Admin can remove any photo (a server action that deletes the file and writes an audit entry) but has no routine way to browse them.
- The function answers only for the signed-in caller (`auth.uid()` must equal the viewer), so it cannot be used to probe who is linked to whom.
- No automatic image moderation.

## Consequences
- Photos are never reachable by a guessable URL; a new link rule means changing one function.
- The read policy runs per file, so the function must be cheap and indexed; a batch endpoint avoids one lookup per message in group chat.
- Signed URLs expire, so a screen left open for hours shows the initial until it refreshes.
- Removing a person's link (placement ends) hides their photo from the former counterpart on the next refresh; read-only history keeps the initial.

## Alternatives Considered
- **Public bucket with random file names:** simplest and fastest, but a leaked or shared link exposes a student's face for ever. Rejected.
- **Visible to every signed-in user:** easy, but wider than any chat link. Rejected.
- **Copy the photo path into `users`:** a column to keep in sync for a path that is already fixed. Rejected.
