import { PDFDocument, StandardFonts, type PDFImage } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  HTE_EVALUATION_SECTIONS, TRAINEE_EVALUATION_SECTIONS, programWording, scoreHteEvaluation,
  type HteCriterion, type HteRatings,
} from '@ojt/shared';
import { H, INK, latin1, M, MUTED, RULE, Sheet, W, manilaLongDate } from '@/src/lib/requirementPdfs';

// Filled-in copies of the two ICS evaluation forms, laid out like the paper originals. Built on demand from the saved
// record, so nothing is stored. One A4 page each.
// shortcut: Helvetica is Latin-1 only (see requirementPdfs); long text is cut to a fixed number of lines instead of
// spilling onto a second page; upgrade if recommendations ever need more room.

const FOOTER = ['(028) 395-9731  colegiodemontalban.official@gmail.com / pnm.edu.ph / portal.pnm.edu.ph', 'THE PIONEER LUC IN THE PROVINCE OF RIZAL'];
const MAX_TEXT_LINES = 6;

/** The CDM seal, if it can be read (public files are not always on the server's disk); the header is text only without it. */
async function loadSeal(doc: PDFDocument): Promise<PDFImage | null> {
  try { return await doc.embedPng(await readFile(path.join(process.cwd(), 'public', 'logo.png'))); } catch { return null; }
}

async function newFormSheet(institute: string, title: string, subtitle?: string) {
  const doc = await PDFDocument.create();
  const s = new Sheet(doc, doc.addPage([W, H]), await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  const seal = await loadSeal(doc);
  if (seal) s.page.drawImage(seal, { x: M, y: H - M - 52, width: 52, height: 52 });
  s.para('Colegio de Montalban', { size: 16, bold: true, center: true });
  s.para('Kasiglahan Village, San Jose, Rodriguez, Rizal', { size: 8.5, center: true, color: MUTED });
  s.para(institute, { size: 12, bold: true, center: true });
  s.y = Math.min(s.y, H - M - 56);
  s.rule(6);
  s.para(title, { size: 12, bold: true, center: true, gap: subtitle ? 0 : 6 });
  if (subtitle) s.para(subtitle, { size: 8.5, center: true, color: MUTED, gap: 6 });
  return s;
}

const labelled = (s: Sheet, label: string, value: string, x = M, width = W - 2 * M - (x - M)) => {
  s.room(14);
  s.y -= 13;
  s.page.drawText(`${label}`, { x, y: s.y, size: 9, font: s.bold, color: INK });
  const offset = s.bold.widthOfTextAtSize(label, 9) + 5;
  const [line = ''] = s.wrap(value || '-', 9, width - offset);
  s.page.drawText(line, { x: x + offset, y: s.y, size: 9, font: s.font, color: INK });
};

const dateRange = (start: string | null, end: string | null) => {
  const f = (d: string) => manilaLongDate(new Date(`${d}T00:00:00+08:00`));
  return start ? `${f(start)} - ${end ? f(end) : 'present'}` : '-';
};

type Row = { criterion: HteCriterion; points: number };

/** Criteria table: Max. Rating and Rating columns, one heading per section, then the total. */
function criteriaTable(s: Sheet, sections: { id: string; title: string; criteria: HteCriterion[] }[], rows: Map<string, Row>, total: number) {
  const maxX = W - M - 70, ratingX = W - M - 22;
  s.room(34);
  s.y -= 22;
  s.page.drawText('Criteria', { x: M + 150, y: s.y, size: 9, font: s.bold, color: INK });
  s.page.drawText('Max.', { x: maxX - 4, y: s.y + 9, size: 8, font: s.bold, color: INK });
  s.page.drawText('Rating', { x: maxX - 6, y: s.y, size: 8, font: s.bold, color: INK });
  s.page.drawText('Rating', { x: ratingX - 12, y: s.y, size: 8, font: s.bold, color: INK });
  for (const section of sections) {
    s.room(30);
    s.y -= 16;
    s.page.drawText(`${section.id}. ${section.title.toUpperCase()}`, { x: M, y: s.y, size: 9, font: s.bold, color: INK });
    section.criteria.forEach((criterion, i) => {
      s.room(15);
      s.y -= 14.5;
      const [text = ''] = s.wrap(`${i + 1}. ${criterion.text}`, 8.8, maxX - M - 28);
      s.page.drawText(text, { x: M + 14, y: s.y, size: 8.8, font: s.font, color: INK });
      s.page.drawText(`${criterion.weight} %`, { x: maxX + 6, y: s.y, size: 8.8, font: s.bold, color: INK });
      const points = String(rows.get(criterion.id)?.points ?? '');
      s.page.drawText(points, { x: ratingX - s.font.widthOfTextAtSize(points, 8.8) / 2, y: s.y, size: 8.8, font: s.bold, color: INK });
      s.page.drawLine({ start: { x: ratingX - 16, y: s.y - 2 }, end: { x: ratingX + 16, y: s.y - 2 }, thickness: 0.5, color: RULE });
    });
  }
  s.y -= 18;
  s.page.drawText('Total Rating:', { x: maxX - 60, y: s.y, size: 9.5, font: s.bold, color: INK });
  s.page.drawText('100 %', { x: maxX + 6, y: s.y, size: 9.5, font: s.bold, color: INK });
  const t = String(total);
  s.page.drawText(t, { x: ratingX - s.bold.widthOfTextAtSize(t, 9.5) / 2, y: s.y, size: 9.5, font: s.bold, color: INK });
}

/** At most MAX_TEXT_LINES wrapped lines, the last one ending in "..." when cut. */
function boxedText(s: Sheet, text: string) {
  const lines = s.wrap(text.trim() || 'None.', 9.5, W - 2 * M);
  const shown = lines.slice(0, MAX_TEXT_LINES);
  if (lines.length > MAX_TEXT_LINES) shown[MAX_TEXT_LINES - 1] = `${shown[MAX_TEXT_LINES - 1].slice(0, -3)}...`;
  for (const line of shown) { s.room(14); s.y -= 13; s.page.drawText(line, { x: M, y: s.y, size: 9.5, font: s.font, color: INK }); }
  s.y -= 4;
  s.rule(2);
}

function certification(s: Sheet, name: string, caption: string, dateLine?: string) {
  s.y -= 6;
  s.para('Certified True and Correct:', { size: 9, gap: 4 });
  s.room(44);
  s.y -= 30;
  s.page.drawText(latin1(name), { x: M + 6, y: s.y + 3, size: 10, font: s.bold, color: INK });
  s.page.drawLine({ start: { x: M, y: s.y }, end: { x: M + 230, y: s.y }, thickness: 0.8, color: INK });
  s.y -= 11;
  s.page.drawText(caption, { x: M, y: s.y, size: 8.5, font: s.font, color: INK });
  if (dateLine) { s.y -= 14; s.page.drawText(dateLine, { x: M, y: s.y, size: 9, font: s.font, color: INK }); }
}

function footer(s: Sheet) {
  s.page.drawLine({ start: { x: M, y: 46 }, end: { x: W - M, y: 46 }, thickness: 0.8, color: RULE });
  FOOTER.forEach((line, i) => {
    const font = i ? s.bold : s.font;
    s.page.drawText(line, { x: (W - font.widthOfTextAtSize(line, 7.5)) / 2, y: 34 - i * 10, size: 7.5, font, color: MUTED });
  });
}

export interface TraineePdfInput {
  studentName: string; course: string | null; requiredHours: number | null; company: string;
  divisionAssigned: string; fieldOfTraining: string; startDate: string | null; endDate: string | null; totalHours: number;
  /** Points earned per criterion id A1..B10 (the evaluations.rubric_scores of the new form). */
  points: Record<string, number>; recommendations: string; supervisorName: string; evaluationDate: string;
}

/** "Evaluation Form for Practicum Trainees", filled in by the HTE Supervisor. */
export async function buildTraineeEvaluationPdf(input: TraineePdfInput): Promise<Uint8Array> {
  const wording = programWording(input.course, input.requiredHours);
  const s = await newFormSheet(wording.institute, 'EVALUATION FORM FOR PRACTICUM TRAINEES');
  s.para("PART I. (Student-Trainee's information)", { size: 9.5, bold: true });
  labelled(s, 'Name:', input.studentName);
  labelled(s, 'Program:', wording.programName);
  labelled(s, 'Company Name:', input.company);
  s.y -= 6;
  s.para('PART II. (To be filled up by the HTE Representative where the student is deployed)', { size: 9.5, bold: true, gap: 3 });
  s.para('Please provide an honest evaluation of the On-the-Job Trainee (OJT) based on his/her performance during the training period. Your feedback is valuable in helping us improve our OJT program and better prepare our students for the workforce.', { size: 8.8, gap: 2 });
  const rows = new Map<string, Row>();
  for (const sec of TRAINEE_EVALUATION_SECTIONS) for (const c of sec.criteria) rows.set(c.id, { criterion: c, points: input.points[c.id] ?? 0 });
  const total = Math.round([...rows.values()].reduce((sum, r) => sum + r.points, 0) * 100) / 100;
  criteriaTable(s, TRAINEE_EVALUATION_SECTIONS, rows, total);
  s.y -= 6;
  s.para("Recommendations for the Trainee's Further Growth:", { size: 9.5, bold: true });
  boxedText(s, input.recommendations);
  s.y -= 2;
  labelled(s, 'Division assigned:', input.divisionAssigned);
  labelled(s, 'Field of Training Given:', input.fieldOfTraining);
  labelled(s, 'Inclusive Dates of Training:', dateRange(input.startDate, input.endDate));
  labelled(s, 'Total no. of Hours rendered:', String(input.totalHours));
  certification(s, input.supervisorName, "Trainee's Supervisor (Signature over Printed Name)", `Date: ${manilaLongDate(new Date(`${input.evaluationDate}T00:00:00+08:00`))}`);
  footer(s);
  return s.doc.save();
}

export interface HtePdfInput {
  studentName: string; course: string | null; requiredHours: number | null; company: string;
  divisionAssigned: string; fieldOfTraining: string; startDate: string | null; endDate: string | null; totalHours: number;
  ratings: HteRatings; comments: string; submittedAt: string;
}

/** "Evaluation of Host Training Establishment (HTE)", filled in by the student-trainee. */
export async function buildHteEvaluationPdf(input: HtePdfInput): Promise<Uint8Array> {
  const wording = programWording(input.course, input.requiredHours);
  const s = await newFormSheet(wording.institute, 'Evaluation of Host Training Establishment (HTE)', '(To be accomplished by the Student-Trainee after completion of the On-the-Job Training)');
  s.para('PART I. Student Information', { size: 9.5, bold: true });
  labelled(s, 'Name:', input.studentName);
  labelled(s, 'Program:', wording.programName);
  labelled(s, 'Company Name:', input.company);
  labelled(s, 'Division/Department assigned:', input.divisionAssigned);
  labelled(s, 'Field of Training Given:', input.fieldOfTraining);
  labelled(s, 'Inclusive Dates of Training:', dateRange(input.startDate, input.endDate));
  labelled(s, 'Total no. of Hours rendered:', String(input.totalHours));
  s.y -= 6;
  s.para('PART II. Evaluation of Host Training Establishment (HTE)', { size: 9.5, bold: true, gap: 3 });
  s.para('Please provide your honest feedback regarding your overall training experience. Your insights will help improve our partnerships and ensure quality placements for future OJT students.', { size: 8.8, gap: 2 });
  const rows = new Map<string, Row>();
  for (const sec of HTE_EVALUATION_SECTIONS) for (const c of sec.criteria) rows.set(c.id, { criterion: c, points: (c.weight * (input.ratings[c.id] ?? 0)) / 5 });
  criteriaTable(s, HTE_EVALUATION_SECTIONS, rows, scoreHteEvaluation(input.ratings));
  s.y -= 6;
  s.para("PART III. Student's Comments / Recommendations", { size: 9.5, bold: true });
  s.para('Please provide your suggestions or feedback for improving the OJT experience:', { size: 8.8 });
  boxedText(s, input.comments);
  certification(s, input.studentName, "Student-Trainee's Signature over Printed Name", `Date: ${manilaLongDate(new Date(input.submittedAt))}`);
  footer(s);
  return s.doc.save();
}
