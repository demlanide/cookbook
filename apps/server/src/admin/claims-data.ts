import { nowIso, type Db } from '../db';
import { claimEmail, creatorsEmail, sendEmail, type ClaimEmailKind, type SendEmail } from '../email';

import { audit, auditFor } from './audit';
import type { Admin } from './auth';
import { snapshotVersion } from './rcp';

/**
 * Creator claims (A6) are the creator_requests: someone says a recipe is theirs and wants it
 * removed (remove), credited right (fix) or their creator page (claim). A claim is new, then in
 * review, then resolved (removed / credited / page_created / rejected). We answer within 72 hours.
 */

export type ClaimStatus = 'new' | 'in_review' | 'resolved';
export type Resolution = 'removed' | 'credited' | 'page_created' | 'rejected';
export type Verification = 'verified' | 'pending' | 'unverified';
export type ClaimType = 'remove' | 'fix' | 'claim';

export const SLA_HOURS = 72;

export const TYPE_LABEL: Record<ClaimType, string> = {
  remove: 'Remove recipe',
  fix: 'Credit fix',
  claim: 'Creator page',
};

export const RESOLUTION_LABEL: Record<Resolution, string> = {
  removed: 'Removed from Dinner Shelf',
  credited: 'Credit fixed',
  page_created: 'Creator page created',
  rejected: 'Rejected',
};

export type Claim = {
  id: string;
  ref: string;
  type: ClaimType;
  status: ClaimStatus;
  resolution: Resolution | null;
  verification: Verification;
  creditTo: string | null;
  /** Who the claimant says they are: the handle or link they gave, else the recipe's credited account. */
  claimant: string;
  email: string;
  code: string;
  message: string | null;
  source: string;
  internalNote: string | null;
  createdAt: string;
  updatedAt: string | null;
  resolvedAt: string | null;
  overdue: boolean;
  recipe: {
    id: string;
    rcpId: string | null;
    title: string;
    platform: string;
    credited: string | null;
    creditUrl: string | null;
    sourceUrl: string;
    status: string;
    saves: number;
  };
};

type Row = {
  id: string;
  recipe_id: string;
  action: ClaimType;
  credit_to: string | null;
  email: string;
  code: string;
  status: string;
  created_at: string;
  resolved_at: string | null;
  resolution: Resolution | null;
  verification: Verification;
  internal_note: string | null;
  source: string;
  updated_at: string | null;
  message: string | null;
  rcp_id: string | null;
  title: string;
  platform: string;
  credited: string | null;
  credit_url: string | null;
  source_url: string;
  recipe_status: string;
  save_count: number;
};

const SELECT = `SELECT q.*, r.rcp_id, r.title, r.platform, coalesce(r.credit_name, r.author) AS credited, r.credit_url,
    r.source_url, r.status AS recipe_status, r.save_count
  FROM creator_requests q JOIN discover_recipes r ON r.id = q.recipe_id`;

/** CLM-4F2A9C: the short id people read out in emails. */
export const claimRef = (id: string) => `CLM-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;

const statusOf = (s: string): ClaimStatus => (s === 'in_review' ? 'in_review' : s === 'resolved' ? 'resolved' : 'new');

function toClaim(r: Row, now: number): Claim {
  const status = statusOf(r.status);
  return {
    id: r.id,
    ref: claimRef(r.id),
    type: r.action,
    status,
    resolution: r.resolution,
    verification: r.verification,
    creditTo: r.credit_to,
    claimant: r.credit_to ?? r.credited ?? r.email,
    email: r.email,
    code: r.code,
    message: r.message,
    source: r.source,
    internalNote: r.internal_note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    resolvedAt: r.resolved_at,
    overdue: status !== 'resolved' && now - Date.parse(r.created_at) > SLA_HOURS * 3_600_000,
    recipe: {
      id: r.recipe_id,
      rcpId: r.rcp_id,
      title: r.title,
      platform: r.platform,
      credited: r.credited,
      creditUrl: r.credit_url,
      sourceUrl: r.source_url,
      status: r.recipe_status,
      saves: r.save_count,
    },
  };
}

/** The queue for one tab, oldest first while open (closest to the SLA), newest first once resolved. */
export function listClaims(db: Db, status?: ClaimStatus, now = Date.now()): Claim[] {
  const where =
    status === 'new' ? `WHERE q.status IN ('new', 'pending')` : status ? `WHERE q.status = '${status}'` : '';
  const order = status === 'resolved' ? 'coalesce(q.resolved_at, q.created_at) DESC' : 'q.created_at';
  return (db.prepare(`${SELECT} ${where} ORDER BY ${order}`).all() as Row[]).map((r) => toClaim(r, now));
}

export function getClaim(db: Db, id: string, now = Date.now()): Claim | null {
  const r = db.prepare(`${SELECT} WHERE q.id = ?`).get(id) as Row | undefined;
  return r ? toClaim(r, now) : null;
}

export function claimCounts(db: Db): Record<ClaimStatus, number> {
  const rows = db.prepare(`SELECT status, count(*) AS n FROM creator_requests GROUP BY status`).all() as {
    status: string;
    n: number;
  }[];
  const out: Record<ClaimStatus, number> = { new: 0, in_review: 0, resolved: 0 };
  for (const r of rows) out[statusOf(r.status)] += r.n;
  return out;
}

export type ClaimKpis = {
  open: number;
  overdue: number;
  /** Median days from received to resolved, last 30 days; null with none resolved. */
  medianDays: number | null;
  credited: number;
  removed: number;
};

export function claimKpis(db: Db, now = Date.now()): ClaimKpis {
  const since = new Date(now - 30 * 86_400_000).toISOString();
  const open = listClaims(db, undefined, now).filter((c) => c.status !== 'resolved');
  const resolved = db
    .prepare(
      `SELECT created_at, resolved_at, resolution FROM creator_requests WHERE status = 'resolved' AND resolved_at >= ?`,
    )
    .all(since) as { created_at: string; resolved_at: string; resolution: Resolution | null }[];
  const days = resolved
    .map((r) => (Date.parse(r.resolved_at) - Date.parse(r.created_at)) / 86_400_000)
    .sort((a, b) => a - b);
  const mid = days.length
    ? days.length % 2
      ? days[(days.length - 1) / 2]
      : (days[days.length / 2 - 1] + days[days.length / 2]) / 2
    : null;
  return {
    open: open.length,
    overdue: open.filter((c) => c.overdue).length,
    medianDays: mid === null ? null : Math.round(mid * 10) / 10,
    credited: resolved.filter((r) => r.resolution === 'credited').length,
    removed: resolved.filter((r) => r.resolution === 'removed').length,
  };
}

export type HistoryItem = { at: string; who: string | null; action: string; note: string | null };

/** What happened to a claim: its own events, plus admin changes logged against it elsewhere. */
export function claimHistory(db: Db, id: string): HistoryItem[] {
  const events = db
    .prepare(
      `SELECT e.at, a.name AS who, e.action, e.note FROM claim_events e LEFT JOIN admin_users a ON a.id = e.admin_id
       WHERE e.claim_id = ? ORDER BY e.id DESC`,
    )
    .all(id) as HistoryItem[];
  // Every action here writes both an event and an audit row; only show audit rows the events don't cover.
  const other = auditFor(db, 'claim', id)
    .filter((a) => !a.action.startsWith('claim.'))
    .map((a) => ({ at: a.at, who: a.admin_name, action: a.action, note: null }));
  return [...events, ...other].sort((a, b) => b.at.localeCompare(a.at));
}

// ---------- Actions ----------

export const ACTIONS = [
  'remove',
  'credit',
  'create_page',
  'offer_credit',
  'ask_proof',
  'mark_verified',
  'mark_unverified',
  'reject',
  'reopen',
  'note',
] as const;
export type ClaimAction = (typeof ACTIONS)[number];

export const ACTION_LABEL: Record<ClaimAction, string> = {
  remove: 'Remove from Dinner Shelf',
  credit: 'Credit',
  create_page: 'Create creator page',
  offer_credit: 'Offer credit instead',
  ask_proof: 'Ask for proof',
  mark_verified: 'Mark verified',
  mark_unverified: 'Mark unverified',
  reject: 'Reject',
  reopen: 'Reopen',
  note: 'Save note',
};

/**
 * What can be done with a claim now. Resolving (remove / credit / page) needs a verified
 * identity; an unverified claim only allows Ask for proof and Reject.
 */
export function allowedActions(c: Claim): ClaimAction[] {
  if (c.status === 'resolved') return ['reopen', 'note'];
  if (c.verification === 'unverified') return ['ask_proof', 'reject', 'note'];
  if (c.verification === 'pending') return ['ask_proof', 'mark_verified', 'mark_unverified', 'reject', 'note'];
  const out: ClaimAction[] = [];
  if (c.type === 'remove') out.push('remove', 'offer_credit');
  if (c.type === 'fix' && c.creditTo) out.push('credit');
  if (c.type === 'claim') out.push('create_page');
  if (c.type !== 'fix' && c.creditTo) out.push('credit');
  if (c.type !== 'remove') out.push('remove');
  out.push('mark_unverified', 'reject', 'note');
  return [...new Set(out)];
}

let mailer: SendEmail = sendEmail;
/** Tests swap the mailer to see what the claimant would get. Returns the previous one. */
export function setClaimMailer(m: SendEmail): SendEmail {
  const prev = mailer;
  mailer = m;
  return prev;
}

/** `@handle`, lower-case: how creators are keyed (see doNotImport). */
const handleKey = (h: string) => `@${h.trim().replace(/^@/, '').toLowerCase()}`;

function upsertCreator(db: Db, platform: string, handle: string, set: 'do_not_import' | 'page') {
  const key = handleKey(handle);
  const cols = set === 'page' ? 'verified = 1, page_enabled = 1' : 'do_not_import = 1';
  const vals = set === 'page' ? '1, 1, 0' : '0, 0, 1';
  db.prepare(
    `INSERT INTO creators (platform, handle, verified, page_enabled, do_not_import, created_at) VALUES (?, ?, ${vals}, ?)
     ON CONFLICT (platform, handle) DO UPDATE SET ${cols}`,
  ).run(platform, key, nowIso());
}

export type ActionResult = { ok: true; claim: Claim } | { ok: false; error: string };

/**
 * Applies one action: changes the claim (and the recipe / creator where it says so), writes the
 * claim event and the audit row, and emails the claimant when the status changes.
 */
export function applyClaimAction(
  db: Db,
  admin: Admin,
  id: string,
  action: ClaimAction,
  opts: { note?: string | null; doNotImport?: boolean } = {},
): ActionResult {
  const c = getClaim(db, id);
  if (!c) return { ok: false, error: 'No such claim' };
  if (!allowedActions(c).includes(action)) {
    return {
      ok: false,
      error:
        c.verification !== 'verified' && ['remove', 'credit', 'create_page', 'offer_credit'].includes(action)
          ? 'Verify who they are first'
          : `${ACTION_LABEL[action]} isn’t possible on this claim now`,
    };
  }
  const note = opts.note?.trim() || null;
  const at = nowIso();
  let status: ClaimStatus = c.status;
  let resolution: Resolution | null = c.resolution;
  let verification: Verification = c.verification;
  let email = null as ClaimEmailKind | null;
  const handle = c.recipe.credited ?? c.creditTo ?? '';

  db.transaction(() => {
    switch (action) {
      case 'remove':
        // A new version, so saved copies hear about it and turn into a "removed" note.
        snapshotVersion(db, c.recipe.id, `Removed (${c.ref})`, admin.id);
        db.prepare(`UPDATE discover_recipes SET status = 'removed', updated_at = ? WHERE id = ?`).run(at, c.recipe.id);
        if (opts.doNotImport && handle) upsertCreator(db, c.recipe.platform, handle, 'do_not_import');
        status = 'resolved';
        resolution = 'removed';
        email = 'removed';
        break;
      case 'credit': {
        const to = c.creditTo!.trim();
        snapshotVersion(db, c.recipe.id, `Credit fix (${c.ref})`, admin.id);
        const isLink = /^https?:\/\//i.test(to);
        db.prepare(
          `UPDATE discover_recipes SET ${isLink ? 'credit_url' : 'credit_name'} = ?, verified = 1, updated_at = ? WHERE id = ?`,
        ).run(to, at, c.recipe.id);
        status = 'resolved';
        resolution = 'credited';
        email = 'credited';
        break;
      }
      case 'create_page':
        if (handle) {
          upsertCreator(db, c.recipe.platform, handle, 'page');
          db.prepare(
            `UPDATE discover_recipes SET verified = 1, updated_at = ?
             WHERE platform = ? AND lower(coalesce(credit_name, author)) IN (?, ?)`,
          ).run(at, c.recipe.platform, handle.toLowerCase(), handleKey(handle));
        }
        status = 'resolved';
        resolution = 'page_created';
        email = 'page_created';
        break;
      case 'offer_credit':
        status = 'in_review';
        email = 'offer_credit';
        break;
      case 'ask_proof':
        status = 'in_review';
        verification = 'pending';
        email = 'ask_proof';
        break;
      case 'mark_verified':
        verification = 'verified';
        if (status === 'new') status = 'in_review';
        break;
      case 'mark_unverified':
        verification = 'unverified';
        if (status === 'new') status = 'in_review';
        break;
      case 'reject':
        status = 'resolved';
        resolution = 'rejected';
        email = 'rejected';
        break;
      case 'reopen':
        status = 'in_review';
        resolution = null;
        email = 'reopened';
        break;
      case 'note':
        break;
    }
    if (status !== c.status && !email) email = status === 'in_review' ? 'in_review' : null;
    db.prepare(
      `UPDATE creator_requests SET status = ?, resolution = ?, verification = ?, internal_note = ?, updated_at = ?,
         resolved_at = ? WHERE id = ?`,
    ).run(
      status,
      resolution,
      verification,
      action === 'note' ? note : c.internalNote,
      at,
      status === 'resolved' ? (c.status === 'resolved' ? c.resolvedAt : at) : null,
      id,
    );
    db.prepare('INSERT INTO claim_events (claim_id, at, admin_id, action, note) VALUES (?, ?, ?, ?, ?)').run(
      id,
      at,
      admin.id,
      action === 'note' ? 'note' : ACTION_LABEL[action],
      note ?? (action === 'remove' && opts.doNotImport ? 'and do not import this creator again' : null),
    );
    audit(
      db,
      admin,
      `claim.${action}`,
      { type: 'claim', id },
      { status: c.status, resolution: c.resolution, verification: c.verification, note: c.internalNote },
      {
        status,
        resolution,
        verification,
        note: action === 'note' ? note : c.internalNote,
        doNotImport: opts.doNotImport || undefined,
      },
    );
    if (action === 'remove' || action === 'credit') {
      audit(
        db,
        admin,
        `recipe.${action === 'remove' ? 'remove' : 'credit'}`,
        { type: 'recipe', id: c.recipe.rcpId ?? c.recipe.id },
        undefined,
        {
          claim: c.ref,
        },
      );
    }
  })();

  // Asking for proof or offering credit always writes, even when the claim was already in review.
  if (email && (status !== c.status || email === 'ask_proof' || email === 'offer_credit')) {
    const msg = claimEmail(email, {
      ref: c.ref,
      recipe: c.recipe.title,
      code: c.code,
      note: action === 'note' ? null : note,
    });
    void mailer(c.email, msg.subject, msg.text, { replyTo: creatorsEmail() }).catch((e: unknown) =>
      console.error(`claim email ${c.ref}:`, e),
    );
    db.prepare('INSERT INTO claim_events (claim_id, at, admin_id, action, note) VALUES (?, ?, ?, ?, ?)').run(
      id,
      nowIso(),
      admin.id,
      'Emailed claimant',
      msg.subject,
    );
  }
  return { ok: true, claim: getClaim(db, id)! };
}

// ---------- CSV ----------

export const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Quote everything; a leading = + - @ is defused so a spreadsheet doesn't run it.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function claimsCsv(db: Db, status?: ClaimStatus): string {
  const head = [
    'claim',
    'type',
    'status',
    'resolution',
    'verification',
    'claimant',
    'email',
    'code',
    'recipe',
    'rcp_id',
    'platform',
    'credited',
    'received',
    'resolved',
    'overdue',
    'message',
    'internal_note',
  ];
  const rows = listClaims(db, status).map((c) => [
    c.ref,
    c.type,
    c.status,
    c.resolution,
    c.verification,
    c.claimant,
    c.email,
    c.code,
    c.recipe.title,
    c.recipe.rcpId,
    c.recipe.platform,
    c.recipe.credited,
    c.createdAt,
    c.resolvedAt,
    c.overdue ? 'yes' : '',
    c.message,
    c.internalNote,
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
