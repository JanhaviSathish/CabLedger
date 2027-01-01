import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { app, BrowserWindow, Menu, shell } from 'electron'
import { openDatabase, type DB } from './db'
import { registerIpcHandlers, runAutomaticBackup } from './ipc'

let mainWindow: BrowserWindow | null = null
let db: DB | null = null
let dbClosed = false

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

app.setName('CabLedger')
app.setAppUserModelId('com.cabledger.app')
if (process.platform === 'darwin') app.setAboutPanelOptions({ applicationName: 'CabLedger', applicationVersion: '1.0.0' })

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    title: 'CabLedger',
    backgroundColor: '#f4f2ec',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  })
  win.once('ready-to-show', () => {
    win.show()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith('file://')) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin'
  const isDev = Boolean(process.env.ELECTRON_RENDERER_URL)
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'CabLedger',
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close' as const } : { role: 'quit' as const }]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        ...(isDev ? [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }, { type: 'separator' as const }] : []),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, ...(isMac ? [{ role: 'zoom' as const }] : []), { role: 'close' }]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.whenReady().then(async () => {
  // CABLEDGER_USER_DATA lets a developer or test run use an isolated copy of the data folder.
  const userData = process.env.CABLEDGER_USER_DATA || join(app.getPath('appData'), 'CabLedger')
  app.setPath('userData', userData)
  const dataDir = join(userData, 'data')
  const backupsDir = join(userData, 'backups')
  const pdfDir = join(userData, 'pdfs')
  const dbPath = join(dataDir, 'cabledger.db')
  for (const dir of [userData, dataDir, backupsDir, pdfDir]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }

  db = openDatabase(dbPath)
  registerIpcHandlers({ db, dataDir, dbPath, backupsDir, pdfDir })
  buildMenu()
  mainWindow = createWindow()

  // Daily backup on first launch of the day; failures never block opening the app.
  runAutomaticBackup(db, backupsDir).catch((err) => console.error('Automatic backup failed:', err))

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && db) mainWindow = createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (db && !dbClosed) {
    dbClosed = true
    try {
      db.pragma('wal_checkpoint(TRUNCATE)')
      db.close()
    } catch (err) {
      console.error('Error closing database:', err)
    }
  }
})
