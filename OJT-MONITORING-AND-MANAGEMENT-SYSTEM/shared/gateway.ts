export interface GatewayDocumentSpec {
  id: string;
  name: string;
  /** Shown to the student when they pick this document type. */
  hint?: string;
}

export const RESUME_TYPE = 'OJT Resume';
export const PLACEMENT_FORM_TYPE = 'OJT Placement Form';
export const ENDORSEMENT_LETTER_TYPE = 'Endorsement Letter';
export const CONSENT_WAIVER_TYPE = 'Parent/Guardian Consent Waiver';

/** The four documents every student needs approved, in order, before proposing a schedule or being placed (ADR 0012). */
export const GATEWAY_DOCUMENT_SPECS: GatewayDocumentSpec[] = [
  { id: 'resume', name: RESUME_TYPE, hint: 'Built in the app from your registration details.' },
  { id: 'placement', name: PLACEMENT_FORM_TYPE, hint: 'Enter your company details, then upload the signed PDF.' },
  { id: 'endorsement', name: ENDORSEMENT_LETTER_TYPE, hint: 'Download the draft, have it signed, then upload the signed PDF.' },
  { id: 'waiver', name: CONSENT_WAIVER_TYPE, hint: 'Download the draft, have your parent or guardian sign it, then upload the signed PDF.' },
];

/** Before ADR 0012: four documents that still clear a student when all are approved, and stay reviewable. */
export const LEGACY_GATEWAY_DOCUMENT_SPECS: GatewayDocumentSpec[] = [
  { id: 'consent', name: CONSENT_WAIVER_TYPE },
  { id: 'medical', name: 'Medical Certificate' },
  { id: 'orientation', name: 'Pre-OJT Orientation Certificate' },
  { id: 'endorsement', name: ENDORSEMENT_LETTER_TYPE },
];

/** One PDF/DOCX holding every gateway document. Replaces the four separate uploads. */
export const PRE_DEPLOYMENT_BUNDLE_TYPE = 'Pre-deployment Requirements';
export const BUNDLE_MAX_BYTES = 25 * 1024 * 1024;
export const BUNDLE_EXTENSIONS = ['.pdf'] as const;

export function isBundleType(type: string): boolean {
  return type?.trim() === PRE_DEPLOYMENT_BUNDLE_TYPE;
}

/**
 * Pass approved reports only. Cleared by the four documents, one approved combined file (ADR 0010),
 * or the four legacy documents. `missing` always names the current four.
 */
export function getGatewayStatus(reports: Array<{ report_type: string }>) {
  const has = (specs: GatewayDocumentSpec[]) => specs.every(spec => reports.some(report => matchesDoc(report.report_type, spec.name)));
  const missing = GATEWAY_DOCUMENT_SPECS
    .filter(spec => !reports.some(report => matchesDoc(report.report_type, spec.name)))
    .map(spec => spec.name);
  if (reports.some(report => isBundleType(report.report_type)) || missing.length === 0 || has(LEGACY_GATEWAY_DOCUMENT_SPECS)) {
    return { isCleared: true, approvedCount: GATEWAY_DOCUMENT_SPECS.length, missing: [] as string[] };
  }
  return { isCleared: false, approvedCount: GATEWAY_DOCUMENT_SPECS.length - missing.length, missing };
}

export type RequirementState = 'locked' | 'pending' | 'for_review' | 'approved' | 'rejected';

export interface RequirementStep {
  id: string;
  name: string;
  state: RequirementState;
  /** Earlier steps are done enough for this one to be worked on. */
  unlocked: boolean;
  remarks: string | null;
  report_id: string | null;
}

/**
 * The four steps in order (ADR 0012). Pass every report of the student, any status. The latest row per
 * document decides the state, but an approved row is never replaced by a newer one.
 * Step 2 needs step 1 submitted; step 3 needs steps 1 and 2 approved; step 4 needs step 3 approved.
 */
export function getRequirementSteps(
  reports: Array<{ report_id?: string; report_type: string; status: string; submission_date?: string; remarks?: string | null }>,
): RequirementStep[] {
  const steps = GATEWAY_DOCUMENT_SPECS.map((spec): RequirementStep => {
    const rows = reports.filter(report => matchesDoc(report.report_type, spec.name));
    const row = rows.find(report => report.status === 'approved')
      ?? rows.reduce<(typeof rows)[number] | undefined>((latest, report) => !latest || (report.submission_date ?? '') > (latest.submission_date ?? '') ? report : latest, undefined);
    const state: RequirementState = !row ? 'pending'
      : row.status === 'approved' ? 'approved' : row.status === 'rejected' ? 'rejected' : 'for_review';
    return { id: spec.id, name: spec.name, state, unlocked: false, remarks: row?.remarks ?? null, report_id: row?.report_id ?? null };
  });
  const done = (i: number) => steps[i].state === 'approved';
  const sent = (i: number) => steps[i].state === 'approved' || steps[i].state === 'for_review';
  const open = [true, sent(0), done(0) && done(1), done(2)];
  steps.forEach((step, i) => {
    step.unlocked = open[i];
    if (!step.unlocked && step.state === 'pending') step.state = 'locked';
  });
  return steps;
}

/** The server and the app use this to accept a submission only when the step is open and has no pending or approved file. */
export function canSubmitRequirement(steps: RequirementStep[], id: string): boolean {
  const step = steps.find(s => s.id === id);
  return Boolean(step && step.unlocked && (step.state === 'pending' || step.state === 'rejected'));
}

export const WEEKLY_JOURNAL_TYPE = 'Weekly Journal';
/** One merged PDF of every approved Weekly Journal. Built by the server, not picked by the student. */
export const COMPILED_JOURNALS_TYPE = 'Compiled Weekly Journals';
export const FINAL_REPORT_TYPE = 'final_report';
/** A compiled draft of every weekly journal can be large; the private bucket allows 50 MB. */
export const FINAL_REPORT_MAX_BYTES = 45 * 1024 * 1024;
export const INCIDENT_REPORT_TYPE = 'Incident Report';

/**
 * What a student can pick in the Submit form. Daily Journal and Accomplishment Report are retired, and the four
 * pre-deployment requirements have their own ordered screen (ADR 0012), so the combined file is no longer offered.
 */
export const STUDENT_REPORT_TYPES = [
  WEEKLY_JOURNAL_TYPE,
  INCIDENT_REPORT_TYPE,
  FINAL_REPORT_TYPE,
];

/** Coordinator-reviewed: gateway credentials, the final report (clearance reads it) and the compiled journals. */
export function isCoordinatorReviewType(type: string): boolean {
  return type?.trim() === FINAL_REPORT_TYPE || type?.trim() === COMPILED_JOURNALS_TYPE || isBundleType(type)
    || GATEWAY_DOCUMENT_SPECS.some(spec => matchesDoc(type, spec.name)) || LEGACY_GATEWAY_DOCUMENT_SPECS.some(spec => matchesDoc(type, spec.name));
}

/** Legacy types stay here so pending old rows can still be decided; students can no longer submit them. */
export const LEGACY_SUPERVISOR_REPORT_TYPES = ['Daily Journal', 'Accomplishment Report'];

export const SUPERVISOR_REVIEW_REPORT_TYPES = [WEEKLY_JOURNAL_TYPE, ...LEGACY_SUPERVISOR_REPORT_TYPES];

export type ReportReviewer = 'Supervisor' | 'Coordinator';

/** Display label and reviewer for a stored report_type. Stored values are never renamed in the UI layer. */
export function describeReportType(type: string): { label: string; reviewer: ReportReviewer; legacy: boolean } {
  const t = type?.trim() ?? '';
  if (t === FINAL_REPORT_TYPE) return { label: 'Final Report', reviewer: 'Coordinator', legacy: false };
  if (t === COMPILED_JOURNALS_TYPE) return { label: COMPILED_JOURNALS_TYPE, reviewer: 'Coordinator', legacy: false };
  if (t.toLowerCase() === 'weekly progress') return { label: WEEKLY_JOURNAL_TYPE, reviewer: 'Supervisor', legacy: false };
  const supervisorType = SUPERVISOR_REVIEW_REPORT_TYPES.find(s => s.toLowerCase() === t.toLowerCase());
  if (supervisorType) return { label: supervisorType, reviewer: 'Supervisor', legacy: LEGACY_SUPERVISOR_REPORT_TYPES.includes(supervisorType) };
  // Incident Report rows are only a Coordinator follow-up; the Coordinator is notified on submit.
  return { label: t, reviewer: 'Coordinator', legacy: false };
}

export function reviewerHint(type: string): string {
  return describeReportType(type).reviewer === 'Supervisor'
    ? 'Goes to your HTE Supervisor for review.'
    : 'Goes to your OJT Coordinator for review.';
}

/** Weekly Journal files stay small; the cap keeps the compiled PDF under the bucket limit. */
export const WEEKLY_JOURNAL_MAX_BYTES = 3 * 1024 * 1024;

export function normalizeDocType(type: string): string {
  const t = type.toLowerCase().trim();
  if (t.includes('moa')) return type.trim();
  if (t.includes('resume') || t.includes('curriculum vitae')) return RESUME_TYPE;
  if (t.includes('placement form')) return PLACEMENT_FORM_TYPE;
  if (t.includes('orientation') && (t.includes('cert') || t.includes('pre-ojt') || t.includes('completion') || t.includes('pre ojt') || t.includes('orientation certificate'))) {
    return 'Pre-OJT Orientation Certificate';
  }
  if (t.includes('endorsement') || t.includes('acceptance') || t.includes('placement letter')) {
    return ENDORSEMENT_LETTER_TYPE;
  }
  if ((t.includes('student id') || t.includes('validated id') || t.includes('student identity') || t.includes('id card')) || (t === 'student id' || t === 'validated student id')) {
    return 'Validated Student ID';
  }
  if (t.includes('waiver') || t.includes('consent') || t.includes('parental')) {
    return CONSENT_WAIVER_TYPE;
  }
  if (t.includes('medical') || t.includes('health clearance') || t.includes('physical exam')) {
    return 'Medical Certificate';
  }
  return type.trim();
}

export function matchesDoc(submittedType: string, specName: string): boolean {
  if (!submittedType || !specName) return false;
  const normSubmitted = normalizeDocType(submittedType);
  const normSpec = normalizeDocType(specName);
  return normSubmitted.toLowerCase() === normSpec.toLowerCase();
}
