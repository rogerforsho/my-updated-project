'use server';

import { getTrustedActor } from '@/src/lib/trusted-actor';
import { buildIceServers, fetchCloudflareIceServers, videoCallErrorMessage, videoCallsEnabled, type IceServer } from '@/src/lib/video-calls';
import type { AppResult, VideoCallState } from '@ojt/shared';

// Every function runs the database function as the signed-in user, so auth.uid(), the pair rule and RLS decide
// access; this layer only adds the feature flag and a role check (Coordinator and Supervisor only, ADR 0014).
// shortcut: no per-user rate limit action; the one-open-call rule bounds requests, and edge IP limiting covers the rest.
// Add a rate-limit action (needs a claim_auth_rate_limit migration) if abuse shows up.

export interface VideoCallSummary { call_id: string; conversation_id: string; state: VideoCallState; room_id: string }
export interface VideoCallRoom { call_id: string; room_id: string; state: VideoCallState; peer_user_id: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code: 'FORBIDDEN' | 'VALIDATION_FAILURE' | 'SERVER_FAILURE', message: string): AppResult<never> => ({ data: null, error: { code, message } });

type StaffActor = { denied: AppResult<never> } | { denied?: undefined; supabase: Awaited<ReturnType<typeof getTrustedActor>>['supabase']; user: { id: string } };

async function staffActor(): Promise<StaffActor> {
  if (!videoCallsEnabled()) return { denied: fail('FORBIDDEN', 'Video calls are not available yet.') };
  const { supabase, user, profile } = await getTrustedActor();
  if (!user || (profile?.role !== 'Coordinator' && profile?.role !== 'Supervisor'))
    return { denied: fail('FORBIDDEN', 'Only OJT Coordinators and Supervisors can use video calls.') };
  return { supabase, user };
}

function validTime(value: string | null | undefined) {
  if (value == null) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
}

/** Start now (no time) or request a scheduled call (ISO time). */
export async function requestVideoCall(input: { counterpartUserId: string; scheduledFor?: string | null }): Promise<AppResult<VideoCallSummary>> {
  const actor = await staffActor();
  if (actor.denied) return actor.denied;
  const scheduledFor = validTime(input?.scheduledFor);
  if (!UUID.test(String(input?.counterpartUserId)) || scheduledFor === undefined) return fail('VALIDATION_FAILURE', 'Choose a person and a valid time.');
  const { data, error } = await actor.supabase.rpc('request_video_call', { p_counterpart_user_id: input.counterpartUserId, p_scheduled_for: scheduledFor });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return fail('SERVER_FAILURE', videoCallErrorMessage(error));
  return { data: row as VideoCallSummary, error: null };
}

export async function respondVideoCall(input: { callId: string; action: 'accept' | 'decline' | 'propose'; scheduledFor?: string | null }): Promise<AppResult<VideoCallState>> {
  const actor = await staffActor();
  if (actor.denied) return actor.denied;
  const scheduledFor = validTime(input?.scheduledFor);
  if (!UUID.test(String(input?.callId)) || !['accept', 'decline', 'propose'].includes(input?.action) || scheduledFor === undefined)
    return fail('VALIDATION_FAILURE', 'That response is not valid.');
  const { data, error } = await actor.supabase.rpc('respond_video_call', { p_call_id: input.callId, p_action: input.action, p_scheduled_for: scheduledFor });
  if (error || typeof data !== 'string') return fail('SERVER_FAILURE', videoCallErrorMessage(error));
  return { data: data as VideoCallState, error: null };
}

export async function cancelVideoCall(callId: string): Promise<AppResult<VideoCallState>> {
  const actor = await staffActor();
  if (actor.denied) return actor.denied;
  if (!UUID.test(String(callId))) return fail('VALIDATION_FAILURE', 'That video call is not valid.');
  const { data, error } = await actor.supabase.rpc('cancel_video_call', { p_call_id: callId });
  if (error || typeof data !== 'string') return fail('SERVER_FAILURE', videoCallErrorMessage(error));
  return { data: data as VideoCallState, error: null };
}

/** Join (answer, or open a scheduled call). Returns the signalling room and fresh ICE servers for this user. */
export async function joinVideoCall(callId: string): Promise<AppResult<VideoCallRoom & { iceServers: IceServer[] }>> {
  const actor = await staffActor();
  if (actor.denied) return actor.denied;
  if (!UUID.test(String(callId))) return fail('VALIDATION_FAILURE', 'That video call is not valid.');
  const { data, error } = await actor.supabase.rpc('join_video_call', { p_call_id: callId });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return fail('SERVER_FAILURE', videoCallErrorMessage(error));
  const iceServers = (await fetchCloudflareIceServers()) ?? buildIceServers(actor.user.id);
  return { data: { ...(row as VideoCallRoom), iceServers }, error: null };
}

export async function endVideoCall(callId: string): Promise<AppResult<VideoCallState>> {
  const actor = await staffActor();
  if (actor.denied) return actor.denied;
  if (!UUID.test(String(callId))) return fail('VALIDATION_FAILURE', 'That video call is not valid.');
  const { data, error } = await actor.supabase.rpc('end_video_call', { p_call_id: callId });
  if (error || typeof data !== 'string') return fail('SERVER_FAILURE', videoCallErrorMessage(error));
  return { data: data as VideoCallState, error: null };
}
