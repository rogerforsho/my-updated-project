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

/**
 * Cloudflare Realtime TURN: one HTTPS call returns STUN and TURN servers with short-lived credentials, so no relay of our own.
 * Returns null when it is not configured or the call fails; the caller then falls back to buildIceServers (STUN, or coturn).
 * ttl covers the longest call (a call nobody ends is closed after 2 hours) plus the join window, because the relay checks it on refresh.
 */
export async function fetchCloudflareIceServers(env: Env = process.env, fetchFn: typeof fetch = fetch, ttlSeconds = 14400): Promise<IceServer[] | null> {
  const keyId = env.VIDEO_CALL_CF_TURN_KEY_ID;
  const token = env.VIDEO_CALL_CF_TURN_API_TOKEN;
  if (!keyId || !token) return null;
  try {
    const res = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: ttlSeconds }),
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    });
    if (!res.ok) { console.error(`[video-calls] Cloudflare TURN credentials failed (${res.status})`); return null; }
    const { iceServers } = (await res.json()) as { iceServers?: unknown };
    const valid = Array.isArray(iceServers) && iceServers.length > 0 &&
      iceServers.every((s) => s && Array.isArray((s as IceServer).urls) && (s as IceServer).urls.length > 0);
    if (!valid) { console.error('[video-calls] Cloudflare TURN credentials had an unexpected shape'); return null; }
    return iceServers as IceServer[];
  } catch {
    console.error('[video-calls] Cloudflare TURN credentials request failed');
    return null;
  }
}
