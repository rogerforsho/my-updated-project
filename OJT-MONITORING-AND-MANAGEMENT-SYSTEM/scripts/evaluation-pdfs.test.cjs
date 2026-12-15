const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTs } = require('./ts-load.cjs');
const { PDFDocument } = require('pdf-lib');

const webLib = name => path.join(__dirname, '..', 'apps/web/src/lib', name);
const pdfs = loadTs(webLib('evaluationPdfs.ts'), { '@/src/lib/requirementPdfs': loadTs(webLib('requirementPdfs.ts')) });

const traineeIds = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10'];
const points = Object.fromEntries(traineeIds.map(id => [id, id.startsWith('A') ? 8 : 4]));
const trainee = {
  studentName: 'Juan Dela Cruz', course: 'BSIT', requiredHours: null, company: 'Acme Corp',
  divisionAssigned: 'IT Department', fieldOfTraining: 'Web development', startDate: '2026-08-03', endDate: '2026-11-20', totalHours: 486,
  points, recommendations: 'Keep improving communication skills.', supervisorName: 'Maria Santos', evaluationDate: '2026-11-21',
};
const hte = {
  studentName: 'Juan Dela Cruz', course: 'BSIT', requiredHours: null, company: 'Acme Corp',
  divisionAssigned: 'IT Department', fieldOfTraining: 'Web development', startDate: '2026-08-03', endDate: null, totalHours: 486,
  ratings: Object.fromEntries(['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3', 'D1', 'D2'].map(k => [k, 4])),
  comments: 'Great placement.', submittedAt: '2026-11-22T03:00:00Z',
};

// Text drawn by pdf-lib is hex-encoded in the content stream, so read it back through the page's operators.
const textOf = async bytes => {
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1, 'one A4 page');
  const { width, height } = doc.getPage(0).getSize();
  assert.ok(Math.abs(width - 595.28) < 1 && Math.abs(height - 841.89) < 1);
  return Buffer.from(bytes).toString('latin1');
};

test('trainee evaluation PDF is one A4 page and survives unusual input', async () => {
  const bytes = await pdfs.buildTraineeEvaluationPdf(trainee);
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString('ascii'), '%PDF-');
  await textOf(bytes);
  await textOf(await pdfs.buildTraineeEvaluationPdf({ ...trainee, studentName: 'Ana “Nené” 😀 Reyes', recommendations: 'word '.repeat(2000) }));
  await textOf(await pdfs.buildTraineeEvaluationPdf({ ...trainee, course: 'BSBA-HRM', endDate: null }));
  if (process.env.EVAL_PDF_OUT) fs.writeFileSync(path.join(process.env.EVAL_PDF_OUT, 'trainee.pdf'), bytes);
});

test('HTE evaluation PDF is one A4 page and survives unusual input', async () => {
  const bytes = await pdfs.buildHteEvaluationPdf(hte);
  await textOf(bytes);
  await textOf(await pdfs.buildHteEvaluationPdf({ ...hte, comments: '', studentName: 'Ana “Nené” 😀 Reyes' }));
  await textOf(await pdfs.buildHteEvaluationPdf({ ...hte, comments: 'x '.repeat(3000), course: 'BSBA-HRM' }));
  if (process.env.EVAL_PDF_OUT) fs.writeFileSync(path.join(process.env.EVAL_PDF_OUT, 'hte.pdf'), bytes);
});

test('the PDF route reads through the signed-in user (RLS) and keeps HTE answers away from Supervisors', () => {
  const route = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/api/evaluations/[id]/pdf/route.ts'), 'utf8');
  assert.match(route, /getTrustedActor\(\)/);
  assert.match(route, /supabase\.from\('evaluations'\)/, 'trainee form is read with the user client');
  assert.match(route, /supabase\.from\('hte_evaluations'\)/, 'HTE form is read with the user client');
  assert.doesNotMatch(route, /getServiceClient/, 'the route itself never reads with the service role');
  assert.match(route, /type === 'trainee' \? profile\.role === 'Supervisor' \|\| profile\.role === 'Coordinator' : profile\.role === 'Coordinator'/);
});

test('evaluation forms print the institute seal next to the CDM seal, per department', async () => {
  const { PDFName } = require('pdf-lib');
  const images = async bytes => {
    const x = (await PDFDocument.load(bytes)).getPage(0).node.Resources().lookup(PDFName.of('XObject'));
    return x.keys().length;
  };
  for (const course of ['BSIT', 'BSBA-HRM']) {
    assert.equal(await images(await pdfs.buildTraineeEvaluationPdf({ ...trainee, course })), 2, course);
    assert.equal(await images(await pdfs.buildHteEvaluationPdf({ ...hte, course })), 2, course);
  }
});
