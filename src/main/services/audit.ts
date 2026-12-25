import { nowStamp } from '@shared/date'
import type { AuditEntry } from '@shared/types'
import type { DB } from '../db'

export function logAudit(
  db: DB,
  action: string,
  entityType: string,
  entityId: number | null,
  summary: string,
  details: unknown = {}
): void {
  db.prepare(
    'INSERT INTO audit_log (at, action, entity_type, entity_id, summary, details) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(nowStamp(), action, entityType, entityId, summary, JSON.stringify(details ?? {}))
}

interface AuditRow {
  id: number
  at: string
  action: string
  entity_type: string
  entity_id: number | null
  summary: string
  details: string
}

export function listAudit(db: DB, limit = 30): AuditEntry[] {
  const rows = db
    .prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(500, limit))) as AuditRow[]
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    summary: r.summary,
    details: r.details
  }))
}
