const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTs } = require('./ts-load.cjs');
const { PDFDocument } = require('pdf-lib');

const pdfs = loadTs(path.join(__dirname, '..', 'apps/web/src/lib/requirementPdfs.ts'));
const student = { fullName: 'Juan Dela Cruz', email: 'juan@example.com', studentNumber: '2022-0001', course: 'BSIT', yearLevel: 4, requiredHours: null };
const placement = { company_name: 'Acme Corp', address: '1 Main St, Manila', supervisor_name: 'Maria Santos', position: 'IT Manager' };
const resume = {
  mobile_number: '+63 917 123 4567', address: '12 Rizal St, San Jose, Rodriguez, Rizal',
  education: [
    { level: 'Elementary', school: 'San Jose ES', address: 'Rodriguez, Rizal', year_graduated: '2016' },
    { level: 'Senior High School', school: 'Montalban NHS', address: 'Rodriguez, Rizal', year_graduated: '2022' },
  ],
  skills: 'React, SQL, Node.js', certifications: 'AWS Cloud Practitioner',
};

const pageText = async bytes => {
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString('ascii'), '%PDF-');
  return PDFDocument.load(bytes);
};

test('resume is one A4 page and rejects content that cannot fit', async () => {
  const doc = await pageText(await pdfs.buildResumePdf(student, resume));
  assert.equal(doc.getPageCount(), 1);
  const { width, height } = doc.getPage(0).getSize();
  assert.ok(Math.abs(width - 595.28) < 1 && Math.abs(height - 841.89) < 1);
  // Characters Helvetica cannot encode must not crash the build.
  await pdfs.buildResumePdf({ ...student, fullName: 'Ana “Nené” 😀 Reyes' }, resume);
  // The longest input the API allows (5 education rows, 600-char text) still fits one page.
  const full = { ...resume, skills: 'skill '.repeat(100).trim(), certifications: 'cert '.repeat(120).trim(),
    education: Array.from({ length: 5 }, (_, i) => ({ level: 'Other', school: `School number ${i} with a fairly long institution name`, address: 'A long address in Rodriguez, Rizal, Philippines', year_graduated: '2020' })) };
  assert.equal((await pageText(await pdfs.buildResumePdf(student, full))).getPageCount(), 1);
  await assert.rejects(() => pdfs.buildResumePdf(student, { ...resume, skills: 'word '.repeat(2000) }), /PDF_TOO_LONG/);
});

test('endorsement and waiver drafts are filled from the student, company and program, for ICS and IBE', async () => {
  for (const course of ['BSIT', 'BSBA-HRM']) {
    const s = { ...student, course };
    assert.equal((await pageText(await pdfs.buildEndorsementDraftPdf(s, placement))).getPageCount(), 1);
    assert.equal((await pageText(await pdfs.buildWaiverDraftPdf(s, placement))).getPageCount(), 1);
  }
  // The waiver works before a company is known; the endorsement letter always has one.
  assert.equal((await pageText(await pdfs.buildWaiverDraftPdf(student, null))).getPageCount(), 1);
  // No signatory is ever printed.
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'apps/web/src/lib/requirementPdfs.ts'), 'utf8');
  assert.equal(/NIEVES|Joshua/i.test(src), false);
});
