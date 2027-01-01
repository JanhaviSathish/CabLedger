import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'fs'
import { join, resolve } from 'path'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { APP_VERSION } from '@shared/defaults'
import { nowStamp, todayISO } from '@shared/date'
import type {
  AppInfo,
  AppSettings,
  BackupResult,
  BillCreateInput,
  CalibrationPrintRequest,
  ClientInput,
  DataFolderApplyMode,
  DataFolderApplyResult,
  DataFolderPick,
  DataLocationInfo,
  DocumentPrintRequest,
  DriverAdvanceInput,
  DriverInput,
  ExpenseCategoryInput,
  ExpenseFilter,
  ExpenseInput,
  MarkExpensePaidInput,
  PrinterProfileInput,
  PrintRequest,
  RateInput,
  RecurringTemplateInput,
  Result,
  TemplateLayout,
  TripInput
} from '@shared/types'
import {
  ensureDataDirs,
  folderPaths,
  inspectDataFolder,
  validateLedgerFile,
  writeLocationConfig,
  type DataMode
} from './data-location'
import type { DB } from './db'
import { registerPrintHandlers } from './print'
import { logAudit } from './services/audit'
import { cancelBill, createBill, getBillDetail, listBills } from './services/bills'
import { buildClientLines, getClient, listClients, saveClient, setClientActive } from './services/clients'
import {
  applyAdvanceToExpense,
  deleteDriverAdvance,
  deleteExpense,
  deleteRecurringTemplate,
  getDueBadge,
  getExpense,
  getExpenseSummary,
  listDriverAdvances,
  listDrivers,
  listExpenseCategories,
  listExpenses,
  listRecurringTemplates,
  listVehicleNumbers,
  markExpensePaid,
  recordDriverAdvance,
  releaseAdvanceFromExpense,
  saveDriver,
  saveExpense,
  saveExpenseCategory,
  saveRecurringTemplate,
  setRecurringTemplateActive,
  skipRecurringTemplate
} from './services/expenses'
import { getIncomeSummary, getPnL } from './services/finance'
import { getPayment, getOpenBills, listPayments, recordPayment, voidPayment } from './services/payments'
import { listRates, deleteRate, saveRate } from './services/rates'
import { getDashboard, getReports, getStatement } from './services/reports'
import {
  deleteProfile,
  getBillSequences,
  getBootstrap,
  getProfile,
  getProfiles,
  getSettings,
  getTemplate,
  listCabTypes,
  listTripTypes,
  resetTemplate,
  saveCabType,
  saveProfile,
  saveSettings,
  saveTemplate,
  saveTripType,
  setBillSequence,
  setDefaultProfile
} from './services/settings'
import { deleteTrip, getTrip, listTrips, saveTrip } from './services/trips'

export interface IpcContext {
  db: DB
  dataDir: string
  dbPath: string
  backupsDir: string
  pdfDir: string
  /** Per-OS app-data folder where Electron keeps its own files and location.json lives. */
  userData: string
  dataMode: DataMode
}

function handle<T>(channel: string, fn: (...args: any[]) => T | Promise<T>): void {
  ipcMain.handle(channel, async (_event, ...args): Promise<Result<Awaited<T>>> => {
    try {
      return { ok: true, data: await fn(...args) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}

export function registerIpcHandlers(ctx: IpcContext): void {
  const { db, dataDir, dbPath, backupsDir, pdfDir, userData, dataMode } = ctx

  function restartApp(): void {
    setTimeout(() => {
      try {
        db.pragma('wal_checkpoint(TRUNCATE)')
        db.close()
      } catch (err) {
        console.error('Error closing database before restart:', err)
      }
      app.relaunch()
      app.exit(0)
    }, 700)
  }

  // --- App & dashboard ---------------------------------------------------------
  handle('app:bootstrap', () => getBootstrap(db, dataDir))
  handle('app:dashboard', () => getDashboard(db))
  handle('app:info', (): AppInfo => ({ version: APP_VERSION, dataPath: dataDir, platform: process.platform }))

  // --- Clients -----------------------------------------------------------------
  handle('clients:list', (includeInactive: boolean) => listClients(db, Boolean(includeInactive)))
  handle('clients:get', (id: number) => getClient(db, id))
  handle('clients:save', (input: ClientInput) => saveClient(db, input))
  handle('clients:setActive', (id: number, active: boolean) => setClientActive(db, id, Boolean(active)))
  handle('clients:suggestLines', (id: number) => buildClientLines(getClient(db, id)))

  // --- Rates, cab types & trip types ------------------------------------------
  handle('rates:list', (filter: { clientId?: number | null } = {}) => listRates(db, filter ?? {}))
  handle('rates:save', (input: RateInput) => saveRate(db, input))
  handle('rates:delete', (id: number) => {
    deleteRate(db, id)
    return null
  })
  handle('cabTypes:save', (input: { id?: number; name: string; notes?: string; active?: boolean }) => saveCabType(db, input))
  handle('tripTypes:save', (input: { id?: number; name: string; active?: boolean }) => saveTripType(db, input))

  // --- Trips -------------------------------------------------------------------
  handle('trips:list', (filter = {}) => listTrips(db, filter ?? {}))
  handle('trips:get', (id: number) => getTrip(db, id))
  handle('trips:save', (input: TripInput) => saveTrip(db, input))
  handle('trips:delete', (id: number) => {
    deleteTrip(db, id)
    return null
  })

  // --- Bills -------------------------------------------------------------------
  handle('bills:list', (filter = {}) => listBills(db, filter ?? {}))
  handle('bills:get', (id: number) => getBillDetail(db, id))
  handle('bills:create', (input: BillCreateInput) => createBill(db, input))
  handle('bills:cancel', (id: number, reason: string) => cancelBill(db, id, reason))

  // --- Payments & statements ---------------------------------------------------
  handle('payments:list', (filter = {}) => listPayments(db, filter ?? {}))
  handle('payments:openBills', (clientId: number) => getOpenBills(db, clientId))
  handle('payments:record', (input: Parameters<typeof recordPayment>[1]) => recordPayment(db, input))
  handle('payments:void', (id: number, reason: string) => voidPayment(db, id, reason))
  handle('payments:get', (id: number) => getPayment(db, id))
  handle('statements:get', (input: { clientId: number; from: string; to: string }) => getStatement(db, input.clientId, input.from, input.to))
  handle('reports:get', (input: { from: string; to: string }) => getReports(db, input.from, input.to))

  // --- Income, expenses & profit/loss ------------------------------------------
  handle('expenses:list', (filter: ExpenseFilter = {}) => listExpenses(db, filter ?? {}))
  handle('expenses:get', (id: number) => getExpense(db, id))
  handle('expenses:save', (input: ExpenseInput) => saveExpense(db, input))
  handle('expenses:delete', (id: number) => {
    deleteExpense(db, id)
    return null
  })
  handle('expenses:markPaid', (input: MarkExpensePaidInput) => markExpensePaid(db, input))
  handle('expenses:applyAdvance', (id: number) => applyAdvanceToExpense(db, id))
  handle('expenses:releaseAdvance', (id: number) => releaseAdvanceFromExpense(db, id))
  handle('expenses:summary', (filter: { from: string; to: string; categoryId?: number | null; carNo?: string }) => getExpenseSummary(db, filter))
  handle('expenseCategories:list', () => listExpenseCategories(db, true))
  handle('expenseCategories:save', (input: ExpenseCategoryInput) => saveExpenseCategory(db, input))
  handle('expenses:vehicles', () => listVehicleNumbers(db))
  handle('recurring:list', () => listRecurringTemplates(db))
  handle('recurring:save', (input: RecurringTemplateInput) => saveRecurringTemplate(db, input))
  handle('recurring:skip', (id: number) => skipRecurringTemplate(db, id))
  handle('recurring:setActive', (id: number, active: boolean) => setRecurringTemplateActive(db, id, Boolean(active)))
  handle('recurring:delete', (id: number) => {
    deleteRecurringTemplate(db, id)
    return null
  })
  handle('drivers:list', () => listDrivers(db))
  handle('drivers:save', (input: DriverInput) => saveDriver(db, input))
  handle('advances:list', (filter: { driverId?: number | null } = {}) => listDriverAdvances(db, filter ?? {}))
  handle('advances:record', (input: DriverAdvanceInput) => recordDriverAdvance(db, input))
  handle('advances:delete', (id: number) => {
    deleteDriverAdvance(db, id)
    return null
  })
  handle('finance:income', (input: { from: string; to: string }) => getIncomeSummary(db, input.from, input.to))
  handle('finance:pnl', (input: { from: string; to: string }) => getPnL(db, input.from, input.to))
  handle('finance:dueBadge', () => getDueBadge(db))

  // --- Settings, template & printer profiles ----------------------------------
  handle('settings:save', (input: AppSettings) => saveSettings(db, input))
  handle('settings:sequences', () => getBillSequences(db))
  handle('settings:setSequence', (fy: string, nextSeq: number) => setBillSequence(db, fy, nextSeq))
  handle('template:get', () => getTemplate(db))
  handle('template:save', (layout: TemplateLayout) => saveTemplate(db, layout))
  handle('template:reset', () => resetTemplate(db))
  handle('profiles:save', (input: PrinterProfileInput) => saveProfile(db, input))
  handle('profiles:delete', (id: number) => {
    deleteProfile(db, id)
    return null
  })
  handle('profiles:setDefault', (id: number) => {
    setDefaultProfile(db, id)
    return null
  })

  // --- Backup & restore --------------------------------------------------------
  handle('backup:now', async (): Promise<BackupResult> => {
    const owner = BrowserWindow.getAllWindows().find((w) => w.isVisible())
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16)
    const docs = app.getPath('documents')
    const options = {
      title: 'Save CabLedger backup',
      defaultPath: join(docs, 'CabLedger Backups', `CabLedger-backup-${stamp}.db`),
      filters: [{ name: 'CabLedger backup', extensions: ['db'] }]
    }
    const result = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) throw new Error('Backup cancelled')
    mkdirSync(join(result.filePath, '..'), { recursive: true })
    await db.backup(result.filePath)
    const createdAt = nowStamp()
    logAudit(db, 'backup.created', 'backup', null, `Manual backup saved to ${result.filePath}`)
    return { path: result.filePath, createdAt }
  })

  handle('backup:restore', async (): Promise<{ restored: boolean; path?: string }> => {
    const owner = BrowserWindow.getAllWindows().find((w) => w.isVisible())
    const options = {
      title: 'Choose a CabLedger backup to restore',
      properties: ['openFile' as const],
      filters: [{ name: 'CabLedger backup', extensions: ['db', 'sqlite', 'backup'] }]
    }
    const picked = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) return { restored: false }
    const source = picked.filePaths[0]
    // Validate before touching the live database.
    const validError = validateLedgerFile(source)
    if (validError) throw new Error(validError)

    if (!existsSync(backupsDir)) mkdirSync(backupsDir, { recursive: true })
    const safety = join(backupsDir, `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`)
    await db.backup(safety)
    db.close()
    copyFileSync(source, dbPath)
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(dbPath + suffix)) rmSync(dbPath + suffix, { force: true })
    }
    setTimeout(() => {
      app.relaunch()
      app.exit(0)
    }, 600)
    return { restored: true, path: source }
  })

  handle('backup:openFolder', async () => {
    await shell.openPath(dataDir)
    return null
  })

  // --- Records folder: portable / shared data between computers -----------------
  handle('data:info', (): DataLocationInfo => ({
    dataDir,
    defaultDataDir: join(userData, 'data'),
    mode: dataMode,
    isCustom: dataMode !== 'default',
    isPortable: dataMode === 'portable'
  }))

  handle('data:chooseFolder', async (): Promise<DataFolderPick> => {
    const owner = BrowserWindow.getAllWindows().find((w) => w.isVisible())
    const options = {
      title: 'Choose a folder for CabLedger records',
      buttonLabel: 'Use this folder',
      properties: ['openDirectory' as const, 'createDirectory' as const]
    }
    const picked = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true }
    return { canceled: false, ...inspectDataFolder(picked.filePaths[0]) }
  })

  handle('data:applyFolder', async (folder: string, mode: DataFolderApplyMode): Promise<DataFolderApplyResult> => {
    const target = resolve(folder)
    if (target === resolve(dataDir)) throw new Error('CabLedger is already using this folder.')
    if (target === resolve(userData)) throw new Error('Choose a separate folder for your records, not the CabLedger app-data folder.')
    if (mode !== 'use' && mode !== 'copy') throw new Error('Unknown data folder action.')
    const targetDb = join(target, 'cabledger.db')
    if (mode === 'use') {
      const problem = validateLedgerFile(targetDb)
      if (problem) throw new Error(problem)
    } else {
      if (existsSync(targetDb)) {
        throw new Error('This folder already has a CabLedger ledger. Use the records in this folder, or choose an empty folder.')
      }
      mkdirSync(target, { recursive: true })
      // db.backup writes a consistent snapshot even while the ledger is open.
      await db.backup(targetDb)
    }
    ensureDataDirs(folderPaths(target, 'custom'))
    writeLocationConfig(userData, target)
    restartApp()
    return { restarting: true }
  })

  handle('data:useDefault', async (): Promise<DataFolderApplyResult> => {
    if (process.env.CABLEDGER_DATA_DIR) {
      throw new Error('The records folder is fixed by the CABLEDGER_DATA_DIR setting. Remove that setting to go back to the default folder.')
    }
    if (dataMode === 'portable') {
      throw new Error(
        'This copy of CabLedger uses the CabLedger-data folder next to the app. Rename or remove that folder to use the default folder.'
      )
    }
    if (dataMode !== 'custom') throw new Error('CabLedger is already using the default folder.')
    if (resolve(join(userData, 'data')) === resolve(dataDir)) throw new Error('CabLedger is already using the default folder.')
    writeLocationConfig(userData, null)
    restartApp()
    return { restarting: true }
  })

  // --- Printing ----------------------------------------------------------------
  registerPrintHandlers({ db, pdfDir })
  ipcMain.handle('print:profiles', () => ({ ok: true, data: getProfiles(db) }))
  ipcMain.handle('print:defaultProfile', () => ({ ok: true, data: getProfile(db, null) }))
  ipcMain.handle('print:request', (_event, req: PrintRequest | DocumentPrintRequest | CalibrationPrintRequest) => ({ ok: true, data: req }))
}

/** Daily automatic backup into the app's backups folder, keeping the latest 14 daily copies. */
export async function runAutomaticBackup(db: DB, backupsDir: string): Promise<string | null> {
  const settings = getSettings(db)
  if (!settings.autoBackup) return null
  if (!existsSync(backupsDir)) mkdirSync(backupsDir, { recursive: true })
  const dest = join(backupsDir, `cab-ledger-${todayISO()}.db`)
  if (!existsSync(dest)) {
    await db.backup(dest)
  }
  const files = readdirSync(backupsDir)
    .filter((f) => /^cab-ledger-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .map((f) => ({ f, t: statSync(join(backupsDir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
  for (const old of files.slice(14)) {
    rmSync(join(backupsDir, old.f), { force: true })
  }
  return dest
}
