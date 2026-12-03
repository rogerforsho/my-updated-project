import nodemailer from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  category: string;
  idempotencyKey?: string;
}

let smtpTransport: ReturnType<typeof nodemailer.createTransport> | undefined;

/** Sends through the Resend SMTP relay (smtp.resend.com); needs SMTP_USER and SMTP_PASS. */
export async function deliverEmail(message: EmailMessage): Promise<{ success: boolean; error?: string }> {
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpUser || !smtpPass) return { success: false, error: 'Email delivery is not configured.' };
  try {
    // shortcut: SMTP has no idempotency key, so retries can duplicate; Resend free tier caps at 100/day, upgrade to a paid plan before a large same-day registration batch.
    smtpTransport ??= nodemailer.createTransport({ host: 'smtp.resend.com', port: 587, auth: { user: smtpUser, pass: smtpPass } });
    await smtpTransport.sendMail({
      from: process.env.EMAIL_FROM || smtpUser,
      to: message.to,
      subject: message.subject,
      html: message.html,
    });
    return { success: true };
  } catch {
    console.error('[deliverEmail] smtp request failed');
    return { success: false, error: 'Email delivery failed.' };
  }
}
