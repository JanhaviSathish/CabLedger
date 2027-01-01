import { useState } from 'react'
import { CheckCircle2, FolderOpen, HardDriveDownload, RotateCcw, ShieldAlert } from 'lucide-react'
import type { DataFolderPick, DataLocationInfo } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { Modal } from './ui'

type Pick = Exclude<DataFolderPick, { canceled: true }>

function countLabel(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

export function DataFolderModal({ onClose }: { onClose: () => void }) {
  const info = useAsync<DataLocationInfo>(() => unwrap(api.data.info()), [])
  const [pick, setPick] = useState<Pick | null>(null)
  const [busy, setBusy] = useState<'pick' | 'apply' | 'default' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [restarting, setRestarting] = useState<string | null>(null)

  const current = info.data

  async function chooseFolder() {
    setError(null)
    setBusy('pick')
    try {
      const res = await unwrap(api.data.chooseFolder())
      if (!res.canceled) setPick(res)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function apply(mode: 'use' | 'copy') {
    if (!pick) return
    const ok =
      mode === 'use'
        ? window.confirm(
            `Use the records already in this folder?\n\n${pick.folder}\n\nCabLedger will restart and show the records from that folder. The records currently on this computer are not deleted — they stay in the current folder.`
          )
        : window.confirm(
            `Copy all records from this computer into this folder and use it from now on?\n\n${pick.folder}\n\nCabLedger will restart. The current records stay in the current folder as well.`
          )
    if (!ok) return
    setError(null)
    setBusy('apply')
    try {
      await unwrap(api.data.applyFolder(pick.folder, mode))
      setRestarting(
        mode === 'use'
          ? 'CabLedger is switching to the records in that folder and will restart in a moment.'
          : 'CabLedger is copying your records to that folder and will restart in a moment.'
      )
    } catch (err) {
      setError(errMessage(err))
      setBusy(null)
    }
  }

  async function useDefault() {
    if (
      !window.confirm(
        'Go back to the default data folder on this computer?\n\nCabLedger will restart and use its normal per-user folder. The records in your shared folder are left untouched.'
      )
    )
      return
    setError(null)
    setBusy('default')
    try {
      await unwrap(api.data.useDefault())
      setRestarting('CabLedger is switching back to its default folder and will restart in a moment.')
    } catch (err) {
      setError(errMessage(err))
      setBusy(null)
    }
  }

  if (restarting) {
    return (
      <Modal title="Records folder" size="md" onClose={onClose} closeDisabled>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 0' }}>
          <span className="spinner" />
          <div>
            <div className="bold">Restarting CabLedger…</div>
            <div className="small muted" style={{ marginTop: 3 }}>
              {restarting}
            </div>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title="Choose your records folder"
      sub="Keep the ledger in a folder you can move between computers — a pen drive, external disk or shared folder"
      size="md"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy !== null}
      footer={
        <button type="button" className="btn" onClick={onClose} disabled={busy !== null}>
          Close
        </button>
      }
    >
      <div className="small muted" style={{ lineHeight: 1.6, marginBottom: 14 }}>
        All clients, trips, bills, payments, settings, expenses, recurring items and driver advances live in one folder
        (<span className="mono">cabledger.db</span> plus <span className="mono">backups</span>). The file works the same on
        Windows, macOS and Linux.
      </div>

      {info.loading && (
        <div className="row" style={{ gap: 10, marginBottom: 12 }}>
          <span className="spinner" /> <span className="small muted">Checking the current folder…</span>
        </div>
      )}
      {info.error && <div className="calibration-note mb-12">{info.error}</div>}

      {current && (
        <div className="calibration-note mb-16">
          <div className="xsmall bold muted" style={{ letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 4 }}>
            Currently using
          </div>
          <div className="mono small" style={{ wordBreak: 'break-all' }}>
            {current.dataDir}
          </div>
          <div className="xsmall muted" style={{ marginTop: 4 }}>
            {current.mode === 'default'
              ? 'The default folder on this computer.'
              : current.mode === 'portable'
                ? 'Portable mode — the CabLedger-data folder next to the app.'
                : 'Shared / chosen folder.'}
            {current.mode !== 'default' && ` Default folder on this computer: ${current.defaultDataDir}`}
          </div>
        </div>
      )}

      {error && (
        <div className="calibration-note mb-16" style={{ background: 'var(--red-soft)', borderColor: '#ecc4c0', color: '#7c201a' }}>
          <strong>Could not switch folders.</strong> {error}
        </div>
      )}

      {!pick && (
        <>
          <div className="small" style={{ lineHeight: 1.65, marginBottom: 12 }}>
            <strong>On another computer:</strong> install CabLedger there, open{' '}
            <strong>Settings → Backup &amp; data → Change records folder…</strong> and pick the same folder. Your records
            appear straight away — no export or import needed.
          </div>
          <button type="button" className="btn btn-primary" onClick={chooseFolder} disabled={busy !== null}>
            <FolderOpen /> {busy === 'pick' ? 'Opening…' : 'Choose folder…'}
          </button>
          <div className="hint" style={{ marginTop: 10 }}>
            Tip: close CabLedger on one computer before opening the same folder on another. Do not keep the live folder in a
            cloud-synced folder while using it on two computers at once.
          </div>
        </>
      )}

      {pick && (
        <div>
          <div className="row" style={{ gap: 8, alignItems: 'flex-start', marginBottom: 10 }}>
            <FolderOpen size={16} style={{ marginTop: 3, flex: '0 0 16px', color: 'var(--muted)' }} />
            <div>
              <div className="xsmall bold muted" style={{ letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                Selected folder
              </div>
              <div className="mono small" style={{ wordBreak: 'break-all', marginTop: 2 }}>
                {pick.folder}
              </div>
            </div>
          </div>

          {pick.hasDatabase && pick.valid && pick.counts && (
            <>
              <div
                className="calibration-note mb-14"
                style={{ background: 'var(--green-soft, #e9f5ee)', borderColor: '#b8dcc6', color: '#1d4b33' }}
              >
                <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <CheckCircle2 size={16} style={{ marginTop: 2, flex: '0 0 16px' }} />
                  <div>
                    <strong>This folder already has a CabLedger ledger.</strong>
                    <div className="small" style={{ marginTop: 4, lineHeight: 1.6 }}>
                      {countLabel(pick.counts.clients, 'client', 'clients')} ·{' '}
                      {countLabel(pick.counts.trips, 'trip', 'trips')} · {countLabel(pick.counts.bills, 'bill', 'bills')} ·{' '}
                      {countLabel(pick.counts.payments, 'payment', 'payments')} ·{' '}
                      {countLabel(pick.counts.expenses, 'expense', 'expenses')}
                    </div>
                  </div>
                </div>
              </div>
              <div className="small muted" style={{ lineHeight: 1.6, marginBottom: 14 }}>
                Use these records on this computer, or pick an empty folder instead to move the records that are currently on
                this computer.
              </div>
              <div className="row wrap">
                <button type="button" className="btn btn-primary" onClick={() => apply('use')} disabled={busy !== null}>
                  <CheckCircle2 /> {busy === 'apply' ? 'Switching…' : 'Use the records in this folder'}
                </button>
                <button type="button" className="btn" onClick={chooseFolder} disabled={busy !== null}>
                  <FolderOpen /> Choose a different folder
                </button>
              </div>
            </>
          )}

          {pick.hasDatabase && !pick.valid && (
            <>
              <div className="calibration-note mb-14" style={{ background: 'var(--red-soft)', borderColor: '#ecc4c0', color: '#7c201a' }}>
                <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <ShieldAlert size={16} style={{ marginTop: 2, flex: '0 0 16px' }} />
                  <div>
                    <strong>This folder has a cabledger.db file that cannot be used.</strong>
                    <div className="small" style={{ marginTop: 4 }}>
                      {pick.error ?? 'It is not a valid CabLedger ledger.'}
                    </div>
                  </div>
                </div>
              </div>
              <div className="row wrap">
                <button type="button" className="btn" onClick={chooseFolder} disabled={busy !== null}>
                  <FolderOpen /> Choose a different folder
                </button>
              </div>
            </>
          )}

          {!pick.hasDatabase && (
            <>
              <div className="calibration-note mb-14">
                <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <HardDriveDownload size={16} style={{ marginTop: 2, flex: '0 0 16px' }} />
                  <div>
                    <strong>This folder is empty of CabLedger records.</strong>
                    <div className="small" style={{ marginTop: 4, lineHeight: 1.6 }}>
                      Copy the records on this computer into it and use it from now on. A copy of everything — clients, rate
                      cards, trips, bills, payments, settings, expenses, recurring items and driver advances — is saved there.
                    </div>
                  </div>
                </div>
              </div>
              <div className="row wrap">
                <button type="button" className="btn btn-primary" onClick={() => apply('copy')} disabled={busy !== null}>
                  <HardDriveDownload /> {busy === 'apply' ? 'Copying…' : 'Copy my records here and use this folder'}
                </button>
                <button type="button" className="btn" onClick={chooseFolder} disabled={busy !== null}>
                  <FolderOpen /> Choose a different folder
                </button>
              </div>
            </>
          )}

          <div className="hint" style={{ marginTop: 12 }}>
            The current records on this computer are never deleted by switching. You can come back to them at any time.
          </div>
        </div>
      )}

      {current && current.mode === 'custom' && (
        <div className="row" style={{ marginTop: 18, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={useDefault} disabled={busy !== null}>
            <RotateCcw /> {busy === 'default' ? 'Switching…' : 'Go back to the default folder on this computer'}
          </button>
        </div>
      )}
    </Modal>
  )
}
