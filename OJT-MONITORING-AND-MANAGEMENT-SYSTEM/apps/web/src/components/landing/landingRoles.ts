const baseRoles = [
  { name: 'OJT Student', platform: 'Mobile app', intro: 'Your training journey, in your pocket.', tasks: 'Record attendance, submit requirements and reports, and follow your credited hours.', steps: ['Get the mobile app', 'Register and verify your email', 'Wait for Coordinator approval', 'Complete requirements and placement', 'Start recording your attendance'], action: 'View installation steps' },
  { name: 'Supervisor', platform: 'Web or Windows desktop', intro: 'Support the students assigned to you.', tasks: 'Review attendance, approve or return accomplishment reports, and submit performance evaluations.', steps: ['Open your account invitation', 'Choose your password', 'Sign in on web or desktop', 'Open your assigned students', 'Review attendance and reports'], action: 'View account setup' },
  { name: 'OJT Coordinator', platform: 'Web or Windows desktop', intro: 'Keep your department’s OJT on track.', tasks: 'Review registrations and requirements, finalize placements, handle exceptions and incidents, and assign final grades.', steps: ['Open your account invitation', 'Set up your password', 'Sign in to your workspace', 'Review student registrations', 'Manage placements and academic progress'], action: 'View account setup' },
  { name: 'Super Admin', platform: 'Web or Windows desktop', intro: 'Manage access and system settings.', tasks: 'Manage accounts and system settings, without routine access to academic records or chat content.', steps: ['Accept your account setup invitation', 'Choose your password', 'Set up multi-factor authentication', 'Sign in securely', 'Manage accounts and settings'], action: 'View secure setup' },
];

// Five roles (ADR 0013).
export const roles = [
  { ...baseRoles[0], tasks: 'Record attendance, submit your four requirements and weekly journals, follow your credited hours, and message your Advisor.', steps: ['Get the mobile app', 'Register and verify your email', 'Wait for Coordinator approval', 'Complete the four requirements in order', 'Start recording your attendance'] },
  { name: 'OJT Advisor', platform: 'Web or Windows desktop', intro: 'Follow your advisees every step of the way.', tasks: 'Monitor your advisees’ documents, credited hours and attendance (read-only), leave remarks on documents, and message them.', steps: ['Open your account invitation', 'Choose your password', 'Sign in on web or desktop', 'Open your advisees', 'Review progress and send messages'], action: 'View account setup' },
  { ...baseRoles[1], tasks: 'Verify attendance, approve or return weekly journals, and submit the final evaluation of each trainee.' },
  { ...baseRoles[2], tasks: 'Review registrations and requirements, verify companies and finalize placements, assign Advisors, handle exceptions and incidents, and assign final grades.' },
  baseRoles[3],
];
