const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { TextDecoder } = require('node:util');
const { mobileBffMock } = require('./mobile-bff-harness.cjs');

const root = path.resolve(__dirname, '..');

// A small stateful database double: assertions below inspect resulting records,
// not just whether a particular query-builder method was called.
function workflowFixture(role = 'Admin', options = {}) {
  const tables = {
    users: [{ user_id: 'actor', role, account_status: options.status || 'active' }],
    staff_capability_grants: role === 'Coordinator' ? [{ user_id: 'actor', capability: 'academic_workflows', department_scope: 'ICS', revoked_at: null }] : [],
    company_branches: [
      { branch_id: 'branch', company_id: 'company', status: 'active' },
      { branch_id: 'branch-1', company_id: 'company-1', status: 'active' },
    ],
    ...options.tables,
  };
  const events = [];
  const writes = [];
  let serviceCalls = 0;
  let emailCount = 0;
  let deleted = 0;
  const invites = [];
  const authUpdates = [];
  const importedPasswords = [];
  const storageOps = [];
  let importedCount = 0;
  const field = (row, key) => key.split('.').reduce((value, part) => {
    const fieldName = part === 'progress_filter' ? 'internship_progress' : part;
    return value?.[fieldName];
  }, row);
  function from(table, serviceOnly = false) {
    let op = 'select', values, head = false, start = 0, end = Infinity;
    const filters = [];
    const embeddedFilters = new Map();
    function execute(single = false) {
      const error = options.fail?.(table, op, serviceOnly);
      if (error) return { data: null, error: { message: error }, count: null };
      if (op === 'update') options.beforeUpdate?.(table, tables);
      let rows = (tables[table] || []).filter(row => filters.every(test => test(row)));
      if (op === 'update') { rows.forEach(row => Object.assign(row, values)); writes.push({ table, op, count: rows.length }); }
      if (op === 'delete') { tables[table] = (tables[table] || []).filter(row => !rows.includes(row)); writes.push({ table, op, count: rows.length }); }
      if (op === 'upsert' || op === 'insert') {
        rows = [];
        for (const input of Array.isArray(values) ? values : [values]) {
          const conflictKey = input.user_id ? 'user_id' : 'student_id';
          const existing = op === 'upsert' && input[conflictKey] && (tables[table] || []).find(row => row[conflictKey] === input[conflictKey]);
          if (existing) { Object.assign(existing, input); rows.push(existing); }
          else { const row = { ...input }; (tables[table] ||= []).push(row); rows.push(row); }
        }
        writes.push({ table, op, count: rows.length });
      }
      const count = rows.length;
      rows = rows.slice(start, end + 1).map(row => ({ ...row }));
      return { data: head ? null : single ? rows[0] || null : rows, count, error: null };
    }
    return {
      select(_columns, config) { head = config?.head || false; return this; },
      eq(key, value) { filters.push(row => field(row, key) === value); return this; },
      neq(key, value) {
        if (!key.includes('.')) { filters.push(row => field(row, key) !== value); return this; }
        const [embed, column] = key.split('.');
        assert.equal(embed, 'progress_filter');
        embeddedFilters.set(embed, progress => progress?.[column] != null && progress[column] !== value);
        return this;
      },
      is(key, value) {
        filters.push(row => value === null && (field(row, key) == null ||
          (embeddedFilters.has(key) && !embeddedFilters.get(key)(field(row, key)))));
        return this;
      },
      in(key, values) { filters.push(row => values.includes(field(row, key))); return this; },
      like(key, pattern) { const prefix = pattern.replace(/%$/, ''); filters.push(row => String(field(row, key) || '').startsWith(prefix)); return this; },
      not(key, operator, value) {
        if (operator === 'is' && (value === null || value === 'null')) filters.push(row => field(row, key) != null);
        else if (operator === 'ilike') filters.push(row => !String(field(row, key) || '').toUpperCase().includes(value.replaceAll('%', '').toUpperCase()));
        else throw new Error('Unsupported mock not filter: ' + operator);
        return this;
      },
      or(expression) {
        const terms = expression.split(',');
        // PostgREST root OR accepts embed null checks, not embedded column comparisons.
        assert.equal(terms.some(term => /^[^.]+\.[^.]+\.eq\./.test(term)), false, 'Invalid embedded comparison in root OR');
        filters.push(row => terms.some(term => {
          const isNull = /^(.+)\.is\.null$/.exec(term);
          if (isNull) return field(row, isNull[1]) == null;
          const equals = /^(.+)\.eq\.(.+)$/.exec(term);
          if (equals) return String(field(row, equals[1])) === equals[2];
          const ilike = /^(.+)\.ilike\.(.*)$/.exec(term);
          if (ilike) return String(field(row, ilike[1]) || '').toUpperCase().includes(ilike[2].replaceAll('*', '').toUpperCase());
          const notNull = /^(.+)\.not\.is\.null$/.exec(term);
          if (notNull) return field(row, notNull[1]) != null;
          throw new Error('Unsupported mock OR filter: ' + term);
        }));
        return this;
      },
      order() { return this; },
      range(first, last) { start = first; end = last; return this; },
      limit(value) { end = value - 1; return this; },
      update(value) { op = 'update'; values = value; return this; },
      delete() { op = 'delete'; return this; },
      upsert(value) { op = 'upsert'; values = value; return this; },
      insert(value) { op = 'insert'; values = value; return this; },
      async single() { return execute(true); },
      async maybeSingle() { return execute(true); },
      then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject); },
    };
  }
  const client = { from, storage: { from() { return {
    async download() { return { data: file('report.pdf', 'application/pdf', Buffer.from('%PDF-1.7\nvalid test document')), error: null }; },
  }; } }, async rpc(name, args = {}) {
    if (options.rpc) {
      const result = await options.rpc(name, args);
      if (result !== undefined) return result;
    }
    if (name === 'get_my_supervisor_id')
      return { data: (tables.supervisors || []).find(row => row.user_id === 'actor')?.supervisor_id || null, error: null };
    if (name === 'review_student_registration') {
      const target = (tables.users || []).find(row => row.user_id === args.p_user_id);
      if (!target || target.role !== 'Student' || target.account_status !== 'pending' ||
          !(tables.students || []).some(row => row.user_id === args.p_user_id))
        return { data: [{ result_status: 'not_found' }], error: null };
      if (args.p_status === 'active' && options.unconfirmedUsers?.includes(args.p_user_id))
        return { data: [{ result_status: 'email_unconfirmed' }], error: null };
      target.account_status = args.p_status;
      writes.push({ table: 'users', op: 'rpc', count: 1 });
      return { data: [{ result_status: 'ok', notification_created: true, email_queued: true }], error: null };
    }
    if (name === 'coordinator_review_practicum_schedule') {
      const schedule = (tables.practicum_schedules || []).find(row => row.schedule_id === args.p_schedule_id);
      if (!schedule) return { data: null, error: { code: 'P0002', message: 'Schedule proposal not found' } };
      const assignment = (tables.student_assignments || []).find(row =>
        row.student_id === schedule.student_id && row.assignment_status === 'active');
      if (args.p_action === 'approve' && assignment &&
          [assignment.company_id, assignment.branch_id, assignment.supervisor_id].some((value, i) =>
            value !== [args.p_company_id, args.p_branch_id, args.p_supervisor_id][i]))
        return { data: null, error: { code: '23505', message: 'Existing placement differs' } };
      schedule.status = { approve: 'approved', reject: 'rejected', modify: 'modified' }[args.p_action];
      writes.push({ table: 'practicum_schedules', op: 'rpc', count: 1 });
      return { data: args.p_schedule_id, error: null };
    }
    return { data: true, error: null };
  }, auth: { async getUser() { return { data: { user: role ? { id: 'actor' } : null } }; }, mfa: { async getAuthenticatorAssuranceLevel() { return { data: { currentLevel: options.aal || 'aal2' }, error: null }; } }, async signUp() { return options.signupResponse || { data: { user: { id: 'new-student', identities: [{ provider: 'email' }] }, session: null }, error: null }; }, async signOut() { return { error: null }; } } };
  const service = { from(table) { return from(table, true); }, storage: { from() { return {
    async download(storagePath) {
      storageOps.push(['download', storagePath]);
      if (options.downloadFile) return { data: options.downloadFile(storagePath), error: null };
      return { data: file('student-id.jpg', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00])), error: null };
    },
    async move(from, to) { storageOps.push(['move', from, to]); return { data: {}, error: null }; },
    async remove(paths) { storageOps.push(['remove', ...paths]); return { data: [], error: null }; },
    async createSignedUploadUrl(storagePath) { storageOps.push(['signedUpload', storagePath]); return { data: { token: 'upload-token', path: storagePath }, error: null }; },
    async createSignedUrl(storagePath, expires, urlOptions) {
      storageOps.push(['signedUrl', storagePath, expires, urlOptions?.download]);
      return { data: { signedUrl: 'https://test.supabase.co/storage/v1/object/sign/private-documents/x?token=t' }, error: null };
    },
  }; } }, async rpc() { return { data: true, error: null }; }, auth: { admin: {
    async getUserById(id) { return { data: { user: { id, email_confirmed_at: options.unconfirmedUsers?.includes(id) ? null : '2026-01-01T00:00:00Z' } }, error: null }; },
    // Mirrors the auth.users triggers: without app_metadata.role a new user is a Student and needs ID-card paths.
    async createUser(input) {
      // The real BEFORE INSERT trigger only lets staff through when the server registered their email first.
      const invite = (tables.pending_staff_invites || []).find(row => row.email === input.email);
      const staffOk = invite && ['Coordinator', 'Supervisor', 'Advisor'].includes(input.app_metadata?.role) && !Object.hasOwn(input, 'password') && input.email_confirm === true;
      // student_import invites skip only the ID-card check; year 4 and an approved course are still required.
      const importOk = invite?.kind === 'student_import' && input.app_metadata?.role === 'Student' && typeof input.password === 'string' &&
        input.email_confirm === true && input.user_metadata?.year_level === 4 && ['BSIT', 'BS-CPE', 'BSBA-HRM', 'BSENTREP'].includes(input.user_metadata?.course);
      if ((!staffOk && !importOk) || options.createUserFails?.(input))
        return { data: { user: null }, error: { message: 'Database error creating new user' } };
      if (importOk) {
        const id = `imported-${++importedCount}`;
        tables.users.push({ user_id: id, email: input.email, role: 'Student', account_status: 'pending', must_change_password: false });
        (tables.students ||= []).push({ student_id: `s-${id}`, user_id: id, student_number: input.user_metadata.student_number, course: input.user_metadata.course });
        importedPasswords.push(input.password);
        return { data: { user: { id } }, error: null };
      }
      tables.users.push({ user_id: 'new-user', email: input.email, role: input.app_metadata.role, account_status: 'pending' });
      return { data: { user: { id: 'new-user' } }, error: null };
    },
    async updateUserById(id, input) { authUpdates.push({ id, ...input }); return { error: null }; },
    async deleteUser(id) {
      deleted++;
      for (const table of ['users','students','coordinators','staff_capability_grants','supervisors']) tables[table] = (tables[table] || []).filter(row => row.user_id !== id);
      return { error: null };
    },
  }, async resetPasswordForEmail(email, input) {
    assert.match(input.redirectTo, /auth\/callback\/finish\?next=/);
    if (options.inviteError) return { data: null, error: { message: options.inviteError } };
    const user = tables.users.find(row => row.email === email && row.user_id === 'new-user');
    if (!user) return { data: null, error: { message: 'User not found' } };
    invites.push(email);
    return { data: {}, error: null };
  } } };
  const modules = {};
  const trustedActor = load('apps/web/src/lib/trusted-actor.ts', { 'server-only': {}, '@/src/lib/supabase/server': { createClient: async () => client } });
  const departmentScopeModule = load('apps/web/src/lib/department-scope.ts', { 'server-only': {} });
  function module(name) {
    return modules[name] ||= load(`apps/web/src/services/${name}.ts`, {
      '@/src/lib/supabase/server': { createClient: async () => client },
      '@/src/lib/trusted-actor': trustedActor,
      '@/src/services/supervisorTrainees': { listSupervisedTrainees: async () => ({ data: options.trainees ?? [], error: null }) },
      '@/src/lib/actor': load('apps/web/src/lib/actor.ts', {
        'server-only': {}, '@/src/lib/trusted-actor': trustedActor,
        '@/src/lib/department-scope': departmentScopeModule,
        '@/src/lib/actor-access': load('apps/web/src/lib/actor-access.ts'),
      }),
      '@/src/lib/supabase/service': { getServiceClient: () => { serviceCalls++; return service; } },
      '@/src/lib/supabase/public-url': load('apps/web/src/lib/supabase/public-url.ts'),
      '@/src/lib/departments': load('apps/web/src/lib/departments.ts'),
      '@/src/lib/department-scope': departmentScopeModule,
      '@/src/lib/email/send-account-status': { sendAccountStatusEmail: async () => { emailCount++; return { success: true }; } },
      '@/src/lib/audit': { recordAuditEvent: async input => { events.push(input); } },
      './reports': { checkStudentGatewayStatus: async () => ({ isCleared: true, approvedCount: 5, missing: [] }) },
      '@ojt/shared': {
        ...load('shared/types/roles.ts'),
        ...load('shared/courses.ts'),
        ...load('shared/password-policy.ts'),
        ...load('shared/gateway.ts'),
        ...load('shared/schedulePolicy.ts'),
        ...load('shared/traineeEvaluation.ts'),
      },
      'server-only': {},
      'next/headers': { async headers() { return new Headers(); } },
      'next/server': { after() {} },
      'next/navigation': { redirect() {} },
    }, { NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'unit-test-hmac-key', NEXT_PUBLIC_APP_URL: 'https://portal.test' });
  }
  return { tables, writes, events, invites, authUpdates, importedPasswords, storageOps, module, client, service, get deleted() { return deleted; }, get emailCount() { return emailCount; }, get serviceCalls() { return serviceCalls; } };
}

const attendanceId = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

test('mobile schedules require all four approved gateway documents before saving a proposal', async () => {
  const fixture = workflowFixture('Student', { tables: { students: [{ student_id: 'student', user_id: 'actor' }], reports: [] } });
  const route = load('apps/web/app/api/mobile/schedule-proposals/route.ts', {
    '@supabase/supabase-js': { createClient: () => fixture.client },
    '@/src/services/auth/internal': { async authActionLimit() { return null; } },
    '@ojt/shared': { ...load('shared/schedulePolicy.ts'), ...load('shared/gateway.ts'), ...load('shared/courses.ts') },
  }, { NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test' });
  const request = () => new Request('https://portal.test/api/mobile/schedule-proposals', {
    method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify({ work_modality: 'on_site', work_days: [1,2,3,4,5], time_in: '08:00', time_out: '17:00',
      lunch_break_minutes: 60, lunch_break_start: '12:00', start_date: '2026-10-26', end_date: '2027-01-26' }),
  });
  for (const report_type of ['Parent/Guardian Consent Waiver', 'Medical Certificate', 'Pre-OJT Orientation Certificate', 'Endorsement Letter']) {
    const response = await route.POST(request());
    assert.equal(response.status, 400);
    assert.equal(fixture.writes.length, 0);
    (fixture.tables.reports ||= []).push({ student_id: 'student', report_type, status: 'approved' });
  }
  const response = await route.POST(request());
  assert.equal(response.status, 200);
  assert.equal(fixture.tables.practicum_schedules.length, 1);
});

test('students already placed with an active assignment are exempt from the gateway documents', async () => {
  const fixture = workflowFixture('Student', { tables: {
    students: [{ student_id: 'student', user_id: 'actor' }], reports: [],
    student_assignments: [{ student_id: 'student', assignment_id: 'assignment', assignment_status: 'active' }],
  } });
  const route = load('apps/web/app/api/mobile/schedule-proposals/route.ts', {
    '@supabase/supabase-js': { createClient: () => fixture.client },
    '@/src/services/auth/internal': { async authActionLimit() { return null; } },
    '@ojt/shared': { ...load('shared/schedulePolicy.ts'), ...load('shared/gateway.ts'), ...load('shared/courses.ts') },
  }, { NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test' });
  const response = await route.POST(new Request('https://portal.test/api/mobile/schedule-proposals', {
    method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify({ work_modality: 'on_site', work_days: [1,2,3,4,5], time_in: '08:00', time_out: '17:00',
      lunch_break_minutes: 60, lunch_break_start: '12:00', start_date: '2026-10-26', end_date: '2027-01-26' }),
  }));
  assert.equal(response.status, 200);
});

test('completed students get a closed-record response before report upload or submission touches evidence', async () => {
  const fixture = workflowFixture('Student', { tables: { certificates: [{ student_id: 'student', certificate_id: 'certificate' }] } });
  for (const filename of ['reports/route.ts', 'reports/upload/route.ts']) {
    const route = load('apps/web/app/api/mobile/' + filename, {
      '@/src/lib/mobile-bff': mobileBffMock({ user: { id: 'actor' }, studentId: 'student', supabase: fixture.client }),
      '@/src/lib/supabase/service': { getServiceClient: () => fixture.service },
      '@/src/services/auth/internal': { async authActionLimit() { return null; } },
      '@/src/lib/uploadValidation': { validateUploadedBytes: () => ({ data: true, error: null }) },
      '@/src/lib/audit': { async recordAuditEvent() {} },
      '@ojt/shared': load('shared/gateway.ts'),
    });
    const response = await route.POST(new Request('https://portal.test/api/mobile/reports', { method: 'POST', body: '{}' }));
    assert.equal(response.status, 409);
    assert.match((await response.json()).error.message, /completed|read.only/i);
    assert.equal(fixture.storageOps.length, 0);
    assert.equal(fixture.writes.length, 0);
  }
});

test('attendance policy query failures report service unavailability rather than a missing placement', async () => {
  const fixture = workflowFixture('Student', {
    tables: { student_assignments: [{ assignment_id: 'assignment', student_id: 'student', company_id: 'company', branch_id: 'branch', start_date: '2026-01-01', end_date: '2027-01-01' }] },
    fail: table => table === 'company_branches' ? 'permission denied' : null,
  });
  const route = load('apps/web/app/api/mobile/attendance/route.ts', {
    '@ojt/shared': { getAttendanceDate: () => '2026-10-19', getPhilippineClock: () => new Date('2026-10-19T08:00:00Z'), isOfflineRecordExpired: () => false, OFFLINE_ATTENDANCE_MAX_DAYS: 7 },
    '@/src/lib/mobile-bff': mobileBffMock({ user: { id: 'actor' }, studentId: 'student', supabase: fixture.client }),
    '@/src/lib/supabase/service': { getServiceClient: () => ({ ...fixture.service, storage: { from: () => ({
      async info() { return { data: { size: 1, contentType: 'image/jpeg' }, error: null }; },
      async download() { return { data: new Blob(['x'], { type: 'image/jpeg' }), error: null }; },
    }) } }) },
    '@/src/services/auth/internal': { async authActionLimit() { return null; } },
    '@/src/lib/uploadValidation': { validateUploadedBytes: () => ({ data: true, error: null }) },
  });
  const response = await route.POST(new Request('https://portal.test/api/mobile/attendance', { method: 'POST', body: JSON.stringify({
    action: 'time_in', assignment_id: 'assignment', attendance_date: '2026-10-19', time_in: '2026-10-19T08:00:00+08:00',
    time_in_selfie_path: 'student/time_in_test.jpg', latitude: 14, longitude: 121,
  }) }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'SERVER_FAILURE');
  assert.equal(fixture.writes.length, 0);
});

test('mobile report listing exposes certificate completion so completed students cannot open the submission UI', async () => {
  const fixture = workflowFixture('Student', { tables: { students: [{ student_id: 'student', user_id: 'actor' }], certificates: [{ student_id: 'student', certificate_id: 'certificate' }] } });
  const reports = load('apps/mobile/src/services/reports.ts', {
    '../lib/supabase': { supabase: fixture.client }, './supabase': { supabase: fixture.client },
    '../lib/storage': {}, '../lib/webBff': {},
  });
  const response = await reports.listStudentReports();
  assert.equal(response.error, null);
  assert.equal(response.data.isCompleted, true);
});

test('cohort progress status filters run before pagination and count matching students', async () => {
  const fixture = workflowFixture('Coordinator', { tables: { students: [
    { student_id: 'zero', student_number: '001', course: 'BSIT', users: { account_status: 'active', full_name: 'Zero' }, internship_progress: null },
    { student_id: 'new', student_number: '002', course: 'BSIT', users: { account_status: 'active', full_name: 'New' }, internship_progress: { completed_hours: 0, progress_status: 'not_started' } },
    { student_id: 'active', student_number: '003', course: 'BSIT', users: { account_status: 'active', full_name: 'Active' }, internship_progress: { completed_hours: 12, progress_status: 'in_progress' } },
    { student_id: 'done', student_number: '004', course: 'BSIT', users: { account_status: 'active', full_name: 'Done' }, internship_progress: { completed_hours: 486, progress_status: 'completed' } },
  ] } });
  const service = fixture.module('progress');
  const active = await service.listCohortProgress(1, 1, 'all', 'in_progress');
  assert.equal(active.data.total, 1);
  assert.equal(active.data.students[0].student_id, 'active');
  const notStarted = await service.listCohortProgress(1, 1, 'all', 'not_started');
  assert.equal(notStarted.data.total, 2);
  assert.equal(notStarted.data.students[0].student_id, 'zero');
  const second = await service.listCohortProgress(2, 1, 'all', 'not_started');
  assert.equal(second.data.total, 2);
  assert.equal(second.data.students[0].student_id, 'new');
  assert.equal(second.data.students[0].progress_status, 'not_started');
  const completed = await service.listCohortProgress(1, 20, 'all', 'completed');
  assert.equal(completed.data.total, 1);
  assert.equal(completed.data.students[0].student_id, 'done');
  assert.equal((await service.listCohortProgress(1, 20, 'all', 'unexpected')).error.code, 'VALIDATION_FAILURE');
});

test('OJT Coordinator see only their granted department in paginated progress, totals, and clearance', async () => {
  for (const department of ['ICS', 'IBE']) {
    const fixture = workflowFixture('Coordinator', { tables: {
      staff_capability_grants: [{ user_id: 'actor', capability: 'academic_workflows', department_scope: department, revoked_at: null }],
      students: Array.from({ length: 450 }, (_, index) => ({ student_id: `s${index}`, course: index % 2 ? 'BSENTREP' : 'BSIT', users: { account_status: 'active', full_name: `Student ${index}` }, internship_progress: { completed_hours: 2, progress_status: 'in_progress' } })),
    } });
    const progress = fixture.module('progress');
    const page = await progress.listCohortProgress(2, 200);
    assert.equal(page.error, null);
    assert.equal(page.data.total, 225);
    assert.equal(page.data.students.length, 25);
    assert.equal(page.data.students.every(row => row.course === (department === 'ICS' ? 'BSIT' : 'BSENTREP')), true);
    const conflicting = await progress.listCohortProgress(1, 20, department === 'ICS' ? 'BSENTREP' : 'BSIT');
    assert.equal(conflicting.data.total, 0);
    const summary = await progress.getDepartmentSummary();
    assert.equal(summary.data.totalStudents, 225);
    assert.equal(summary.data.totalRenderedHours, 450);
    assert.equal(summary.data[department === 'ICS' ? 'ibe' : 'ics'].total, 0);
    const denied = await fixture.module('certificates').checkClearanceStatus(department === 'ICS' ? 's1' : 's0');
    assert.equal(denied.error.code, 'FORBIDDEN');
  }
});

test('missing, unknown, or unavailable OJT Coordinator grants fail closed before privileged reads', async () => {
  for (const department of [null, 'ALL', '']) {
    const fixture = workflowFixture('Coordinator', { tables: { staff_capability_grants: department === null ? [] : [{ user_id: 'actor', capability: 'academic_workflows', department_scope: department, revoked_at: null }] } });
    assert.equal((await fixture.module('progress').listCohortProgress()).error.code, 'FORBIDDEN');
    assert.equal((await fixture.module('progress').getDepartmentSummary()).error.code, 'FORBIDDEN');
    assert.equal((await fixture.module('certificates').checkClearanceStatus('student')).error.code, 'FORBIDDEN');
    assert.equal(fixture.serviceCalls, 0);
  }
  const fixture = workflowFixture('Coordinator', { fail: table => table === 'staff_capability_grants' ? 'offline' : null });
  assert.equal((await fixture.module('progress').getDepartmentSummary()).error.code, 'FORBIDDEN');
  assert.equal(fixture.serviceCalls, 0);
});

test('dual-department OJT Coordinator announcements reach the selected department', async () => {
  const fixture = workflowFixture('Coordinator', { tables: {
    users: [
      { user_id: 'actor', role: 'Coordinator', account_status: 'active' },
      { user_id: 'ics-student', role: 'Student', account_status: 'active' },
      { user_id: 'ibe-student', role: 'Student', account_status: 'active' },
    ],
    staff_capability_grants: ['ICS', 'IBE'].map(department_scope => ({
      user_id: 'actor', capability: 'academic_workflows', department_scope, revoked_at: null,
    })),
    students: [
      { user_id: 'ics-student', course: 'BSIT' },
      { user_id: 'ibe-student', course: 'BSENTREP' },
    ],
  } });
  const announcements = fixture.module('announcements');
  assert.equal((await announcements.createAnnouncement({ title: 'Update', content: 'News', target_department: 'IBE' })).error, null);
  assert.deepEqual(fixture.tables.notifications.map(row => row.receiver_user_id).sort(), ['actor', 'ibe-student']);
  assert.equal((await announcements.createAnnouncement({ title: 'Update', content: 'News' })).error.code, 'VALIDATION_FAILURE');
});

test('department announcements reach that department\'s Supervisors and Advisors only', async () => {
  const people = ['ics-student', 'ibe-student', 'ics-supervisor', 'ibe-supervisor', 'ics-advisor', 'ibe-advisor'];
  const fixture = workflowFixture('Coordinator', { tables: {
    users: [{ user_id: 'actor', role: 'Coordinator', account_status: 'active' },
      ...people.map(user_id => ({ user_id, role: user_id.split('-')[1].replace(/^./, c => c.toUpperCase()), account_status: 'active' }))],
    staff_capability_grants: [{ user_id: 'actor', capability: 'academic_workflows', department_scope: 'IBE', revoked_at: null }],
    students: [{ student_id: 's-ics', user_id: 'ics-student', course: 'BSIT' }, { student_id: 's-ibe', user_id: 'ibe-student', course: 'BSENTREP' }],
    student_assignments: [
      { student_id: 's-ics', assignment_status: 'active', supervisors: { user_id: 'ics-supervisor' } },
      { student_id: 's-ibe', assignment_status: 'active', supervisors: { user_id: 'ibe-supervisor' } },
    ],
    advisors: [{ user_id: 'ics-advisor', department: 'ICS' }, { user_id: 'ibe-advisor', department: 'IBE' }],
    advisor_students: [],
  } });
  const announcements = fixture.module('announcements');
  assert.equal((await announcements.createAnnouncement({ title: 'Update', content: 'News', target_department: 'IBE' })).error, null);
  assert.deepEqual(fixture.tables.notifications.map(row => row.receiver_user_id).sort(), ['actor', 'ibe-advisor', 'ibe-student', 'ibe-supervisor']);
  fixture.tables.notifications = [];
  assert.equal((await announcements.createAnnouncement({ title: 'Mentors', content: 'News', target_role: 'Supervisor' })).error, null);
  assert.deepEqual(fixture.tables.notifications.map(row => row.receiver_user_id), ['ibe-supervisor']);
});

test('OJT Coordinator and Super Admin announcement writes go through the service role after role checks', async () => {
  const fail = (table, op, serviceOnly) => table === 'announcements' && op !== 'select' && !serviceOnly ? 'permission denied' : null;
  const coordinator = workflowFixture('Coordinator', { fail, tables: {
    announcements: [{ announcement_id: 'own', target_department: 'ICS' }, { announcement_id: 'other', target_department: 'IBE' }],
    staff_capability_grants: [{ user_id: 'actor', capability: 'academic_workflows', department_scope: 'ICS', revoked_at: null }],
  } });
  const annc = coordinator.module('announcements');
  assert.equal((await annc.createAnnouncement({ title: 'Update', content: 'News' })).error, null);
  assert.equal((await annc.deleteAnnouncement('own')).error, null);
  assert.equal((await annc.deleteAnnouncement('other')).error.code, 'FORBIDDEN');
  const admin = workflowFixture('Admin', { fail, tables: { announcements: [{ announcement_id: 'x', target_department: 'IBE' }] } });
  assert.equal((await admin.module('announcements').deleteAnnouncement('x')).error, null);
});

test('OJT Coordinator without an active department grant cannot provision supervisors', async () => {
  const fixture = workflowFixture('Coordinator', { tables: { staff_capability_grants: [] } });
  const result = await fixture.module('supervisors').createSupervisor({
    full_name: 'Supervisor', email: 'supervisor@example.test', company_id: 'company-1', position: 'Mentor',
  });
  assert.equal(result.error.code, 'FORBIDDEN');
  assert.equal(fixture.serviceCalls, 0);
});

test('cohort pagination rejects invalid bounds and summaries do not truncate after 200 records', async () => {
  const fixture = workflowFixture('Coordinator', { tables: { students: Array.from({ length: 401 }, (_, i) => ({ student_id: `s${i}`, course: 'BSIT', users: { account_status: 'active' } })) } });
  for (const [page, size] of [[0, 20], [1, 0], [1, 201], [NaN, 20], [1.5, 20]]) {
    assert.equal((await fixture.module('progress').listCohortProgress(page, size)).error.code, 'VALIDATION_FAILURE');
  }
  assert.equal((await fixture.module('progress').getDepartmentSummary()).data.totalStudents, 401);
});

test('final grade cannot bypass unmet clearance requirements', async () => {
  const fixture = workflowFixture('Coordinator', { tables: { students: [{ student_id: 'student', course: 'BSIT', required_hours: 486, users: { full_name: 'Student' } }] } });
  const service = fixture.module('certificates');
  for (const grade of [0.99, 5.01, 2.345, NaN]) {
    assert.equal((await service.recordFinalOjtGrade('student', grade, '2026-2027')).error.code, 'VALIDATION_FAILURE');
  }
  const result = await service.recordFinalOjtGrade('student', 1.75, '2026-2027');
  assert.equal(result.error.code, 'VALIDATION_FAILURE');
  assert.equal(fixture.writes.length, 0);
  assert.equal(fixture.events.length, 0);
});

test('failing grade is recorded without completion; passing grade finalizes and issues a certificate', async () => {
  const fixture = workflowFixture('Coordinator', { tables: {
    students: [{ student_id: 'student', user_id: 'student-user', course: 'BSIT', required_hours: 486, users: { full_name: 'Student' } }],
    internship_progress: [{ student_id: 'student', completed_hours: 486 }],
    reports: [{ student_id: 'student', report_type: 'final_report', status: 'approved' }],
    evaluations: [{ evaluation_id: 'midterm', student_id: 'student', evaluation_type: 'midterm', performance_score: 90 }, { evaluation_id: 'final', student_id: 'student', evaluation_type: 'final', performance_score: 90 }],
    hte_evaluations: [{ student_id: 'student' }],
    evaluation_appeals: [], certificates: [], ojt_final_grades: [],
  } });
  const service = fixture.module('certificates');
  for (const academicYear of ['', '2026', '2026-2028', 'not a year']) {
    const invalid = await service.recordFinalOjtGrade('student', 3, academicYear);
    assert.equal(invalid.error.code, 'VALIDATION_FAILURE');
  }
  assert.equal(fixture.writes.length, 0);
  const failing = await service.recordFinalOjtGrade('student', 3.01);
  assert.equal(failing.data.final_grade, 3.01);
  assert.equal(failing.data.verification_code, null);
  assert.equal(fixture.tables.ojt_final_grades[0].final_grade, 3.01);
  assert.equal(fixture.tables.certificates.length, 0);
  assert.equal((await service.checkClearanceStatus('student')).data.final_grade, 3.01);
  const passing = await service.recordFinalOjtGrade('student', 3, '2026–2027');
  assert.equal(passing.error, null);
  assert.equal(passing.data.final_grade, 3);
  assert.match(passing.data.verification_code, new RegExp(`^CDM-OJT-${new Date().getFullYear()}-`));
  assert.equal(fixture.tables.certificates.length, 1);
  assert.equal(fixture.tables.certificates[0].academic_year, '2026-2027');
  assert.equal(fixture.events.some(event => event.action === 'CERTIFICATE_ISSUED'), true);
});

test('completion requires both passing Supervisor evaluations and no pending appeal', async () => {
  const fixture = workflowFixture('Coordinator', { tables: {
    students: [{ student_id: 'student', user_id: 'student-user', course: 'BSIT', required_hours: 486, users: { full_name: 'Student' } }],
    internship_progress: [{ student_id: 'student', completed_hours: 486 }],
    reports: [{ student_id: 'student', report_type: 'final_report', status: 'approved' }],
    evaluations: [{ evaluation_id: 'midterm', student_id: 'student', evaluation_type: 'midterm', performance_score: 90 }, { evaluation_id: 'final', student_id: 'student', evaluation_type: 'final', performance_score: 90 }],
    hte_evaluations: [{ student_id: 'student' }],
    evaluation_appeals: [],
    certificates: [],
  } });
  const service = fixture.module('certificates');
  fixture.tables.evaluations.pop();
  assert.equal((await service.checkClearanceStatus('student')).data.can_issue, false);
  fixture.tables.evaluations.push({ evaluation_id: 'final', student_id: 'student', evaluation_type: 'final', performance_score: 74.99 });
  assert.equal((await service.checkClearanceStatus('student')).data.can_issue, false);
  fixture.tables.evaluations[1].performance_score = 90;
  fixture.tables.evaluation_appeals.push({ evaluation_id: 'final', student_id: 'student', status: 'pending' });
  assert.equal((await service.checkClearanceStatus('student')).data.can_issue, false);
  fixture.tables.evaluation_appeals[0].status = 'upheld';
  assert.equal((await service.checkClearanceStatus('student')).data.can_issue, true);
  const hte = fixture.tables.hte_evaluations.pop();
  assert.equal((await service.checkClearanceStatus('student')).data.can_issue, false, 'the student HTE evaluation is a clearance gateway');
  fixture.tables.hte_evaluations.push(hte);
});

test('department report loads the complete cohort and rejects incomplete results instead of exporting a partial report', async () => {
  const fixture = workflowFixture('Coordinator', { tables: {
    students: Array.from({ length: 401 }, (_, i) => ({ student_id: `s${i}`, course: 'BSIT', users: { account_status: 'active' } })),
  } });
  const service = fixture.module('progress');
  const mocks = {
    'next/navigation': { redirect() { throw new Error('Unexpected redirect'); } },
    '@/src/lib/supabase/server': { createClient: async () => fixture.client },
    '@/src/lib/supabase/service': { getServiceClient: () => fixture.service },
    '@/src/services/progress': service,
    './DepartmentReportsClient': () => null,
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
  };
  const file = 'apps/web/app/(dashboard)/coordinator/reports/page.tsx';
  const rendered = await load(file, mocks).default();
  assert.equal(rendered.props.initialStudents.length, 401);
  assert.equal(new Set(rendered.props.initialStudents.map(s => s.student_id)).size, 401);
  assert.equal(rendered.props.summary.totalStudents, 401);
  mocks['@/src/services/progress'] = { ...service, listCohortProgress: async (page, size) => page === 2 ? { data: null, error: { message: 'offline' } } : service.listCohortProgress(page, size) };
  await assert.rejects(() => load(file, mocks).default(), /fully loaded/);
});

test('OJT Coordinator approvals, grading, assignments, and schedule reviews reject other departments before writes', async () => {
  for (const department of ['ICS', 'IBE']) {
    const fixture = workflowFixture('Coordinator', { tables: {
      staff_capability_grants: [{ user_id: 'actor', capability: 'academic_workflows', department_scope: department, revoked_at: null }],
      students: [{ student_id: 'foreign', user_id: 'foreign-user', course: department === 'ICS' ? 'BSENTREP' : 'BSIT' }],
      reports: [{ report_id: 'report', student_id: 'foreign', status: 'submitted' }],
      evaluations: [{ evaluation_id: 'evaluation', student_id: 'foreign', performance_score: 60 }],
      student_assignments: [{ assignment_id: 'assignment', student_id: 'foreign', assignment_status: 'active' }],
      practicum_schedules: [{ schedule_id: 'schedule', student_id: 'foreign', status: 'pending' }],
    } });
    const calls = [
      ['auth', 'updateStudentAccountStatus', ['foreign-user', 'active']],
      ['reports', 'reviewReport', ['report', 'approved']],
      ['reports', 'sendRequirementReminder', ['foreign-user', ['Report']]],
      ['evaluations', 'overrideEvaluation', ['evaluation', 90, 'Review']],
      ['assignments', 'createAssignment', [{ student_id: 'foreign', company_id: 'company', supervisor_id: 'supervisor', start_date: '2026-10-06', end_date: '2027-01-06' }]],
      ['assignments', 'updateAssignmentStatus', ['assignment', 'completed']],
      ['assignments', 'updateStudentStatus', ['foreign', 'dropped']],
      ['assignments', 'reassignStudent', ['foreign', 'company', 'supervisor', '2026-10-06']],
      ['schedule', 'reviewPracticumSchedule', ['schedule', 'approve']],
    ];
    for (const [module, method, args] of calls) {
      assert.equal((await fixture.module(module)[method](...args)).error.code, 'FORBIDDEN', `${department} ${method}`);
    }
    assert.equal(fixture.writes.length, 0);
    assert.equal(fixture.events.length, 0);
    assert.equal(fixture.serviceCalls, 0);
  }
});

test('OJT Coordinator can approve, assign, and review their department without mutating original evaluations', async () => {
  for (const department of ['ICS', 'IBE']) {
    const fixture = workflowFixture('Coordinator', { tables: {
      users: [{ user_id: 'actor', role: 'Coordinator', account_status: 'active' }, { user_id: 'student-user', role: 'Student', account_status: 'pending', full_name: 'Student', email: 'student@example.test' }],
      staff_capability_grants: [{ user_id: 'actor', capability: 'academic_workflows', department_scope: department, revoked_at: null }],
      students: [{ student_id: 'own', user_id: 'student-user', course: department === 'ICS' ? 'BSIT' : 'BSENTREP' }],
      reports: [{ report_id: 'report', student_id: 'own', report_type: 'Pre-OJT Orientation Certificate', status: 'submitted' }],
      evaluations: [{ evaluation_id: 'evaluation', student_id: 'own', performance_score: 60 }],
      supervisors: [{ supervisor_id: 'supervisor', company_id: 'company' }],
      practicum_schedules: [{ schedule_id: 'schedule', student_id: 'own', status: 'pending', work_days: [1, 2, 3, 4, 5], daily_hours: 8, start_date: '2026-10-06', end_date: '2027-01-06' }],
    } });
    assert.equal((await fixture.module('auth').updateStudentAccountStatus('student-user', 'active')).error, null);
    assert.equal((await fixture.module('reports').reviewReport('report', 'approved')).error, null);
    assert.equal((await fixture.module('evaluations').overrideEvaluation('evaluation', 90, 'Review')).error.code, 'VALIDATION_FAILURE');
    assert.equal((await fixture.module('assignments').createAssignment({ student_id: 'own', company_id: 'company', branch_id: 'branch', supervisor_id: 'supervisor', start_date: '2026-10-06', end_date: '2027-01-06' })).error, null);
    assert.equal((await fixture.module('schedule').reviewPracticumSchedule('schedule', 'approve', {
      company_id: 'company', branch_id: 'branch', supervisor_id: 'supervisor', start_date: '2026-10-06', end_date: '2027-01-06',
    })).error, null);
    assert.equal(fixture.tables.users[1].account_status, 'active');
    assert.equal(fixture.tables.reports[0].status, 'approved');
    assert.equal(fixture.tables.evaluations[0].performance_score, 60);
    assert.equal(fixture.tables.student_assignments[0].student_id, 'own');
    assert.equal(fixture.tables.practicum_schedules[0].status, 'approved');
  }
});

test('OJT Coordinator sets only DROPPED, INC, or TERMINATED on an unfinalized department student, with an audit event', async () => {
  const fixture = workflowFixture('Coordinator', { tables: {
    students: [{ student_id: 'own', user_id: 'student-user', course: 'BSIT', status: 'active' },
      { student_id: 'done', user_id: 'done-user', course: 'BSIT', status: 'active' }],
    certificates: [{ student_id: 'done' }],
  } });
  const assignments = fixture.module('assignments');
  for (const status of ['dropped', 'inc', 'terminated']) {
    assert.equal((await assignments.updateStudentStatus('own', status)).error, null, status);
    assert.equal(fixture.tables.students[0].status, status);
    assert.equal(fixture.events.at(-1).action, `STUDENT_STATUS_${status.toUpperCase()}`);
  }
  const writes = fixture.writes.length;
  for (const status of ['completed', 'active', 'bogus'])
    assert.equal((await assignments.updateStudentStatus('own', status)).error.code, 'VALIDATION_FAILURE', status);
  assert.equal((await assignments.updateStudentStatus('done', 'dropped')).error.code, 'VALIDATION_FAILURE');
  assert.equal(fixture.tables.students[1].status, 'active');
  assert.equal(fixture.writes.length, writes);
  assert.equal(fixture.events.length, 3);
});

test('OJT Coordinator cannot complete a placement below clearance without an override reason, which is audited', async () => {
  const fixture = workflowFixture('Coordinator', { tables: {
    students: [{ student_id: 'own', user_id: 'student-user', course: 'BSIT', required_hours: 486 }],
    internship_progress: [{ student_id: 'own', completed_hours: 40 }],
    student_assignments: [{ assignment_id: 'assignment', student_id: 'own', assignment_status: 'active' }],
  } });
  const assignments = fixture.module('assignments');
  const blocked = await assignments.updateAssignmentStatus('assignment', 'completed');
  assert.equal(blocked.error.code, 'VALIDATION_FAILURE');
  assert.match(blocked.error.message, /Completion requirements not met.*Credited Hours 40\/486/);
  assert.equal((await assignments.updateAssignmentStatus('assignment', 'completed', 'too short')).error.code, 'VALIDATION_FAILURE');
  assert.equal(fixture.tables.student_assignments[0].assignment_status, 'active');
  assert.equal((await assignments.updateAssignmentStatus('assignment', 'completed', 'Student withdrew early, dean waived hours')).error, null);
  assert.equal(fixture.tables.student_assignments[0].assignment_status, 'completed');
  assert.match(fixture.events.at(-1).details.override_reason, /dean waived/);
  // Terminating never needs clearance.
  fixture.tables.student_assignments[0].assignment_status = 'active';
  assert.equal((await assignments.updateAssignmentStatus('assignment', 'terminated')).error, null);
});

test('OJT Coordinator can reopen a completed placement with a reason, but not an active one or after a certificate', async () => {
  const fixture = workflowFixture('Coordinator', { tables: {
    students: [{ student_id: 'own', user_id: 'student-user', course: 'BSIT' }, { student_id: 'certified', user_id: 'cert-user', course: 'BSIT' }],
    student_assignments: [
      { assignment_id: 'done', student_id: 'own', assignment_status: 'completed' },
      { assignment_id: 'live', student_id: 'own', assignment_status: 'active' },
      { assignment_id: 'issued', student_id: 'certified', assignment_status: 'completed' },
    ],
    certificates: [{ certificate_id: 'c1', student_id: 'certified' }],
  } });
  const assignments = fixture.module('assignments');
  assert.equal((await assignments.reopenAssignment('done', 'short')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await assignments.reopenAssignment('live', 'Reopened by mistake test')).error.code, 'VALIDATION_FAILURE');
  assert.match((await assignments.reopenAssignment('issued', 'Certificate already out')).error.message, /certificate/i);
  assert.equal(fixture.tables.student_assignments[0].assignment_status, 'completed');
  assert.equal((await assignments.reopenAssignment('done', 'Completed too early, hours not rendered')).error, null);
  assert.equal(fixture.tables.student_assignments[0].assignment_status, 'active');
  assert.equal(fixture.events.at(-1).action, 'ASSIGNMENT_REOPENED');
  assert.match(fixture.events.at(-1).details.reason, /too early/);
  assert.match(fixture.tables.notifications?.at(-1)?.message ?? '', /reopened your placement.*too early/);
  assert.equal(fixture.tables.notifications.at(-1).receiver_user_id, 'student-user');
});

test('web schedule insert persists the policy-normalized lunch interval', async () => {
  const fixture = workflowFixture('Student', { tables: {
    students: [{ student_id: 'student', user_id: 'actor' }],
  } });
  const result = await fixture.module('schedule').submitPracticumSchedule({
    work_days: [1, 2, 3, 4, 5], time_in: '08:00', time_out: '17:00',
    lunch_break_minutes: undefined, lunch_break_start: '12:00', start_date: '2026-10-12', end_date: '2027-02-12',
    work_modality: 'onsite',
  });
  assert.equal(result.error, null);
  const inserted = fixture.tables.practicum_schedules?.[0];
  assert.equal(inserted.lunch_break_minutes, 60);
  assert.equal(inserted.lunch_break_start, '12:00');
  assert.equal(inserted.daily_hours, 8);
});

test('evaluation summaries deny cross-department and unassigned reads before service-role access', async () => {
  const head = workflowFixture('Coordinator', { tables: {
    students: [{ student_id: 'foreign', course: 'BSENTREP' }],
  } });
  assert.equal((await head.module('evaluations').getStudentEvaluationSummary('foreign')).error.code, 'FORBIDDEN');
  assert.equal(head.serviceCalls, 0);
  const supervisor = workflowFixture('Supervisor', { tables: {
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [{ student_id: 'foreign', supervisor_id: 'other', assignment_status: 'active' }],
  } });
  assert.equal((await supervisor.module('evaluations').getStudentEvaluationSummary('foreign')).error.code, 'FORBIDDEN');
  assert.equal(supervisor.serviceCalls, 0);
  const own = workflowFixture('Student', { tables: { students: [{ user_id: 'actor', student_id: 'own', course: 'BSIT', users: { full_name: 'Self' } }] } });
  assert.equal((await own.module('evaluations').getStudentEvaluationSummary('foreign')).data.student_id, 'own');
});

test('installer downloads allow only known filenames and reject traversal before filesystem access', async () => {
  let probes = 0;
  const route = load('apps/web/app/downloads/[filename]/route.ts', { fs: {
    existsSync() { probes++; return true; },
    statSync() { return { size: 4, isFile: () => true }; },
    createReadStream() { return require('node:stream').Readable.from([Buffer.from('MZok')]); },
  } });
  for (const filename of ['nonexistent.exe', '../cdm.env', '../../secret.exe', 'cdm.txt']) {
    const result = await route.GET(new Request('http://localhost/downloads/test'), { params: Promise.resolve({ filename }) });
    assert.equal(result.status, 404);
  }
  assert.equal(probes, 0);
  const result = await route.GET(new Request('http://localhost/downloads/test'), { params: Promise.resolve({ filename: 'CdM-OJT-Portal-Setup-1.0.0.exe' }) });
  assert.equal(result.status, 200);
  assert.equal(await result.text(), 'MZok');
  assert.equal(result.headers.get('content-length'), '4');
});

test('installer downloads follow the latest release asset and fall back only when GitHub is unreachable', async () => {
  const asset = (name) => ({ name, browser_download_url: 'https://dl.example/' + name });
  const release = { assets: [asset('CdM-OJT-Portal-Portable-1.0.1.exe'), asset('CdM-OJT-Portal-Setup-1.0.1.exe'), asset('CdM OJT Portal-1.0.1.dmg'), asset('CdM OJT Portal-1.0.1.AppImage')] };
  const get = (filename, fetchImpl) => load('apps/web/app/downloads/[filename]/route.ts', { fs: { existsSync() { return false; } } }, {}, { fetch: fetchImpl })
    .GET(new Request('http://localhost/downloads/x'), { params: Promise.resolve({ filename }) });
  const ok = async () => ({ ok: true, json: async () => release });
  const down = async () => { throw new Error('offline'); };

  for (const filename of ['CdM-OJT-Portal-Setup.exe', 'CdM-OJT-Portal-Setup-1.0.1.exe', 'CdM-OJT-Portal-Setup-1.0.0.exe', 'CdM OJT Portal Setup 1.0.0.exe']) {
    const result = await get(filename, ok);
    assert.equal(result.status, 302);
    assert.equal(result.headers.get('location'), 'https://dl.example/CdM-OJT-Portal-Setup-1.0.1.exe'); // Setup, never Portable
  }
  assert.equal((await get('CdM-OJT-Portal.dmg', ok)).headers.get('location'), 'https://dl.example/CdM OJT Portal-1.0.1.dmg'.replace(/ /g, '%20'));
  assert.equal((await get('CdM-OJT-Portal.AppImage', ok)).headers.get('location'), 'https://dl.example/CdM OJT Portal-1.0.1.AppImage'.replace(/ /g, '%20'));

  const outage = await get('CdM-OJT-Portal-Setup.exe', down);
  assert.equal(outage.headers.get('location'), 'https://github.com/rogerforsho/my-updated-project/releases/download/v1.0.1/CdM-OJT-Portal-Setup-1.0.1.exe');
  assert.equal((await get('CdM-OJT-Portal-Setup.exe', async () => ({ ok: false }))).status, 302);

  // Not released yet: a clear 404, never a redirect to the releases page.
  assert.equal((await get('CdM-OJT-Portal.AppImage', async () => ({ ok: true, json: async () => ({ assets: [] }) }))).status, 404);
  assert.equal((await get('CdM-OJT-Portal.dmg', down)).status, 404);
});

test('mobile APK download redirects to the pinned EAS build without calling the GitHub API', async () => {
  let apiCalls = 0;
  const route = load('apps/web/app/downloads/[filename]/route.ts', { fs: { existsSync() { return false; } } }, {}, { fetch: async () => { apiCalls++; throw new Error('should not be called'); } });
  const result = await route.GET(new Request('http://localhost/downloads/x'), { params: Promise.resolve({ filename: 'CdM-OJT-Mobile.apk' }) });
  assert.equal(result.status, 302);
  assert.equal(result.headers.get('location'), 'https://expo.dev/artifacts/eas/r0qXShnH7TMnXdCHbNuJhBjYl81MmbwNAbb6FG3AqLM.apk');
  assert.equal(apiCalls, 0);
});

test('clearance details require authentication and students can read only their own record', async () => {
  const anonymous = workflowFixture(null);
  assert.equal((await anonymous.module('certificates').checkClearanceStatus('student')).error.code, 'FORBIDDEN');
  assert.equal(anonymous.serviceCalls, 0);
  const fixture = workflowFixture('Student', { tables: { students: [
    { student_id: 'own', user_id: 'actor', student_number: '1', course: 'BSIT', users: { full_name: 'Self' } },
    { student_id: 'foreign', user_id: 'other', student_number: '2', course: 'BSIT', users: { full_name: 'Other' } },
  ] } });
  assert.equal((await fixture.module('certificates').checkClearanceStatus('foreign')).error.code, 'FORBIDDEN');
  assert.equal(fixture.serviceCalls, 0);
  const own = await fixture.module('certificates').checkClearanceStatus('own');
  assert.equal(own.error, null);
  assert.equal(own.data.student_name, 'Self');
});

// The 15 criteria of the Evaluation Form for Practicum Trainees, all rated 4 unless overridden.
const traineeForm = (ratings = {}, extra = {}) => ({
  division_assigned: 'IT Department', field_of_training: 'Web development', certified: true,
  ratings: { ...Object.fromEntries(['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10'].map(id => [id, 4])), ...ratings },
  ...extra,
});

test('evaluation rejects invalid numeric scores and out-of-range rubric entries before saving', async () => {
  const fixture = workflowFixture('Supervisor');
  for (const performance_score of [NaN, Infinity, -1, 101, '75']) {
    const result = await fixture.module('evaluations').createEvaluation({ student_id: 'student', feedback: 'Feedback', performance_score });
    assert.equal(result.error.code, 'VALIDATION_FAILURE');
  }
  const result = await fixture.module('evaluations').createEvaluation({ student_id: 'student', feedback: 'Feedback', ...traineeForm({ A1: 6 }) });
  assert.equal(result.error.code, 'VALIDATION_FAILURE');
  for (const bad of [{ division_assigned: '  ' }, { field_of_training: '' }, { certified: false }])
    assert.equal((await fixture.module('evaluations').createEvaluation({ student_id: 'student', feedback: 'Feedback', ...traineeForm({}, bad) })).error.code, 'VALIDATION_FAILURE');
  assert.equal(fixture.writes.length, 0);
});

test('evaluation uses a 5-point rating per criterion and requires a comment for any rating below 3', async () => {
  const fixture = workflowFixture('Supervisor', { tables: {
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [{ student_id: 'student', supervisor_id: 'supervisor', assignment_id: 'assignment', assignment_status: 'active' }],
  }, trainees: [{ student_id: 'student', completed_hours: 486, required_hours: 486 }] });
  const evaluations = fixture.module('evaluations');
  for (const bad of [0, 6, 2.5, '4', NaN])
    assert.equal((await evaluations.createEvaluation({ student_id: 'student', feedback: 'Fine', ...traineeForm({ B3: bad }) })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await evaluations.createEvaluation({ student_id: 'student', feedback: 'No rubric', division_assigned: 'IT', field_of_training: 'Web', certified: true })).error.code, 'VALIDATION_FAILURE');
  const missing = await evaluations.createEvaluation({ student_id: 'student', feedback: '   ', ...traineeForm({ A4: 2 }) });
  assert.equal(missing.error.code, 'VALIDATION_FAILURE');
  assert.match(missing.error.message, /below 3/);
  assert.equal(fixture.writes.length, 0);

  assert.equal((await evaluations.createEvaluation({ student_id: 'student', feedback: '', ...traineeForm() })).error, null);
  assert.equal((await evaluations.createEvaluation({ student_id: 'student', feedback: 'Often late in week 3.', ...traineeForm({ A4: 2 }) })).error, null);
  const [first, second] = fixture.tables.evaluations;
  assert.deepEqual(fixture.tables.evaluations.map(e => e.evaluation_type), ['final', 'final']);
  // stored as weighted points per criterion (10 max for A1-A5, 5 max for B1-B10) so grades and appeals keep the 100-point scale
  assert.equal(Object.keys(first.rubric_scores).length, 15);
  assert.equal(first.rubric_scores.A1, 8);
  assert.equal(first.rubric_scores.B10, 4);
  assert.equal(first.performance_score, 80);
  assert.equal(first.feedback, '');
  assert.equal(first.division_assigned, 'IT Department');
  assert.equal(first.field_of_training, 'Web development');
  assert.equal(second.performance_score, 76);
});

test('a trainee who has not finished the required hours cannot be evaluated', async () => {
  const fixture = workflowFixture('Supervisor', { tables: {
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [{ student_id: 'student', supervisor_id: 'supervisor', assignment_id: 'assignment', assignment_status: 'active' }],
  }, trainees: [{ student_id: 'student', completed_hours: 312, required_hours: 486 }] });
  const result = await fixture.module('evaluations').createEvaluation({ student_id: 'student', feedback: '', ...traineeForm() });
  assert.equal(result.error.code, 'VALIDATION_FAILURE');
  assert.match(result.error.message, /312 of 486 hours \(174 left\)/);
  assert.equal(fixture.writes.length, 0);
});

test('modal traps keyboard focus, closes on Escape, and restores focus and scroll state', () => {
  const refs = [], effects = [];
  let onKey, closed = 0;
  let stacked = [];
  const doc = { body: { style: { overflow: 'auto' } }, querySelectorAll: () => [dialog, ...stacked],
    addEventListener(_type, handler) { onKey = handler; }, removeEventListener() { onKey = null; } };
  const element = () => ({ isConnected: true, getClientRects: () => [1], focus() { doc.activeElement = this; } });
  const trigger = element(), first = element(), last = element();
  doc.activeElement = trigger;
  const dialog = { ...element(), querySelectorAll: () => [first, last], contains: item => [first, last, dialog].includes(item) };
  const jsx = (type, props) => ({ type, props });
  const Modal = load('apps/web/src/components/ui/Modal.tsx', {
    react: { useEffect: fn => effects.push(fn), useRef: initial => { const ref = { current: initial }; refs.push(ref); return ref; }, useState: () => [true, () => {}], useId: () => 'dialog-title' },
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-dom': { createPortal: value => value },
  }, {}, { document: doc }).default;
  const output = Modal({ title: 'Confirm', open: true, onClose: () => closed++, children: 'Body' });
  refs[1].current = dialog;
  const cleanups = effects.map(effect => effect()).filter(Boolean);
  assert.equal(output.props.children.props.role, 'dialog');
  assert.equal(doc.activeElement, first);
  assert.equal(doc.body.style.overflow, 'hidden');
  last.focus();
  onKey({ key: 'Tab', shiftKey: false, preventDefault() {} });
  assert.equal(doc.activeElement, first);
  onKey({ key: 'Tab', shiftKey: true, preventDefault() {} });
  assert.equal(doc.activeElement, last);
  // A dialog stacked on top (a confirm over this form) owns the keyboard.
  stacked = [{}];
  onKey({ key: 'Escape', preventDefault() {} });
  assert.equal(closed, 0);
  stacked = [];
  onKey({ key: 'Escape', preventDefault() {} });
  assert.equal(closed, 1);
  cleanups.forEach(cleanup => cleanup());
  assert.equal(doc.activeElement, trigger);
  assert.equal(doc.body.style.overflow, 'auto');
});

test('batch attendance verification changes only requested pending records assigned to the supervisor', async () => {
  const fixture = workflowFixture('Supervisor', { tables: {
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [{ student_id: 'own-student', supervisor_id: 'supervisor', assignment_status: 'active' }],
    attendance: [
      { attendance_id: attendanceId(1), student_id: 'own-student', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
      { attendance_id: attendanceId(2), student_id: 'own-student', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
      { attendance_id: attendanceId(3), student_id: 'other-student', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
      { attendance_id: attendanceId(4), student_id: 'own-student', verification_status: 'rejected' },
    ],
  } });
  const result = await fixture.module('attendance').batchVerifyAttendance([attendanceId(1), attendanceId(3), attendanceId(4)]);
  assert.equal(result.data.verifiedCount, 1);
  assert.deepEqual(fixture.tables.attendance.map(row => row.verification_status), ['verified', 'pending', 'pending', 'rejected']);
  assert.equal(fixture.events.length, 1);
  assert.equal((await fixture.module('attendance').batchVerifyAttendance([])).error.code, 'VALIDATION_FAILURE');
  assert.equal((await fixture.module('attendance').batchVerifyAttendance(Array(21).fill(attendanceId(1)))).error.code, 'VALIDATION_FAILURE');
});

test('a concurrent attendance decision cannot be overwritten by a stale verification', async () => {
  const fixture = workflowFixture('Supervisor', { tables: {
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [{ assignment_id: 'assignment', student_id: 'student', supervisor_id: 'supervisor', assignment_status: 'active' }],
    attendance: [{ attendance_id: attendanceId(1), student_id: 'student', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' }],
  }, beforeUpdate(table, tables) { if (table === 'attendance') tables.attendance[0].verification_status = 'rejected'; } });
  const result = await fixture.module('attendance').verifyAttendance(attendanceId(1), 'verified');
  assert.equal(result.error.code, 'DUPLICATE_REQUEST');
  assert.equal(fixture.tables.attendance[0].verification_status, 'rejected');
});

test('only the assigned active supervisor can mark attendance verified or disputed', async () => {
  const tables = () => ({
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [
      { assignment_id: 'a1', student_id: 'own', supervisor_id: 'supervisor', assignment_status: 'active' },
      { assignment_id: 'a2', student_id: 'past', supervisor_id: 'supervisor', assignment_status: 'completed' },
    ],
    attendance: [
      { attendance_id: attendanceId(1), student_id: 'own', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
      { attendance_id: attendanceId(2), student_id: 'own', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
      { attendance_id: attendanceId(3), student_id: 'other', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
      { attendance_id: attendanceId(4), student_id: 'past', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
    ],
  });
  const fixture = workflowFixture('Supervisor', { tables: tables() });
  const service = fixture.module('attendance');
  assert.equal((await service.verifyAttendance(attendanceId(1), 'verified')).error, null);
  // DISPUTED in the spec is stored as verification_status 'rejected'.
  assert.equal((await service.verifyAttendance(attendanceId(2), 'rejected')).error, null);
  assert.equal((await service.verifyAttendance(attendanceId(3), 'rejected')).error.code, 'FORBIDDEN');
  assert.equal((await service.verifyAttendance(attendanceId(4), 'verified')).error.code, 'FORBIDDEN');
  assert.equal((await service.verifyAttendance(attendanceId(1), 'rejected')).error.code, 'DUPLICATE_REQUEST');
  assert.equal((await service.verifyAttendance(attendanceId(3), 'approved')).error.code, 'VALIDATION_FAILURE');
  assert.deepEqual(fixture.tables.attendance.map(row => row.verification_status), ['verified', 'rejected', 'pending', 'pending']);

  const inactive = workflowFixture('Supervisor', { status: 'inactive', tables: tables() });
  assert.equal((await inactive.module('attendance').verifyAttendance(attendanceId(1), 'verified')).error.code, 'FORBIDDEN');
  assert.equal(inactive.tables.attendance[0].verification_status, 'pending');
  const coordinator = workflowFixture('Coordinator', { tables: tables() });
  assert.equal((await coordinator.module('attendance').verifyAttendance(attendanceId(1), 'verified')).error.code, 'FORBIDDEN');
});

test('supervisor disputes via "Mark Disputed" but the stored rejected status keeps its Rejected label', () => {
  // 'rejected' is also a Coordinator exception rejection, so only the Supervisor action says Disputed.
  const page = fs.readFileSync(path.join(root, 'apps/web/app/(dashboard)/supervisor/attendance/page.tsx'), 'utf8');
  assert.match(page, /onClick=\{\(\) => handleVerify\('rejected'\)\}[\s\S]{0,300}Mark Disputed/);
  assert.match(page, /label: 'Rejected', value: 'rejected'/);
  assert.doesNotMatch(page, /'Disputed'|Reject Record/);
  assert.doesNotMatch(page, /<Badge status=\{[^}]*verification_status\}>/);
});

test('Coordinator attendance exceptions use one audited database decision', async () => {
  let call = null;
  const fixture = workflowFixture('Coordinator', { rpc(name, args) {
    if (name === 'coordinator_decide_attendance_exception') {
      call = { name, args };
      return { data: attendanceId(8), error: null };
    }
  } });
  const result = await fixture.module('attendance').coordinatorOverrideVerifyAttendance(
    attendanceId(8), 'verified', 'Supervisor unavailable; evidence reviewed.'
  );
  assert.equal(result.error, null);
  assert.equal(JSON.stringify(call), JSON.stringify({ name: 'coordinator_decide_attendance_exception', args: {
    p_attendance_id: attendanceId(8), p_verification_status: 'verified',
    p_override_reason: 'Supervisor unavailable; evidence reviewed.',
  } }));
  assert.equal(fixture.events.length, 0, 'the database transaction writes its own required audit record');
});

test('Coordinator attendance exception reports a failed decision and audit transaction', async () => {
  const fixture = workflowFixture('Coordinator', { rpc(name) {
    return name === 'coordinator_decide_attendance_exception'
      ? { data: null, error: { code: 'XX000', message: 'audit insert failed' } }
      : undefined;
  } });
  const result = await fixture.module('attendance').coordinatorOverrideVerifyAttendance(
    attendanceId(8), 'rejected', 'Evidence does not support this attendance event.'
  );
  assert.equal(result.error.code, 'SERVER_FAILURE');
  assert.match(result.error.message, /apply and audit/);
  assert.equal(fixture.events.length, 0);
});

test('student approval cannot change staff accounts or overwrite an earlier decision', async () => {
  const fixture = workflowFixture('Coordinator');
  fixture.tables.users.push(
    { user_id: 'admin-target', role: 'Admin', account_status: 'pending' },
    { user_id: 'student-target', role: 'Student', account_status: 'pending', email: 'test@example.invalid' },
  );
  fixture.tables.students = [{ student_id: 'student-target-id', user_id: 'student-target', course: 'BSIT' }];
  const auth = fixture.module('auth');
  assert.equal((await auth.updateStudentAccountStatus('admin-target', 'active')).error.code, 'FORBIDDEN');
  assert.equal(fixture.tables.users[1].account_status, 'pending');
  const approval = await auth.updateStudentAccountStatus('student-target', 'active');
  assert.equal(approval.error, null);
  assert.equal(approval.data.emailQueued, true);
  assert.equal((await auth.updateStudentAccountStatus('student-target', 'rejected')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await auth.updateStudentAccountStatus('student-target', 'rejected', 'too short')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await auth.updateStudentAccountStatus('student-target', 'rejected', 'Student ID photo is unreadable.')).error.code, 'NOT_FOUND');
  assert.equal(fixture.tables.users[2].account_status, 'active');
  assert.equal(fixture.emailCount, 0);
  assert.equal((await auth.updateStudentAccountStatus('student-target', 'inactive')).error.code, 'VALIDATION_FAILURE');
});

function resetFixture() {
  const fixture = workflowFixture('Coordinator');
  fixture.tables.users.push(
    { user_id: 'ics-student', role: 'Student', account_status: 'active', must_change_password: false },
    { user_id: 'ibe-student', role: 'Student', account_status: 'active', must_change_password: false },
    { user_id: 'pending-student', role: 'Student', account_status: 'pending', must_change_password: false },
  );
  fixture.tables.students = [
    { student_id: 's1', user_id: 'ics-student', student_number: '2021-00123', course: 'BSIT', users: { role: 'Student', account_status: 'active' } },
    { student_id: 's2', user_id: 'ibe-student', student_number: '2021-00456', course: 'BSBA-HRM', users: { role: 'Student', account_status: 'active' } },
    { student_id: 's3', user_id: 'pending-student', student_number: '123', course: 'BSIT', users: { role: 'Student', account_status: 'pending' } },
  ];
  return fixture;
}

test('coordinator reset sets the student number as password, forces a change and audits without the password', async () => {
  const fixture = resetFixture();
  const result = await fixture.module('auth').resetStudentPasswordToDefault('ics-student');
  assert.equal(result.error, null);
  assert.deepEqual(fixture.authUpdates, [{ id: 'ics-student', password: '2021-00123' }]);
  assert.equal(fixture.tables.users.find(row => row.user_id === 'ics-student').must_change_password, true);
  const event = fixture.events.find(e => e.action === 'STUDENT_PASSWORD_RESET_TO_DEFAULT');
  assert.equal(event.entity_id, 'ics-student');
  assert.doesNotMatch(JSON.stringify(event), /2021-00123/);
});

test('coordinator cannot reset a student outside the granted department or one who is not active', async () => {
  const fixture = resetFixture();
  const auth = fixture.module('auth');
  assert.equal((await auth.resetStudentPasswordToDefault('ibe-student')).error.code, 'FORBIDDEN');
  assert.equal((await auth.resetStudentPasswordToDefault('pending-student')).error.code, 'NOT_FOUND');
  assert.equal(fixture.authUpdates.length, 0);
  assert.equal(fixture.tables.users.some(row => row.must_change_password), false);
});

const importHeader = 'full_name,email,student_number,course\n';

test('CSV parser handles quotes, embedded commas and newlines, CRLF and blank lines', () => {
  const { parseCsv } = load('apps/web/src/lib/csv.ts');
  // Arrays built inside the vm context have another prototype, so compare as JSON.
  assert.equal(JSON.stringify(parseCsv('﻿a,b\r\n"x, ""y""",z\n\n"line\nbreak",\n')),
    JSON.stringify([['a', 'b'], ['x, "y"', 'z'], ['line\nbreak', '']]));
});

test('import preview flags duplicates, existing accounts and courses outside the department', async () => {
  const fixture = workflowFixture('Coordinator');
  fixture.tables.users.push({ user_id: 'old', email: 'taken@example.test', role: 'Student' });
  const csv = importHeader + [
    'Ana Cruz,ana@example.test,2021-0001,bsit',
    'Ben Lee,ANA@example.test,2021-0002,BSIT',
    'Cy Dee,cy@example.test,2021-0003,BSBA-HRM',
    'Di Eve,taken@example.test,2021-0004,BSIT',
    'Ed Fox,ed@example.test,2021-0001,BSIT',
    ',bad,,BSN',
  ].join('\n');
  const result = await fixture.module('studentImport').previewStudentImport(csv);
  assert.equal(result.error, null);
  const [ana, ben, cy, di, ed, bad] = result.data.rows;
  assert.equal(ana.errors.length, 0);
  assert.equal(ana.course, 'BSIT');
  assert.match(ben.errors.join(' '), /Email appears more than once/);
  assert.match(cy.errors.join(' '), /outside your department/);
  assert.match(di.errors.join(' '), /email already exists/);
  assert.match(ed.errors.join(' '), /Student number appears more than once/);
  assert.equal(bad.errors.length, 4);
  assert.equal(result.data.errorCount, 5);
  assert.equal(fixture.tables.users.length, 2);
});

test('import rejects a wrong header, oversize files and non-coordinators', async () => {
  const fixture = workflowFixture('Coordinator');
  const service = fixture.module('studentImport');
  assert.equal((await service.previewStudentImport('name,email\nA,a@example.test')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.previewStudentImport(importHeader)).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.previewStudentImport('x'.repeat(1_000_001))).error.code, 'VALIDATION_FAILURE');
  const tooMany = importHeader + Array.from({ length: 501 }, (_, i) => `N${i},n${i}@example.test,S${i},BSIT`).join('\n');
  assert.equal((await service.previewStudentImport(tooMany)).error.code, 'VALIDATION_FAILURE');
  const admin = workflowFixture('Admin');
  assert.equal((await admin.module('studentImport').previewStudentImport(importHeader + 'A,a@example.test,1,BSIT')).error.code, 'FORBIDDEN');
  assert.equal((await admin.module('studentImport').commitStudentImport(importHeader + 'A,a@example.test,1,BSIT')).error.code, 'FORBIDDEN');
});

test('import commit creates active students with the default password and a forced change', async () => {
  const fixture = workflowFixture('Coordinator');
  const csv = importHeader + 'Ana Cruz,ana@example.test,2021-00001,BSIT\nBen Lee,ben@example.test,123,BS-CPE\n';
  const result = await fixture.module('studentImport').commitStudentImport(csv);
  assert.equal(result.error, null);
  assert.equal(result.data.imported, 2);
  const imported = fixture.tables.users.filter(row => row.role === 'Student');
  assert.equal(imported.length, 2);
  assert.ok(imported.every(row => row.account_status === 'active' && row.must_change_password === true));
  assert.deepEqual(fixture.importedPasswords, ['2021-00001', 'cdm-123']);
  assert.equal((fixture.tables.pending_staff_invites || []).length, 0);
  assert.equal(fixture.events.at(-1).action, 'STUDENT_IMPORTED');
  assert.equal(fixture.events.at(-1).details.count, 2);
  assert.doesNotMatch(JSON.stringify(fixture.events), /2021-00001|cdm-123/);
});

test('import commit writes nothing when any row has an error', async () => {
  const fixture = workflowFixture('Coordinator');
  const csv = importHeader + 'Ana Cruz,ana@example.test,2021-0001,BSIT\nBad Row,not-an-email,2021-0002,BSIT\n';
  const result = await fixture.module('studentImport').commitStudentImport(csv);
  assert.equal(result.error.code, 'VALIDATION_FAILURE');
  assert.equal(fixture.tables.users.filter(row => row.role === 'Student').length, 0);
  assert.equal(fixture.importedPasswords.length, 0);
});

test('import commit removes every account it created when a later row fails', async () => {
  const fixture = workflowFixture('Coordinator', { createUserFails: input => input.email === 'cy@example.test' });
  const csv = importHeader + [
    'Ana Cruz,ana@example.test,2021-0001,BSIT',
    'Ben Lee,ben@example.test,2021-0002,BSIT',
    'Cy Dee,cy@example.test,2021-0003,BSIT',
  ].join('\n');
  const result = await fixture.module('studentImport').commitStudentImport(csv);
  assert.equal(result.error.code, 'SERVER_FAILURE');
  assert.match(result.error.message, /Line 4/);
  assert.match(result.error.message, /Nothing was imported/);
  assert.equal(fixture.tables.users.filter(row => row.role === 'Student').length, 0);
  assert.equal((fixture.tables.students || []).length, 0);
  assert.equal(fixture.deleted, 2);
  assert.equal((fixture.tables.pending_staff_invites || []).length, 0);
  assert.equal(fixture.events.at(-1).action, 'STUDENT_IMPORT_FAILED');
  assert.equal(fixture.events.at(-1).details.rolled_back, 2);
});

const advisorTables = () => ({
  users: [
    { user_id: 'actor', role: 'Coordinator', account_status: 'active' },
    { user_id: 'adv-ics', email: 'santos@example.test', role: 'Advisor', account_status: 'active' },
    { user_id: 'adv-ibe', email: 'reyes@example.test', role: 'Advisor', account_status: 'active' },
  ],
  advisors: [{ user_id: 'adv-ics', department: 'ICS' }, { user_id: 'adv-ibe', department: 'IBE' }],
});

test('import accepts the optional section and advisor_email columns and flags bad advisors', async () => {
  const fixture = workflowFixture('Coordinator', { tables: advisorTables() });
  const service = fixture.module('studentImport');
  const header = importHeader.trim() + ',section,advisor_email\n';
  const result = await service.previewStudentImport(header + [
    'Ana Cruz,ana@example.test,2021-0001,BSIT,4A,Santos@example.test',
    'Ben Lee,ben@example.test,2021-0002,BSIT,4A,nobody@example.test',
    'Cy Dee,cy@example.test,2021-0003,BSIT,4A,reyes@example.test',
    'Di Eve,di@example.test,2021-0004,BSIT,,',
    `Ed Fox,ed@example.test,2021-0005,BSIT,${'x'.repeat(41)},`,
  ].join('\n'));
  assert.equal(result.error, null);
  const [ana, ben, cy, di, ed] = result.data.rows;
  assert.equal(ana.errors.length, 0);
  assert.equal(ana.advisor_user_id, 'adv-ics');
  assert.match(ben.errors.join(' '), /No active advisor/);
  assert.match(cy.errors.join(' '), /different department/);
  assert.equal(di.errors.length, 0);
  assert.equal(di.advisor_user_id, null);
  assert.match(ed.errors.join(' '), /Section is 40 characters/);
  // The original four columns, or any prefix of the optional ones, still work; a gap or a stray column does not.
  assert.equal((await service.previewStudentImport(importHeader + 'Ana,a@example.test,1,BSIT')).error, null);
  assert.equal((await service.previewStudentImport(importHeader.trim() + ',section\nAna,a@example.test,1,BSIT,4A')).error, null);
  assert.equal((await service.previewStudentImport(importHeader.trim() + ',advisor_email\nAna,a@example.test,1,BSIT,x@y.test')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.previewStudentImport(header.trim() + ',extra\nAna,a@example.test,1,BSIT,,,')).error.code, 'VALIDATION_FAILURE');
});

test('import commit stores the section and the active advisor link with the new student', async () => {
  const fixture = workflowFixture('Coordinator', { tables: advisorTables() });
  const csv = importHeader.trim() + ',section,advisor_email\nAna Cruz,ana@example.test,2021-0001,BSIT,4A,santos@example.test\nBen Lee,ben@example.test,2021-0002,BSIT,,\n';
  const result = await fixture.module('studentImport').commitStudentImport(csv);
  assert.equal(result.error, null);
  const [ana, ben] = fixture.tables.students;
  assert.equal(ana.section, '4A');
  assert.equal(ben.section, undefined, 'a row without a section is left alone');
  assert.deepEqual(fixture.tables.advisor_students.map(link => [link.student_id, link.advisor_user_id, link.assigned_by]), [[ana.student_id, 'adv-ics', 'actor']]);
});

test('Super Admin invites an Advisor with a department; nobody else can', async () => {
  const input = { full_name: 'Prof Santos', email: 'santos@example.invalid', department: 'ICS' };
  const fixture = workflowFixture('Admin');
  const result = await fixture.module('admin').createAdvisor(input);
  assert.equal(result.error, null);
  assert.equal(fixture.tables.users.find(row => row.user_id === 'new-user').role, 'Advisor');
  assert.deepEqual(fixture.tables.advisors.map(row => [row.user_id, row.department, row.created_by]), [['new-user', 'ICS', 'actor']]);
  assert.deepEqual(fixture.invites, ['santos@example.invalid']);
  assert.equal(fixture.events[0].action, 'OJT_ADVISOR_INVITED');
  assert.equal((await workflowFixture('Admin').module('admin').createAdvisor({ ...input, department: 'LAW' })).error.code, 'VALIDATION_FAILURE');
  for (const role of ['Coordinator', 'Supervisor', 'Student', 'Advisor']) {
    assert.equal((await workflowFixture(role).module('admin').createAdvisor(input)).error.code, 'FORBIDDEN', role);
  }
  const failing = workflowFixture('Admin', { fail: (table, op) => table === 'advisors' && op === 'insert' ? 'write failed' : null });
  assert.equal((await failing.module('admin').createAdvisor(input)).error.code, 'SERVER_FAILURE');
  assert.equal(failing.deleted, 1, 'a half-created Advisor account is removed');
});

test('an Advisor with active advisees cannot be deactivated by the Super Admin', async () => {
  const fixture = workflowFixture('Admin', { tables: { users: [
    { user_id: 'actor', role: 'Admin', account_status: 'active' },
    { user_id: 'adv-1', role: 'Advisor', account_status: 'active' },
  ], advisor_students: [{ student_id: 's1', advisor_user_id: 'adv-1', ended_at: null }] } });
  const result = await fixture.module('admin').updateUserAccountStatus('adv-1', 'inactive');
  assert.equal(result.error.code, 'FORBIDDEN');
  assert.match(result.error.message, /active advisee/);
  assert.equal(fixture.tables.users.find(row => row.user_id === 'adv-1').account_status, 'active');
});

test('advisor assignment is Coordinator-only, validated, and surfaces database refusals', async () => {
  const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
  const calls = [];
  const rpc = async (name, args) => {
    if (!/advisor/.test(name)) return undefined;
    calls.push([name, args]);
    return args.p_advisor === b ? { data: null, error: { code: '42501', message: 'Student is outside your department scope' } } : { data: 2, error: null };
  };
  const coordinator = workflowFixture('Coordinator', { rpc }).module('advisors');
  assert.equal((await coordinator.assignAdvisor([a, a], a)).data.assigned, 2);
  assert.equal((await coordinator.assignAdvisor([a], b)).error.message, 'Student is outside your department scope');
  assert.equal((await coordinator.assignAdvisorBySection('BSIT', '4A', a)).data.assigned, 2);
  assert.equal(calls.at(-1)[1].p_only_unassigned, true);
  for (const bad of [() => coordinator.assignAdvisor([], a), () => coordinator.assignAdvisor(['x'], a), () => coordinator.assignAdvisor([a], 'nope'),
    () => coordinator.assignAdvisorBySection('BSIT', '  ', a), () => coordinator.setStudentSection(a, 'x'.repeat(41)), () => coordinator.unassignAdvisor('1')]) {
    assert.equal((await bad()).error.code, 'VALIDATION_FAILURE');
  }
  const before = calls.length;
  for (const role of ['Advisor', 'Supervisor', 'Student', 'Admin']) {
    const other = workflowFixture(role, { rpc }).module('advisors');
    assert.equal((await other.assignAdvisor([a], a)).error.code, 'FORBIDDEN', role);
    assert.equal((await other.assignAdvisorBySection('BSIT', '4A', a)).error.code, 'FORBIDDEN', role);
    assert.equal((await other.unassignAdvisor(a)).error.code, 'FORBIDDEN', role);
    assert.equal((await other.setStudentSection(a, '4A')).error.code, 'FORBIDDEN', role);
    assert.equal((await other.listAdvisorOptions()).error.code, 'FORBIDDEN', role);
  }
  assert.equal(calls.length, before, 'no database call is made for a refused actor');
});

test('Advisor dashboard and chat services refuse every other role and any student who is not an active advisee', async () => {
  const s1 = '11111111-1111-4111-8111-111111111111', s2 = '22222222-2222-4222-8222-222222222222';
  const links = [
    { student_id: s1, advisor_user_id: 'actor', ended_at: null },
    { student_id: s2, advisor_user_id: 'actor', ended_at: '2026-12-01' }, // reassigned away
  ];
  const mine = workflowFixture('Advisor', { tables: { advisor_students: links } });
  const chat = mine.module('advisorChat');
  const dash = mine.module('advisorDashboard');
  // Not an advisee (ended link or unknown id): refused before any database write or message.
  for (const id of [s2, '33333333-3333-4333-8333-333333333333']) {
    assert.equal((await chat.sendAdvisorMessage(id, 'hello')).error.code, 'FORBIDDEN');
    assert.equal((await chat.listAdvisorThread(id)).error.code, 'FORBIDDEN');
    assert.equal((await dash.getAdviseeDetail(id)).error.code, 'FORBIDDEN');
  }
  assert.equal(mine.writes.length, 0);
  // Input checks come before anything is sent.
  assert.equal((await chat.sendAdvisorMessage('not-a-uuid', 'hello')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await chat.sendAdvisorMessage(s1, '   ')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await chat.sendAdvisorMessage(s1, 'x'.repeat(4001))).error.code, 'VALIDATION_FAILURE');
  assert.equal((await chat.sendAdvisorMessage(s1, 'hi', 'broadcast')).error.code, 'VALIDATION_FAILURE', 'a broadcast goes through broadcastToAdvisees');
  assert.equal((await chat.sendAdvisorMessage(s1, 'hi', 'message', 'not-a-uuid')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await chat.broadcastToAdvisees('')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await dash.addDocumentFeedback('nope', 'text')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await dash.addDocumentFeedback(s1, ' ')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await dash.addDocumentFeedback(s1, 'x'.repeat(2001))).error.code, 'VALIDATION_FAILURE');
  for (const role of ['Coordinator', 'Supervisor', 'Student', 'Admin']) {
    const other = workflowFixture(role, { tables: { advisor_students: links } });
    const c = other.module('advisorChat'), d = other.module('advisorDashboard');
    for (const result of [
      await c.sendAdvisorMessage(s1, 'hello'), await c.listAdvisorThread(s1), await c.broadcastToAdvisees('hello'), await c.listAdvisorConversations(),
      await d.getAdvisorDashboard(), await d.getAdviseeDetail(s1), await d.addDocumentFeedback(s1, 'feedback'),
    ]) assert.equal(result.error.code, 'FORBIDDEN', role);
    assert.equal(other.writes.length, 0, role);
  }
});

const chatFileId = '11111111-1111-4111-8111-111111111111';
const validPdf = () => file('x.pdf', 'application/pdf', Buffer.from('%PDF-1.7\nvalid chat document'));

test('chat attachment upload slots are limited to Coordinators and Supervisors, allowed types and 10 MB', async () => {
  const coordinator = workflowFixture('Coordinator');
  const slot = await coordinator.module('chatAttachments').createChatAttachmentUpload({ file_name: 'Plan.PDF', file_size: 1000 });
  assert.equal(slot.error, null);
  assert.match(slot.data.pendingPath, /^chat-pending\/actor\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(slot.data.token, 'upload-token');
  const chat = coordinator.module('chatAttachments');
  assert.equal((await chat.createChatAttachmentUpload({ file_name: 'run.exe', file_size: 10 })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await chat.createChatAttachmentUpload({ file_name: 'big.pdf', file_size: 10 * 1024 * 1024 + 1 })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await chat.createChatAttachmentUpload({ file_name: 'empty.pdf', file_size: 0 })).error.code, 'VALIDATION_FAILURE');
  for (const role of ['Student', 'Admin']) {
    const other = workflowFixture(role);
    assert.equal((await other.module('chatAttachments').createChatAttachmentUpload({ file_name: 'a.pdf', file_size: 10 })).error.code, 'FORBIDDEN');
    assert.equal(other.storageOps.length, 0);
  }
});

test('finalizing a chat attachment validates the bytes, then moves it into chat/<user>/', async () => {
  const fixture = workflowFixture('Supervisor', { downloadFile: validPdf });
  const chat = fixture.module('chatAttachments');
  const result = await chat.finalizeChatAttachment({ pendingPath: `chat-pending/actor/${chatFileId}.pdf`, file_name: 'Site/Plan.pdf' });
  assert.equal(result.error, null);
  assert.equal(result.data.path, `chat/actor/${chatFileId}.pdf`);
  assert.equal(result.data.name, 'Site_Plan.pdf');
  assert.equal(JSON.stringify(fixture.storageOps.at(-1)), JSON.stringify(['move', `chat-pending/actor/${chatFileId}.pdf`, `chat/actor/${chatFileId}.pdf`]));
});

test('finalizing refuses another user path, a bad name or fake file content and deletes the upload', async () => {
  const fake = workflowFixture('Coordinator', { downloadFile: () => file('x.pdf', 'application/pdf', Buffer.from('MZ not a pdf')) });
  const chat = fake.module('chatAttachments');
  const rejected = await chat.finalizeChatAttachment({ pendingPath: `chat-pending/actor/${chatFileId}.pdf`, file_name: 'Plan.pdf' });
  assert.equal(rejected.error.code, 'VALIDATION_FAILURE');
  assert.equal(JSON.stringify(fake.storageOps.at(-1)), JSON.stringify(['remove', `chat-pending/actor/${chatFileId}.pdf`]));
  assert.equal(fake.storageOps.some(op => op[0] === 'move'), false);

  const fixture = workflowFixture('Coordinator', { downloadFile: validPdf });
  const valid = fixture.module('chatAttachments');
  for (const pendingPath of [`chat-pending/someone-else/${chatFileId}.pdf`, `chat/actor/${chatFileId}.pdf`, `chat-pending/actor/${chatFileId}.exe`, 'chat-pending/actor/../x.pdf'])
    assert.equal((await valid.finalizeChatAttachment({ pendingPath, file_name: 'a.pdf' })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await valid.finalizeChatAttachment({ pendingPath: `chat-pending/actor/${chatFileId}.pdf`, file_name: '  ' })).error.code, 'VALIDATION_FAILURE');
  assert.equal(fixture.storageOps.length, 0);
  assert.equal((await workflowFixture('Student').module('chatAttachments').finalizeChatAttachment({ pendingPath: `chat-pending/actor/${chatFileId}.pdf`, file_name: 'a.pdf' })).error.code, 'FORBIDDEN');
});

test('chat attachment links are 60-second downloads for visible chat messages only', async () => {
  const messageId = '22222222-2222-4222-8222-222222222222';
  const fixture = workflowFixture('Coordinator', { tables: { chat_messages: [
    { message_id: messageId, attachment_path: `chat/other/${chatFileId}.pdf`, attachment_name: 'Plan.pdf' },
    { message_id: '33333333-3333-4333-8333-333333333333', attachment_path: `actor/reports/${chatFileId}.pdf`, attachment_name: 'Report.pdf' },
  ] } });
  const chat = fixture.module('chatAttachments');
  const link = await chat.getChatAttachmentUrl(messageId);
  assert.equal(link.error, null);
  assert.match(link.data.signedUrl, /token=t/);
  assert.equal(JSON.stringify(fixture.storageOps.at(-1)), JSON.stringify(['signedUrl', `chat/other/${chatFileId}.pdf`, 60, 'Plan.pdf']));
  const before = fixture.storageOps.length;
  assert.equal((await chat.getChatAttachmentUrl('44444444-4444-4444-8444-444444444444')).error.code, 'FORBIDDEN');
  assert.equal((await chat.getChatAttachmentUrl('33333333-3333-4333-8333-333333333333')).error.code, 'FORBIDDEN');
  assert.equal((await chat.getChatAttachmentUrl('not-a-uuid')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await workflowFixture('Student').module('chatAttachments').getChatAttachmentUrl(messageId)).error.code, 'FORBIDDEN');
  assert.equal(fixture.storageOps.length, before);
});

const incidentId = n => `55555555-5555-4555-8555-00000000000${n}`;
function incidentFixture(role = 'Coordinator') {
  return workflowFixture(role, { tables: { incident_reports: [
    { incident_id: incidentId(1), category: 'harassment', description: 'Unwanted remarks at work.', status: 'submitted', coordinator_response: null,
      created_at: '2026-10-20T01:00:00Z', reviewed_at: null, students: { student_number: '2021-0001', course: 'BSIT', users: { full_name: 'Ana Cruz' } } },
    { incident_id: incidentId(2), category: 'safety', description: 'No protective gear provided.', status: 'closed', coordinator_response: 'Resolved with the HTE.',
      created_at: '2026-10-19T01:00:00Z', reviewed_at: '2026-10-19T05:00:00Z', students: [{ student_number: '2021-0002', course: 'BSIT', users: [{ full_name: 'Ben Lee' }] }] },
  ] } });
}

test('coordinators list incident reports with student details; open filter hides closed reports', async () => {
  const fixture = incidentFixture();
  const service = fixture.module('incidentReports');
  const open = await service.listIncidentReports('open');
  assert.equal(open.error, null);
  assert.equal(JSON.stringify(open.data.map(row => [row.incident_id, row.student_name, row.student_number])), JSON.stringify([[incidentId(1), 'Ana Cruz', '2021-0001']]));
  const all = await service.listIncidentReports('all');
  assert.equal(all.data.length, 2);
  assert.equal(all.data[1].student_name, 'Ben Lee');
  for (const role of ['Supervisor', 'Admin', 'Student'])
    assert.equal((await incidentFixture(role).module('incidentReports').listIncidentReports('all')).error.code, 'FORBIDDEN');
});

test('incident review requires a response to close, refuses closed reports and audits without contents', async () => {
  const fixture = incidentFixture();
  const service = fixture.module('incidentReports');
  assert.equal((await service.reviewIncidentReport({ incident_id: incidentId(1), status: 'closed', response: '  ' })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.reviewIncidentReport({ incident_id: 'nope', status: 'acknowledged' })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.reviewIncidentReport({ incident_id: incidentId(1), status: 'submitted' })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.reviewIncidentReport({ incident_id: incidentId(2), status: 'acknowledged' })).error.code, 'FORBIDDEN');
  assert.equal(fixture.tables.incident_reports[1].status, 'closed');

  const ack = await service.reviewIncidentReport({ incident_id: incidentId(1), status: 'acknowledged' });
  assert.equal(ack.error, null);
  const row = fixture.tables.incident_reports[0];
  assert.equal(row.status, 'acknowledged');
  assert.equal(row.reviewed_by, 'actor');
  const event = fixture.events.at(-1);
  assert.equal(event.action, 'INCIDENT_REPORT_ACKNOWLEDGED');
  assert.doesNotMatch(JSON.stringify(event), /Unwanted remarks/);

  const supervisor = incidentFixture('Supervisor');
  assert.equal((await supervisor.module('incidentReports').reviewIncidentReport({ incident_id: incidentId(1), status: 'acknowledged' })).error.code, 'FORBIDDEN');
  assert.equal(supervisor.tables.incident_reports[0].status, 'submitted');
});

test('server auth cookie is named after the browser Supabase URL, not the server-side URL', () => {
  const name = env => load('apps/web/src/lib/supabase/auth-cookie.ts', {}, env).authCookieOptions();
  assert.equal(name({ NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:57321', SUPABASE_URL: 'http://host.docker.internal:57321' }).name, 'sb-127-auth-token');
  assert.equal(name({ NEXT_PUBLIC_SUPABASE_URL: 'https://abcd1234.supabase.co' }).name, 'sb-abcd1234-auth-token');
  assert.equal(name({}), undefined);
  assert.equal(name({ NEXT_PUBLIC_SUPABASE_URL: 'not a url' }), undefined);
  for (const file of ['apps/web/src/lib/supabase/server.ts', 'apps/web/src/lib/supabase/middleware.ts', 'apps/web/middleware.ts'])
    assert.match(fs.readFileSync(path.join(root, file), 'utf8'), /cookieOptions: authCookieOptions\(\)/, file);
});

test('default student password is the student number, prefixed when shorter than 8 characters', () => {
  const { defaultStudentPassword } = load('apps/web/src/lib/default-password.ts');
  assert.equal(defaultStudentPassword('2021-00123'), '2021-00123');
  assert.equal(defaultStudentPassword(' 123 '), 'cdm-123');
});

test('duplicate Supabase signup identities are not deleted or persisted as new students', async () => {
  const fixture = workflowFixture(null, { signupResponse: { data: { user: { id: 'existing-user', identities: [] }, session: null }, error: null } });
  const idToken = 'abcdef0123456789abcdef01';
  const result = await fixture.module('auth').registerStudent({ full_name: 'Test Person', email: 'known@example.invalid', password: 'tulip-Lantern-82-river', student_number: 'TEST-100', course: 'BSIT', year_level: 4, privacy_consent: true,
    id_card_front_path: `id-cards/123456789012_${idToken}_front.jpg`, id_card_back_path: `id-cards/123456789012_${idToken}_back.jpg` });
  assert.equal(result.error.code, 'DUPLICATE_REQUEST');
  assert.doesNotMatch(result.error.message, /known@example.invalid/);
  assert.equal(fixture.deleted, 0);
  assert.equal(fixture.writes.some(write => write.table === 'students' && write.op === 'upsert'), false);
});

test('student approval requires a verified email before activation', async () => {
  const fixture = workflowFixture('Coordinator', { unconfirmedUsers: ['student-target'] });
  fixture.tables.users.push({ user_id: 'student-target', role: 'Student', account_status: 'pending', email: 'test@example.invalid' });
  fixture.tables.students = [{ student_id: 'student-target-id', user_id: 'student-target', course: 'BSIT' }];
  const result = await fixture.module('auth').updateStudentAccountStatus('student-target', 'active');
  assert.equal(result.error.code, 'FORBIDDEN');
  assert.equal(fixture.tables.users[1].account_status, 'pending');
  assert.equal(fixture.writes.some(write => write.table === 'users' && write.op === 'update'), false);
});

test('coordinator invitation rolls back failed profile writes and activates only complete accounts', async () => {
  for (const failingWrite of [['users','update'], ['coordinators','insert'], null]) {
    const fixture = workflowFixture('Admin', { fail: (table, op) => table === failingWrite?.[0] && op === failingWrite?.[1] ? 'write failed' : null });
    const result = await fixture.module('admin').createSystemUser({ full_name: 'Test Coordinator', email: 'staff@example.invalid', role: 'OJT Coordinator', programs: ['ICS'] });
    if (failingWrite) {
      assert.equal(result.error.code, 'SERVER_FAILURE');
      assert.equal(fixture.deleted, 1);
      assert.equal(fixture.tables.users.some(row => row.user_id === 'new-user'), false);
      assert.equal(fixture.events.length, 0);
    } else {
      assert.equal(result.error, null);
      assert.equal(fixture.tables.users.find(row => row.user_id === 'new-user').account_status, 'active');
      assert.equal(fixture.tables.coordinators.length, 1);
      assert.equal(fixture.tables.staff_capability_grants.length, 2);
      assert.deepEqual(fixture.invites, ['staff@example.invalid']);
      assert.deepEqual(fixture.tables.pending_staff_invites, [], 'pending staff email is removed after creation');
      assert.equal(fixture.events[0].action, 'OJT_COORDINATOR_INVITED');
    }
  }
});

test('staff invitations roll back the created account when the setup email cannot be sent', async () => {
  for (const [name, call] of [
    ['admin', service => service.createSystemUser({ full_name: 'Test Coordinator', email: 'staff@example.invalid', role: 'OJT Coordinator', programs: ['ICS'] })],
    ['supervisors', service => service.createSupervisor({ full_name: 'Supervisor', email: 'supervisor@example.test', company_id: 'company-1', position: 'Mentor' })],
  ]) {
    const fixture = workflowFixture(name === 'admin' ? 'Admin' : 'Coordinator', { inviteError: 'smtp down' });
    const result = await call(fixture.module(name));
    assert.equal(result.error.code, 'SERVER_FAILURE');
    assert.equal(fixture.deleted, 1);
    assert.equal(fixture.tables.users.some(row => row.user_id === 'new-user'), false);
    assert.equal(fixture.events.length, 0);
  }
});

test('Coordinator supervisor onboarding creates a Supervisor account and sends its setup invitation', async () => {
  const fixture = workflowFixture('Coordinator');
  const result = await fixture.module('supervisors').createSupervisor({ full_name: 'Supervisor', email: 'supervisor@example.test', company_id: 'company-1', position: 'Mentor' });
  assert.equal(result.error, null);
  assert.deepEqual(fixture.invites, ['supervisor@example.test']);
  assert.deepEqual(fixture.tables.pending_staff_invites, []);
  assert.equal(fixture.tables.users.find(row => row.user_id === 'new-user').role, 'Supervisor');
  assert.equal(fixture.tables.supervisors.length, 1);
});

test('administrator cannot disable their own account or report success for a missing user', async () => {
  const fixture = workflowFixture('Admin');
  assert.equal((await fixture.module('admin').updateUserAccountStatus('actor', 'inactive')).error.code, 'VALIDATION_FAILURE');
  assert.equal(fixture.tables.users[0].account_status, 'active');
  assert.equal((await fixture.module('admin').updateUserAccountStatus('missing', 'active')).error.code, 'NOT_FOUND');
  assert.equal(fixture.events.length, 0);
});

test('Super Admin cannot deactivate a Coordinator who still has active students in their department', async () => {
  const coordinator = (id, department) => [
    { user_id: id, role: 'Coordinator', account_status: 'active', full_name: id, email: `${id}@example.test` },
    { user_id: id, capability: 'academic_workflows', department_scope: department, revoked_at: null },
  ];
  const [icsUser, icsGrant] = coordinator('co-ics', 'ICS');
  const [ibeUser, ibeGrant] = coordinator('co-ibe', 'IBE');
  const fixture = workflowFixture('Admin', { tables: {
    staff_capability_grants: [icsGrant, ibeGrant],
    students: [
      { student_id: 's-ics', course: 'BSIT', student_assignments: { assignment_status: 'active' } },
      { student_id: 's-ibe', course: 'BSBA', student_assignments: { assignment_status: 'completed' } },
    ],
  } });
  fixture.tables.users.push(icsUser, ibeUser);
  const admin = fixture.module('admin');
  for (const result of [await admin.deactivateSystemUser('co-ics'), await admin.updateUserAccountStatus('co-ics', 'inactive')]) {
    assert.equal(result.error?.code, 'FORBIDDEN');
    assert.match(result.error.message, /active student/i);
  }
  assert.equal(icsUser.account_status, 'active');
  assert.equal((await admin.deactivateSystemUser('co-ibe')).error, null, 'completed placements do not block');
  assert.equal(ibeUser.account_status, 'inactive');
});

test('Super Admin cannot deactivate a Supervisor who still supervises active students', async () => {
  const fixture = workflowFixture('Admin', { tables: {
    supervisors: [{ supervisor_id: 'sup-busy', user_id: 'sv-busy' }, { supervisor_id: 'sup-free', user_id: 'sv-free' }],
    student_assignments: [
      { assignment_id: 'a1', supervisor_id: 'sup-busy', assignment_status: 'active' },
      { assignment_id: 'a2', supervisor_id: 'sup-free', assignment_status: 'completed' },
    ],
  } });
  const supervisor = id => ({ user_id: id, role: 'Supervisor', account_status: 'active', full_name: id, email: `${id}@example.test` });
  const [busy, free, noProfile] = ['sv-busy', 'sv-free', 'sv-none'].map(supervisor);
  fixture.tables.users.push(busy, free, noProfile);
  const admin = fixture.module('admin');
  for (const result of [await admin.deactivateSystemUser('sv-busy'), await admin.updateUserAccountStatus('sv-busy', 'inactive')]) {
    assert.equal(result.error?.code, 'FORBIDDEN');
    assert.match(result.error.message, /active student/i);
  }
  assert.equal(busy.account_status, 'active');
  assert.equal(fixture.events.length, 0);
  assert.equal((await admin.deactivateSystemUser('sv-free')).error, null, 'completed placements do not block');
  assert.equal(free.account_status, 'inactive');
  assert.equal((await admin.deactivateSystemUser('sv-none')).error, null, 'a Supervisor without a profile row has nothing to block on');
  assert.equal((await admin.updateUserAccountStatus('sv-busy', 'active')).error, null, 'reactivation is never blocked');
});

test('Super Admin can reactivate an inactive Student but still cannot approve or reject a Student registration', async () => {
  const fixture = workflowFixture('Admin');
  const student = (id, status) => ({ user_id: id, role: 'Student', account_status: status, full_name: id, email: `${id}@example.test` });
  const [inactive, pending, rejected] = [student('st-off', 'inactive'), student('st-new', 'pending'), student('st-rej', 'rejected')];
  fixture.tables.users.push(inactive, pending, rejected);
  const admin = fixture.module('admin');
  assert.equal((await admin.updateUserAccountStatus('st-off', 'active')).error, null, 'reactivation is account access, owned by Super Admin');
  assert.equal(inactive.account_status, 'active');
  for (const [id, row] of [['st-new', pending], ['st-rej', rejected]]) {
    assert.equal((await admin.updateUserAccountStatus(id, 'active')).error?.code, 'FORBIDDEN');
    assert.equal(row.account_status, id === 'st-new' ? 'pending' : 'rejected');
  }
  assert.equal((await admin.updateUserAccountStatus('st-new', 'rejected')).error?.code, 'FORBIDDEN');
});

test('deactivation records the Super Admin reason, trimmed and capped, in the audit event', async () => {
  const cases = [['  Resigned  ', 'Resigned'], ['x'.repeat(400), 'x'.repeat(300)], ['   ', undefined], [undefined, undefined]];
  for (const [input, expected] of cases) {
    const fixture = workflowFixture('Admin');
    fixture.tables.users.push({ user_id: 'target', role: 'Supervisor', account_status: 'active', full_name: 'Target', email: 'target@example.test' });
    assert.equal((await fixture.module('admin').deactivateSystemUser('target', input)).error, null);
    assert.equal(fixture.events[0].action, 'USER_DEACTIVATED');
    assert.equal(fixture.events[0].details.reason, expected);
    assert.equal('reason' in fixture.events[0].details, expected !== undefined);
  }
});

function coordinatorDepartmentFixture(role = 'Admin', options = {}) {
  const grants = (department, capabilities = ['academic_workflows', 'department_reports']) =>
    capabilities.map(capability => ({ user_id: 'co', capability, department_scope: department, revoked_at: null }));
  const fixture = workflowFixture(role, { ...options, tables: {
    staff_capability_grants: [...grants('ICS'), ...(options.both ? grants('IBE') : [])],
    coordinators: [{ user_id: 'co', department: 'ICS' }],
    students: [
      { student_id: 's-ics', course: 'BSIT', student_assignments: { assignment_status: options.icsActive ? 'active' : 'completed' } },
      { student_id: 's-ibe', course: 'BSBA', student_assignments: { assignment_status: options.ibeActive ? 'active' : 'completed' } },
    ],
    ...options.tables,
  } });
  fixture.tables.users.push({ user_id: 'co', role: 'Coordinator', account_status: 'active', full_name: 'Co', email: 'co@example.test' });
  const active = () => fixture.tables.staff_capability_grants.filter(grant => grant.user_id === 'co' && grant.revoked_at == null)
    .map(grant => `${grant.capability}:${grant.department_scope}`).sort();
  return { fixture, active, admin: fixture.module('admin') };
}

test('Super Admin can add a department to a Coordinator with both academic and report grants', async () => {
  const { fixture, active, admin } = coordinatorDepartmentFixture();
  const result = await admin.updateCoordinatorDepartments('co', ['ICS', 'IBE']);
  assert.equal(result.error, null);
  assert.deepEqual(active(), ['academic_workflows:IBE', 'academic_workflows:ICS', 'department_reports:IBE', 'department_reports:ICS']);
  assert.equal(fixture.tables.staff_capability_grants.find(grant => grant.department_scope === 'IBE').granted_by_user_id, 'actor');
  assert.equal(fixture.events.length, 1);
  assert.equal(fixture.events[0].action, 'COORDINATOR_DEPARTMENTS_UPDATED');
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.events[0].details)), { departments: ['ICS', 'IBE'], added: ['IBE'], removed: [] });
});

test('removing a Coordinator department revokes its grants, keeps history and syncs the legacy column', async () => {
  const { fixture, active, admin } = coordinatorDepartmentFixture('Admin', { both: true });
  const result = await admin.updateCoordinatorDepartments('co', ['IBE']);
  assert.equal(result.error, null);
  assert.deepEqual(active(), ['academic_workflows:IBE', 'department_reports:IBE']);
  const revoked = fixture.tables.staff_capability_grants.filter(grant => grant.revoked_at != null);
  assert.equal(revoked.length, 2, 'revoked rows stay for the audit trail');
  assert.ok(revoked.every(grant => grant.department_scope === 'ICS' && grant.revoked_by_user_id === 'actor'));
  assert.equal(fixture.tables.coordinators[0].department, 'IBE');
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.events[0].details)), { departments: ['IBE'], added: [], removed: ['ICS'] });
});

test('removing a department with active students is blocked and changes nothing', async () => {
  const { fixture, active, admin } = coordinatorDepartmentFixture('Admin', { both: true, icsActive: true });
  const result = await admin.updateCoordinatorDepartments('co', ['IBE']);
  assert.equal(result.error.code, 'FORBIDDEN');
  assert.match(result.error.message, /active student.*ICS/i);
  assert.equal(active().length, 4);
  assert.equal(fixture.events.length, 0);
  assert.equal(fixture.tables.coordinators[0].department, 'ICS');
  // Keeping that department and dropping the other one is allowed.
  assert.equal((await admin.updateCoordinatorDepartments('co', ['ICS'])).error, null);
  assert.deepEqual(active(), ['academic_workflows:ICS', 'department_reports:ICS']);
});

test('department edit repairs a Coordinator that is missing one of the two grants and ignores no-ops', async () => {
  const { fixture, active, admin } = coordinatorDepartmentFixture('Admin', { tables: {
    staff_capability_grants: [{ user_id: 'co', capability: 'academic_workflows', department_scope: 'ICS', revoked_at: null }],
  } });
  assert.equal((await admin.updateCoordinatorDepartments('co', ['ICS'])).error, null);
  assert.deepEqual(active(), ['academic_workflows:ICS', 'department_reports:ICS']);
  const writes = fixture.writes.length;
  const events = fixture.events.length;
  assert.equal((await admin.updateCoordinatorDepartments('co', ['ICS', 'ICS'])).error, null);
  assert.equal(fixture.writes.length, writes, 'unchanged selection writes nothing');
  assert.equal(fixture.events.length, events, 'unchanged selection is not audited');
});

test('department edit rejects bad input, wrong targets and non-admins before changing anything', async () => {
  const { fixture, active, admin } = coordinatorDepartmentFixture();
  for (const bad of [[], ['XYZ'], ['ICS', 'XYZ'], undefined]) {
    assert.equal((await admin.updateCoordinatorDepartments('co', bad)).error.code, 'VALIDATION_FAILURE');
  }
  assert.equal((await admin.updateCoordinatorDepartments('missing', ['ICS'])).error.code, 'NOT_FOUND');
  fixture.tables.users.push({ user_id: 'sv', role: 'Supervisor', account_status: 'active' }, { user_id: 'off', role: 'Coordinator', account_status: 'inactive' });
  assert.equal((await admin.updateCoordinatorDepartments('sv', ['ICS'])).error.code, 'VALIDATION_FAILURE');
  assert.equal((await admin.updateCoordinatorDepartments('off', ['ICS'])).error.code, 'VALIDATION_FAILURE', 'inactive Coordinators cannot be edited');
  assert.deepEqual(active(), ['academic_workflows:ICS', 'department_reports:ICS']);
  assert.equal(fixture.events.length, 0);

  const nonAdmin = coordinatorDepartmentFixture('Coordinator');
  const denied = await nonAdmin.admin.updateCoordinatorDepartments('co', ['ICS', 'IBE']);
  assert.equal(denied.error.code, 'FORBIDDEN');
  assert.equal(nonAdmin.fixture.serviceCalls, 0);
  const aal1 = coordinatorDepartmentFixture('Admin', { aal: 'aal1' });
  assert.equal((await aal1.admin.updateCoordinatorDepartments('co', ['IBE'])).error.code, 'FORBIDDEN');
});

test('department edit surfaces failed writes without claiming success or auditing', async () => {
  for (const [table, op] of [['staff_capability_grants', 'update'], ['staff_capability_grants', 'insert']]) {
    const { fixture, admin } = coordinatorDepartmentFixture('Admin', { both: true, fail: (t, o) => t === table && o === op ? 'db down' : null });
    const selection = op === 'update' ? ['IBE'] : ['ICS', 'IBE'];
    if (op === 'insert') fixture.tables.staff_capability_grants = fixture.tables.staff_capability_grants.filter(grant => grant.department_scope === 'ICS');
    const result = await admin.updateCoordinatorDepartments('co', selection);
    assert.equal(result.error.code, 'SERVER_FAILURE');
    assert.equal(fixture.events.length, 0);
  }
});

test('Super Admin can resend a setup link only to an active Coordinator or Supervisor', async () => {
  const fixture = workflowFixture('Admin');
  fixture.tables.users.push({ user_id: 'new-user', role: 'Coordinator', account_status: 'active', email: 'co@example.test' });
  fixture.tables.users.push(
    { user_id: 'sv', role: 'Supervisor', account_status: 'active', email: 'sv@example.test' },
    { user_id: 'stu', role: 'Student', account_status: 'active', email: 'stu@example.test' },
    { user_id: 'off', role: 'Coordinator', account_status: 'inactive', email: 'off@example.test' },
  );
  const admin = fixture.module('admin');
  assert.equal((await admin.resendStaffInvite('new-user')).error, null);
  assert.deepEqual(fixture.invites, ['co@example.test']);
  assert.equal(fixture.events[0].action, 'STAFF_INVITE_RESENT');
  assert.equal(fixture.events[0].entity_id, 'new-user');
  for (const id of ['stu', 'off']) assert.equal((await admin.resendStaffInvite(id)).error.code, 'VALIDATION_FAILURE');
  assert.equal((await admin.resendStaffInvite('missing')).error.code, 'NOT_FOUND');
  assert.equal(fixture.invites.length, 1, 'rejected targets receive no email');
  assert.equal(fixture.events.length, 1);
});

test('resending a setup link fails closed for mail errors, non-admins and missing AAL2', async () => {
  const withUser = (role, options) => {
    const fixture = workflowFixture(role, options);
    fixture.tables.users.push({ user_id: 'new-user', role: 'Coordinator', account_status: 'active', email: 'co@example.test' });
    return fixture;
  };
  const smtp = withUser('Admin', { inviteError: 'smtp down' });
  assert.equal((await smtp.module('admin').resendStaffInvite('new-user')).error.code, 'SERVER_FAILURE');
  assert.equal(smtp.events.length, 0);
  for (const fixture of [withUser('Coordinator'), withUser('Admin', { aal: 'aal1' })]) {
    assert.equal((await fixture.module('admin').resendStaffInvite('new-user')).error.code, 'FORBIDDEN');
    assert.equal(fixture.serviceCalls, 0);
    assert.deepEqual(fixture.invites, []);
  }
});

test('Super Admin UI exposes department editing, resend and a required deactivation reason', () => {
  const ui = fs.readFileSync(path.join(root, 'apps/web/app/(dashboard)/admin/AdminClient.tsx'), 'utf8');
  assert.match(ui, /u\.account_status === 'active' && u\.role === 'Coordinator'[\s\S]{0,400}Edit departments/);
  assert.match(ui, /u\.account_status === 'active' && isStaff[\s\S]{0,400}Resend setup link/);
  assert.match(ui, /deactivateSystemUser\(deleteTarget\.user_id, deleteReason\)/);
  assert.match(ui, /disabled=\{!deleteReason\.trim\(\)\}/);
  assert.match(ui, /disabled=\{deptSelection\.length === 0\}/);
});

test('Super Admin actions require an AAL2 session before service-role access', async () => {
  const fixture = workflowFixture('Admin', { aal: 'aal1' });
  const result = await fixture.module('admin').listAllUsers();
  assert.equal(result.error.code, 'FORBIDDEN');
  assert.equal(fixture.serviceCalls, 0);
});

test('local Super Admin MFA can be enrolled without browser OTP autofill', () => {
  const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
  const totpConfig = config.match(/\[auth\.mfa\.totp\]([\s\S]*?)(?=\n\[|\s*$)/)?.[1];
  assert.match(totpConfig || '', /^\s*enroll_enabled\s*=\s*true\s*$/m);
  assert.match(totpConfig || '', /^\s*verify_enabled\s*=\s*true\s*$/m);

  const gate = fs.readFileSync(path.join(root, 'apps/web/app/(dashboard)/admin/AdminMfaGate.tsx'), 'utf8');
  assert.doesNotMatch(gate, /autoComplete=["']one-time-code["']/);
  const prepareStart = gate.indexOf('async function prepareFactor()');
  const prepareEnd = gate.indexOf('prepareFactor().catch', prepareStart);
  assert.notEqual(prepareStart, -1);
  assert.notEqual(prepareEnd, -1);
  assert.doesNotMatch(gate.slice(prepareStart, prepareEnd), /auth\.mfa\.(?:enroll|unenroll)/);
  assert.match(gate, /factors\.all\.filter\(factor => factor\.factor_type === 'totp' && factor\.status === 'unverified'\)/);
  assert.match(gate, /onClick=\{startEnrollment\}/);
});

test('admin overview reports database failures instead of zero statistics', async () => {
  const fixture = workflowFixture('Admin', { fail: (table, _op, serviceOnly) => serviceOnly && table === 'users' ? 'database unavailable' : null });
  const result = await fixture.module('admin').getSystemOverview();
  assert.equal(result.data, null);
  assert.equal(result.error.code, 'SERVER_FAILURE');
});

test('report review and endorsement fail when no accessible report was updated', async () => {
  for (const role of ['Coordinator', 'Supervisor']) {
    const fixture = workflowFixture(role);
    const reports = fixture.module('reports');
    const result = role === 'Coordinator' ? await reports.reviewReport('missing', 'approved')
      : await reports.endorseReportBySupervisor('missing', 'approved', 'Reviewed the weekly report.');
    assert.equal(result.error.code, 'NOT_FOUND');
    assert.equal(fixture.events.length, 0);
  }
});

test('Supervisors decide daily reports once and Coordinators cannot double-review them', async () => {
  const dailyReport = { report_id: 'daily-1', student_id: 'student-1', report_type: 'Daily Journal', status: 'submitted', supervisor_decision: null };
  const supervisor = workflowFixture('Supervisor', { tables: {
    reports: [dailyReport], supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor-1' }],
    student_assignments: [{ student_id: 'student-1', supervisor_id: 'supervisor-1', assignment_status: 'active' }],
  } });
  const review = await supervisor.module('reports').endorseReportBySupervisor('daily-1', 'approved', 'Tasks completed as reported.');
  assert.equal(review.error, null);
  assert.equal(supervisor.tables.reports[0].supervisor_decision, 'approved');
  assert.equal(supervisor.tables.reports[0].supervisor_decided_by, 'actor');
  assert.equal((await supervisor.module('reports').endorseReportBySupervisor('daily-1', 'returned', 'Second decision')).error.code, 'NOT_FOUND');
  assert.equal(supervisor.events.length, 1);

  const coordinator = workflowFixture('Coordinator', { tables: { reports: [dailyReport] } });
  const duplicateReview = await coordinator.module('reports').reviewReport('daily-1', 'approved');
  assert.equal(duplicateReview.error.code, 'FORBIDDEN');
  assert.equal(coordinator.tables.reports[0].status, 'submitted');
});

// Regression: the service once allowed only Daily Journal and Accomplishment Report, so a Weekly
// Journal showed in the Supervisor's list but approving it failed with FORBIDDEN.
test('Supervisors can decide a Weekly Journal but not a Coordinator-reviewed type', async () => {
  const supervisor = workflowFixture('Supervisor', { tables: {
    reports: [
      { report_id: 'weekly-1', student_id: 'student-1', report_type: 'Weekly Journal', status: 'submitted', supervisor_decision: null },
      { report_id: 'final-1', student_id: 'student-1', report_type: 'final_report', status: 'submitted', supervisor_decision: null },
    ],
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor-1' }],
    student_assignments: [{ student_id: 'student-1', supervisor_id: 'supervisor-1', assignment_status: 'active' }],
  } });
  assert.equal((await supervisor.module('reports').endorseReportBySupervisor('weekly-1', 'approved', 'Good week.')).error, null);
  assert.equal(supervisor.tables.reports[0].supervisor_decision, 'approved');
  assert.equal((await supervisor.module('reports').endorseReportBySupervisor('final-1', 'approved', 'Nope.')).error.code, 'FORBIDDEN');
});

test('students can no longer submit a Daily Journal, and only PDF paths are accepted', async () => {
  const student = workflowFixture('Student', { tables: { students: [{ student_id: 'student', user_id: 'actor' }] } });
  const reports = student.module('reports');
  assert.equal((await reports.submitReport({ report_type: 'Daily Journal', file_path: 'actor/reports/00000000-0000-4000-8000-000000000001.pdf' })).error.code, 'VALIDATION_FAILURE');
  assert.equal((await reports.submitReport({ report_type: 'Weekly Journal', file_path: 'actor/reports/00000000-0000-4000-8000-000000000001.docx' })).error.code, 'FORBIDDEN');
  assert.equal(student.tables.reports?.length ?? 0, 0);
});

test('students can submit a final report and the OJT Coordinator can approve it', async () => {
  const student = workflowFixture('Student', { tables: { students: [{ student_id: 'student', user_id: 'actor' }] } });
  assert.equal((await student.module('reports').submitReport({ report_type: 'final_report', file_path: 'actor/reports/00000000-0000-4000-8000-000000000001.pdf' })).error, null);
  assert.equal(student.tables.reports[0].report_type, 'final_report');
  const coordinator = workflowFixture('Coordinator', { tables: {
    reports: [{ report_id: 'final-1', student_id: 'student', report_type: 'final_report', status: 'submitted' }],
    students: [{ student_id: 'student', course: 'BSIT' }],
    staff_capability_grants: [{ user_id: 'actor', capability: 'academic_workflows', department_scope: 'ICS', revoked_at: null }],
  } });
  assert.equal((await coordinator.module('reports').reviewReport('final-1', 'approved')).error, null);
  assert.equal(coordinator.tables.reports[0].status, 'approved');
});

test('core student, OJT Coordinator, and supervisor service paths return useful results', async () => {
  const student = workflowFixture('Student', { tables: { students: [{ student_id: 'student', user_id: 'actor' }] } });
  assert.equal((await student.module('reports').submitReport({ report_type: 'Weekly Journal', file_path: 'actor/reports/00000000-0000-4000-8000-000000000001.pdf' })).error, null);
  assert.equal(student.tables.reports[0].student_id, 'student');

  const coordinator = workflowFixture('Coordinator', { tables: {
    students: [{ student_id: 'student', course: 'BSIT' }],
    supervisors: [{ supervisor_id: 'supervisor', company_id: 'company' }],
  } });
  const assignment = await coordinator.module('assignments').createAssignment({ student_id: 'student', supervisor_id: 'supervisor', company_id: 'company', branch_id: 'branch', start_date: '2026-10-05', end_date: '2027-01-05' });
  assert.equal(assignment.error, null);
  assert.equal(coordinator.tables.student_assignments[0].assignment_status, 'active');

  const supervisor = workflowFixture('Supervisor', { tables: {
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [{ student_id: 'student', supervisor_id: 'supervisor', assignment_id: 'assignment', assignment_status: 'active' }],
  }, trainees: [{ student_id: 'student', completed_hours: 486, required_hours: 486 }] });
  assert.equal((await supervisor.module('evaluations').createEvaluation({ student_id: 'student', feedback: 'Good progress.', ...traineeForm({ A1: 5 }) })).error, null);
  assert.equal(supervisor.tables.evaluations[0].performance_score, 82);

  const head = workflowFixture('Coordinator', { tables: { students: [{ student_id: 'student', course: 'BSIT', users: { account_status: 'active' }, internship_progress: { completed_hours: 120, progress_status: 'in_progress' } }] } });
  const summary = await head.module('progress').getDepartmentSummary();
  assert.equal(summary.error, null);
  assert.equal(summary.data.totalStudents, 1);
  assert.equal(summary.data.totalRenderedHours, 120);
});

test('course filtering happens before pending-student pagination and returns a filtered total', async () => {
  const fixture = workflowFixture('Coordinator');
  for (let index = 0; index < 30; index++) fixture.tables.users.push({
    user_id: `student-${index}`, role: 'Student', account_status: 'pending',
    students: { student_number: String(index), course: index < 20 ? 'BSIT' : 'BSENTREP', year_level: 4 },
  });
  const result = await fixture.module('auth').listPendingStudents(1, 5, 'BSENTREP');
  assert.equal(result.error, null);
  assert.equal(result.data.total, 10);
  assert.equal(result.data.students.length, 5);
  assert.equal(result.data.students.every(row => row.course === 'BSENTREP'), true);
});

test('pending-student programs follow the Coordinator grant, not the whole department', async () => {
  const grant = program_scope => ({ tables: { staff_capability_grants: [{ user_id: 'actor', capability: 'academic_workflows', department_scope: 'IBE', program_scope, revoked_at: null }] } });
  const narrow = await workflowFixture('Coordinator', grant(['BSENTREP'])).module('auth').listPendingStudents(1, 5);
  assert.equal(narrow.data.programs.join(), 'BSENTREP');
  const whole = await workflowFixture('Coordinator', grant(null)).module('auth').listPendingStudents(1, 5);
  assert.equal(whole.data.programs.join(), 'BSBA-HRM,BSENTREP');
});

test('role boundaries reject other roles, anonymous users, and inactive users before privileged service access', async () => {
  const cases = [
    ['admin', 'listAllUsers', [], ['Admin']],
    ['auth', 'listPendingStudents', [], ['Coordinator']],
    ['attendance', 'listAttendanceForSupervisor', [], ['Supervisor']],
    ['attendance', 'batchVerifyAttendance', [[attendanceId(1)]], ['Supervisor']],
    ['assignments', 'listAssignments', [], ['Coordinator']],
    ['companies', 'listCompanies', [], ['Coordinator']],
    ['evaluations', 'listEvaluationsForSupervisor', [], ['Supervisor']],
    ['progress', 'getDepartmentSummary', [], ['Coordinator']],
    ['reports', 'listStudentReports', [], ['Student']],
    ['reports', 'reviewReport', ['report', 'approved'], ['Coordinator']],
    ['reports', 'endorseReportBySupervisor', ['report', 'approved', 'Feedback'], ['Supervisor']],
    ['schedule', 'listPracticumSchedules', [], ['Coordinator']],
    ['announcements', 'createAnnouncement', [{ title: 'Test', content: 'Test' }], ['Coordinator', 'Admin']],
    ['certificates', 'checkClearanceStatus', ['student'], ['Student', 'Coordinator']],
    ['certificates', 'recordFinalOjtGrade', ['student', 1.75, '2026-2027'], ['Coordinator']],
    ['certificates', 'revokeCertificate', ['certificate', 'Reason'], ['Coordinator']],
    ['evaluations', 'listSubmittedEvaluations', [], ['Coordinator']],
    ['evaluations', 'overrideEvaluation', ['evaluation', 80, 'Reason'], ['Coordinator']],
    ['reports', 'sendRequirementReminder', ['student-user', ['Report']], ['Coordinator']],
    ['companies', 'setCompanyStatus', ['company', 'inactive'], ['Coordinator']],
  ];
  for (const [module, method, args, allowed] of cases) {
    for (const role of [null, 'Student', 'Supervisor', 'Coordinator', 'ProgramHead', 'Admin']) {
      for (const status of ['active', 'inactive']) {
        if (status === 'active' && allowed.includes(role)) continue;
        const fixture = workflowFixture(role, { status });
        const result = await fixture.module(module)[method](...args);
        assert.equal(result.error?.code, 'FORBIDDEN', `${role}/${status} must not call ${method}`);
        assert.equal(fixture.serviceCalls, 0, `${method} must stop before service-role access`);
        assert.equal(fixture.writes.length, 0);
      }
    }
  }
});

function load(relative, mocks = {}, env = {}, globals = {}) {
  const filename = path.resolve(root, relative);
  const js = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports, Buffer, File, FormData, Date, URL, URLSearchParams, Request, Response, AbortSignal, TextDecoder,
    setTimeout: globals.setTimeout || setTimeout, clearTimeout: globals.clearTimeout || clearTimeout,
    __DEV__: globals.__DEV__ || false, process: { env, cwd: () => path.join(root, 'apps/web') },
    document: globals.document,
    console: globals.console || console,
    fetch: globals.fetch || fetch,
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name === 'server-only') return {};
      if (name === '@ojt/shared') return load('shared/index.ts', mocks, env, globals);
      if (name.startsWith('@/src/')) return load(path.join('apps/web/src', name.slice('@/src/'.length) + '.ts'), mocks, env, globals);
      if (name.startsWith('.')) {
        let target = path.resolve(path.dirname(filename), name);
        if (!path.extname(target)) target += '.ts';
        return load(path.relative(root, target), mocks, env, globals);
      }
      if (name === '@/src/lib/supabase/public-url') return load('apps/web/src/lib/supabase/public-url.ts');
      if (name === '@/src/lib/department-scope') return load('apps/web/src/lib/department-scope.ts', { 'server-only': {} });
      if (name === '@/src/lib/uploadValidation')
        return load('apps/web/src/lib/uploadValidation.ts');
      return require(name);
    },
  }, { filename });
  return exports;
}

test('trusted web actor requires an active public profile matching the Auth user', async () => {
  let authUser = { id: 'actor' };
  let profile = { user_id: 'actor', role: 'Student', account_status: 'active' };
  let profileError = null;
  const supabase = {
    auth: { async getUser() { return { data: { user: authUser }, error: null }; }, mfa: { async getAuthenticatorAssuranceLevel() { return { data: { currentLevel: 'aal2' }, error: null }; } } },
    from(table) {
      assert.equal(table, 'users');
      return {
        select() { return this; }, eq(_column, id) { this.id = id; return this; },
        async maybeSingle() { return { data: profile, error: profileError }; },
      };
    },
  };
  const { getTrustedActor } = load('apps/web/src/lib/trusted-actor.ts', {
    'server-only': {}, '@/src/lib/supabase/server': { async createClient() { return supabase; } },
  });
  assert.equal((await getTrustedActor()).user.id, 'actor');
  profile = { ...profile, user_id: 'another-user' };
  assert.equal((await getTrustedActor()).user, null);
  profile = { ...profile, user_id: 'actor', account_status: 'pending' };
  assert.equal((await getTrustedActor()).profile, null);
  profile = null;
  assert.equal((await getTrustedActor()).user, null);
  profileError = { message: 'profile lookup failed' };
  profile = { user_id: 'actor', role: 'Admin', account_status: 'active' };
  assert.equal((await getTrustedActor()).user, null);
  authUser = null;
  profileError = null;
  assert.equal((await getTrustedActor()).profile, null);
  authUser = { id: 'actor' };
  profile = { user_id: 'actor', role: 'Admin', account_status: 'active' };
  supabase.auth.mfa.getAuthenticatorAssuranceLevel = async () => ({ data: { currentLevel: 'aal1' }, error: null });
  assert.equal((await getTrustedActor()).user, null);
});

test('changing a password keeps the MFA-verified (aal2) session instead of downgrading it', async () => {
  // Models Supabase Auth: a password sign-in on a client replaces that client's session with a fresh
  // aal1 one, and updateUser on an aal1 session is refused for a user with a verified MFA factor.
  const AAL2_REQUIRED = 'AAL2 session is required to update email or password when MFA is enabled.';
  const sessionClient = () => {
    const client = { aal: 'aal2', audits: [] };
    client.auth = {
      async getUser() { return { data: { user: { id: 'admin', email: 'admin@x.test' } }, error: null }; },
      async signInWithPassword({ password }) {
        if (password !== 'current-pass') return { data: null, error: { message: 'Invalid login credentials' } };
        client.aal = 'aal1';
        return { data: {}, error: null };
      },
      async updateUser() { return client.aal === 'aal2' ? { data: {}, error: null } : { data: null, error: { message: AAL2_REQUIRED } }; },
    };
    return client;
  };
  const run = async (currentPassword) => {
    const main = sessionClient();
    const audits = [];
    const cleared = [];
    const { changeUserPassword } = load('apps/web/src/services/auth/session.ts', {
      'server-only': {},
      'next/navigation': { redirect() {} },
      '@/src/lib/supabase/server': { async createClient() { return main; } },
      // A separate client has its own session, so signing in on it cannot touch `main`.
      '@supabase/supabase-js': { createClient() { return sessionClient(); } },
      './internal': { serviceClient: () => ({ from: () => ({ update: patch => ({ eq: async () => { cleared.push(patch.must_change_password); return { error: null }; } }) }) }) },
      '@/src/lib/audit': { async recordAuditEvent(event) { audits.push(event.action); } },
    }, { NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' });
    return { result: await changeUserPassword(currentPassword, 'tulip-Lantern-82-river'), main, audits, cleared };
  };

  // First-time setup (no current password) never re-authenticates, so it already works.
  const first = await run('');
  assert.equal(first.result.error, null);
  assert.deepEqual(first.cleared, [false], 'a successful change lifts the first-login gate');
  // Symptom reported by the Super Admin: with a current password the change fails and the session drops to aal1.
  const withCurrent = await run('current-pass');
  assert.equal(withCurrent.result.error, null, withCurrent.result.error?.message);
  assert.equal(withCurrent.main.aal, 'aal2', 'verifying the current password must not downgrade the signed-in session');
  assert.deepEqual(withCurrent.audits, ['PASSWORD_CHANGED']);
  // A wrong current password is still rejected before anything changes.
  const wrong = await run('wrong');
  assert.equal(wrong.result.error.code, 'VALIDATION_FAILURE');
  assert.equal(wrong.main.aal, 'aal2');
});

// Which actor helper a service imports is not asserted here: 'role boundaries reject other roles...' above
// proves behaviour for every one of these services, so moving them to getCoordinator/getAdvisor stays allowed.
test('web services keep no private identity lookup, and the auth facade keeps its exports', () => {
  for (const service of ['announcements', 'attendance', 'certificates', 'evaluations', 'progress', 'reports', 'schedule']) {
    const source = fs.readFileSync(path.join(root, `apps/web/src/services/${service}.ts`), 'utf8');
    assert.doesNotMatch(source, /function getAuthUserWithRole/);
  }
  const facade = fs.readFileSync(path.join(root, 'apps/web/src/services/auth.ts'), 'utf8');
  for (const exportedAction of ['registerStudent', 'signIn', 'signOut', 'requestPasswordReset', 'changeUserPassword', 'getAuthUser']) {
    assert.match(facade, new RegExp(`\\b${exportedAction}\\b`));
  }
  assert.doesNotMatch(facade, /verifyOtpAndResetPassword/);
});

function file(name, type, bytes) {
  return new File([bytes], name, { type });
}

test('upload validation checks size, extension, MIME and actual bytes', async () => {
  const { validateUploadedFile } = load('apps/web/src/lib/uploadValidation.ts');
  const pdf = file('report.pdf', 'application/pdf', Buffer.from('%PDF-1.7\nexample'));
  assert.equal((await validateUploadedFile(pdf, ['.pdf'], 1024)).error, null);
  assert.equal((await validateUploadedFile(pdf, ['.pdf'], 4)).error.code, 'VALIDATION_FAILURE');
  assert.equal((await validateUploadedFile(file('report.exe', 'application/pdf', Buffer.from('%PDF-1.7')), ['.pdf'], 1024)).error.code, 'VALIDATION_FAILURE');
  assert.equal((await validateUploadedFile(file('report.pdf', 'application/pdf', Buffer.from('MZ malicious')), ['.pdf'], 1024)).error.code, 'VALIDATION_FAILURE');
  assert.equal((await validateUploadedFile(file('report.pdf', 'image/png', Buffer.from('%PDF-1.7')), ['.pdf'], 1024)).error.code, 'VALIDATION_FAILURE');
});

function signedDocumentFixture(pathVisible, studentOwner = 'student-user') {
  let signed = 0;
  const supabase = {
    auth: { async getUser() { return { data: { user: { id: 'reviewer' } } }; } },
    storage: { from() { return { async createSignedUrl() {
      signed++; return { data: { signedUrl: 'https://signed.example.test/document' }, error: null };
    } }; } },
    from(table) {
      const q = { select() { return this; }, eq() { return this; }, limit() { return this; },
        async single() { return { data: table === 'users'
          ? { role: 'Supervisor', account_status: 'active' }
          : { user_id: studentOwner, student_id: 'student-id' } }; },
        async maybeSingle() { return { data: pathVisible ? { student_id: 'student-id' } : null, error: null }; },
      }; return q;
    },
  };
  const service = { storage: { from() { return { async createSignedUrl() {
    signed++; return { data: { signedUrl: 'https://signed.example.test/document' }, error: null };
  } }; } } };
  const storage = load('apps/web/src/services/storage.ts', {
    '@/src/lib/supabase/server': { createClient: async () => supabase },
    '@/src/lib/supabase/service': { getServiceClient: () => service },
  });
  return { storage, get signed() { return signed; } };
}

test('signed document requires a visible report and a matching student folder', async () => {
  const denied = signedDocumentFixture(false);
  assert.equal((await denied.storage.getSignedDocumentUrl('student-user/report.pdf')).error.code, 'FORBIDDEN');
  assert.equal(denied.signed, 0);
  const wrongOwner = signedDocumentFixture(true);
  assert.equal((await wrongOwner.storage.getSignedDocumentUrl('another-user/report.pdf')).error.code, 'FORBIDDEN');
  assert.equal(wrongOwner.signed, 0);
  const allowed = signedDocumentFixture(true);
  assert.equal((await allowed.storage.getSignedDocumentUrl('student-user/report.pdf')).error, null);
  assert.equal(allowed.signed, 1);
});

test('password recovery sends scoped one-time links without revealing unknown or wrong-role accounts', async () => {
  let profile = { user_id: 'student-1', role: 'Student', account_status: 'active' };
  const sent = [];
  const audited = [];
  const studentSent = [];
  const service = { auth: { async resetPasswordForEmail(email, options) { studentSent.push({ email, options }); return { error: null }; } }, from(table) {
    assert.equal(table, 'users');
    return { select() { return this; }, eq(column, email) { assert.equal(column, 'email'); assert.equal(email, 'student@example.test'); return this; },
      async maybeSingle() { return { data: profile, error: null }; } };
  } };
  const recovery = load('apps/web/src/services/auth/password-recovery.ts', {
    '@/src/lib/supabase/server': { async createClient() { return { auth: { async resetPasswordForEmail(email, options) { sent.push({ email, options }); return { error: null }; } } }; } },
    './internal': { serviceClient: () => service, async authActionLimit() { return null; } },
    '@/src/lib/audit': { async recordAuditEvent(event) { audited.push(event); } },
  }, { NEXT_PUBLIC_APP_URL: 'https://portal.example.test/' });

  const webWrongRole = await recovery.requestPasswordReset('student@example.test', 'Web');
  assert.equal(webWrongRole.error, null);
  assert.equal(sent.length, 0);
  assert.match(webWrongRole.data.message, /If an eligible account/);

  assert.equal((await recovery.requestPasswordReset('student@example.test', 'Student')).error, null);
  // The phone never receives the server's PKCE cookie, so a student link must use the cookie-less implicit-flow client.
  assert.equal(sent.length, 0);
  assert.equal(studentSent[0].options.redirectTo, 'cdm-ojt-monitoring://auth/reset-password');
  assert.equal(studentSent[0].email, 'student@example.test');

  profile = { user_id: 'coordinator-1', role: 'Coordinator', account_status: 'active' };
  profile.account_status = 'active';
  assert.equal((await recovery.requestPasswordReset('student@example.test', 'Web')).error, null);
  assert.equal(sent[0].options.redirectTo, 'https://portal.example.test/auth/callback/finish?next=%2Fauth%2Fset-password');
  assert.equal(audited.length, 2);

  profile = null;
  assert.equal((await recovery.requestPasswordReset('student@example.test', 'Student')).data.message, webWrongRole.data.message);
  assert.equal(sent.length, 1);
  assert.equal(studentSent.length, 1);
});

test('mobile recovery accepts only its exact recovery deep link and supports PKCE and token callbacks', () => {
  const { parseStudentPasswordRecoveryUrl } = load('apps/mobile/src/lib/authRecoveryLink.ts');
  const pkce = parseStudentPasswordRecoveryUrl('cdm-ojt-monitoring://auth/reset-password?code=one-time');
  assert.equal(pkce.code, 'one-time');
  const token = parseStudentPasswordRecoveryUrl('cdm-ojt-monitoring://auth/reset-password#type=recovery&access_token=a&refresh_token=r');
  assert.equal(token.accessToken, 'a');
  assert.equal(token.refreshToken, 'r');
  assert.equal(parseStudentPasswordRecoveryUrl('cdm-ojt-monitoring://auth/reset-password.evil?code=x'), null);
  assert.equal(parseStudentPasswordRecoveryUrl('cdm-ojt-monitoring://auth/reset-password?type=signup&code=x'), null);
  assert.equal(parseStudentPasswordRecoveryUrl('https://portal.example.test/auth/reset-password?code=x'), null);
});

test('supervisor onboarding sends a setup invitation without creating a password', async () => {
  let invitation, creation;
  let deleted = 0;
  const service = {
    auth: { admin: {
      async createUser(input) { creation = input; return { data: { user: { id: 'supervisor-1' } }, error: null }; },
      async updateUserById() { return { error: null }; },
      async deleteUser() { deleted++; return { error: null }; },
    }, async resetPasswordForEmail(email, options) { invitation = { email, options }; return { data: {}, error: null }; } },
    from() {
      return {
        delete() { return this; }, update() { return this; }, eq() { return this; }, like() { return this; },
        upsert() { return Promise.resolve({ error: null }); },
        insert() { return Promise.resolve({ error: null }); },
        then(resolve, reject) { return Promise.resolve({ error: null }).then(resolve, reject); },
      };
    },
  };
  const supabase = {
    auth: { async getUser() { return { data: { user: { id: 'coordinator-1' } } }; } },
    from() { return { select() { return this; }, eq() { return this; }, async single() { return { data: { role: 'Coordinator', account_status: 'active' } }; } }; },
  };
  const supervisors = load('apps/web/src/services/supervisors.ts', {
    '@/src/lib/supabase/server': { createClient: async () => supabase },
    '@/src/lib/supabase/service': { getServiceClient: () => service },
    '@/src/lib/actor': load('apps/web/src/lib/actor.ts', {
      'server-only': {}, '@/src/lib/actor-access': load('apps/web/src/lib/actor-access.ts'),
      '@/src/lib/trusted-actor': { async getTrustedActor() { return { supabase, user: { id: 'coordinator-1' }, profile: { role: 'Coordinator' } }; } },
      '@/src/lib/department-scope': { async departmentScope() { return { error: null }; } },
    }),
  }, { NEXT_PUBLIC_APP_URL: 'https://portal.test' });
  const result = await supervisors.createSupervisor({
    full_name: 'Test Supervisor', email: 'supervisor@example.test',
    company_id: 'company-1', position: 'Mentor',
  });
  assert.equal(result.error, null);
  assert.equal(invitation.email, 'supervisor@example.test');
  assert.equal(creation.app_metadata.role, 'Supervisor');
  assert.equal(Object.hasOwn(creation, 'password'), false);
  assert.match(invitation.options.redirectTo, /auth\/callback\/finish/);
  assert.equal(Object.hasOwn(invitation.options, 'password'), false);
  assert.equal(creation.email_confirm, true);
  assert.equal(deleted, 0);
});

test('supervisor onboarding rolls back only the newly invited account when profile setup fails', async () => {
  let deletedId = '';
  const service = {
    auth: { admin: {
      async createUser() { return { data: { user: { id: 'supervisor-2' } }, error: null }; },
      async updateUserById() { return { error: null }; },
      async deleteUser(id) { deletedId = id; return { error: null }; },
    }, async resetPasswordForEmail() { return { data: {}, error: null }; } },
    from(table) {
      return {
        delete() { return this; }, update() { return this; }, eq() { return this; }, like() { return this; },
        upsert() { return Promise.resolve({ error: null }); },
        insert() { return Promise.resolve({ error: table === 'supervisors' ? { message: 'write failed' } : null }); },
        then(resolve, reject) { return Promise.resolve({ error: null }).then(resolve, reject); },
      };
    },
  };
  const supabase = {
    auth: { async getUser() { return { data: { user: { id: 'coordinator-1' } } }; } },
    from() { return { select() { return this; }, eq() { return this; }, async single() { return { data: { role: 'Coordinator', account_status: 'active' } }; } }; },
  };
  const supervisors = load('apps/web/src/services/supervisors.ts', {
    '@/src/lib/supabase/server': { createClient: async () => supabase },
    '@/src/lib/supabase/service': { getServiceClient: () => service },
    '@/src/lib/actor': load('apps/web/src/lib/actor.ts', {
      'server-only': {}, '@/src/lib/actor-access': load('apps/web/src/lib/actor-access.ts'),
      '@/src/lib/trusted-actor': { async getTrustedActor() { return { supabase, user: { id: 'coordinator-1' }, profile: { role: 'Coordinator' } }; } },
      '@/src/lib/department-scope': { async departmentScope() { return { error: null }; } },
    }),
  }, { NEXT_PUBLIC_APP_URL: 'https://portal.test' });
  const result = await supervisors.createSupervisor({
    full_name: 'Test Supervisor', email: 'supervisor@example.test',
    company_id: 'company-1', position: 'Mentor',
  });
  assert.equal(result.error.code, 'SERVER_FAILURE');
  assert.equal(deletedId, 'supervisor-2');
});

test('audit listing reports a database failure instead of showing an empty log', async () => {
  const supabase = {
    auth: { async getUser() { return { data: { user: { id: 'admin-1' } } }; }, mfa: { async getAuthenticatorAssuranceLevel() { return { data: { currentLevel: 'aal2' }, error: null }; } } },
    from() { return { select() { return this; }, eq() { return this; },
      async single() { return { data: { role: 'Admin', account_status: 'active' } }; } }; },
  };
  const service = { from() { return {
    select() { return this; }, order() { return this; },
    async range() { return { data: null, error: { message: 'database unavailable' } }; },
  }; } };
  const logs = [];
  const audit = load('apps/web/src/services/audit.ts', {
    '@/src/lib/supabase/server': { createClient: async () => supabase },
    '@/src/lib/supabase/service': { getServiceClient: () => service },
  }, {}, { console: { error: (...parts) => logs.push(parts.join(' ')) } });
  const result = await audit.listAuditLogs();
  assert.equal(audit.recordAuditEvent, undefined, 'internal audit writer must not be exported as a Server Action');
  assert.equal(result.error.code, 'SERVER_FAILURE');
  assert.equal(result.data, null);
  assert.ok(logs.some(line => line.includes('database unavailable')));
});


test('former supervisors cannot verify attendance or submit evaluations through service-role actions', async () => {
 const fixture = workflowFixture('Supervisor', {tables:{
  supervisors:[{user_id:'actor',supervisor_id:'supervisor'}],
  student_assignments:[{assignment_id:'assignment',student_id:'student',supervisor_id:'supervisor',assignment_status:'completed'}],
  attendance:[{attendance_id:attendanceId(1),student_id:'student',verification_status:'pending'}],
 }});
 assert.equal((await fixture.module('attendance').verifyAttendance(attendanceId(1),'verified')).error.code,'FORBIDDEN');
 assert.equal((await fixture.module('evaluations').createEvaluation({student_id:'student',feedback:'Test',...traineeForm()})).error.code,'FORBIDDEN');
 assert.equal(fixture.writes.length,0);
});


test('desktop export rejects untrusted frames, path traversal, changed folders and overwrite', () => {
  const { createDesktopSecurity } = require('../apps/desktop/src/security');
  const folder = path.resolve(root, 'synthetic-exports');
  const writes = new Map();
  let redirected = false;
  const disk = {
    realpathSync(value) { return redirected ? value + '-replaced' : value; },
    writeFileSync(name, bytes, options) {
      assert.equal(options.flag, 'wx');
      if (writes.has(name)) { const error = new Error('Exists'); error.code = 'EEXIST'; throw error; }
      writes.set(name, bytes);
    },
  };
  const frame = { url: 'https://portal.example/coordinator' };
  const win = { webContents: { mainFrame: frame } };
  const event = { sender: win.webContents, senderFrame: frame };
  const security = createDesktopSecurity(() => win, 'https://portal.example', path.join(root, 'loader.html'), disk);
  const input = { folderPath: folder, fileName: 'report.csv', fileData: Buffer.from('name,hours').toString('base64') };
  assert.throws(() => security.saveFile(event, input), /Choose/);
  security.selectFolder(event, folder);
  for (const fileName of ['../outside.csv', 'C:\\outside.csv', 'CON.csv', 'report.exe', 'report.csv.', 'report.csv:stream']) {
    assert.throws(() => security.saveFile(event, { ...input, fileName }), /valid export/);
  }
  assert.throws(() => security.saveFile({ sender: {}, senderFrame: frame }, input), /Untrusted/);
  assert.throws(() => security.saveFile({ sender: win.webContents, senderFrame: { url: frame.url } }, input), /Untrusted/);
  frame.url = 'https://attacker.example';
  assert.throws(() => security.saveFile(event, input), /Untrusted/);
  assert.equal(security.allowNavigation(frame.url), false);
  frame.url = 'https://portal.example/reports';
  redirected = true;
  assert.throws(() => security.saveFile(event, input), /Destination changed/);
  redirected = false;
  assert.equal(security.saveFile(event, input).success, true);
  assert.equal(writes.size, 1);
  assert.throws(() => security.saveFile(event, input), { code: 'EEXIST' });
  security.clearFolder();
  assert.throws(() => security.saveFile(event, { ...input, fileName: 'other.csv' }), /Choose/);
});

function offlineQueueFixture(raw = null) {
  const state = { raw, files: new Map(), writes: 0, deleted: [], failWrite: false };
  const queue = load('apps/mobile/src/lib/offlineQueue.ts', {
    '@ojt/shared': { getAttendanceDate: () => '2026-10-08' },
    'expo-secure-store': {
      async getItemAsync() { return state.raw; },
      async deleteItemAsync() { state.raw = null; },
    },
    'expo-file-system/legacy': { documentDirectory: 'file:///private/',
      async getInfoAsync(uri) { return { exists: state.files.has(uri) }; },
      async readAsStringAsync(uri) { return state.files.get(uri); },
      async writeAsStringAsync(uri, value) { if (state.failWrite) throw new Error('Disk full'); state.writes++; state.files.set(uri, value); },
      async deleteAsync(uri) { state.deleted.push(uri); },
    },
  });
  return { state, queue };
}
const queuedAttendance = { type: 'time_in', student_id: 's1', assignment_id: 'a1', local_photo_uri: 'file:///private/offline_selfies/a.jpg', captured_at: '2026-10-08T01:00:00Z', attendance_date: '2026-10-08' };

test('unreadable offline attendance remains untouched when enqueue is attempted', async () => {
  for (const corrupt of ['{broken', '{}', '[{}]']) {
    const { state, queue } = offlineQueueFixture(corrupt);
    await assert.rejects(queue.enqueueOfflineAttendance(queuedAttendance), /Do not clear app data/);
    assert.equal(state.raw, corrupt);
    assert.equal(state.writes, 0);
  }
});

test('concurrent offline enqueue preserves both records and failed removal preserves photo', async () => {
  const { state, queue } = offlineQueueFixture();
  const [first, second] = await Promise.all([
    queue.enqueueOfflineAttendance(queuedAttendance),
    queue.enqueueOfflineAttendance({ ...queuedAttendance, type: 'time_out' }),
  ]);
  assert.equal((await queue.getOfflineQueue()).length, 2);
  state.failWrite = true;
  await assert.rejects(queue.removeOfflineQueueItem(first.id), /Disk full/);
  assert.equal((await queue.getOfflineQueue()).length, 2);
  assert.equal(state.deleted.length, 0);
  state.failWrite = false;
  await queue.removeOfflineQueueItem(first.id);
  assert.equal(state.deleted.length, 0, 'photo is still referenced by second entry');
  await queue.removeOfflineQueueItem(second.id);
  assert.equal((await queue.getOfflineQueue()).length, 0);
  assert.deepEqual(state.deleted, [queuedAttendance.local_photo_uri]);
});

test('new attendance stays writable beyond a SecureStore-sized queue and old entries migrate', async () => {
  const legacy = [{ ...queuedAttendance, id: 'legacy', created_at: '2026-10-08T01:00:00Z' }];
  const { state, queue } = offlineQueueFixture(JSON.stringify(legacy));
  for (let i = 0; i < 12; i++)
    await queue.enqueueOfflineAttendance({ ...queuedAttendance, captured_at: `2026-10-08T${String(i).padStart(2, '0')}:00:00Z` });
  assert.equal((await queue.getOfflineQueue()).length, 13);
  assert.equal(state.raw, null);
  assert.ok([...state.files.values()].some(value => value.length > 2048));
  assert.equal((await queue.getOfflineQueue())[0].id, 'legacy');
});


test('a half-written first queue file does not hide the legacy queue', async () => {
  const legacy = [{ ...queuedAttendance, id: 'legacy', created_at: '2026-10-08T01:00:00Z' }];
  const { state, queue } = offlineQueueFixture(JSON.stringify(legacy));
  state.files.set('file:///private/cdm_ojt_attendance_a.json', '{"version":1,"queue":[');
  assert.equal((await queue.getOfflineQueue())[0].id, 'legacy');
  await queue.enqueueOfflineAttendance({ ...queuedAttendance, captured_at: '2026-10-08T02:00:00Z' });
  assert.equal((await queue.getOfflineQueue()).length, 2);
});

test('registration upload bounds requests before invoking the upload service', async () => {
  let calls = 0;
  const route = load('apps/web/app/api/registration/id-card/route.ts', {
    '@/src/lib/mobile-bff': { async authenticateMobileStudent() { throw new Error('unauthenticated upload must not call student auth'); }, mobileBffFailure() { throw new Error('unexpected auth failure'); } },
    '@/src/services/auth': { async uploadStudentIdCard(form) { calls++; assert.equal(form.get('email'), 'test@example.invalid'); return { data: { file_path: 'id-cards/test.jpg' }, error: null }; } },
  });
  assert.equal((await route.POST(new Request('https://portal.example/api/registration/id-card', { method: 'POST', body: '{}' }))).status, 400);
  assert.equal((await route.POST(new Request('https://portal.example/api/registration/id-card', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=test', 'content-length': String(12*1024*1024) }, body: 'x' }))).status, 413);
  const oversized = new Request('https://portal.example/api/registration/id-card', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=test' }, body: new Uint8Array(11*1024*1024+1) });
  assert.equal((await route.POST(oversized)).status, 413);
  assert.equal(calls, 0);
  const form = new FormData(); form.set('email','test@example.invalid'); form.set('file',file('id.jpg','image/jpeg',[255,216,255]));
  const result = await route.POST(new Request('https://portal.example/api/registration/id-card', { method: 'POST', body: form }));
  assert.equal(result.status, 200); assert.equal(calls, 1);
});

test('public registration stream cap rejects oversized JSON without Content-Length', async () => {
  let calls = 0;
  const route = load('apps/web/app/api/registration/submit/route.ts', {
    '@/src/services/auth/registration': { async registerStudent() { calls++; return { data: null, error: null }; } },
  });
  const oversized = new Request('https://portal.example/api/registration/submit', {
    method: 'POST', body: new Uint8Array(16 * 1024 + 1),
  });
  assert.equal(oversized.headers.has('content-length'), false);
  assert.equal((await route.POST(oversized)).status, 413);
  assert.equal(calls, 0);
  assert.equal((await route.POST(new Request('https://portal.example/api/registration/submit', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  }))).status, 200);
  assert.equal(calls, 1);
});

test('attendance rejects a date outside the student assignment range before writing', async () => {
  const tables = [];
  const service = {
    from(table) {
      tables.push(table);
      return {
        select() { return this; }, eq() { return this; },
        async maybeSingle() {
          assert.equal(table, 'student_assignments');
          return { data: { assignment_id: 'assignment', company_id: 'company', start_date: '2026-10-20', end_date: null }, error: null };
        },
      };
    },
    storage: { from() { return {
      async info() { return { data: { size: 1, contentType: 'image/jpeg' }, error: null }; },
      async download() { return { data: { type: 'image/jpeg', async arrayBuffer() { return new ArrayBuffer(1); } }, error: null }; },
    }; } },
  };
  const route = load('apps/web/app/api/mobile/attendance/route.ts', {
    '@ojt/shared': {
      getAttendanceDate: () => '2026-10-19',
      getPhilippineClock: () => new Date('2026-10-19T09:00:00Z'),
      isWithinGeofence: () => ({ isWithin: true, distanceMeters: 0 }),
      isOfflineRecordExpired: () => false, OFFLINE_ATTENDANCE_MAX_DAYS: 7,
    },
    '@/src/lib/mobile-bff': mobileBffMock({ user: { id: 'user' }, studentId: 'student' }),
    '@/src/lib/supabase/service': { getServiceClient: () => service },
    '@/src/services/auth/internal': { async authActionLimit() { return null; } },
    '@/src/lib/uploadValidation': { validateUploadedBytes() { return { data: true, error: null }; } },
  });
  const response = await route.POST(new Request('https://portal.example/api/mobile/attendance', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      action: 'time_in', assignment_id: 'assignment', attendance_date: '2026-10-19',
      time_in: '2026-10-19T01:00:00.000Z', time_in_selfie_path: 'student/time_in_test.jpg',
      latitude: 14, longitude: 121,
    }),
  }));
  assert.equal(response.status, 403);
  assert.deepEqual(tables, ['student_assignments']);
});

test('attendance rejects future-dated Time In and Time Out against the server clock before any lookup', async () => {
  const route = load('apps/web/app/api/mobile/attendance/route.ts', {
    '@ojt/shared': {
      ...load('shared/attendanceDate.ts'),
      isWithinGeofence: () => ({ isWithin: true, distanceMeters: 0 }),
    },
    '@/src/lib/mobile-bff': mobileBffMock({ user: { id: 'user' }, studentId: 'student' }),
    '@/src/lib/supabase/service': { getServiceClient: () => ({
      from() { throw new Error('future attendance must not reach the database'); },
      storage: { from() { throw new Error('future attendance must not reach storage'); } },
    }) },
    '@/src/services/auth/internal': { async authActionLimit() { return null; } },
    '@/src/lib/uploadValidation': { validateUploadedBytes() { return { data: true, error: null }; } },
  });
  const { getAttendanceDate } = load('shared/attendanceDate.ts');
  const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const post = body => route.POST(new Request('https://portal.example/api/mobile/attendance', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ latitude: 14, longitude: 121, ...body }),
  }));
  for (const body of [
    { action: 'time_in', assignment_id: 'assignment', attendance_date: getAttendanceDate(future), time_in: future.toISOString(), time_in_selfie_path: 'student/time_in_future.jpg' },
    { action: 'time_out', attendance_date: getAttendanceDate(future), time_out: future.toISOString(), time_out_selfie_path: 'student/time_out_future.jpg' },
  ]) {
    const response = await post(body);
    assert.equal(response.status, 400, body.action);
    assert.equal((await response.json()).error.code, 'VALIDATION_FAILURE');
  }
});

test('only a pending automatic Time Out can be replaced with captured offline evidence', async () => {
  const reason = load('shared/attendanceDate.ts').AUTO_TIME_OUT_REASON;
  const capturedAt = new Date(Date.now() - 3 * 3600000).toISOString();
  const row = { attendance_id: 'attendance', student_id: 'student', assignment_id: 'assignment',
    attendance_date: '2026-10-26', time_in: new Date(Date.now() - 12 * 3600000).toISOString(),
    time_out: new Date(Date.now() - 2 * 3600000).toISOString(), time_out_flag_reason: reason,
    verification_status: 'pending' };
  const client = { from(table) {
    let operation = 'select'; let values = null; const filters = [];
    const query = {
      select() { return this; },
      eq(column, value) { filters.push(candidate => candidate[column] === value); return this; },
      is(column, value) { filters.push(candidate => candidate[column] === value); return this; },
      lte() { return this; }, or() { return this; }, order() { return this; }, limit() { return this; },
      update(value) { operation = 'update'; values = value; return this; },
      async maybeSingle() {
        const data = table === 'student_assignments' ? { assignment_id: 'assignment', student_id: 'student', company_id: 'company', branch_id: 'branch', start_date: '2026-01-01', end_date: null }
          : table === 'company_branches' ? { company_id: 'company', branch_id: 'branch', geofence_enabled: false }
            : table === 'practicum_schedules' ? null : table === 'attendance' ? row : null;
        if (!data || !filters.every(filter => filter(data))) return { data: null, error: null };
        if (operation === 'update') Object.assign(row, values);
        return { data, error: null };
      },
    };
    return query;
  }, storage: { from() { return {
    async info() { return { data: { size: 1, contentType: 'image/jpeg' }, error: null }; },
    async download() { return { data: { type: 'image/jpeg', async arrayBuffer() { return new ArrayBuffer(1); } }, error: null }; },
  }; } } };
  const route = load('apps/web/app/api/mobile/attendance/route.ts', {
    '@ojt/shared': { AUTO_TIME_OUT_REASON: reason, isReplaceableAutoTimeOut: load('shared/attendanceDate.ts').isReplaceableAutoTimeOut, getAttendanceDate: () => '2026-10-26',
      isOfflineRecordExpired: () => false, OFFLINE_ATTENDANCE_MAX_DAYS: 7,
      getPhilippineClock: date => date, isWithinGeofence: () => ({ isWithin: true, distanceMeters: 0 }) },
    '@/src/lib/mobile-bff': mobileBffMock({ user: { id: 'user' }, studentId: 'student', supabase: client }),
    '@/src/lib/supabase/service': { getServiceClient: () => client },
    '@/src/services/auth/internal': { async authActionLimit() { return null; } },
    '@/src/lib/uploadValidation': { validateUploadedBytes() { return { data: true, error: null }; } },
  });
  const request = () => new Request('https://portal.example/api/mobile/attendance', { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'time_out',
      attendance_id: 'attendance', attendance_date: '2026-10-26', time_out: capturedAt,
      time_out_selfie_path: 'student/time_out_offline.jpg', latitude: 14, longitude: 121 }) });
  assert.equal((await route.POST(request())).status, 200);
  assert.equal(row.time_out, capturedAt);
  assert.match(row.time_out_flag_reason, /replaced automatic time-out/i);
  assert.equal((await route.POST(request())).status, 409);
  row.time_out_flag_reason = reason;
  row.verification_status = 'verified';
  assert.equal((await route.POST(request())).status, 409);
  assert.equal(row.time_out, capturedAt);
});

test('offline attendance from a closed assignment syncs within its placement dates and stays pending', async () => {
  const rows = {
    student_assignments: [{ assignment_id: 'assignment', student_id: 'student', company_id: 'company', branch_id: 'branch', assignment_status: 'completed', start_date: '2026-10-01', end_date: '2026-10-19' }],
    company_branches: [{ company_id: 'company', branch_id: 'branch', status: 'inactive', latitude: 14, longitude: 121, geofence_radius_meters: 150, geofence_enabled: true }],
    practicum_schedules: [{ student_id: 'student', company_id: 'company', branch_id: 'branch', status: 'approved', start_date: '2026-10-01', end_date: '2026-10-19', work_modality: 'on_site', time_in: '08:00:00', work_days: [1, 2, 3, 4, 5] }],
    attendance: [],
  };
  let inserted = null;
  const client = { from(table) {
    let operation = 'select'; let values = null; const filters = [];
    const query = {
      select() { return this; },
      eq(column, value) { filters.push(row => row[column] === value); return this; },
      lte(column, value) { filters.push(row => row[column] <= value); return this; },
      or(expression) {
        const match = /end_date\.gte\.(\d{4}-\d{2}-\d{2})/.exec(expression);
        const date = match?.[1];
        filters.push(row => row.end_date == null || !date || row.end_date >= date);
        return this;
      },
      order() { return this; }, limit() { return this; },
      insert(value) { operation = 'insert'; values = value; return this; },
      async maybeSingle() {
        if (operation === 'insert') { inserted = { ...values, attendance_id: 'synced-attendance' }; rows[table].push(inserted); return { data: inserted, error: null }; }
        return { data: (rows[table] || []).find(row => filters.every(filter => filter(row))) || null, error: null };
      },
      async single() { return this.maybeSingle(); },
    };
    return query;
  } };
  const route = load('apps/web/app/api/mobile/attendance/route.ts', {
    '@ojt/shared': {
      getAttendanceDate: () => '2026-10-19',
      getPhilippineClock: () => new Date('2026-10-19T09:00:00Z'),
      isWithinGeofence: () => ({ isWithin: true, distanceMeters: 0 }),
      isOfflineRecordExpired: () => false, OFFLINE_ATTENDANCE_MAX_DAYS: 7,
    },
    '@/src/lib/mobile-bff': mobileBffMock({ user: { id: 'user' }, studentId: 'student', supabase: client }),
    '@/src/lib/supabase/service': { getServiceClient: () => ({ ...client, storage: { from: () => ({
      async info() { return { data: { size: 1, contentType: 'image/jpeg' }, error: null }; },
      async download() { return { data: { type: 'image/jpeg', async arrayBuffer() { return new ArrayBuffer(1); } }, error: null }; },
    }) } }) },
    '@/src/services/auth/internal': { async authActionLimit() { return null; } },
    '@/src/lib/uploadValidation': { validateUploadedBytes() { return { data: true, error: null }; } },
  });
  const capturedAt = '2026-10-19T01:00:00.000Z';
  const response = await route.POST(new Request('https://portal.example/api/mobile/attendance', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      action: 'time_in', assignment_id: 'assignment', attendance_date: '2026-10-19',
      time_in: capturedAt, time_in_selfie_path: 'student/time_in_delayed.jpg', latitude: 14, longitude: 121,
    }),
  }));
  assert.equal(response.status, 200);
  assert.equal(inserted.time_in, capturedAt);
  assert.equal(inserted.verification_status, 'pending');
  assert.ok(inserted.time_in_received_at, 'server receipt time is recorded separately');
  assert.equal(inserted.late_status, 'late', 'judged against the approved schedule start, not a company cutoff');
});

test('student resubmission requires the rejected-student BFF and bounds streamed JSON', async () => {
  let submitted = null;
  const route = load('apps/web/app/api/mobile/registration/resubmit/route.ts', {
    // Only a rejected-status account passes the real preamble, so this also pins the required status.
    '@/src/lib/mobile-bff': mobileBffMock({ user: { id: 'student-user' }, studentId: 'student-row', status: 'rejected' }),
    '@/src/lib/supabase/service': { getServiceClient() { throw new Error('POST must not read registration data directly'); } },
    '@/src/services/auth/registration': {
      async resubmitStudentRegistration(userId, input) {
        submitted = { userId, input };
        return { data: null, error: null };
      },
    },
  });
  const oversized = new Request('https://portal.example/api/mobile/registration/resubmit', {
    method: 'POST', headers: { authorization: 'Bearer rejected-student-token' }, body: new Uint8Array(16 * 1024 + 1),
  });
  assert.equal((await route.POST(oversized)).status, 413);
  assert.equal(submitted, null);

  const input = {
    full_name: 'Test Student', student_number: '2026-12345', course: 'BSIT', year_level: 4,
    id_card_front_path: 'id-cards/front.jpg', id_card_back_path: 'id-cards/back.jpg',
  };
  const response = await route.POST(new Request('https://portal.example/api/mobile/registration/resubmit', {
    method: 'POST', headers: { authorization: 'Bearer rejected-student-token', 'content-type': 'application/json' }, body: JSON.stringify(input),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(submitted)), { userId: 'student-user', input });
});

test('readiness requires the current security revision and a private selfie bucket without reading internal counters', async () => {
  const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic' };
  function ready(revision, storage, globals = {}) {
    return load('apps/web/app/ready/route.ts', { '@/src/lib/supabase/service': { getServiceClient: () => ({
      from: () => { throw new Error('readiness must not directly inspect internal counters'); },
      rpc: () => ({ abortSignal: () => Promise.resolve({ data: revision, error: null }) }),
      storage: { getBucket: () => storage },
    }) } }, env, globals);
  }
  const bucket = Promise.resolve({ data: { public: false }, error: null });
  assert.equal((await ready(40, bucket).GET()).status, 503);
  assert.equal((await ready(41, bucket).GET()).status, 503);
  assert.equal((await ready(42, bucket).GET()).status, 503);
  assert.equal((await ready(43, bucket).GET()).status, 503);
  assert.equal((await ready(44, bucket).GET()).status, 200);
  assert.equal((await ready(34, bucket).GET()).status, 503);
  assert.equal((await ready(32, bucket).GET()).status, 503);
  assert.equal((await ready(30, bucket).GET()).status, 503);
  const hanging = ready(34, new Promise(() => {}), { setTimeout(callback, ms) { assert.equal(ms, 4000); return setTimeout(callback, 1); } });
  assert.equal((await hanging.GET()).status, 503);
});
test('mobile recovery requires an explicit HTTPS portal for release builds', () => {
  const module = env => load('apps/mobile/src/lib/webPortal.ts', {}, env);
  assert.throws(() => module({}).getWebPortalUrl('/auth/reset-password'), /not configured/);
  assert.throws(() => module({ EXPO_PUBLIC_WEB_URL: 'http://portal.example' }).getWebPortalUrl('/auth/reset-password'), /secure connection/);
  assert.equal(module({ EXPO_PUBLIC_WEB_URL: 'https://portal.example' }).getWebPortalUrl('/auth/reset-password?role=Student'), 'https://portal.example/auth/reset-password?role=Student');
});
test('Docker server Supabase URLs are rewritten to the browser origin for signed links', () => {
  const helper = load('apps/web/src/lib/supabase/public-url.ts', {}, {
    SUPABASE_URL: 'http://host.docker.internal:54321',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  });
  const internalUrl = 'http://host.docker.internal:54321/storage/v1/object/sign/private-documents/student/report.pdf?token=one-time';
  assert.equal(
    helper.toPublicSupabaseUrl(internalUrl),
    'http://127.0.0.1:54321/storage/v1/object/sign/private-documents/student/report.pdf?token=one-time',
  );
  const externalUrl = 'https://cdn.example.test/report.pdf';
  assert.equal(helper.toPublicSupabaseUrl(externalUrl), externalUrl);
});

test('HTE geofence radius is limited to 30-50 m for companies and branches', async () => {
  // No signed-in user: inputs that pass validation stop at FORBIDDEN, rejected ones at VALIDATION_FAILURE.
  const client = { auth: { async getUser() { return { data: { user: null } }; } } };
  const companies = load('apps/web/src/services/companies.ts', {
    '@/src/lib/supabase/server': { createClient: async () => client },
    '@/src/lib/audit': { recordAuditEvent: async () => {} },
  });
  const company = { company_name: 'HTE', address: '1 Road', contact_person: 'Contact', contact_email: 'hte@example.test', contact_number: '0000' };
  const branch = { company_id: 'company', branch_name: 'Branch', address: '1 Road', latitude: 14, longitude: 121 };
  for (const [radius, code] of [[29, 'VALIDATION_FAILURE'], [51, 'VALIDATION_FAILURE'], [30, 'FORBIDDEN'], [40, 'FORBIDDEN'], [50, 'FORBIDDEN']]) {
    const created = await companies.createCompany({ ...company, geofence_radius_meters: radius });
    assert.equal(created.error.code, code, `company radius ${radius}`);
    if (code === 'VALIDATION_FAILURE') assert.match(created.error.message, /between 30 and 50 meters/);
    assert.equal((await companies.createCompanyBranch({ ...branch, geofence_radius_meters: radius })).error.code, code, `branch radius ${radius}`);
  }
  // Omitted radius falls back to the 50 m default, which is valid.
  assert.equal((await companies.createCompanyBranch(branch)).error.code, 'FORBIDDEN');
});

test('createCompanyBranch explains an RLS refusal instead of a generic failure', async () => {
  const run = async dbError => {
    const supabase = { from: table => table === 'companies'
      ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { company_id: 'company' } }) }) }) }) }
      : { insert: () => ({ select: () => ({ single: async () => ({ data: null, error: dbError }) }) }) } };
    const companies = load('apps/web/src/services/companies.ts', {
      '@/src/lib/actor': { getCoordinator: async () => ({ supabase, user: { id: 'coordinator' }, authorized: true }) },
      '@/src/lib/audit': { recordAuditEvent: async () => {} },
    });
    return (await companies.createCompanyBranch({ company_id: 'company', branch_name: 'NVIDIA CDM', address: '1 Road', latitude: 14.7, longitude: 121.1 })).error;
  };
  const denied = await run({ code: '42501' });
  assert.equal(denied.code, 'FORBIDDEN');
  assert.match(denied.message, /active OJT Coordinator/);
  assert.equal((await run({ code: '23505' })).code, 'DUPLICATE_REQUEST');
  assert.equal((await run({ code: 'XX000' })).code, 'SERVER_FAILURE');
});

// Batch A: database security migrations. supabase/migrations is the single source of truth.
function migrationSql(name) {
  return fs.readFileSync(path.join(root, 'supabase/migrations', name), 'utf8');
}
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('database refuses final grades and certificates until clearance is met', async () => {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA private;
    CREATE TABLE public.students(student_id uuid PRIMARY KEY, required_hours numeric DEFAULT 486);
    CREATE TABLE public.internship_progress(student_id uuid, completed_hours numeric);
    CREATE TABLE public.reports(student_id uuid, report_type text, status text);
    CREATE TABLE public.evaluations(evaluation_id uuid PRIMARY KEY, student_id uuid, evaluation_type text,
      performance_score numeric, evaluation_date date);
    CREATE TABLE public.evaluation_appeals(evaluation_id uuid, student_id uuid, status text,
      resolved_score numeric, created_at timestamptz DEFAULT now());
    CREATE TABLE public.ojt_final_grades(student_id uuid PRIMARY KEY, final_grade numeric);
    CREATE TABLE public.certificates(student_id uuid PRIMARY KEY);
    CREATE FUNCTION public.ojt_security_revision() RETURNS integer LANGUAGE sql AS $$ SELECT 44 $$;
  `);
  await db.exec(migrationSql('20261024000100_enforce_clearance_in_database.sql'));
  const s = uid(1);
  await db.exec(`INSERT INTO students(student_id) VALUES ('${s}');
    INSERT INTO internship_progress VALUES ('${s}', 486);
    INSERT INTO reports VALUES ('${s}', 'final_report', 'approved');
    INSERT INTO evaluations VALUES ('${uid(11)}','${s}','midterm',80,'2026-01-01'),('${uid(12)}','${s}','final',70,'2026-02-01');`);
  await assert.rejects(db.exec(`INSERT INTO ojt_final_grades VALUES ('${s}', 2.0)`), /clearance/i);
  await assert.rejects(db.exec(`INSERT INTO certificates VALUES ('${s}')`), /clearance/i);
  await db.exec(`INSERT INTO evaluation_appeals(evaluation_id, student_id, status) VALUES ('${uid(12)}','${s}','pending')`);
  await assert.rejects(db.exec(`INSERT INTO ojt_final_grades VALUES ('${s}', 2.0)`), /clearance/i);
  await db.exec(`UPDATE evaluation_appeals SET status = 'adjusted', resolved_score = 76`);
  await db.exec(`INSERT INTO ojt_final_grades VALUES ('${s}', 2.0)`);
  await db.exec(`INSERT INTO certificates VALUES ('${s}')`);
});

test('Super Admin reads of users and audit logs require MFA (aal2)', async () => {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA private;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    CREATE TABLE public.users(user_id uuid PRIMARY KEY, role text);
    CREATE TABLE public.audit_logs(id serial, action text);
    CREATE FUNCTION private.get_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role FROM public.users WHERE user_id = auth.uid() $$;
    GRANT USAGE ON SCHEMA auth, private, public TO authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid(), auth.jwt(), private.get_my_role() TO authenticated;
    GRANT SELECT ON public.users, public.audit_logs TO authenticated;
    ALTER TABLE public.users ENABLE ROW LEVEL SECURITY; ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
    CREATE POLICY open_read ON public.users FOR SELECT TO authenticated USING (true);
    CREATE POLICY open_read ON public.audit_logs FOR SELECT TO authenticated USING (true);
    INSERT INTO public.users VALUES ('${uid(1)}','Admin'),('${uid(2)}','Student');
    INSERT INTO public.audit_logs(action) VALUES ('X');
    CREATE FUNCTION public.ojt_security_revision() RETURNS integer LANGUAGE sql AS $$ SELECT 44 $$;
  `);
  await db.exec(migrationSql('20261024000200_require_mfa_for_admin_reads.sql'));
  const count = async (sub, aal, table) => {
    await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${sub}',false), set_config('request.jwt.claims','{"aal":"${aal}"}',false)`);
    try { return (await db.query(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0].n; }
    finally { await db.exec('RESET ROLE'); }
  };
  assert.equal(await count(uid(1), 'aal1', 'audit_logs'), 0);
  assert.equal(await count(uid(1), 'aal1', 'users'), 1); // own row only
  assert.equal(await count(uid(1), 'aal2', 'audit_logs'), 1);
  assert.equal(await count(uid(1), 'aal2', 'users'), 2);
  assert.equal(await count(uid(2), 'aal1', 'audit_logs'), 1);
  assert.equal(await count(uid(2), 'aal1', 'users'), 2);
});

test('coordinators cannot update attendance status directly', async () => {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA private;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.users(user_id uuid PRIMARY KEY, role text);
    CREATE TABLE public.attendance(attendance_id int PRIMARY KEY, verification_status text);
    CREATE FUNCTION public.get_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role FROM public.users WHERE user_id = auth.uid() $$;
    GRANT USAGE ON SCHEMA auth, public TO authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid(), public.get_my_role() TO authenticated;
    GRANT SELECT, UPDATE ON public.attendance TO authenticated;
    ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
    CREATE POLICY read_all ON public.attendance FOR SELECT TO authenticated USING (true);
    CREATE POLICY coordinator_admin_update_attendance ON public.attendance FOR UPDATE TO authenticated
      USING (public.get_my_role() IN ('Coordinator', 'Admin')) WITH CHECK (public.get_my_role() IN ('Coordinator', 'Admin'));
    INSERT INTO public.users VALUES ('${uid(1)}','Coordinator');
    INSERT INTO public.attendance VALUES (1, 'pending');
    CREATE FUNCTION public.coordinator_decide_attendance_exception(uuid, text, text) RETURNS uuid LANGUAGE sql AS $$ SELECT $1 $$;
    CREATE FUNCTION public.ojt_security_revision() RETURNS integer LANGUAGE sql AS $$ SELECT 44 $$;
  `);
  const direct = async () => {
    await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${uid(1)}',false)`);
    try { return (await db.query(`UPDATE public.attendance SET verification_status = 'verified' RETURNING 1`)).rows.length; }
    finally { await db.exec('RESET ROLE'); }
  };
  assert.equal(await direct(), 1); // the hole this migration closes
  await db.exec(migrationSql('20261024000300_coordinator_attendance_via_rpc_only.sql'));
  assert.equal(await direct(), 0);
});

test('successful logins are refunded from the login rate limit counter', async () => {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  const hash = 'a'.repeat(64);
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.auth_rate_limits(action text, subject_hash text, window_start timestamptz, attempts integer,
      PRIMARY KEY (action, subject_hash, window_start));
    CREATE FUNCTION public.ojt_security_revision() RETURNS integer LANGUAGE sql AS $$ SELECT 44 $$;
  `);
  await db.exec(migrationSql('20261024000400_login_limit_counts_failures_only.sql'));
  const attempts = async () => (await db.query(`SELECT attempts FROM public.auth_rate_limits WHERE action='login'`)).rows[0]?.attempts;
  const release = () => db.query(`SELECT public.release_auth_rate_limit('login', '${hash}', 900)`);
  await db.exec(`INSERT INTO public.auth_rate_limits VALUES ('login','${hash}', to_timestamp(floor(extract(epoch FROM now())/900)*900), 3)`);
  await release();
  assert.equal(await attempts(), 2);
  await release(); await release(); await release();
  assert.equal(await attempts(), 0); // never negative
  await assert.rejects(db.query(`SELECT public.release_auth_rate_limit('report_submit', '${hash}', 900)`), /Invalid/);
  const session = fs.readFileSync(path.join(root, 'apps/web/src/services/auth/session.ts'), 'utf8');
  assert.match(session, /releaseAuthActionLimit\('login'/);
});

test('Super Admin user list shows each account\'s department and filters by it', async () => {
  const user = (id, role, category) => ({ user_id: id, full_name: id, email: `${id}@x.test`, role, account_category: category, account_status: 'active', created_at: '2026-01-01T00:00:00Z' });
  const fixture = workflowFixture('Admin', { tables: {
    users: [{ user_id: 'actor', role: 'Admin', account_status: 'active', full_name: 'actor', email: 'a@x.test', account_category: 'Super Admin', created_at: '2026-01-01T00:00:00Z' }, user('stu-ics', 'Student', 'OJT Student'), user('stu-ibe', 'Student', 'OJT Student'), user('co-ibe', 'Coordinator', 'OJT Coordinator'), user('sup', 'Supervisor', 'Supervisor')],
    students: [{ user_id: 'stu-ics', course: 'BSIT' }, { user_id: 'stu-ibe', course: 'BSBA' }],
    staff_capability_grants: [{ user_id: 'co-ibe', capability: 'academic_workflows', department_scope: 'IBE', revoked_at: null }],
  } });
  const admin = fixture.module('admin');
  const all = await admin.listAllUsers();
  assert.equal(all.error, null);
  const byId = Object.fromEntries(all.data.users.map(row => [row.user_id, row.department]));
  assert.deepEqual(byId, { actor: null, 'stu-ics': 'ICS', 'stu-ibe': 'IBE', 'co-ibe': 'IBE', sup: null });
  const ibe = await admin.listAllUsers(1, 20, 'all', 'all', '', 'IBE');
  assert.equal(ibe.error, null);
  assert.deepEqual(ibe.data.users.map(row => row.user_id).sort(), ['co-ibe', 'stu-ibe']);
});

test('unknown or empty courses have no department and are never treated as IBE', () => {
  const departments = load('apps/web/src/lib/departments.ts');
  for (const course of ['BS Nursing', '', null]) {
    assert.equal(departments.getDepartmentByCourse(course), null);
    assert.equal(departments.isIBECourse(course), false);
    assert.equal(departments.getDepartmentFullName(course ?? ''), 'Unknown department');
  }
  assert.equal(departments.getDepartmentByCourse('BSCPE'), 'ICS');
  assert.equal(departments.getDepartmentByCourse('BSA'), 'IBE');
});

test('a supervisor cannot verify or reject a shift before the student times out', async () => {
  const fixture = workflowFixture('Supervisor', { tables: {
    supervisors: [{ user_id: 'actor', supervisor_id: 'supervisor' }],
    student_assignments: [{ assignment_id: 'a1', student_id: 'own', supervisor_id: 'supervisor', assignment_status: 'active' }],
    attendance: [
      { attendance_id: attendanceId(1), student_id: 'own', verification_status: 'pending', time_out: null },
      { attendance_id: attendanceId(2), student_id: 'own', verification_status: 'pending', time_out: '2026-10-26T10:00:00Z' },
    ],
  } });
  const service = fixture.module('attendance');
  assert.equal((await service.verifyAttendance(attendanceId(1), 'verified')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.verifyAttendance(attendanceId(1), 'rejected')).error.code, 'VALIDATION_FAILURE');
  assert.equal((await service.batchVerifyAttendance([attendanceId(1), attendanceId(2)])).data.verifiedCount, 1);
  assert.deepEqual(fixture.tables.attendance.map(row => row.verification_status), ['pending', 'verified']);
});
