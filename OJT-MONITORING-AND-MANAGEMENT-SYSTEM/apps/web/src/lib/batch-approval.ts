type ApprovalResult = { error: { message: string } | null; data?: { advisorError?: string } | null };

export type BatchApprovalSummary = { approved: number; failed: number; advisorFailures: number; reasons: string[] };

/** Tallies the settled results of a batch approval, keeping the reason each failure gave. */
export function summarizeBatchApproval(results: PromiseSettledResult<ApprovalResult>[]): BatchApprovalSummary {
  let approved = 0;
  let advisorFailures = 0;
  const reasons = new Set<string>();
  for (const r of results) {
    if (r.status === 'rejected') reasons.add('The request failed. Please try again.');
    else if (r.value.error) reasons.add(r.value.error.message);
    else { approved++; if (r.value.data?.advisorError) advisorFailures++; }
  }
  return { approved, failed: results.length - approved, advisorFailures, reasons: Array.from(reasons) };
}

/** Success text only for what was approved; error text names why the rest were not. */
export function batchApprovalMessages(s: BatchApprovalSummary, total: number): { success: string; error: string } {
  const success = s.approved > 0
    ? `Approved ${s.approved} of ${total} registrations. Notifications were saved and emails queued for delivery.`
    : '';
  const error = s.failed > 0
    ? `${s.failed} of ${total} could not be approved: ${s.reasons.join(' ')}`
    : s.advisorFailures > 0
      ? `${s.advisorFailures} approved student(s) have no advisor yet. Assign them from the Advisors page.`
      : '';
  return { success, error };
}
