import { mobileBffFailure, mobileBffPreamble } from '@/src/lib/mobile-bff';
import { getServiceClient } from '@/src/lib/supabase/service';
import { validateUploadedBytes } from '@/src/lib/uploadValidation';
import { recordAuditEvent } from '@/src/lib/audit';
import { loadRequirementContext, stepIdForType } from '@/src/lib/requirements-server';
import { BUNDLE_EXTENSIONS, BUNDLE_MAX_BYTES, FINAL_REPORT_MAX_BYTES, FINAL_REPORT_TYPE, GATEWAY_DOCUMENT_SPECS, RESUME_TYPE, STUDENT_REPORT_TYPES, WEEKLY_JOURNAL_MAX_BYTES, WEEKLY_JOURNAL_TYPE, canSubmitRequirement, checkPlacementDetails, getGatewayStatus } from '@ojt/shared';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const pre = await mobileBffPreamble(request, {
    beforeLimit: async (actor) => {
      const { data: completion, error: completionError } = await actor.supabase.from('certificates')
        .select('certificate_id').eq('student_id', actor.studentId).maybeSingle();
      if (completionError)
        return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not check OJT completion.' });
      if (completion)
        return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'Your OJT is completed. Academic records are read-only.' });
      return null;
    },
    limit: { action: 'report_submit', max: 10, windowSeconds: 3600 },
    body: { maxBytes: 16 * 1024, label: 'Report request' },
  });
  if (pre.response) return pre.response;
  const { actor, body: input } = pre;
  const reportType = typeof input.report_type === 'string' ? input.report_type.trim() : '';
  const filePath = typeof input.file_path === 'string' ? input.file_path.trim() : '';
  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : null;
  // The four requirement documents (ADR 0012) are accepted here in order; the resume is built by its own route.
  const isRequirement = GATEWAY_DOCUMENT_SPECS.some(spec => spec.name === reportType);
  if (reportType === RESUME_TYPE)
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Your resume is built in the app. Use Build Resume.' });
  if (!(STUDENT_REPORT_TYPES.includes(reportType) || isRequirement) || reportType.length > 100 || !filePath || filePath.length > 2048 ||
      (input.remarks != null && typeof input.remarks !== 'string') || (remarks && remarks.length > 2000))
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Report type and document are required.' });

  let details: Record<string, string> | null = null;
  if (isRequirement) {
    const ctx = await loadRequirementContext(actor.studentId);
    const stepId = stepIdForType(reportType);
    if (!ctx || !stepId) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not check your requirement steps.' });
    if (!canSubmitRequirement(ctx.steps, stepId)) {
      const step = ctx.steps.find(s => s.id === stepId);
      return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: step?.unlocked
        ? 'This document is already waiting for review or approved.' : 'Finish the earlier requirement steps first.' });
    }
    if (stepId === 'placement') {
      const placement = checkPlacementDetails(input.details);
      if (placement.error !== null) return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: placement.error });
      details = { ...placement.value };
    }
  } else {
    // Journals, incident reports and the final report wait for the gateway (approved documents only); placed students are exempt.
    const { data: approved, error: approvedError } = await actor.supabase.from('reports')
      .select('report_type').eq('student_id', actor.studentId).eq('status', 'approved');
    const { data: placed, error: placedError } = await actor.supabase.from('student_assignments')
      .select('assignment_id').eq('student_id', actor.studentId).eq('assignment_status', 'active').limit(1).maybeSingle();
    if (approvedError || placedError)
      return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not check your requirement steps.' });
    if (!placed && !getGatewayStatus(approved ?? []).isCleared)
      return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'Finish your pre-deployment requirements first. They must be approved by your OJT Coordinator.' });
  }

  // PDF only: links and other formats cannot be checked or merged into the compiled journals.
  const escapedUserId = actor.user.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isOwnedStoragePath = new RegExp(`^${escapedUserId}/reports/[0-9a-f-]{36}\\.pdf$`, 'i').test(filePath);
  if (!isOwnedStoragePath)
    return mobileBffFailure({ status: 403, code: 'FORBIDDEN', message: 'Upload a PDF file before submitting.' });

  const maxBytes = reportType === WEEKLY_JOURNAL_TYPE ? WEEKLY_JOURNAL_MAX_BYTES
    : reportType === FINAL_REPORT_TYPE ? FINAL_REPORT_MAX_BYTES : BUNDLE_MAX_BYTES;
  const { data: file, error: downloadError } = await actor.supabase.storage.from('private-documents').download(filePath);
  if (downloadError || !file)
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Upload the document again before submitting it.' });
  if (file.size > maxBytes) {
    await getServiceClient().storage.from('private-documents').remove([filePath]);
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: `PDF exceeds the ${maxBytes / (1024 * 1024)} MB limit for this document.` });
  }
  const fileName = filePath.split('/').at(-1) || '';
  const checked = validateUploadedBytes(new Uint8Array(await file.arrayBuffer()), fileName, file.type, BUNDLE_EXTENSIONS, maxBytes);
  if (checked.error || !checked.data) {
    await getServiceClient().storage.from('private-documents').remove([filePath]);
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: checked.error?.message || 'Document format is invalid.' });
  }

  const { data: report, error } = await getServiceClient().from('reports').insert({
    student_id: actor.studentId,
    report_type: reportType,
    file_path: filePath,
    status: 'submitted',
    remarks: remarks || null,
    ...(details ? { details } : {}),
  }).select('report_id').single();
  if (error || !report) {
    await getServiceClient().storage.from('private-documents').remove([filePath]);
    // The one-pending-per-requirement index refused a double tap.
    if (error?.code === '23505')
      return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'This document is already waiting for review.' });
    return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Failed to submit report document.' });
  }

  await recordAuditEvent({
    actor_user_id: actor.user.id,
    action: 'REPORT_SUBMITTED',
    entity_type: 'report',
    entity_id: report.report_id,
    details: { report_type: reportType, client: 'mobile' },
  });
  return Response.json({ data: null, error: null }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
