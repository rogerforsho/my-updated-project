/** Single password-strength rule for web, mobile and desktop. No imports so plain Node tests can load it. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_RULE_HINT = 'Use at least 12 characters with three of: uppercase, lowercase, number, symbol. Do not use a role name, "password", or part of your email.';

// Guessable-pattern denylist: role words, institution words, keyboard/number runs. Matched case-insensitively anywhere.
const BANNED = ['password', 'passw0rd', 'qwerty', 'welcome', 'letmein', 'coordinator', 'supervisor', 'advisor', 'admin', 'student', 'staff', 'colegio', 'montalban', 'cdm', 'ojt', '123456', '111111', '000000'];

export function checkPasswordStrength(password: string, email?: string): { valid: boolean; error?: string } {
  if (!password) return { valid: false, error: 'Password is required.' };
  if (password.length < PASSWORD_MIN_LENGTH) return { valid: false, error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.` };
  if (password.length > PASSWORD_MAX_LENGTH) return { valid: false, error: `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters.` };

  const lower = password.toLowerCase();
  const local = (email ?? '').split('@')[0].toLowerCase();
  if (BANNED.some(word => lower.includes(word)) || (local.length >= 4 && lower.includes(local))) {
    return { valid: false, error: 'Password is too easy to guess. Avoid role names, "password", number runs, or part of your email.' };
  }
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(re => re.test(password)).length;
  if (classes < 3) return { valid: false, error: 'Use three of: uppercase, lowercase, number, symbol.' };
  return { valid: true };
}
