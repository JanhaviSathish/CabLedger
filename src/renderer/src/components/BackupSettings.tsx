import { useState } from 'react'
import { DatabaseBackup, FolderOpen, HardDriveDownload, Laptop, RefreshCw, ShieldAlert, UploadCloud } from 'lucide-react'
import { formatDateTime } from '@shared/date'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { DataFolderModal } from './DataFolderModal'

type Busy = 'backup' | 'restore' | 'folder' | null

export function BackupSettings() {
  const { boot, toast } = useApp()
  const [busy, setBusy] = useState<Busy>(null)
  const [lastBackup, setLastBackup] = useState<{ path: string; createdAt: string } | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [folderModal, setFolderModal] = useState(false)

  async function backupNow() {
    setError(null)
    setBusy('backup')
    try {
      const res = await unwrap(api.backup.now())
      setLastBackup(res)
      toast.success(`Backup saved to ${res.path}`)
    } catch (err) {
      const msg = errMessage(err)
      if (!/cancel/i.test(msg)) setError(msg)
    } finally {
      setBusy(null)
    }
  }

  async function restore() {
    if (
      !window.confirm(
        'Restore CabLedger from a backup file?\n\nEverything currently in the app is replaced with the contents of the backup. A safety copy of your current data is saved to the backups folder first, and the app restarts automatically.'
      )
    )
      return
    setError(null)
    setBusy('restore')
    try {
      const res = await unwrap(api.backup.restore())
      if (!res.restored) {
        setBusy(null)
        return
      }
      setRestoring(true)
    } catch (err) {
      setError(errMessage(err))
      setBusy(null)
    }
  }

  async function openFolder() {
    setError(null)
    setBusy('folder')
    try {
      await unwrap(api.backup.openFolder())
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  if (restoring) {
    return (
      <div className="settings-section">
        <h2>Backup &amp; data</h2>
        <div className="card">
          <div className="card-body" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span className="spinner" />
            <div>
              <div className="bold">Restoring your backup…</div>
              <div className="small muted" style={{ marginTop: 3 }}>
                CabLedger is replacing its database and will restart itself in a moment. You do not need to do anything.
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="settings-section">
      <h2>Backup &amp; data</h2>
      <div className="section-sub">
        Everything is stored locally — no account, no internet connection. Keep your records folder on a pen drive or shared folder, or take
        a backup file, to use the same records on another computer (Windows, macOS or Linux). Take a backup before replacing the computer or
        after a busy billing month.
      </div>

      {error && (
        <div className="calibration-note mb-16" style={{ background: 'var(--red-soft)', borderColor: '#ecc4c0', color: '#7c201a' }}>
          <strong>Something went wrong.</strong> {error}
        </div>
      )}

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <div className="stat-card">
          <div className="stat-top">
            <span>Data folder</span>
            <span className="stat-icon">
              <FolderOpen />
            </span>
          </div>
          <div className="mono small" style={{ wordBreak: 'break-all', lineHeight: 1.55, marginTop: 4 }}>
            {boot.dataPath}
          </div>
          <div className="stat-foot">Database file: cabledger.db</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>CabLedger version</span>
            <span className="stat-icon blue">
              <DatabaseBackup />
            </span>
          </div>
          <div className="stat-value medium">v{boot.version}</div>
          <div className="stat-foot">Offline single-user billing ledger</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h2>Use the same records on another computer</h2>
            <div className="sub">Works across Windows, macOS and Linux — pick whichever way suits you</div>
          </div>
          <Laptop size={16} style={{ color: 'var(--muted)' }} />
        </div>
        <div className="card-body">
          <div className="info-list" style={{ marginBottom: 14 }}>
            <div className="info-row" style={{ alignItems: 'flex-start' }}>
              <span className="k">Option 1 · Portable folder</span>
              <span className="v small" style={{ lineHeight: 1.6, textAlign: 'left' }}>
                Keep your records folder on a pen drive, external disk or shared folder. Click <strong>Change records folder…</strong>{' '}
                below and pick a folder there. On the other computer install CabLedger and pick the same folder from this page — all
                clients, trips, bills, payments, expenses and settings appear straight away. No export or import needed.
              </span>
            </div>
            <div className="info-row" style={{ alignItems: 'flex-start' }}>
              <span className="k">Option 2 · Backup file</span>
              <span className="v small" style={{ lineHeight: 1.6, textAlign: 'left' }}>
                For a one-time move: <strong>Back up now…</strong> below, copy the single <span className="mono">.db</span> file to the
                other computer, then use <strong>Restore from backup…</strong> there. The file is identical on every OS.
              </span>
            </div>
          </div>
          <div className="calibration-note mb-12">
            <div className="xsmall bold muted" style={{ letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 4 }}>
              Records folder on this computer
            </div>
            <div className="mono small" style={{ wordBreak: 'break-all' }}>
              {boot.dataPath}
            </div>
          </div>
          <div className="row wrap">
            <button type="button" className="btn btn-primary" onClick={() => setFolderModal(true)} disabled={busy !== null}>
              <FolderOpen /> Change records folder…
            </button>
          </div>
          <div className="hint" style={{ marginTop: 10 }}>
            Use the records folder on one computer at a time — close CabLedger before unplugging the drive or opening the folder on
            another computer. If a folder named <span className="mono">CabLedger-data</span> sits next to the app, it is used
            automatically (portable mode — Windows zip, Linux AppImage or macOS zip).
          </div>
        </div>
      </div>

      {folderModal && <DataFolderModal onClose={() => setFolderModal(false)} />}

      <div className="card mt-16">
        <div className="card-head">
          <div>
            <h2>Manual backup</h2>
            <div className="sub">Saves a complete, consistent copy of your ledger as a single .db file wherever you choose</div>
          </div>
          <HardDriveDownload size={16} style={{ color: 'var(--muted)' }} />
        </div>
        <div className="card-body">
          <div className="small muted" style={{ lineHeight: 1.6, marginBottom: 12 }}>
            A backup includes clients, rate cards, trips, issued bills, payments, settings and the print template. Keep backups somewhere other than
            this computer as well — for example a pen drive, an external disk or a folder synced by a service you already use. Restore is available
            below if you ever need to move to a new computer.
          </div>
          {lastBackup && (
            <div className="calibration-note mb-12">
              <strong>Last manual backup:</strong> {formatDateTime(lastBackup.createdAt)}
              <div className="mono xsmall" style={{ marginTop: 4, wordBreak: 'break-all' }}>
                {lastBackup.path}
              </div>
            </div>
          )}
          <div className="row wrap">
            <button type="button" className="btn btn-primary" onClick={backupNow} disabled={busy !== null}>
              <HardDriveDownload /> {busy === 'backup' ? 'Preparing backup…' : 'Back up now…'}
            </button>
            <button type="button" className="btn" onClick={openFolder} disabled={busy !== null}>
              <FolderOpen /> {busy === 'folder' ? 'Opening…' : 'Open data folder'}
            </button>
          </div>
        </div>
        <div className="card-foot">
          <div className="snapshot-note">
            The automatic daily backup feature can be switched on or off under <strong>Business &amp; tax</strong>. Daily copies are kept in the{' '}
            <span className="mono">backups</span> folder inside the data folder, with the latest 14 days retained.
          </div>
        </div>
      </div>

      <div className="card mt-16">
        <div className="card-head">
          <div>
            <h2>Restore from a backup</h2>
            <div className="sub">Replace the current data with a backup file — use this when moving to a new computer</div>
          </div>
          <UploadCloud size={16} style={{ color: 'var(--muted)' }} />
        </div>
        <div className="card-body">
          <div className="calibration-note" style={{ marginBottom: 14 }}>
            <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
              <ShieldAlert size={16} style={{ flex: '0 0 16px', marginTop: 2 }} />
              <span>
                <strong>Restoring replaces all current data.</strong> Before anything is changed, CabLedger saves a safety copy of your present
                database to the <span className="mono">backups</span> folder, so an accidental restore can be undone by restoring that file. The file
                you pick is checked first and rejected if it is not a valid CabLedger backup.
              </span>
            </div>
          </div>
          <div className="row wrap">
            <button type="button" className="btn btn-danger" onClick={restore} disabled={busy !== null}>
              <RefreshCw /> {busy === 'restore' ? 'Checking backup…' : 'Restore from backup…'}
            </button>
            <span className="small muted" style={{ alignSelf: 'center' }}>
              The app restarts by itself once the restore is complete.
            </span>
          </div>
        </div>
      </div>

      <div className="card mt-16">
        <div className="card-head">
          <div>
            <h2>Where files are kept</h2>
            <div className="sub">CabLedger stores everything in one folder on this computer</div>
          </div>
        </div>
        <div className="card-body">
          <div className="info-list">
            <div className="info-row">
              <span className="k">Ledger database</span>
              <span className="v mono xsmall" style={{ wordBreak: 'break-all' }}>
                cabledger.db — in the records folder, plus a backups folder beside it when you use a shared/portable folder
              </span>
            </div>
            <div className="info-row">
              <span className="k">Daily automatic backups</span>
              <span className="v mono xsmall">backups/cab-ledger-YYYY-MM-DD.db</span>
            </div>
            <div className="info-row">
              <span className="k">Safety copies before restore</span>
              <span className="v mono xsmall">backups/pre-restore-….db</span>
            </div>
            <div className="info-row">
              <span className="k">Saved PDFs</span>
              <span className="v small">Wherever you choose in the save dialog (it suggests a pdfs folder)</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
