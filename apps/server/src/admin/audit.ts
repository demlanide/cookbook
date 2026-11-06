import { nowIso, type Db } from '../db';

import type { Admin } from './auth';

/** Every change made in the admin: who, when, what, before → after. Claim history and recipe versions read from here. */
export function audit(
  db: Db,
  admin: Admin | null,
  action: string,
  object: { type: string; id: string },
  before?: unknown,
  after?: unknown,
) {
  db.prepare(
    'INSERT INTO audit_log (at, admin_id, action, object_type, object_id, before, after) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    nowIso(),
    admin?.id ?? null,
    action,
    object.type,
    object.id,
    before === undefined ? null : JSON.stringify(before),
    after === undefined ? null : JSON.stringify(after),
  );
}

export type AuditRow = {
  id: number;
  at: string;
  admin_id: string | null;
  admin_name: string | null;
  action: string;
  object_type: string;
  object_id: string;
  before: string | null;
  after: string | null;
};

export function auditFor(db: Db, type: string, id: string): AuditRow[] {
  return db
    .prepare(
      `SELECT l.*, a.name AS admin_name FROM audit_log l LEFT JOIN admin_users a ON a.id = l.admin_id
       WHERE l.object_type = ? AND l.object_id = ? ORDER BY l.id DESC`,
    )
    .all(type, id) as AuditRow[];
}
