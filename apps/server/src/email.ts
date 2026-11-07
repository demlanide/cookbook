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
      from: process.env.DS_EMAIL_FROM ?? 'Dinner Shelf <hello@dinnershelf.com>',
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
  | 'received'
  | 'in_review'
  | 'ask_proof'
  | 'offer_credit'
  | 'reopened'
  | 'removed'
  | 'credited'
  | 'page_created'
  | 'rejected';

/** What the claimant asked for, in their words: “…You asked us to remove it from Dinner Shelf.” */
const ASKED: Record<'remove' | 'fix' | 'claim', (creditTo: string | null) => string> = {
  remove: () => 'take it down from Dinner Shelf',
  fix: (to) => (to ? `credit it to ${to}` : 'fix who it’s credited to'),
  claim: () => 'mark it, and your other recipes here, as yours',
};

/**
 * What the person behind a creator claim gets: when it arrives and when its status changes (A6).
 * Plain, short, and always with the reference so a reply finds the claim.
 */
export function claimEmail(
  kind: ClaimEmailKind,
  d: {
    ref: string;
    recipe: string;
    code: string;
    note?: string | null;
    asked?: { action: 'remove' | 'fix' | 'claim'; creditTo: string | null };
  },
) {
  const r = `“${d.recipe}”`;
  const within = 'You’ll hear from us within 72 hours, usually sooner.';
  const lines: Record<ClaimEmailKind, [string, string]> = {
    received: [
      `We got your request · ${d.ref}`,
      `Thanks for getting in touch about ${r}.${d.asked ? ` You asked us to ${ASKED[d.asked.action](d.asked.creditTo)}.` : ''}\n\n` +
        `Your reference is ${d.ref}. ${within} If we need to confirm the account is yours, we’ll tell you how.`,
    ],
    in_review: [`We’re reviewing your request · ${d.ref}`, `We’re now looking at your request about ${r}. ${within}`],
    ask_proof: [
      `Please confirm it’s your account · ${d.ref}`,
      `Before we act on your request about ${r}, we need to confirm that the account it came from is yours.\n\n` +
        `Add this code to that account’s bio:\n\n    ${d.code}\n\n` +
        `Or send it to us in a direct message from that account. Then reply to this email. ` +
        `You can delete the code as soon as we’ve confirmed.`,
    ],
    offer_credit: [
      `Would credit work instead? · ${d.ref}`,
      `About ${r}: instead of taking it down, we can show it with your name and a link to your account, ` +
        `so people who cook it can find you.\n\n` +
        `Reply “credit” to go with that, or “remove” and we’ll take it down as you asked.`,
    ],
    reopened: [
      `We reopened your request · ${d.ref}`,
      `We’ve reopened your request about ${r} and are looking at it again. ${within}`,
    ],
    removed: [
      `Your recipe is removed · ${d.ref}`,
      `We’ve removed ${r} from Dinner Shelf. It’s no longer in Discover, and nobody can save it from your link again.\n\n` +
        `People who saved it earlier now see only a note that it was removed at your request, with a link to your original post.`,
    ],
    credited: [
      `Your credit is fixed · ${d.ref}`,
      `${r} now shows your name and links to your account on Dinner Shelf, ` +
        `including in the copies people have already saved.`,
    ],
    page_created: [
      `You’re verified on Dinner Shelf · ${d.ref}`,
      `Your recipes on Dinner Shelf now carry a verified mark and credit your account. ` +
        `New recipes from your account will be credited the same way.`,
    ],
    rejected: [
      `We couldn’t confirm your request · ${d.ref}`,
      `We couldn’t confirm that the account behind ${r} is yours, so we’ve closed this request ` +
        `and left the recipe as it is.\n\nIf it is yours, reply to this email and we’ll look again.`,
    ],
  };
  const [subject, body] = lines[kind];
  const note = d.note ? `\n\nA note from us:\n${d.note}` : '';
  return { subject, text: `Hi,\n\n${body}${note}\n\n— The Dinner Shelf team` };
}
