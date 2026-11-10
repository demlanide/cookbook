// Checks that Amazon SES can send Dinner Shelf's email, with the AWS keys in the environment
// (apps/server/.env locally; on the server, run it inside the container). Nothing secret is printed.
//
//   pnpm --filter @dinnershelf/server ses:check                 # account and domain status
//   pnpm --filter @dinnershelf/server ses:check you@gmail.com   # …and send a sign-in code email there
//
//   docker compose -f docker-compose.dokploy.yml -p dinnershelf exec server \
//     node --import tsx scripts/ses-check.ts you@gmail.com
import '../src/env';

import { emailConfigured, sendEmail, signAws, signInEmail } from '../src/email';

const region = process.env.AWS_REGION ?? 'us-east-2';
const from = process.env.DS_EMAIL_FROM ?? 'Dinner Shelf <hello@dinnershelf.com>';
const domain = from.match(/@([^>\s]+)/)?.[1] ?? 'dinnershelf.com';
const to = process.argv[2];

const line = (ok: boolean, text: string) => console.log(`${ok ? '✓' : '✗'} ${text}`);

async function ses(path: string) {
  const url = new URL(`https://email.${region}.amazonaws.com/v2/email/${path}`);
  const headers = signAws({
    method: 'GET',
    url,
    body: '',
    headers: {},
    region,
    service: 'ses',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  });
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  const error = res.headers.get('x-amzn-errortype')?.split(':')[0] ?? '';
  // Wrong keys must fail the check; a send-only IAM user simply may not read status.
  if (/UnrecognizedClient|InvalidSignature|SignatureDoesNotMatch|InvalidClientTokenId/.test(error)) {
    line(false, `AWS refused the keys: ${json.message ?? error}`);
    process.exit(1);
  }
  return { ok: res.ok, status: res.status, json };
}

if (!emailConfigured()) {
  line(false, 'AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are not set, so sign-in codes only go to the server log.');
  process.exit(1);
}
console.log(`SES in ${region}, sending as ${from}\n`);

let good = true;
// The account call needs ses:GetAccount, which the send-only IAM policy may not grant: then skip it.
const account = await ses('account');
if (account.ok) {
  const a = account.json;
  line(a.SendingEnabled, `sending ${a.SendingEnabled ? 'enabled' : 'PAUSED by AWS — check the SES console'}`);
  line(
    a.ProductionAccessEnabled,
    a.ProductionAccessEnabled
      ? `production access (up to ${a.SendQuota?.Max24HourSend ?? '?'} emails a day)`
      : 'still in the SES sandbox: email only reaches verified addresses — request production access',
  );
  good &&= a.SendingEnabled && a.ProductionAccessEnabled;
} else {
  console.log(`· account status not readable (${account.status}); fine if the IAM user may only send`);
}

const identity = await ses(`identities/${encodeURIComponent(domain)}`);
if (identity.ok) {
  const i = identity.json;
  line(i.VerifiedForSendingStatus, `${domain} ${i.VerifiedForSendingStatus ? 'verified' : 'NOT verified yet'}`);
  const dkim = i.DkimAttributes?.Status;
  line(dkim === 'SUCCESS', `DKIM ${dkim ?? 'not set up'}${dkim === 'PENDING' ? ' (DNS records not seen yet)' : ''}`);
  good &&= i.VerifiedForSendingStatus && dkim === 'SUCCESS';
} else if (identity.status === 404) {
  line(false, `${domain} is not an identity in SES ${region} — create it there (or fix AWS_REGION)`);
  good = false;
} else {
  console.log(`· domain status not readable (${identity.status}); fine if the IAM user may only send`);
}

if (to) {
  const mail = signInEmail('123456');
  try {
    await sendEmail(to, `[test] ${mail.subject}`, mail.text);
    line(true, `test sign-in email sent to ${to}`);
  } catch (e) {
    line(false, `sending to ${to} failed: ${e instanceof Error ? e.message : e}`);
    good = false;
  }
}
process.exit(good ? 0 : 1);
