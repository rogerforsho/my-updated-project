// Pure helpers for Video Calls (ADR 0014): feature flag, error wording, TURN credentials. No imports so tests can load it directly.
import { createHmac } from 'node:crypto';

type Env = Record<string, string | undefined>;

/** Calls stay hidden until the TURN relay exists and has been tested on real networks. */
export const videoCallsEnabled = (env: Env = process.env) => env.VIDEO_CALLS_ENABLED === 'true';

/** Turn a database error from the video call functions into wording a Coordinator or Supervisor can act on. */
export function videoCallErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  const message = error?.message ?? '';
  if (error?.code === '55006') return 'There is already an open video call in this conversation. Finish or cancel it first.';
  if (error?.code === '42501') return 'You cannot use video calls with this person right now.';
  if (error?.code === '55000' || error?.code === '22023') {
    // These are our own short, safe messages from the database functions.
    if (/^(This video call|This request|Choose a time|Invalid video call)/.test(message)) return message.endsWith('.') ? message : `${message}.`;
  }
  return 'The video call could not be updated. Please try again.';
}

export interface IceServer { urls: string | string[]; username?: string; credential?: string }

/**
 * ICE servers for one call. STUN is public; TURN uses coturn's REST scheme (`use-auth-secret`):
 * username = "<expiry>:<user id>", credential = base64(HMAC-SHA1(secret, username)). The credential expires with the
 * username, so it is only good for a few minutes and only after the server confirmed the caller is a participant.
 * shortcut: one shared secret for all users, rotate it by changing VIDEO_CALL_TURN_SECRET on both coturn and the app.
 */
export function buildIceServers(userId: string, env: Env = process.env, nowMs: number = Date.now(), ttlSeconds = 600): IceServer[] {
  const split = (value: string | undefined) => (value ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  const stun = split(env.VIDEO_CALL_STUN_URLS);
  const servers: IceServer[] = [{ urls: stun.length ? stun : ['stun:stun.l.google.com:19302'] }];
  const turn = split(env.VIDEO_CALL_TURN_URLS);
  const secret = env.VIDEO_CALL_TURN_SECRET;
  if (turn.length && secret) {
    const username = `${Math.floor(nowMs / 1000) + ttlSeconds}:${userId}`;
    servers.push({ urls: turn, username, credential: createHmac('sha1', secret).update(username).digest('base64') });
  }
  return servers;
}
