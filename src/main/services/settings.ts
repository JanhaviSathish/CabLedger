import { APP_VERSION, DEFAULT_SETTINGS } from '@shared/defaults'
import { financialYear, nowStamp, todayISO } from '@shared/date'
import { clampLayout, createDefaultTemplate, TEMPLATE_VERSION, upgradeTemplate } from '@shared/template'
import type {
  AppSettings,
  BillSequence,
  BootstrapData,
  PrinterProfile,
  PrinterProfileInput,
  TemplateField,
  TemplateLayout
} from '@shared/types'
import type { DB } from '../db'
import { logAudit } from './audit'

function mergeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  return {
    business: { ...DEFAULT_SETTINGS.business, ...(raw?.business ?? {}) },
    cgstRateBps: raw?.cgstRateBps ?? DEFAULT_SETTINGS.cgstRateBps,
    sgstRateBps: raw?.sgstRateBps ?? DEFAULT_SETTINGS.sgstRateBps,
    defaultCreditDays: raw?.defaultCreditDays ?? DEFAULT_SETTINGS.defaultCreditDays,
    autoBackup: raw?.autoBackup ?? DEFAULT_SETTINGS.autoBackup
  }
}

export function getSettings(db: DB): AppSettings {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'app'").get() as { value: string } | undefined
  if (!row) return mergeSettings(null)
  try {
    return mergeSettings(JSON.parse(row.value) as Partial<AppSettings>)
  } catch {
    return mergeSettings(null)
  }
}

export function saveSettings(db: DB, input: AppSettings): AppSettings {
  const current = getSettings(db)
  const merged = mergeSettings({ ...current, ...input, business: { ...current.business, ...input.business } })
  const b = merged.business
  if (!b.name.trim()) throw new Error('Business name is required')
  if (!Number.isInteger(merged.cgstRateBps) || merged.cgstRateBps < 0 || merged.cgstRateBps > 5000) {
    throw new Error('CGST rate must be between 0 and 50%')
  }
  if (!Number.isInteger(merged.sgstRateBps) || merged.sgstRateBps < 0 || merged.sgstRateBps > 5000) {
    throw new Error('SGST rate must be between 0 and 50%')
  }
  if (!Number.isInteger(merged.defaultCreditDays) || merged.defaultCreditDays < 0 || merged.defaultCreditDays > 365) {
    throw new Error('Credit days must be between 0 and 365')
  }
  if (b.gstin && !/^[0-9A-Z]{15}$/i.test(b.gstin.trim())) {
    throw new Error('GSTIN should be 15 characters (letters and digits)')
  }
  if (b.logoDataUrl && b.logoDataUrl.length > 4_000_000) throw new Error('Logo image is too large (max ~3 MB)')
  // Trim text fields but keep line breaks in addresses intact.
  const textKeys: (keyof AppSettings['business'])[] = [
    'name', 'tagline', 'addressLine1', 'addressLine2', 'phone', 'email', 'pan', 'gstin', 'state', 'stateCode',
    'bankName', 'bankBranch', 'accountNo', 'ifsc', 'accountType', 'propLabel'
  ]
  for (const key of textKeys) {
    const v = merged.business[key]
    if (typeof v === 'string') (merged.business as unknown as Record<string, unknown>)[key] = v.trim()
  }
  db.prepare("INSERT INTO settings (key, value) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    JSON.stringify(merged)
  )
  logAudit(db, 'settings.updated', 'settings', null, 'Business & tax settings updated')
  return merged
}

export function getTemplate(db: DB): TemplateLayout {
  const row = db.prepare('SELECT id, layout_json FROM print_templates WHERE is_default = 1 ORDER BY id LIMIT 1').get() as
    | { id: number; layout_json: string }
    | undefined
  if (!row) {
    const fallback = createDefaultTemplate()
    seedTemplateIfMissing(db, fallback)
    return fallback
  }
  let parsed: TemplateLayout
  try {
    parsed = JSON.parse(row.layout_json) as TemplateLayout
  } catch {
    return createDefaultTemplate()
  }
  const upgraded = upgradeTemplate(parsed)
  const layout = normalizeTemplate(upgraded)
  // An untouched template from an older version is replaced by the measured layout and saved,
  // so the upgrade happens once and is visible in the audit trail.
  if (upgraded !== parsed) {
    db.prepare('UPDATE print_templates SET layout_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(layout), nowStamp(), row.id)
    logAudit(
      db,
      'template.upgraded',
      'template',
      row.id,
      `Bill print template brought up to version ${TEMPLATE_VERSION}`
    )
  }
  return layout
}

function seedTemplateIfMissing(db: DB, layout: TemplateLayout): void {
  const now = nowStamp()
  db.prepare(
    'INSERT INTO print_templates (name, is_default, layout_json, created_at, updated_at) VALUES (?, 1, ?, ?, ?)'
  ).run('Vidya Cabs bill book (192 × 256 mm)', JSON.stringify(layout), now, now)
}

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** Validate and sanitise a template coming from the editor. */
export function normalizeTemplate(input: TemplateLayout): TemplateLayout {
  const defaults = createDefaultTemplate()
  if (!input || typeof input !== 'object') return defaults
  const base = clampLayout({
    ...defaults,
    ...input,
    replica: { ...defaults.replica, ...(input.replica ?? {}) },
    rows: { ...defaults.rows, ...(input.rows ?? {}) },
    table: { ...defaults.table, ...(input.table ?? {}) }
  })
  const rawFields = Array.isArray(input.fields) ? input.fields : defaults.fields
  const byId = new Map(rawFields.map((f) => [f.id, f]))
  const fields: TemplateField[] = defaults.fields.map((def) => {
    const f = byId.get(def.id)
    if (!f) return def
    return {
      ...def,
      xMm: Math.round(num(f.xMm, def.xMm) * 100) / 100,
      yMm: Math.round(num(f.yMm, def.yMm) * 100) / 100,
      widthMm: Math.max(1, Math.round(num(f.widthMm, def.widthMm) * 100) / 100),
      fontSizePt: Math.max(5, Math.min(36, num(f.fontSizePt, def.fontSizePt))),
      align: f.align === 'left' || f.align === 'right' || f.align === 'center' ? f.align : def.align,
      bold: Boolean(f.bold),
      printInOverlay: Boolean(f.printInOverlay),
      ruleStyle: f.ruleStyle === 'solid' || f.ruleStyle === 'double' || f.ruleStyle === 'dashed' ? f.ruleStyle : def.ruleStyle
    }
  })
  const neededCols = defaults.rows.columns
  const colsById = new Map((base.rows.columns ?? []).map((c) => [c.key, c]))
  const columns = neededCols.map((def) => {
    const c = colsById.get(def.key)
    if (!c) return def
    return {
      ...def,
      xMm: Math.round(num(c.xMm, def.xMm) * 100) / 100,
      widthMm: Math.max(1, Math.round(num(c.widthMm, def.widthMm) * 100) / 100),
      fontSizePt: Math.max(5, Math.min(36, num(c.fontSizePt, def.fontSizePt))),
      align: c.align === 'left' || c.align === 'right' || c.align === 'center' ? c.align : def.align,
      bold: Boolean(c.bold)
    }
  })
  const colWidths = Array.isArray(base.table.colWidthsMm) && base.table.colWidthsMm.length === 5
    ? base.table.colWidthsMm.map((w) => Math.max(5, num(w, 25)))
    : defaults.table.colWidthsMm
  const reference = typeof input.referenceImageDataUrl === 'string' &&
    input.referenceImageDataUrl.startsWith('data:image/') && input.referenceImageDataUrl.length < 8_000_000
    ? input.referenceImageDataUrl
    : null
  return {
    version: TEMPLATE_VERSION,
    pageWidthMm: base.pageWidthMm,
    pageHeightMm: base.pageHeightMm,
    fields,
    rows: {
      startBaselineMm: Math.round(num(base.rows.startBaselineMm, defaults.rows.startBaselineMm) * 100) / 100,
      rowHeightMm: Math.round(Math.max(2, num(base.rows.rowHeightMm, defaults.rows.rowHeightMm)) * 100) / 100,
      maxRows: Math.max(1, Math.min(60, Math.trunc(num(base.rows.maxRows, defaults.rows.maxRows)))),
      columns
    },
    table: {
      xMm: Math.round(num(base.table.xMm, defaults.table.xMm) * 100) / 100,
      yMm: Math.round(num(base.table.yMm, defaults.table.yMm) * 100) / 100,
      widthMm: Math.max(20, num(base.table.widthMm, defaults.table.widthMm)),
      heightMm: Math.max(20, num(base.table.heightMm, defaults.table.heightMm)),
      headerHeightMm: Math.max(4, Math.min(40, num(base.table.headerHeightMm, defaults.table.headerHeightMm))),
      colWidthsMm: colWidths
    },
    replica: {
      accent: /^#[0-9a-fA-F]{6}$/.test(base.replica.accent) ? base.replica.accent : defaults.replica.accent
    },
    referenceImageDataUrl: reference
  }
}

export function saveTemplate(db: DB, input: TemplateLayout): TemplateLayout {
  const layout = normalizeTemplate(input)
  const now = nowStamp()
  const existing = db.prepare('SELECT id FROM print_templates WHERE is_default = 1 ORDER BY id LIMIT 1').get() as
    | { id: number }
    | undefined
  if (existing) {
    db.prepare('UPDATE print_templates SET layout_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(layout), now, existing.id)
  } else {
    seedTemplateIfMissing(db, layout)
  }
  logAudit(db, 'template.updated', 'template', existing?.id ?? null, 'Bill print template updated')
  return layout
}

export function resetTemplate(db: DB): TemplateLayout {
  const fresh = createDefaultTemplate()
  const layout = saveTemplate(db, fresh)
  logAudit(db, 'template.reset', 'template', null, 'Bill print template reset to the Vidya Cabs bill book default')
  return layout
}

interface ProfileRow {
  id: number
  name: string
  offset_x_mm: number
  offset_y_mm: number
  scale_x_percent: number
  scale_y_percent: number
  is_default: number
  updated_at: string
}

function mapProfile(r: ProfileRow): PrinterProfile {
  return {
    id: r.id,
    name: r.name,
    offsetXMm: r.offset_x_mm,
    offsetYMm: r.offset_y_mm,
    scaleXPercent: r.scale_x_percent,
    scaleYPercent: r.scale_y_percent,
    isDefault: Boolean(r.is_default),
    updatedAt: r.updated_at
  }
}

export function getProfiles(db: DB): PrinterProfile[] {
  const rows = db.prepare('SELECT * FROM printer_profiles ORDER BY is_default DESC, name COLLATE NOCASE').all() as ProfileRow[]
  return rows.map(mapProfile)
}

export function getProfile(db: DB, id: number | null | undefined): PrinterProfile | null {
  const profiles = getProfiles(db)
  if (id) return profiles.find((p) => p.id === id) ?? profiles.find((p) => p.isDefault) ?? profiles[0] ?? null
  return profiles.find((p) => p.isDefault) ?? profiles[0] ?? null
}

export function saveProfile(db: DB, input: PrinterProfileInput): PrinterProfile {
  const name = String(input.name ?? '').trim()
  if (!name) throw new Error('Profile name is required')
  const offsetXMm = Math.max(-30, Math.min(30, num(input.offsetXMm, 0)))
  const offsetYMm = Math.max(-30, Math.min(30, num(input.offsetYMm, 0)))
  const scaleXPercent = Math.max(90, Math.min(110, num(input.scaleXPercent, 100)))
  const scaleYPercent = Math.max(90, Math.min(110, num(input.scaleYPercent, 100)))
  const now = nowStamp()
  let id = input.id
  if (id) {
    const exists = db.prepare('SELECT id FROM printer_profiles WHERE id = ?').get(id)
    if (!exists) throw new Error('Printer profile not found')
    try {
      db.prepare(
        `UPDATE printer_profiles SET name = ?, offset_x_mm = ?, offset_y_mm = ?, scale_x_percent = ?, scale_y_percent = ?, updated_at = ? WHERE id = ?`
      ).run(name, offsetXMm, offsetYMm, scaleXPercent, scaleYPercent, now, id)
    } catch (err) {
      if (String(err).includes('UNIQUE')) throw new Error('A printer profile with this name already exists')
      throw err
    }
  } else {
    try {
      const res = db
        .prepare(
          `INSERT INTO printer_profiles (name, offset_x_mm, offset_y_mm, scale_x_percent, scale_y_percent, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(name, offsetXMm, offsetYMm, scaleXPercent, scaleYPercent, now, now)
      id = Number(res.lastInsertRowid)
    } catch (err) {
      if (String(err).includes('UNIQUE')) throw new Error('A printer profile with this name already exists')
      throw err
    }
  }
  if (input.isDefault) {
    db.prepare('UPDATE printer_profiles SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END').run(id)
  }
  logAudit(db, 'printer.saved', 'printer_profile', id ?? null, `Printer profile “${name}” saved`, { name, offsetXMm, offsetYMm, scaleXPercent, scaleYPercent })
  return getProfiles(db).find((p) => p.id === id)!
}

export function setDefaultProfile(db: DB, id: number): void {
  const exists = db.prepare('SELECT id FROM printer_profiles WHERE id = ?').get(id)
  if (!exists) throw new Error('Printer profile not found')
  db.prepare('UPDATE printer_profiles SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END').run(id)
}

export function deleteProfile(db: DB, id: number): void {
  const profile = db.prepare('SELECT * FROM printer_profiles WHERE id = ?').get(id) as ProfileRow | undefined
  if (!profile) throw new Error('Printer profile not found')
  const count = (db.prepare('SELECT COUNT(*) AS c FROM printer_profiles').get() as { c: number }).c
  if (count <= 1) throw new Error('At least one printer profile must remain')
  db.prepare('DELETE FROM printer_profiles WHERE id = ?').run(id)
  if (profile.is_default) {
    const next = db.prepare('SELECT id FROM printer_profiles ORDER BY id LIMIT 1').get() as { id: number }
    db.prepare('UPDATE printer_profiles SET is_default = 1 WHERE id = ?').run(next.id)
  }
  logAudit(db, 'printer.deleted', 'printer_profile', id, `Printer profile “${profile.name}” removed`)
}

export function ensureBillSequence(db: DB, fy: string): number {
  db.prepare('INSERT OR IGNORE INTO bill_sequences (fy, next_seq) VALUES (?, 1)').run(fy)
  return (db.prepare('SELECT next_seq FROM bill_sequences WHERE fy = ?').get(fy) as { next_seq: number }).next_seq
}

export function ensureReceiptSequence(db: DB, fy: string): number {
  db.prepare('INSERT OR IGNORE INTO receipt_sequences (fy, next_seq) VALUES (?, 1)').run(fy)
  return (db.prepare('SELECT next_seq FROM receipt_sequences WHERE fy = ?').get(fy) as { next_seq: number }).next_seq
}

export function getBillSequences(db: DB): BillSequence[] {
  const rows = db.prepare('SELECT fy, next_seq FROM bill_sequences ORDER BY fy DESC').all() as { fy: string; next_seq: number }[]
  return rows.map((r) => ({ fy: r.fy, nextSeq: r.next_seq, lastSeq: r.next_seq - 1 }))
}

export function setBillSequence(db: DB, fy: string, nextSeq: number): BillSequence[] {
  if (!/^\d{4}-\d{4}$/.test(fy) || Number(fy.slice(5)) !== Number(fy.slice(0, 4)) + 1) {
    throw new Error('Financial year must look like 2026-2027')
  }
  if (!Number.isInteger(nextSeq) || nextSeq < 1 || nextSeq > 99999) throw new Error('Next bill number must be between 1 and 99999')
  const highestUsed = (db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM bills WHERE fy = ?').get(fy) as { m: number }).m
  if (nextSeq <= highestUsed) {
    throw new Error(
      `Numbers are never reused. Bill ${String(highestUsed).padStart(4, '0')}/${fy} has already been issued, so the next number for ${fy} must be at least ${String(highestUsed + 1).padStart(4, '0')}.`
    )
  }
  db.prepare(
    `INSERT INTO bill_sequences (fy, next_seq) VALUES (?, ?) ON CONFLICT(fy) DO UPDATE SET next_seq = excluded.next_seq`
  ).run(fy, nextSeq)
  logAudit(db, 'bill_sequence.updated', 'bill_sequence', null, `Next bill number for ${fy} set to ${String(nextSeq).padStart(4, '0')}`)
  return getBillSequences(db)
}

export function getCurrentSequence(db: DB): BillSequence {
  const fy = financialYear(todayISO())
  const nextSeq = ensureBillSequence(db, fy)
  return { fy, nextSeq, lastSeq: nextSeq - 1 }
}

export function getBootstrap(db: DB, dataPath: string): BootstrapData {
  const today = todayISO()
  const currentFy = financialYear(today)
  const nextSeq = ensureBillSequence(db, currentFy)
  return {
    settings: getSettings(db),
    template: getTemplate(db),
    profiles: getProfiles(db),
    cabTypes: listCabTypes(db),
    tripTypes: listTripTypes(db),
    currentFy,
    currentSequence: { fy: currentFy, nextSeq, lastSeq: nextSeq - 1 },
    today,
    dataPath,
    version: APP_VERSION
  }
}

// --- Cab types and trip types -------------------------------------------------

interface CabRow {
  id: number
  name: string
  notes: string
  active: number
  sort_order: number
  created_at: string
}

export function listCabTypes(db: DB, includeInactive = true): BootstrapData['cabTypes'] {
  const rows = db
    .prepare(`SELECT * FROM cab_types ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort_order, name COLLATE NOCASE`)
    .all() as CabRow[]
  return rows.map((r) => ({ id: r.id, name: r.name, notes: r.notes, active: Boolean(r.active), sortOrder: r.sort_order, createdAt: r.created_at }))
}

export function saveCabType(db: DB, input: { id?: number; name: string; notes?: string; active?: boolean }): BootstrapData['cabTypes'] {
  const name = String(input.name ?? '').trim()
  if (!name) throw new Error('Cab type name is required')
  try {
    if (input.id) {
      db.prepare('UPDATE cab_types SET name = ?, notes = ?, active = ? WHERE id = ?').run(
        name, (input.notes ?? '').trim(), input.active === false ? 0 : 1, input.id
      )
    } else {
      const max = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM cab_types').get() as { m: number }).m
      db.prepare('INSERT INTO cab_types (name, notes, active, sort_order, created_at) VALUES (?, ?, 1, ?, ?)').run(
        name, (input.notes ?? '').trim(), max + 1, nowStamp()
      )
    }
  } catch (err) {
    if (String(err).includes('UNIQUE')) throw new Error(`A cab type named “${name}” already exists`)
    throw err
  }
  return listCabTypes(db)
}

interface TripTypeRow {
  id: number
  name: string
  active: number
  sort_order: number
}

export function listTripTypes(db: DB, includeInactive = true): BootstrapData['tripTypes'] {
  const rows = db
    .prepare(`SELECT * FROM trip_types ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort_order, name COLLATE NOCASE`)
    .all() as TripTypeRow[]
  return rows.map((r) => ({ id: r.id, name: r.name, active: Boolean(r.active), sortOrder: r.sort_order }))
}

export function saveTripType(db: DB, input: { id?: number; name: string; active?: boolean }): BootstrapData['tripTypes'] {
  const name = String(input.name ?? '').trim()
  if (!name) throw new Error('Trip type name is required')
  try {
    if (input.id) {
      db.prepare('UPDATE trip_types SET name = ?, active = ? WHERE id = ?').run(name, input.active === false ? 0 : 1, input.id)
    } else {
      const max = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM trip_types').get() as { m: number }).m
      db.prepare('INSERT INTO trip_types (name, active, sort_order) VALUES (?, 1, ?)').run(name, max + 1)
    }
  } catch (err) {
    if (String(err).includes('UNIQUE')) throw new Error(`A trip type named “${name}” already exists`)
    throw err
  }
  return listTripTypes(db)
}
