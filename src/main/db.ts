import Database from 'better-sqlite3'
import { DEFAULT_CAB_TYPES, DEFAULT_SETTINGS, DEFAULT_STARTING_BILL_NUMBER, DEFAULT_TRIP_TYPES } from '@shared/defaults'
import { financialYear, nowStamp, todayISO } from '@shared/date'
import { createDefaultTemplate } from '@shared/template'

export type DB = Database.Database

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact_person TEXT NOT NULL DEFAULT '',
  salutation TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address_line1 TEXT NOT NULL DEFAULT '',
  address_line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  state_code TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  credit_days INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cab_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trip_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cab_type_id INTEGER NOT NULL REFERENCES cab_types(id) ON DELETE CASCADE,
  trip_type_id INTEGER NOT NULL REFERENCES trip_types(id) ON DELETE CASCADE,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  basis TEXT NOT NULL CHECK (basis IN ('fixed','package','per_km','per_hour')),
  base_fare_paise INTEGER NOT NULL DEFAULT 0,
  included_km_x100 INTEGER NOT NULL DEFAULT 0,
  included_minutes INTEGER NOT NULL DEFAULT 0,
  extra_km_rate_paise INTEGER NOT NULL DEFAULT 0,
  extra_hour_rate_paise INTEGER NOT NULL DEFAULT 0,
  per_km_rate_paise INTEGER NOT NULL DEFAULT 0,
  min_km_per_day_x100 INTEGER NOT NULL DEFAULT 0,
  per_hour_rate_paise INTEGER NOT NULL DEFAULT 0,
  min_minutes INTEGER NOT NULL DEFAULT 0,
  driver_bata_paise INTEGER NOT NULL DEFAULT 0,
  night_charge_paise INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS rates_standard_unique
  ON rates(cab_type_id, trip_type_id) WHERE client_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rates_client_unique
  ON rates(cab_type_id, trip_type_id, client_id) WHERE client_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_no TEXT NOT NULL UNIQUE,
  bill_date TEXT NOT NULL,
  fy TEXT NOT NULL,
  seq INTEGER NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','cancelled')),
  subtotal_paise INTEGER NOT NULL,
  cgst_rate_bps INTEGER NOT NULL,
  sgst_rate_bps INTEGER NOT NULL,
  cgst_paise INTEGER NOT NULL,
  sgst_paise INTEGER NOT NULL,
  gross_paise INTEGER NOT NULL,
  round_off_paise INTEGER NOT NULL,
  net_total_paise INTEGER NOT NULL,
  amount_words TEXT NOT NULL,
  due_date TEXT NOT NULL,
  client_lines_json TEXT NOT NULL,
  client_snapshot_json TEXT NOT NULL,
  business_snapshot_json TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  print_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  cancelled_at TEXT,
  cancel_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS bills_client_idx ON bills(client_id);
CREATE INDEX IF NOT EXISTS bills_date_idx ON bills(bill_date);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  trip_date TEXT NOT NULL,
  car_no TEXT NOT NULL,
  order_form_no TEXT NOT NULL,
  cab_type_id INTEGER NOT NULL REFERENCES cab_types(id),
  trip_type_id INTEGER NOT NULL REFERENCES trip_types(id),
  rate_id INTEGER,
  rate_source TEXT NOT NULL DEFAULT 'none',
  days INTEGER NOT NULL DEFAULT 1,
  actual_km_x100 INTEGER NOT NULL DEFAULT 0,
  actual_minutes INTEGER NOT NULL DEFAULT 0,
  extras_json TEXT NOT NULL DEFAULT '[]',
  rate_snapshot_json TEXT,
  breakdown_json TEXT NOT NULL,
  computed_fare_paise INTEGER NOT NULL DEFAULT 0,
  override_fare_paise INTEGER,
  override_reason TEXT NOT NULL DEFAULT '',
  fare_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  bill_id INTEGER REFERENCES bills(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS trips_client_idx ON trips(client_id);
CREATE INDEX IF NOT EXISTS trips_bill_idx ON trips(bill_id);
CREATE INDEX IF NOT EXISTS trips_date_idx ON trips(trip_date);

CREATE TABLE IF NOT EXISTS bill_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
  line_no INTEGER NOT NULL,
  trip_date TEXT NOT NULL,
  car_no TEXT NOT NULL,
  order_form_no TEXT NOT NULL,
  particulars TEXT NOT NULL DEFAULT '',
  base_amount_paise INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS bill_items_bill_idx ON bill_items(bill_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method TEXT NOT NULL DEFAULT 'cash',
  reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','void')),
  void_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  voided_at TEXT
);
CREATE INDEX IF NOT EXISTS payments_client_idx ON payments(client_id);
CREATE INDEX IF NOT EXISTS payments_date_idx ON payments(payment_date);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  bill_id INTEGER NOT NULL REFERENCES bills(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_allocations_payment_idx ON payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS payment_allocations_bill_idx ON payment_allocations(bill_id);

CREATE TABLE IF NOT EXISTS bill_sequences (
  fy TEXT PRIMARY KEY,
  next_seq INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS receipt_sequences (
  fy TEXT PRIMARY KEY,
  next_seq INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  summary TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS print_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  layout_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS printer_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  offset_x_mm REAL NOT NULL DEFAULT 0,
  offset_y_mm REAL NOT NULL DEFAULT 0,
  scale_x_percent REAL NOT NULL DEFAULT 100,
  scale_y_percent REAL NOT NULL DEFAULT 100,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`

export interface OpenDatabaseOptions {
  seed?: boolean
}

export function openDatabase(filename: string, options: OpenDatabaseOptions = {}): DB {
  const db = new Database(filename)
  if (filename !== ':memory:') {
    db.pragma('journal_mode = WAL')
  }
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  migrate(db, options.seed !== false)
  return db
}

export function migrate(db: DB, seed: boolean): void {
  const version = db.pragma('user_version', { simple: true }) as number
  if (version < 1) {
    db.exec(SCHEMA_V1)
    db.pragma('user_version = 1')
    if (seed) seedDatabase(db)
  }
}

export function seedDatabase(db: DB): void {
  const now = nowStamp()
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
  insertSetting.run('app', JSON.stringify(DEFAULT_SETTINGS))

  const cabCount = (db.prepare('SELECT COUNT(*) AS c FROM cab_types').get() as { c: number }).c
  if (cabCount === 0) {
    const ins = db.prepare('INSERT INTO cab_types (name, notes, active, sort_order, created_at) VALUES (?, ?, 1, ?, ?)')
    DEFAULT_CAB_TYPES.forEach((name, i) => ins.run(name, '', i, now))
  }
  const tripCount = (db.prepare('SELECT COUNT(*) AS c FROM trip_types').get() as { c: number }).c
  if (tripCount === 0) {
    const ins = db.prepare('INSERT INTO trip_types (name, active, sort_order) VALUES (?, 1, ?)')
    DEFAULT_TRIP_TYPES.forEach((name, i) => ins.run(name, i))
  }

  const templateCount = (db.prepare('SELECT COUNT(*) AS c FROM print_templates').get() as { c: number }).c
  if (templateCount === 0) {
    db.prepare(
      'INSERT INTO print_templates (name, is_default, layout_json, created_at, updated_at) VALUES (?, 1, ?, ?, ?)'
    ).run('Vidya Cabs bill book (192 × 256 mm)', JSON.stringify(createDefaultTemplate()), now, now)
  }
  const profileCount = (db.prepare('SELECT COUNT(*) AS c FROM printer_profiles').get() as { c: number }).c
  if (profileCount === 0) {
    db.prepare(
      `INSERT INTO printer_profiles (name, offset_x_mm, offset_y_mm, scale_x_percent, scale_y_percent, is_default, created_at, updated_at)
       VALUES (?, 0, 0, 100, 100, 1, ?, ?)`
    ).run('Default printer', now, now)
  }

  const currentFy = financialYear(todayISO())
  const initialFy = '2026-2027'
  const seq = db.prepare('INSERT OR IGNORE INTO bill_sequences (fy, next_seq) VALUES (?, ?)')
  seq.run(currentFy, DEFAULT_STARTING_BILL_NUMBER)
  if (currentFy !== initialFy) seq.run(initialFy, DEFAULT_STARTING_BILL_NUMBER)
  db.prepare('INSERT OR IGNORE INTO receipt_sequences (fy, next_seq) VALUES (?, 1)').run(currentFy)
}
