import { join } from 'path'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import {
  defaultPaths,
  ensureDataDirs,
  findPortableRoot,
  resolveDataLocation,
  writeLocationConfig
} from './data-location'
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
  const envUserData = process.env.CABLEDGER_USER_DATA
  const userData = envUserData || join(app.getPath('appData'), 'CabLedger')
  app.setPath('userData', userData)

  const portableRoot = envUserData
    ? null
    : findPortableRoot({ packaged: app.isPackaged, execPath: process.execPath, appImage: process.env.APPIMAGE ?? null })
  const resolvePaths = () =>
    resolveDataLocation({
      userData,
      envDataDir: envUserData ? null : process.env.CABLEDGER_DATA_DIR,
      envOverride: Boolean(envUserData),
      portableRoot
    })

  let resolved = resolvePaths()
  while (resolved.status === 'missing') {
    const missing = resolved.missing
    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      title: 'CabLedger records folder not found',
      message: 'Your CabLedger records folder could not be found.',
      detail: `${missing}\n\nIf your records are on a pen drive or external disk, connect it and choose Retry. Otherwise you can start using the default folder on this computer.`,
      buttons: ['Retry', 'Use default folder on this computer', 'Quit'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    })
    if (choice === 0) {
      resolved = resolvePaths()
    } else if (choice === 1) {
      writeLocationConfig(userData, null)
      resolved = { status: 'ok', paths: defaultPaths(userData) }
    } else {
      app.quit()
      return
    }
  }
  if (resolved.status !== 'ok') return

  const paths = resolved.paths
  const { dataDir, dbPath, backupsDir, pdfDir } = paths
  ensureDataDirs(paths)

  db = openDatabase(dbPath)
  registerIpcHandlers({ db, dataDir, dbPath, backupsDir, pdfDir, userData, dataMode: paths.mode })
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
