import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { LOGO_PNG_BASE64 } from './pdfLogos';
import { programWording, type PlacementDetails, type ResumeInput } from '@ojt/shared';

// Unsigned, pre-filled PDFs for the pre-deployment requirements (ADR 0012). Pure: no network, no storage.
// shortcut: Helvetica is WinAnsi only, so other characters print as "?"; embed a Unicode font if names need it.
export const latin1 = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

export const W = 595.28, H = 841.89, M = 48, BOTTOM = 56;
export const INK = rgb(0.1, 0.1, 0.15), MUTED = rgb(0.35, 0.37, 0.43), RULE = rgb(0.6, 0.6, 0.65);

export const manilaLongDate = (date = new Date()) =>
  date.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: 'long', day: 'numeric' });

export interface StudentFacts { fullName: string; email: string; studentNumber: string; course: string; yearLevel: number; requiredHours: number | null }

export class Sheet {
  y = H - M;
  constructor(readonly doc: PDFDocument, readonly page: PDFPage, readonly font: PDFFont, readonly bold: PDFFont) {}

  /** Throws instead of letting content run off the page. */
  room(height: number) {
    if (this.y - height < BOTTOM) throw new Error('PDF_TOO_LONG');
  }

  wrap(text: string, size: number, width: number, font = this.font): string[] {
    const lines: string[] = [];
    for (const paragraph of latin1(text).split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
        if (line) lines.push(line);
        line = word;
      }
      lines.push(line);
    }
    return lines;
  }

  /** Wrapped paragraph at x, moving down. */
  para(text: string, o: { size?: number; bold?: boolean; x?: number; width?: number; gap?: number; color?: ReturnType<typeof rgb>; center?: boolean } = {}) {
    const size = o.size ?? 10, x = o.x ?? M, width = o.width ?? W - M - x;
    const font = o.bold ? this.bold : this.font;
    const lines = this.wrap(text, size, width, font);
    const lead = size * 1.35;
    this.room(lines.length * lead + (o.gap ?? 0));
    for (const line of lines) {
      this.y -= lead;
      const dx = o.center ? (width - font.widthOfTextAtSize(line, size)) / 2 : 0;
      this.page.drawText(line, { x: x + dx, y: this.y, size, font, color: o.color ?? INK });
    }
    this.y -= o.gap ?? 0;
  }

  rule(gap = 6) {
    this.y -= gap;
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.8, color: RULE });
    this.y -= gap;
  }

  /** Blank signature line with a caption; no signatory name is ever printed. */
  signature(x: number, width: number, caption: string) {
    this.room(34);
    this.y -= 26;
    this.page.drawLine({ start: { x, y: this.y }, end: { x: x + width, y: this.y }, thickness: 0.8, color: INK });
    this.y -= 11;
    this.page.drawText(latin1(caption), { x, y: this.y, size: 8, font: this.font, color: MUTED });
  }
}

/** CDM seal left, institute seal right (none when the institute is not ICS or IBE). Shared by every generated PDF so the mapping lives in one place. */
export async function drawHeaderSeals(sheet: Sheet, institute: string, size: number) {
  const top = sheet.y;
  const seal = async (b64: string, x: number) => sheet.page.drawImage(await sheet.doc.embedPng(Buffer.from(b64, 'base64')), { x, y: top - size, width: size, height: size });
  await seal(LOGO_PNG_BASE64.cdm, M);
  if (/business/i.test(institute)) await seal(LOGO_PNG_BASE64.ibe, W - M - size);
  else if (/computing|computer/i.test(institute)) await seal(LOGO_PNG_BASE64.ics, W - M - size);
}

async function newSheet(institute: string) {
  const doc = await PDFDocument.create();
  const sheet = new Sheet(doc, doc.addPage([W, H]), await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  // Text stays centred between the seals.
  const LOGO = 54, top = sheet.y;
  await drawHeaderSeals(sheet, institute, LOGO);
  sheet.para('Colegio de Montalban', { size: 17, bold: true, center: true, x: M + LOGO + 8, width: W - 2 * (M + LOGO + 8) });
  sheet.para('Kasiglahan Village, San Jose, Rodriguez, Rizal', { size: 9, center: true, color: MUTED, x: M + LOGO + 8, width: W - 2 * (M + LOGO + 8) });
  sheet.para(institute, { size: 13, bold: true, center: true, x: M + LOGO + 8, width: W - 2 * (M + LOGO + 8) });
  sheet.y = Math.min(sheet.y, top - LOGO);
  sheet.rule(8);
  return sheet;
}

const heading = (s: Sheet, label: string) => { s.y -= 6; s.para(label, { size: 10, bold: true, gap: 2 }); };

function field(s: Sheet, label: string, value: string, x: number, width: number, top: number) {
  s.page.drawText(label, { x, y: top, size: 7.5, font: s.bold, color: MUTED });
  const lines = s.wrap(value || '-', 10, width);
  lines.slice(0, 2).forEach((line, i) => s.page.drawText(line, { x, y: top - 11 - i * 12, size: 10, font: s.font, color: INK }));
  return lines.length > 1 ? 36 : 24;
}

/** One-page A4 resume from registration data plus the resume details. Throws PDF_TOO_LONG if it cannot fit. */
export async function buildResumePdf(student: StudentFacts, resume: ResumeInput): Promise<Uint8Array> {
  const wording = programWording(student.course, student.requiredHours);
  const s = await newSheet(wording.institute);
  s.para('RESUME', { size: 15, bold: true, gap: 2 });
  s.para(student.fullName, { size: 13, bold: true, gap: 4 });

  heading(s, '[A] PERSONAL PARTICULARS');
  const half = (W - 2 * M) / 2 - 8;
  const rows: Array<[[string, string], [string, string] | null]> = [
    [['HOME ADDRESS', resume.address], null],
    [['MOBILE NUMBER', resume.mobile_number], ['EMAIL', student.email]],
    [['PROGRAM', wording.programName], ['YEAR LEVEL / STUDENT NO.', `${student.yearLevel} / ${student.studentNumber}`]],
  ];
  for (const [left, right] of rows) {
    s.room(40);
    const top = s.y - 10;
    const used = Math.max(field(s, left[0], left[1], M, right ? half : W - 2 * M, top), right ? field(s, right[0], right[1], M + half + 16, half, top) : 0);
    s.y -= used + 4;
  }

  heading(s, '[B] ACADEMIC BACKGROUND');
  const cols = [M, M + 110, M + 290, W - M - 78];
  s.room(16);
  s.y -= 12;
  ['LEVEL', 'INSTITUTION ATTENDED', 'ADDRESS', 'YEAR GRADUATED'].forEach((label, i) => s.page.drawText(label, { x: cols[i], y: s.y, size: 7.5, font: s.bold, color: MUTED }));
  for (const row of resume.education) {
    const cells = [row.level, row.school, row.address, row.year_graduated || '-'];
    const wrapped = cells.map((c, i) => s.wrap(c, 9, (cols[i + 1] ?? W - M) - cols[i] - 8));
    const lines = Math.min(3, Math.max(...wrapped.map(w => w.length)));
    s.room(lines * 11 + 6);
    s.y -= 13;
    wrapped.forEach((w, i) => w.slice(0, 3).forEach((line, j) => s.page.drawText(line, { x: cols[i], y: s.y - j * 11, size: 9, font: s.font, color: INK })));
    s.y -= (lines - 1) * 11;
  }
  s.y -= 4;
  s.para(`College: ${wording.programName}, Colegio de Montalban (current)`, { size: 9, gap: 4 });

  heading(s, '[C] SKILLS, TRAINING AND CERTIFICATIONS');
  s.para('Skills', { size: 8, bold: true, color: MUTED });
  s.para(resume.skills, { size: 9.5, gap: 4 });
  if (resume.certifications) {
    s.para('Projects / training and certifications', { size: 8, bold: true, color: MUTED });
    s.para(resume.certifications, { size: 9.5, gap: 4 });
  }

  s.y -= 6;
  s.para('I certify that the foregoing information is true and correct, made in good faith and verified by me to the best of my knowledge and belief.', { size: 8.5, gap: 2 });
  s.signature(M, 220, 'Signature above printed name / date');
  return s.doc.save();
}

/** Unsigned Endorsement Letter draft addressed to the company supervisor from Step 2. Blank signature line, no signatory. */
export async function buildEndorsementDraftPdf(student: StudentFacts, placement: PlacementDetails, date = new Date()): Promise<Uint8Array> {
  const w = programWording(student.course, student.requiredHours);
  const s = await newSheet(w.institute);
  s.para('ENDORSEMENT LETTER', { size: 12, bold: true, center: true, gap: 10 });
  s.para(`Date: ${manilaLongDate(date)}`, { bold: true, gap: 12 });
  for (const line of [placement.supervisor_name, placement.position, placement.company_name, placement.address]) s.para(line, { bold: true });
  s.y -= 12;
  s.para('Peace and Goodwill!', { gap: 8 });
  s.para(`May we request from your good office to allow ${student.fullName}, a bonafide student of our institution and currently enrolled in the course PRAC 101: PRACTICUM under the ${w.programName.toUpperCase()} program of the ${w.institute}.`, { gap: 8 });
  s.para(`As an integral part of their curriculum and which is a basic requirement for obtaining a Bachelor's Degree, we require our students to undergo ${w.hours} hours of practicum with public/private agencies in a field related to their program. It is our view that such training would be the application of the discussed theories in the classroom.`, { gap: 8 });
  s.para('We shall highly appreciate it if you could accommodate the student in your office/company as soon as possible. We will furnish you with the necessary evaluation form to have feedback on the student\'s performance in the practicum.', { gap: 8 });
  s.para('Attached herewith are the student/trainee Resume and Certificate of Registration (COR), to serve as a proof of enrolment.', { gap: 8 });
  s.para('Thank you in advance for your consideration and favorable actions concerning this matter.', { gap: 16 });
  s.para('Sincerely,', { gap: 2 });
  s.signature(M, 240, 'Signature over printed name');
  s.para(`Program Chair / OJT Coordinator, ${w.institute}`, { size: 9, color: MUTED });
  return s.doc.save();
}

/** Unsigned Consent and Waiver of Liability draft. Training period is left blank: the schedule is set later. */
export async function buildWaiverDraftPdf(student: StudentFacts, placement: PlacementDetails | null): Promise<Uint8Array> {
  const w = programWording(student.course, student.requiredHours);
  const s = await newSheet(w.institute);
  s.para('CONSENT AND WAIVER OF LIABILITY FORM', { size: 12, bold: true, center: true, gap: 8 });
  s.para(`STUDENT INTERNSHIP (${w.programName.toUpperCase()})`, { size: 10, bold: true, gap: 4 });
  s.para(`This document confirms consent for the student to participate in the required On-the-Job Training (OJT) for the ${w.programName} program.`, { gap: 8 });
  s.para('1. Consent to Participate', { bold: true, gap: 2 });
  s.para('I, the undersigned (Parent / Guardian / Student), certify that I am allowing the student named below to go on an internship in partial fulfillment of the requirements of the program.', { gap: 6 });
  s.para(`Student's Full Name: ${student.fullName}`, { gap: 2 });
  s.para('OJT Training Period: ______________________ to ______________________', { gap: 2 });
  s.para(`Host Training Establishment (HTE): ${placement?.company_name ?? '______________________________'}`, { gap: 8 });
  s.para('I also understand and agree that the student may be required to participate in fieldwork, off-site assignments, or work-from-home arrangements as the assigned tasks may require.', { gap: 6 });
  s.para('It is fully understood that the student will strictly follow all policies and guidelines set by Colegio de Montalban and abide by the rules and regulations, safety protocols, and instructions imposed by the HTE supervisor/staff-in-charge.', { gap: 10 });
  s.para('2. Waiver of Liability', { bold: true, gap: 2 });
  s.para('I fully agree to waive and release Colegio de Montalban (CdM), its faculty and staff, as well as the Host Training Establishment (HTE) and its supervisor/staff-in-charge, from any and all claims of liability, including financial responsibility, for any personal injury, property damage, illness, or unfortunate incident that may occur during the duration of the internship, except in cases of gross negligence or willful misconduct on the part of the HTE or CdM.', { gap: 12 });
  const colW = (W - 2 * M - 24) / 2;
  s.room(60);
  const top = s.y;
  for (const [i, label] of ['Student Name & Signature', 'Parent/Guardian Name & Signature (if student is below 18)'].entries()) {
    const x = M + i * (colW + 24);
    s.y = top;
    s.signature(x, colW, label);
  }
  s.y -= 14;
  s.para('Date: ____________________', { size: 9 });
  return s.doc.save();
}
