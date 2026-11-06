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

export type ClaimEmailKind =
  | 'in_review'
  | 'ask_proof'
  | 'offer_credit'
  | 'reopened'
  | 'removed'
  | 'credited'
  | 'page_created'
  | 'rejected';

/** What the person behind a creator claim gets when its status changes (A6). */
export function claimEmail(
  kind: ClaimEmailKind,
  d: { ref: string; recipe: string; code: string; note?: string | null },
) {
  const about = `your claim ${d.ref} about “${d.recipe}”`;
  const lines: Record<ClaimEmailKind, [string, string]> = {
    in_review: [`We’re looking at ${d.ref}`, `We’re reviewing ${about}. We answer within 72 hours.`],
    ask_proof: [
      `${d.ref}: one step to confirm it’s you`,
      `To confirm ${about}, put the code ${d.code} in your profile bio, or send it by direct message from the credited account. Reply to this email once it’s there.`,
    ],
    offer_credit: [
      `${d.ref}: credit instead of removal?`,
      `About ${about}: instead of taking the recipe down, we can credit it to you with a link to your account. Reply to this email to accept, or to keep the removal.`,
    ],
    reopened: [`We reopened ${d.ref}`, `We reopened ${about} and are looking at it again.`],
    removed: [`${d.ref}: recipe removed`, `We removed “${d.recipe}” from Dinner Shelf as you asked. People who saved it keep their own copy.`],
    credited: [`${d.ref}: credit fixed`, `“${d.recipe}” is now credited to you on Dinner Shelf.`],
    page_created: [`${d.ref}: your creator page is live`, `Your creator page on Dinner Shelf is live, and your recipes are marked as verified.`],
    rejected: [`${d.ref}: we couldn’t confirm this claim`, `We couldn’t confirm ${about}, so we’ve closed it. Reply to this email if you can show the recipe is yours.`],
  };
  const [subject, body] = lines[kind];
  return { subject, text: `${body}${d.note ? `\n\n${d.note}` : ''}\n\n— Dinner Shelf` };
}
