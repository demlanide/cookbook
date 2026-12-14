import { nowIso, type Db } from '../db';

import { audit } from './audit';
import type { Admin } from './auth';
import { csvCell } from './claims-data';

export type Tester = {
  email: string;
  status: 'pending' | 'verified';
  verified_at: string | null;
  placement: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  country: string | null;
  device: string | null;
  contacted_at: string | null;
  premium_granted_at: string | null;
  note: string | null;
  created_at: string;
};

export type TesterMark = 'contacted' | 'premium';
const COLUMN: Record<TesterMark, 'contacted_at' | 'premium_granted_at'> = {
  contacted: 'contacted_at',
  premium: 'premium_granted_at',
};

/** Verified first, newest first. */
export function listTesters(db: Db, status?: Tester['status']): Tester[] {
  return db
    .prepare(
      `SELECT email, status, verified_at, placement, utm_source, utm_medium, utm_campaign, utm_content, country, device,
         contacted_at, premium_granted_at, note, created_at
       FROM android_testers ${status ? 'WHERE status = ?' : ''}
       ORDER BY status = 'verified' DESC, coalesce(verified_at, created_at) DESC, rowid DESC`,
    )
    .all(...(status ? [status] : [])) as Tester[];
}

export function testerCounts(db: Db) {
  return db
    .prepare(
      `SELECT count(*) FILTER (WHERE status = 'verified') AS verified, count(*) FILTER (WHERE status = 'pending') AS pending,
         count(contacted_at) FILTER (WHERE status = 'verified') AS contacted,
         count(premium_granted_at) FILTER (WHERE status = 'verified') AS premium
       FROM android_testers`,
    )
    .get() as { verified: number; pending: number; contacted: number; premium: number };
}

/** Records that the team wrote to a tester or gave them Premium (by hand, elsewhere), or clears it. */
export function markTester(db: Db, admin: Admin, email: string, mark: TesterMark, on: boolean): boolean {
  const col = COLUMN[mark];
  const row = db.prepare(`SELECT ${col} AS at FROM android_testers WHERE email = ?`).get(email) as
    { at: string | null } | undefined;
  if (!row) return false;
  if (!!row.at === on) return true;
  const at = on ? nowIso() : null;
  db.prepare(`UPDATE android_testers SET ${col} = ? WHERE email = ?`).run(at, email);
  audit(
    db,
    admin,
    `tester_${mark}_${on ? 'set' : 'cleared'}`,
    { type: 'android_tester', id: email },
    { [col]: row.at },
    {
      [col]: at,
    },
  );
  return true;
}

export function testersCsv(db: Db, status?: Tester['status']): string {
  const head = [
    'email',
    'status',
    'verified',
    'placement',
    'country',
    'device',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'contacted',
    'premium_granted',
    'note',
    'signed_up',
  ];
  const rows = listTesters(db, status).map((t) => [
    t.email,
    t.status,
    t.verified_at,
    t.placement,
    t.country,
    t.device,
    t.utm_source,
    t.utm_medium,
    t.utm_campaign,
    t.utm_content,
    t.contacted_at,
    t.premium_granted_at,
    t.note,
    t.created_at,
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
