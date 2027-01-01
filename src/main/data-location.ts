import Database from 'better-sqlite3'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { dirname, join, resolve, win32 } from 'path'

/**
 * Where the ledger lives.
 *
 * Default layout (per-OS app-data folder, unchanged from earlier versions):
 *   <userData>/data/cabledger.db
 *   <userData>/backups/
 *   <userData>/pdfs/
 *
 * Custom / portable folder (one folder you can carry on a pen drive or share between computers):
 *   <folder>/cabledger.db
 *   <folder>/backups/
 *   <folder>/pdfs/
 *
 * The database is a plain SQLite file, so the same folder works unchanged on Windows, macOS and Linux.
 */

export type DataMode = 'default' | 'custom' | 'portable'

export interface DataPaths {
  dataDir: string
  dbPath: string
  backupsDir: string
  pdfDir: string
  mode: DataMode
}

export interface LocationConfig {
  dataDir?: string
}

export type ResolvedDataLocation =
  | { status: 'ok'; paths: DataPaths }
  | { status: 'missing'; missing: string }

export const PORTABLE_FOLDER_NAME = 'CabLedger-data'
export const LEDGER_FILE_NAME = 'cabledger.db'
const REQUIRED_TABLES = ['clients', 'bills', 'trips', 'settings', 'payments']

export function locationConfigPath(userData: string): string {
  return join(userData, 'location.json')
}

export function readLocationConfig(userData: string): LocationConfig {
  try {
    const raw = JSON.parse(readFileSync(locationConfigPath(userData), 'utf8')) as unknown
    if (raw && typeof raw === 'object' && typeof (raw as LocationConfig).dataDir === 'string') {
      const dir = (raw as LocationConfig).dataDir!.trim()
      if (dir) return { dataDir: dir }
    }
  } catch {
    // no config yet, or unreadable — fall back to defaults
  }
  return {}
}

/** Pass null to clear the saved choice and go back to the default folder. */
export function writeLocationConfig(userData: string, dataDir: string | null): void {
  const file = locationConfigPath(userData)
  if (!dataDir) {
    if (existsSync(file)) rmSync(file, { force: true })
    return
  }
  mkdirSync(userData, { recursive: true })
  writeFileSync(file, JSON.stringify({ dataDir: resolve(dataDir) }, null, 2), 'utf8')
}

export function defaultPaths(userData: string): DataPaths {
  const dataDir = join(userData, 'data')
  return {
    dataDir,
    dbPath: join(dataDir, LEDGER_FILE_NAME),
    backupsDir: join(userData, 'backups'),
    pdfDir: join(userData, 'pdfs'),
    mode: 'default'
  }
}

export function folderPaths(folder: string, mode: 'custom' | 'portable'): DataPaths {
  const dir = resolve(folder)
  return {
    dataDir: dir,
    dbPath: join(dir, LEDGER_FILE_NAME),
    backupsDir: join(dir, 'backups'),
    pdfDir: join(dir, 'pdfs'),
    mode
  }
}

/**
 * Decide which folder to use, in priority order:
 *  1. CABLEDGER_USER_DATA (test / developer override) → default layout inside that folder, never redirected.
 *  2. CABLEDGER_DATA_DIR environment variable → that folder, used directly.
 *  3. The folder chosen in Settings → Backup & data (saved in <userData>/location.json).
 *  4. A folder named CabLedger-data next to the app (portable mode; packaged apps only).
 *  5. The normal per-OS data folder.
 */
export function resolveDataLocation(opts: {
  userData: string
  envDataDir?: string | null
  envOverride?: boolean
  portableRoot?: string | null
}): ResolvedDataLocation {
  if (opts.envOverride) return { status: 'ok', paths: defaultPaths(opts.userData) }

  const envDir = opts.envDataDir?.trim()
  if (envDir) return { status: 'ok', paths: folderPaths(envDir, 'custom') }

  const chosen = readLocationConfig(opts.userData).dataDir
  if (chosen) {
    if (existsSync(chosen)) return { status: 'ok', paths: folderPaths(chosen, 'custom') }
    return { status: 'missing', missing: chosen }
  }

  if (opts.portableRoot) {
    const portable = join(opts.portableRoot, PORTABLE_FOLDER_NAME)
    if (existsSync(portable)) return { status: 'ok', paths: folderPaths(portable, 'portable') }
  }

  return { status: 'ok', paths: defaultPaths(opts.userData) }
}

/** Where a packaged app's portable folder would sit. Null in development or if it can't be worked out. */
export function findPortableRoot(opts: {
  packaged: boolean
  execPath: string
  appImage?: string | null
  platform?: NodeJS.Platform
}): string | null {
  if (!opts.packaged) return null
  try {
    const platform = opts.platform ?? process.platform
    if (platform === 'win32') return win32.dirname(opts.execPath)
    if (platform === 'darwin') return resolve(dirname(opts.execPath), '../../..')
    if (opts.appImage) return dirname(opts.appImage)
    return dirname(opts.execPath)
  } catch {
    return null
  }
}

/** Returns null when the file is a healthy CabLedger database, otherwise a human-readable reason. */
export function validateLedgerFile(file: string): string | null {
  try {
    if (!existsSync(file)) return 'No CabLedger database was found in that folder.'
    const probe = new Database(file, { readonly: true, fileMustExist: true })
    try {
      const integrity = probe.pragma('integrity_check', { simple: true })
      const tables = (probe.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
        (t) => t.name
      )
      if (integrity !== 'ok') return 'That database failed the integrity check.'
      if (!REQUIRED_TABLES.every((t) => tables.includes(t))) return 'That file is not a CabLedger ledger.'
    } finally {
      probe.close()
    }
    return null
  } catch {
    return 'That file could not be read as a CabLedger database.'
  }
}

export interface LedgerCounts {
  clients: number
  bills: number
  payments: number
  trips: number
  expenses: number
}

export interface FolderInspect {
  folder: string
  hasDatabase: boolean
  valid: boolean
  error: string | null
  counts: LedgerCounts | null
}

/** Looks inside a candidate folder and reports whether it already holds a usable ledger. */
export function inspectDataFolder(folder: string): FolderInspect {
  const dir = resolve(folder)
  const file = join(dir, LEDGER_FILE_NAME)
  if (!existsSync(file)) {
    return { folder: dir, hasDatabase: false, valid: false, error: null, counts: null }
  }
  const error = validateLedgerFile(file)
  if (error) return { folder: dir, hasDatabase: true, valid: false, error, counts: null }
  let counts: LedgerCounts | null = null
  try {
    const probe = new Database(file, { readonly: true, fileMustExist: true })
    try {
      const count = (table: string): number => {
        try {
          const row = probe.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }
          return row.n
        } catch {
          return 0
        }
      }
      counts = {
        clients: count('clients'),
        bills: count('bills'),
        payments: count('payments'),
        trips: count('trips'),
        expenses: count('expenses')
      }
    } finally {
      probe.close()
    }
  } catch {
    return { folder: dir, hasDatabase: true, valid: false, error: 'That file could not be read as a CabLedger database.', counts: null }
  }
  return { folder: dir, hasDatabase: true, valid: true, error: null, counts }
}

export function ensureDataDirs(paths: DataPaths): void {
  for (const dir of [paths.dataDir, paths.backupsDir, paths.pdfDir]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }
}
