// PROTOTYPE data for the landing "how each user works" section. Order is the owner's: Supervisor first.
// Facts from ADR 0006/0013 and docs/system-features.md.
export type RoleGuide = {
  key: string; name: string; where: string; tagline: string;
  createdBy: string; how: string[]; // how the account is created
  day: string[]; // how the role works
  can: string[]; cannot: string[];
  link: string; // who they work with
};

export const roleGuides: RoleGuide[] = [
  { key: 'supervisor', name: 'Supervisor', where: 'Web or Windows desktop', tagline: 'Guides trainees on site and signs off their work.',
    createdBy: 'OJT Coordinator',
    how: ['Your Coordinator verifies your company and adds you as its Supervisor.', 'A single-use setup invitation arrives in your email.', 'You choose a private password and sign in.'],
    day: ['Open the students assigned to you.', 'Verify each trainee’s attendance.', 'Approve or return their weekly journals.', 'At the end, submit the final evaluation of each trainee.'],
    can: ['See only your assigned students', 'Approve or return journals', 'Submit the final evaluation', 'Video call your Coordinator'],
    cannot: ['See other companies’ students', 'Change hours or final grades'],
    link: 'Works with: the trainees placed at your company, and their Coordinator.' },
  { key: 'student', name: 'OJT Student', where: 'Mobile app only', tagline: 'Records the practicum and builds credited hours.',
    createdBy: 'You, then your Coordinator approves',
    how: ['Install the official mobile app and register with your school email.', 'Verify your email.', 'Your Coordinator reviews and approves your registration. Until then the account stays pending.'],
    day: ['Complete the four requirements: Resume, Placement Form, Endorsement Letter, Parent/Guardian Consent Waiver.', 'Get placed at a verified company.', 'Record time-in and time-out with a selfie and location.', 'Submit a weekly journal and follow your credited hours.'],
    can: ['Log attendance, even offline (it syncs later, within 7 days)', 'Submit requirements and journals', 'Message your Advisor and group chat'],
    cannot: ['Use the web portal', 'Count hours before they are reviewed'],
    link: 'Works with: your Supervisor, your Advisor and your Coordinator.' },
  { key: 'advisor', name: 'OJT Advisor', where: 'Web or Windows desktop', tagline: 'Watches over a set of advisees, read-only.',
    createdBy: 'Super Admin',
    how: ['The Super Admin creates your Advisor account.', 'A single-use setup invitation arrives in your email.', 'You choose a password. Your Coordinator then assigns your advisees.'],
    day: ['Open your advisees.', 'Check their documents, credited hours and attendance.', 'Leave remarks on a document.', 'Message one advisee, many, or use a quick template.'],
    can: ['Read advisee documents, hours and attendance', 'Leave remarks', 'Message advisees'],
    cannot: ['Change a document status, attendance or grade', 'See students who are not your advisees'],
    link: 'Works with: your advisees and their Coordinator.' },
  { key: 'coordinator', name: 'OJT Coordinator', where: 'Web or Windows desktop', tagline: 'Runs the academic side of OJT for a department.',
    createdBy: 'Super Admin',
    how: ['The Super Admin creates your account and grants ICS, IBE or both.', 'A single-use setup invitation arrives in your email.', 'You choose a password and see only the granted departments.'],
    day: ['Approve student registrations and review requirements.', 'Verify companies and finalize placements.', 'Create Supervisor accounts and assign Advisors.', 'Handle exceptions and incidents, then assign final grades.'],
    can: ['Approve registrations and placements', 'Create Supervisor accounts', 'Assign Advisors', 'Assign final grades'],
    cannot: ['See departments you were not granted'],
    link: 'Works with: students, Supervisors and Advisors in your departments.' },
  { key: 'admin', name: 'Super Admin', where: 'Web or Windows desktop', tagline: 'Keeps access and system settings in order.',
    createdBy: 'Provisioned with the system',
    how: ['Two individual Super Admin accounts exist.', 'Each signs in with multi-factor authentication.', 'They recover each other if one is locked out.'],
    day: ['Create Coordinator and Advisor accounts.', 'Grant department access.', 'Deactivate accounts that are no longer needed.', 'Manage system settings.'],
    can: ['Create and deactivate accounts', 'Change system settings'],
    cannot: ['Routinely open academic records', 'Read chat content'],
    link: 'Works with: the people who run the other four roles.' },
];
