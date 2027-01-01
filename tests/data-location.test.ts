import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  defaultPaths,
  ensureDataDirs,
  findPortableRoot,
  folderPaths,
  inspectDataFolder,
  PORTABLE_FOLDER_NAME,
  readLocationConfig,
  resolveDataLocation,
  validateLedgerFile,
  writeLocationConfig
} from '../src/main/data-location'
import { openDatabase, type DB } from '../src/main/db'
import { listClients, saveClient } from '../src/main/services/clients'

const temps: string[] = []
const dbs: DB[] = []

function tempDir(prefix = 'cabledger-loc-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (dbs.length) {
    try {
      dbs.pop()!.close()
    } catch {
      /* already closed */
    }
  }
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true })
})

function seedLedger(file: string): DB {
  const db = openDatabase(file)
  dbs.push(db)
  saveClient(db, {
    name: 'Portable Client',
    contactPerson: 'Owner',
    salutation: 'Mr.',
    phone: '',
    email: '',
    addressLine1: '1 Road',
    addressLine2: '',
    city: 'Chennai',
    state: 'Tamil Nadu',
    stateCode: '33',
    pincode: '600001',
    gstin: '',
    openingBalancePaise: 0,
    creditDays: 0,
    notes: ''
  })
  return db
}

describe('records folder resolution', () => {
  it('uses the normal per-OS layout by default', () => {
    const userData = tempDir()
    const res = resolveDataLocation({ userData })
    expect(res).toEqual({ status: 'ok', paths: defaultPaths(userData) })
    if (res.status === 'ok') {
      expect(res.paths.mode).toBe('default')
      expect(res.paths.dbPath).toBe(join(userData, 'data', 'cabledger.db'))
      expect(res.paths.backupsDir).toBe(join(userData, 'backups'))
    }
  })

  it('honours a chosen folder saved in location.json and reports it when the folder is missing', () => {
    const userData = tempDir()
    const shared = join(tempDir(), PORTABLE_FOLDER_NAME)
    mkdirSync(shared, { recursive: true })
    writeLocationConfig(userData, shared)
    expect(readLocationConfig(userData)).toEqual({ dataDir: shared })

    const res = resolveDataLocation({ userData })
    expect(res.status).toBe('ok')
    if (res.status === 'ok') {
      expect(res.paths.mode).toBe('custom')
      expect(res.paths.dataDir).toBe(shared)
      expect(res.paths.dbPath).toBe(join(shared, 'cabledger.db'))
      expect(res.paths.backupsDir).toBe(join(shared, 'backups'))
      expect(res.paths.pdfDir).toBe(join(shared, 'pdfs'))
    }

    // e.g. the pen drive has been unplugged
    rmSync(shared, { recursive: true, force: true })
    const missing = resolveDataLocation({ userData })
    expect(missing).toEqual({ status: 'missing', missing: shared })

    // plugging it back in (folder exists again) restores access
    mkdirSync(shared, { recursive: true })
    const back = resolveDataLocation({ userData })
    expect(back.status).toBe('ok')
    if (back.status === 'ok') expect(back.paths.dataDir).toBe(shared)
  })

  it('clears the saved choice when writing null', () => {
    const userData = tempDir()
    const shared = tempDir()
    writeLocationConfig(userData, shared)
    writeLocationConfig(userData, null)
    expect(readLocationConfig(userData)).toEqual({})
    const res = resolveDataLocation({ userData })
    expect(res.status === 'ok' && res.paths.mode).toBe('default')
  })

  it('lets the test override win and honours CABLEDGER_DATA_DIR', () => {
    const userData = tempDir()
    const chosen = tempDir()
    const envDir = tempDir()
    writeLocationConfig(userData, chosen)

    const override = resolveDataLocation({ userData, envOverride: true, envDataDir: envDir })
    expect(override.status === 'ok' && override.paths.mode).toBe('default')

    const fromEnv = resolveDataLocation({ userData, envDataDir: envDir })
    expect(fromEnv.status).toBe('ok')
    if (fromEnv.status === 'ok') {
      expect(fromEnv.paths.mode).toBe('custom')
      expect(fromEnv.paths.dataDir).toBe(envDir)
    }
  })

  it('uses a CabLedger-data folder next to the app unless a folder was explicitly chosen', () => {
    const userData = tempDir()
    const portableRoot = tempDir()
    const portable = join(portableRoot, PORTABLE_FOLDER_NAME)
    mkdirSync(portable)

    const auto = resolveDataLocation({ userData, portableRoot })
    expect(auto.status).toBe('ok')
    if (auto.status === 'ok') {
      expect(auto.paths.mode).toBe('portable')
      expect(auto.paths.dataDir).toBe(portable)
    }

    const chosen = tempDir()
    writeLocationConfig(userData, chosen)
    const chosenWins = resolveDataLocation({ userData, portableRoot })
    expect(chosenWins.status === 'ok' && chosenWins.paths.mode).toBe('custom')
    expect(chosenWins.status === 'ok' && chosenWins.paths.dataDir).toBe(chosen)
  })
})

describe('portable folder location', () => {
  it('finds the folder beside an installed or portable app', () => {
    expect(findPortableRoot({ packaged: false, execPath: '/tmp/electron' })).toBeNull()
    expect(
      findPortableRoot({ packaged: true, execPath: 'C:\\Users\\me\\CabLedger\\CabLedger.exe', platform: 'win32' })
    ).toBe('C:\\Users\\me\\CabLedger')
    expect(
      findPortableRoot({
        packaged: true,
        execPath: '/home/me/Apps/CabLedger-1.0.0.AppImage',
        appImage: '/home/me/Apps/CabLedger-1.0.0.AppImage',
        platform: 'linux'
      })
    ).toBe('/home/me/Apps')
    expect(
      findPortableRoot({
        packaged: true,
        execPath: '/Applications/CabLedger.app/Contents/MacOS/CabLedger',
        platform: 'darwin'
      })
    ).toBe('/Applications')
  })

  it('creates the folder and its backups/pdfs subfolders', () => {
    const folder = join(tempDir(), 'CabLedger-data')
    const paths = folderPaths(folder, 'portable')
    ensureDataDirs(paths)
    const inspect = inspectDataFolder(folder)
    expect(inspect.hasDatabase).toBe(false)
    expect(inspect.valid).toBe(false)
  })
})

describe('ledger validation and moving records between computers', () => {
  it('rejects missing and non-CabLedger files', () => {
    const folder = tempDir()
    expect(validateLedgerFile(join(folder, 'cabledger.db'))).toMatch(/No CabLedger database/i)
    writeFileSync(join(folder, 'cabledger.db'), 'not a database')
    expect(validateLedgerFile(join(folder, 'cabledger.db'))).not.toBeNull()
    const inspect = inspectDataFolder(folder)
    expect(inspect.hasDatabase).toBe(true)
    expect(inspect.valid).toBe(false)
    expect(inspect.error).not.toBeNull()
    expect(inspect.counts).toBeNull()
  })

  it('copies a ledger snapshot to a shared folder and reopens it from a fresh machine config', async () => {
    // Machine A: normal per-OS folder with one client.
    const machineA = tempDir()
    const pathsA = defaultPaths(machineA)
    ensureDataDirs(pathsA)
    const dbA = seedLedger(pathsA.dbPath)
    expect(listClients(dbA, true)).toHaveLength(1)

    // Copy the current records into a shared folder (what "Copy my records here" does).
    const shared = join(tempDir(), PORTABLE_FOLDER_NAME)
    mkdirSync(shared, { recursive: true })
    await dbA.backup(join(shared, 'cabledger.db'))
    dbA.close()
    dbs.length = 0

    // Machine B: brand-new app-data folder that has never seen this ledger.
    const machineB = tempDir()
    const before = resolveDataLocation({ userData: machineB })
    expect(before.status === 'ok' && before.paths.mode).toBe('default')

    const inspected = inspectDataFolder(shared)
    expect(inspected.hasDatabase).toBe(true)
    expect(inspected.valid).toBe(true)
    expect(inspected.counts).toMatchObject({ clients: 1, bills: 0, payments: 0, trips: 0, expenses: 0 })

    // Point Machine B at the shared folder.
    writeLocationConfig(machineB, shared)
    const after = resolveDataLocation({ userData: machineB })
    expect(after.status).toBe('ok')
    if (after.status !== 'ok') return
    expect(after.paths.mode).toBe('custom')
    expect(after.paths.dbPath).toBe(join(shared, 'cabledger.db'))

    const dbB = openDatabase(after.paths.dbPath)
    dbs.push(dbB)
    const clients = listClients(dbB, true)
    expect(clients.map((c) => c.name)).toEqual(['Portable Client'])
  })

  it('auto-picks records when the app is run portably beside a CabLedger-data folder', () => {
    const portableRoot = tempDir()
    const portableDir = join(portableRoot, PORTABLE_FOLDER_NAME)
    mkdirSync(join(portableDir, 'data'), { recursive: true })
    seedLedger(join(portableDir, 'cabledger.db'))

    const machineB = tempDir()
    const res = resolveDataLocation({ userData: machineB, portableRoot })
    expect(res.status).toBe('ok')
    if (res.status !== 'ok') return
    expect(res.paths.mode).toBe('portable')
    expect(inspectDataFolder(res.paths.dataDir).counts?.clients).toBe(1)
  })
})
