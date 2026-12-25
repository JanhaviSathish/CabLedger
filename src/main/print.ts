import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { billPageCount } from '@shared/template'
import type {
  BillPrintMode,
  CalibrationPrintRequest,
  DocumentPrintRequest,
  PrintJobResult,
  PrintRequest
} from '@shared/types'
import type { DB } from './db'
import { getBillDetail, markBillPrinted } from './services/bills'
import { getProfile, getTemplate } from './services/settings'

interface PrintContext {
  db: DB
  pdfDir: string
}

interface PrintWindowHandle {
  win: BrowserWindow
  cleanup: () => void
}

const pendingReady = new Map<string, { resolve: () => void; reject: (err: Error) => void }>()
let listenerRegistered = false

function ensureReadyListener(): void {
  if (listenerRegistered) return
  listenerRegistered = true
  ipcMain.on('print:ready', (_event, token: unknown) => {
    if (typeof token !== 'string') return
    const pending = pendingReady.get(token)
    if (pending) {
      pendingReady.delete(token)
      pending.resolve()
    }
  })
}

function sanitizeFilePart(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'document'
}

function pageCountFromPdf(buffer: Buffer): number {
  const text = buffer.toString('latin1')
  const matches = text.match(/\/Type\s*\/Page(?!s)\b/g)
  return matches ? matches.length : 0
}

async function loadPrintWindow(routeWithoutToken: string): Promise<PrintWindowHandle> {
  ensureReadyListener()
  const token = randomUUID()
  const sep = routeWithoutToken.includes('?') ? '&' : '?'
  const route = `${routeWithoutToken}${sep}token=${encodeURIComponent(token)}`
  const win = new BrowserWindow({
    show: false,
    width: 840,
    height: 1080,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const readyPromise = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingReady.delete(token)
      reject(new Error('The print view took too long to load. Please try again.'))
    }, 25000)
    pendingReady.set(token, {
      resolve: () => {
        clearTimeout(timer)
        resolve()
      },
      reject: (err) => {
        clearTimeout(timer)
        reject(err)
      }
    })
  })

  const devUrl = process.env.ELECTRON_RENDERER_URL
  try {
    if (devUrl) {
      await win.loadURL(`${devUrl.replace(/\/$/, '')}/#${route}`)
    } else {
      await win.loadFile(join(__dirname, '../renderer/index.html'), { hash: route })
    }
    await readyPromise
    // Give Chromium one extra beat to finish painting before printing.
    await new Promise((resolve) => setTimeout(resolve, 120))
  } catch (err) {
    pendingReady.delete(token)
    if (!win.isDestroyed()) win.destroy()
    throw err
  }

  return {
    win,
    cleanup: () => {
      pendingReady.delete(token)
      if (!win.isDestroyed()) win.destroy()
    }
  }
}

function ownerWindow(): BrowserWindow | undefined {
  return BrowserWindow.getAllWindows().find((w) => w.isVisible()) ?? undefined
}

async function choosePdfPath(suggestedName: string, title: string): Promise<string | null> {
  const owner = ownerWindow()
  const options = {
    title,
    defaultPath: join(process.env.CABLEDGER_PDF_DIR || '', suggestedName),
    filters: [{ name: 'PDF document', extensions: ['pdf'] }]
  }
  const result = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  return result.filePath
}

async function printPdfFromWindow(
  win: BrowserWindow,
  opts: { printBackground: boolean }
): Promise<Buffer> {
  return win.webContents.printToPDF({
    printBackground: opts.printBackground,
    displayHeaderFooter: false,
    landscape: false,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    preferCSSPageSize: true,
    scale: 1
  })
}

async function sendToPrinter(
  win: BrowserWindow,
  opts: { printBackground: boolean; pageWidthMm?: number; pageHeightMm?: number; paper?: 'A4' }
): Promise<{ success: boolean; reason?: string }> {
  return new Promise((resolve) => {
    const pageSize = opts.paper === 'A4'
      ? 'A4'
      : { width: Math.round((opts.pageWidthMm ?? 192) * 1000), height: Math.round((opts.pageHeightMm ?? 256) * 1000) }
    win.webContents.print(
      {
        silent: false,
        printBackground: opts.printBackground,
        color: true,
        margins: { marginType: 'none' },
        landscape: false,
        scaleFactor: 100,
        // Electron rejects print jobs that combine `pageSize` with `usePrinterDefaultPageSize`,
        // so only the explicit sheet size is passed here (custom sizes are in microns).
        pageSize: pageSize as Electron.WebContentsPrintOptions['pageSize']
      },
      (success, failureReason) => {
        resolve({ success, reason: failureReason })
      }
    )
  })
}

export function registerPrintHandlers(ctx: PrintContext): void {
  const { db } = ctx
  if (!existsSync(ctx.pdfDir)) mkdirSync(ctx.pdfDir, { recursive: true })
  // choosePdfPath reads this env var so default paths open in the user's Documents folder.
  process.env.CABLEDGER_PDF_DIR = ctx.pdfDir

  ipcMain.handle('print:bill', async (_event, req: PrintRequest): Promise<{ ok: true; data: PrintJobResult } | { ok: false; error: string }> => {
    let handle: PrintWindowHandle | null = null
    try {
      const mode: BillPrintMode = req.mode === 'replica' ? 'replica' : 'overlay'
      const bill = getBillDetail(db, req.billId)
      if (bill.status === 'cancelled') throw new Error(`Bill ${bill.billNo} was cancelled and cannot be printed as an invoice.`)
      const template = getTemplate(db)
      const profile = getProfile(db, req.profileId)
      const pages = billPageCount(bill.items.length, template)
      // Printer offsets/scaling are only applied for a physical print. PDFs always render the exact sheet.
      const profilePart = req.action === 'print' ? String(profile?.id ?? '') : ''
      const route = `/print/bill/${bill.id}?mode=${mode}&profileId=${profilePart}`
      handle = await loadPrintWindow(route)
      if (req.action === 'pdf') {
        const suggested = `Bill_${sanitizeFilePart(bill.billNo)}_${sanitizeFilePart(bill.clientName)}.pdf`
        const target = await choosePdfPath(suggested, `Save bill ${bill.billNo} as PDF`)
        if (!target) return { ok: true, data: { action: 'pdf', canceled: true } }
        const buffer = await printPdfFromWindow(handle.win, { printBackground: mode === 'replica' })
        writeFileSync(target, buffer)
        return { ok: true, data: { action: 'pdf', path: target, pages } }
      }
      const res = await sendToPrinter(handle.win, {
        printBackground: mode === 'replica',
        pageWidthMm: template.pageWidthMm,
        pageHeightMm: template.pageHeightMm
      })
      if (res.success) {
        markBillPrinted(db, bill.id)
        return { ok: true, data: { action: 'print', printed: true, pages } }
      }
      return { ok: true, data: { action: 'print', printed: false, pages, canceled: true } }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    } finally {
      handle?.cleanup()
    }
  })

  ipcMain.handle('print:statement', async (_event, req: DocumentPrintRequest): Promise<{ ok: true; data: PrintJobResult } | { ok: false; error: string }> => {
    let handle: PrintWindowHandle | null = null
    try {
      const route = `/print/statement?clientId=${req.clientId}&from=${encodeURIComponent(req.from)}&to=${encodeURIComponent(req.to)}`
      handle = await loadPrintWindow(route)
      if (req.action === 'pdf') {
        const suggested = `Statement_${req.from}_to_${req.to}_client-${req.clientId}.pdf`
        const target = await choosePdfPath(suggested, 'Save account statement as PDF')
        if (!target) return { ok: true, data: { action: 'pdf', canceled: true } }
        const buffer = await printPdfFromWindow(handle.win, { printBackground: true })
        writeFileSync(target, buffer)
        return { ok: true, data: { action: 'pdf', path: target, pages: pageCountFromPdf(buffer) } }
      }
      const res = await sendToPrinter(handle.win, { printBackground: true, paper: 'A4' })
      return { ok: true, data: { action: 'print', printed: res.success, canceled: !res.success } }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    } finally {
      handle?.cleanup()
    }
  })

  ipcMain.handle('print:calibration', async (_event, req: CalibrationPrintRequest): Promise<{ ok: true; data: PrintJobResult } | { ok: false; error: string }> => {
    let handle: PrintWindowHandle | null = null
    try {
      const template = getTemplate(db)
      const profile = getProfile(db, req.profileId)
      const profilePart = req.action === 'print' ? String(profile?.id ?? '') : ''
      const route = `/print/calibration?profileId=${profilePart}`
      handle = await loadPrintWindow(route)
      if (req.action === 'pdf') {
        const target = await choosePdfPath('CabLedger_Alignment_Test.pdf', 'Save alignment test sheet as PDF')
        if (!target) return { ok: true, data: { action: 'pdf', canceled: true } }
        const buffer = await printPdfFromWindow(handle.win, { printBackground: false })
        writeFileSync(target, buffer)
        return { ok: true, data: { action: 'pdf', path: target, pages: 1 } }
      }
      const res = await sendToPrinter(handle.win, {
        printBackground: false,
        pageWidthMm: template.pageWidthMm,
        pageHeightMm: template.pageHeightMm
      })
      return { ok: true, data: { action: 'print', printed: res.success, canceled: !res.success } }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    } finally {
      handle?.cleanup()
    }
  })
}

export function revealPdf(path: string): void {
  shell.showItemInFolder(path)
}

export function pdfNameForStatement(clientName: string, from: string, to: string): string {
  return `Statement_${sanitizeFilePart(clientName)}_${basename(from)}_to_${basename(to)}.pdf`
}
