import { CODE_TTL_MS } from './auth';

export type SendEmail = (to: string, subject: string, text: string) => Promise<void>;

/**
 * Sends through Resend when RESEND_API_KEY is set. Without it (development) the email
 * is printed to the server log, so sign-in works with no mail provider.
 */
export const sendEmail: SendEmail = async (to, subject, text) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`\n[email to ${to}] ${subject}\n${text}\n`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.LADLE_EMAIL_FROM ?? 'Dinner Shelf <hello@dinnershelf.com>',
      to,
      subject,
      text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${await res.text()}`);
};

export function signInEmail(code: string) {
  const minutes = CODE_TTL_MS / 60_000;
  return {
    subject: `${code} is your Dinner Shelf code`,
    text: `Your Dinner Shelf sign-in code is ${code}.\n\nIt works for ${minutes} minutes. If you didn’t ask for it, ignore this email.`,
  };
}
