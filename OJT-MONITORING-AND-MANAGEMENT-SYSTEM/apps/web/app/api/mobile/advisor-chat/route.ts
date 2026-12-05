import { mobileBffFailure, mobileBffPreamble, isUuid } from '@/src/lib/mobile-bff';
import { getServiceClient } from '@/src/lib/supabase/service';

export const runtime = 'nodejs';

// A student replies to their own advisor. The student id comes from the session, never the request;
// post_advisor_message re-checks the active advisor link and only lets a student send plain messages.
export async function POST(request: Request) {
  const pre = await mobileBffPreamble(request, {
    limit: { action: 'advisor_message', max: 30, windowSeconds: 600 },
    body: { maxBytes: 8 * 1024, label: 'Message' },
  });
  if (pre.response) return pre.response;
  const { actor, body } = pre;
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (!content || content.length > 4000)
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Write a message up to 4000 characters.' });
  if (body.client_id != null && !isUuid(body.client_id))
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Invalid message id.' });
  const clientId = isUuid(body.client_id) ? body.client_id : null;

  const service = getServiceClient();
  const { data: student } = await service.from('students').select('student_id').eq('user_id', actor.user.id).maybeSingle();
  if (!student) return mobileBffFailure({ status: 403, code: 'FORBIDDEN', message: 'Your advisor chat is not available.' });
  const { error } = await service.rpc('post_advisor_message',
    { p_sender: actor.user.id, p_student_id: student.student_id, p_content: content, p_kind: 'message', p_client_id: clientId });
  if (error)
    return mobileBffFailure({
      status: error.code === '42501' ? 403 : 503, code: error.code === '42501' ? 'FORBIDDEN' : 'SERVER_FAILURE',
      message: error.code === '42501' ? 'You have no advisor assigned yet.' : 'Your message could not be sent.',
    });
  return Response.json({ data: null, error: null }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
