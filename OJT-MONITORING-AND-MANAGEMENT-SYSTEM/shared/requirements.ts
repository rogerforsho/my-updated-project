import { COURSE_DEPARTMENT, courseDepartment, programForCourse, resolveRequiredHours } from './courses';

/** Pure helpers for the four pre-deployment requirements (ADR 0012): wording, file names, input checks. */

export const INSTITUTE_NAMES = {
  ICS: 'Institute of Computing Studies',
  IBE: 'Institute of Business and Entrepreneurship',
} as const;

const PROGRAM_NAMES: Record<string, string> = {
  BSIT: 'Bachelor of Science in Information Technology',
  'BS-CPE': 'Bachelor of Science in Computer Engineering',
  'BSBA-HRM': 'Bachelor of Science in Business Administration major in Human Resource Management',
  BSENTREP: 'Bachelor of Science in Entrepreneurship',
};

/** Department, institute, program wording and hours for a student's course. Nothing here is BSIT-specific. */
export function programWording(course: string | null | undefined, requiredHours?: number | null) {
  const department = courseDepartment(course) ?? (programForCourse(course) ? COURSE_DEPARTMENT[programForCourse(course)!] : null);
  const program = programForCourse(course);
  return {
    department,
    institute: department ? INSTITUTE_NAMES[department] : 'Colegio de Montalban',
    programName: (program && PROGRAM_NAMES[program]) || (course ?? '').trim() || 'the student\'s program',
    hours: resolveRequiredHours(requiredHours, course),
  };
}

const DOC_FILE_NAMES: Record<string, string> = { resume: 'Resume', placement: 'Placement-Form', endorsement: 'Endorsement-Letter', waiver: 'Waiver' };

/** "Dela Cruz, Juan" gives DelaCruz and "Juan Santos" gives Santos; accents are dropped and only letters, digits and hyphens survive. */
export function lastNameOf(fullName: string): string {
  const name = fullName.trim();
  const last = name.includes(',') ? name.split(',')[0] : name.split(/\s+/).at(-1) ?? '';
  return last.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '') || 'Student';
}

/** LastName_ICS-OJT-Resume.pdf. Applied when the file is downloaded; stored paths stay UUIDs. */
export function requirementFileName(fullName: string, course: string | null | undefined, stepId: string): string {
  const department = programWording(course).department ?? 'ICS';
  return `${lastNameOf(fullName)}_${department}-OJT-${DOC_FILE_NAMES[stepId] ?? 'Document'}.pdf`;
}

export const EDUCATION_LEVELS = ['Elementary', 'Junior High School', 'Senior High School', 'Technical-Vocational', 'Other'] as const;
export const RESUME_LIMITS = { address: 300, school: 120, schoolAddress: 200, text: 600, education: 5 } as const;

export interface EducationEntry { level: string; school: string; address: string; year_graduated: string }
export interface ResumeInput { mobile_number: string; address: string; education: EducationEntry[]; skills: string; certifications: string }
/** Email and number are required on new forms; forms approved before they existed lack them. */
export interface PlacementDetails { company_name: string; address: string; supervisor_name: string; position: string; supervisor_email?: string; supervisor_number?: string }

type Checked<T> = { value: T; error: null } | { value: null; error: string };
const text = (v: unknown, max: number, min = 0): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length >= min && t.length <= max ? t : null;
};

export function checkResumeInput(input: Record<string, unknown>): Checked<ResumeInput> {
  const fail = (error: string): Checked<ResumeInput> => ({ value: null, error });
  const mobile = text(input.mobile_number, 20, 7);
  if (!mobile || !/^[0-9+() -]{7,20}$/.test(mobile)) return fail('Enter a valid mobile number.');
  const address = text(input.address, RESUME_LIMITS.address, 1);
  if (!address) return fail('Enter your home address.');
  if (!Array.isArray(input.education) || input.education.length < 1 || input.education.length > RESUME_LIMITS.education)
    return fail(`Add 1 to ${RESUME_LIMITS.education} education entries.`);
  const education: EducationEntry[] = [];
  for (const row of input.education as Array<Record<string, unknown>>) {
    const level = text(row?.level, 40, 1);
    const school = text(row?.school, RESUME_LIMITS.school, 1);
    const where = text(row?.address ?? '', RESUME_LIMITS.schoolAddress);
    const year = text(row?.year_graduated ?? '', 4);
    if (!level || !(EDUCATION_LEVELS as readonly string[]).includes(level) || !school || where === null || year === null || (year !== '' && !/^\d{4}$/.test(year)))
      return fail('Check your education entries (level, school, and a 4-digit year).');
    education.push({ level, school, address: where, year_graduated: year });
  }
  const skills = text(input.skills, RESUME_LIMITS.text, 1);
  if (!skills) return fail(`List your skills (up to ${RESUME_LIMITS.text} characters).`);
  const certifications = text(input.certifications ?? '', RESUME_LIMITS.text);
  if (certifications === null) return fail(`Certifications can be up to ${RESUME_LIMITS.text} characters.`);
  return { value: { mobile_number: mobile, address, education, skills, certifications }, error: null };
}

export function checkPlacementDetails(input: unknown): Checked<PlacementDetails> {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const company_name = text(o.company_name, 120, 1), address = text(o.address, 200, 1);
  const supervisor_name = text(o.supervisor_name, 100, 1), position = text(o.position, 100, 1);
  if (!company_name || !address || !supervisor_name || !position)
    return { value: null, error: 'Enter the company name, address, supervisor name and position.' };
  const supervisor_email = text(o.supervisor_email, 254, 3)?.toLowerCase() ?? null;
  if (!supervisor_email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supervisor_email))
    return { value: null, error: 'Enter the supervisor email address.' };
  const supervisor_number = text(o.supervisor_number, 20, 7);
  if (!supervisor_number || !/^[0-9+() -]{7,20}$/.test(supervisor_number))
    return { value: null, error: 'Enter the supervisor contact number.' };
  return { value: { company_name, address, supervisor_name, position, supervisor_email, supervisor_number }, error: null };
}

// ── Placement basis: compare the Placement Form with the company and supervisor the Coordinator picks ──
// Exact comparison after normalizing, never fuzzy: a wrong suggestion would be worse than none.
const SUFFIXES = new Set(['inc', 'corp', 'corporation', 'co', 'company', 'ltd', 'llc', 'incorporated', 'limited']);
export function normalizeCompanyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !SUFFIXES.has(w)).join(' ');
}
const normalizePerson = (name: string) => name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export interface SupervisorCandidate { supervisor_id: string; full_name: string; email?: string | null }

/** Supervisors that fit the form: the one with the same email, else every one with the same name. Several means the Coordinator chooses. */
export function matchSupervisors<T extends SupervisorCandidate>(details: PlacementDetails, supervisors: T[]): T[] {
  const email = details.supervisor_email?.trim().toLowerCase();
  if (email) { const byEmail = supervisors.filter(s => s.email?.trim().toLowerCase() === email); if (byEmail.length) return byEmail; }
  const name = normalizePerson(details.supervisor_name);
  return name ? supervisors.filter(s => normalizePerson(s.full_name) === name) : [];
}

/** The company ids whose name equals the form's company name. */
export function matchCompanies(details: PlacementDetails, companies: Array<{ company_id: string; company_name: string }>): string[] {
  const name = normalizeCompanyName(details.company_name);
  return name ? companies.filter(c => normalizeCompanyName(c.company_name) === name).map(c => c.company_id) : [];
}

/** What differs between the form and the placement being made. Empty means consistent. */
export function placementDifferences(details: PlacementDetails, chosen: { company_name: string; supervisor: SupervisorCandidate }): string[] {
  const out: string[] = [];
  if (normalizeCompanyName(chosen.company_name) !== normalizeCompanyName(details.company_name))
    out.push(`Company: the form says "${details.company_name}", you chose "${chosen.company_name}".`);
  if (matchSupervisors(details, [chosen.supervisor]).length === 0)
    out.push(`Supervisor: the form says "${details.supervisor_name}", you chose "${chosen.supervisor.full_name}".`);
  return out;
}
