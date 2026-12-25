import { useState, type ChangeEvent } from 'react'
import { Image as ImageIcon, Save, Trash2, Upload } from 'lucide-react'
import type { AppSettings } from '@shared/types'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { pctFromInput, pctInputFromBps } from '../lib/format'
import { FormError } from './ui'

export function BusinessSettings() {
  const { settings, refresh, toast } = useApp()
  const [business, setBusiness] = useState<AppSettings['business']>(() => ({ ...settings.business }))
  const [cgst, setCgst] = useState(() => pctInputFromBps(settings.cgstRateBps))
  const [sgst, setSgst] = useState(() => pctInputFromBps(settings.sgstRateBps))
  const [creditDays, setCreditDays] = useState(String(settings.defaultCreditDays))
  const [autoBackup, setAutoBackup] = useState(settings.autoBackup)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function setB<K extends keyof AppSettings['business']>(key: K, value: AppSettings['business'][K]) {
    setBusiness((prev) => ({ ...prev, [key]: value }))
  }

  function onLogoFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file for the logo (PNG, JPG or SVG)')
      return
    }
    if (file.size > 2_000_000) {
      setError('Logo image is too large. Please use an image under 2 MB.')
      return
    }
    setError(null)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setB('logoDataUrl', reader.result)
      else setError('Could not read the logo image')
    }
    reader.onerror = () => setError('Could not read the logo image')
    reader.readAsDataURL(file)
  }

  async function handleSave() {
    setError(null)
    if (!business.name.trim()) {
      setError('Business name is required — it is printed at the top of every replica bill')
      return
    }
    const cgstBps = pctFromInput(cgst)
    if (cgstBps === null || cgstBps > 5000) {
      setError('CGST rate must be a percentage between 0 and 50 with up to two decimals')
      return
    }
    const sgstBps = pctFromInput(sgst)
    if (sgstBps === null || sgstBps > 5000) {
      setError('SGST rate must be a percentage between 0 and 50 with up to two decimals')
      return
    }
    const days = Number(creditDays)
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      setError('Default credit days must be a whole number between 0 and 365')
      return
    }
    const input: AppSettings = {
      business,
      cgstRateBps: cgstBps,
      sgstRateBps: sgstBps,
      defaultCreditDays: days,
      autoBackup
    }
    setBusy(true)
    try {
      const saved = await unwrap(api.settings.save(input))
      await refresh()
      setBusiness({ ...saved.business })
      setCgst(pctInputFromBps(saved.cgstRateBps))
      setSgst(pctInputFromBps(saved.sgstRateBps))
      setCreditDays(String(saved.defaultCreditDays))
      setAutoBackup(saved.autoBackup)
      toast.success('Business & tax settings saved')
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-section">
      <h2>Business &amp; tax</h2>
      <div className="section-sub">
        These details appear on the blank-paper replica bill, statements and reports. They are snapshotted onto each bill when it is issued, so
        editing them later never changes an old bill.
      </div>

      <FormError>{error}</FormError>

      <div className="card">
        <div className="card-head">
          <div>
            <h2>Business identity</h2>
            <div className="sub">Printed in the green header of the replica sheet</div>
          </div>
          <ImageIcon size={16} style={{ color: 'var(--muted)' }} />
        </div>
        <div className="card-body">
          <div className="row wrap" style={{ gap: 16, alignItems: 'flex-start', marginBottom: 18 }}>
            <div className="logo-preview">
              {business.logoDataUrl ? (
                <img src={business.logoDataUrl} alt="Business logo" />
              ) : (
                <span className="mono bold" style={{ color: 'var(--accent)', fontSize: 22 }}>
                  Vc
                </span>
              )}
            </div>
            <div className="grow" style={{ minWidth: 240 }}>
              <div className="bold" style={{ marginBottom: 3 }}>
                Logo
              </div>
              <div className="small muted" style={{ marginBottom: 9 }}>
                Shown inside the round badge on the blank-paper replica. Use a square PNG or SVG under 2 MB. The pre-printed overlay never prints
                a logo because your sheet already has one.
              </div>
              <div className="row wrap">
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload /> Upload logo
                  <input type="file" accept="image/*" onChange={onLogoFile} style={{ display: 'none' }} />
                </label>
                {business.logoDataUrl && (
                  <button type="button" className="btn btn-sm" onClick={() => setB('logoDataUrl', null)}>
                    <Trash2 /> Remove logo
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="form-grid">
            <div className="field span-2">
              <label>
                Business name<span className="req">*</span>
              </label>
              <input type="text" value={business.name} onChange={(e) => setB('name', e.target.value)} placeholder="VIDYA CABS" />
            </div>
            <div className="field span-2">
              <label>Tagline / description</label>
              <input
                type="text"
                value={business.tagline}
                onChange={(e) => setB('tagline', e.target.value)}
                placeholder="e.g. Taxi & Cab Service"
              />
            </div>
            <div className="field">
              <label>PAN</label>
              <input
                type="text"
                className="mono"
                value={business.pan}
                onChange={(e) => setB('pan', e.target.value.toUpperCase())}
                placeholder="ABCDE1234F"
              />
            </div>
            <div className="field">
              <label>GSTIN</label>
              <input
                type="text"
                className="mono"
                value={business.gstin}
                maxLength={15}
                onChange={(e) => setB('gstin', e.target.value.toUpperCase())}
                placeholder="33ABCDE1234F1Z5"
              />
              <div className="hint">15 characters. Leave blank if not registered.</div>
            </div>
            <div className="field">
              <label>Phone</label>
              <input type="tel" value={business.phone} onChange={(e) => setB('phone', e.target.value)} />
            </div>
            <div className="field">
              <label>Email</label>
              <input type="email" value={business.email} onChange={(e) => setB('email', e.target.value)} />
            </div>
            <div className="field">
              <label>State</label>
              <input type="text" value={business.state} onChange={(e) => setB('state', e.target.value)} placeholder="Tamil Nadu" />
            </div>
            <div className="field">
              <label>State code</label>
              <input type="text" value={business.stateCode} onChange={(e) => setB('stateCode', e.target.value)} placeholder="33" />
            </div>
            <div className="field">
              <label>Signatory label (bottom right of replica)</label>
              <input type="text" value={business.propLabel} onChange={(e) => setB('propLabel', e.target.value)} placeholder="Prop." />
            </div>
          </div>
        </div>
      </div>

      <div className="card mt-16">
        <div className="card-head">
          <div>
            <h2>Address &amp; bank details</h2>
            <div className="sub">Also printed in the header and footer of the blank-paper replica</div>
          </div>
        </div>
        <div className="card-body">
          <div className="form-grid">
            <div className="field">
              <label>Address line 1</label>
              <input type="text" value={business.addressLine1} onChange={(e) => setB('addressLine1', e.target.value)} />
            </div>
            <div className="field">
              <label>Address line 2</label>
              <input type="text" value={business.addressLine2} onChange={(e) => setB('addressLine2', e.target.value)} />
            </div>
            <div className="field">
              <label>Bank name</label>
              <input type="text" value={business.bankName} onChange={(e) => setB('bankName', e.target.value)} />
            </div>
            <div className="field">
              <label>Branch</label>
              <input type="text" value={business.bankBranch} onChange={(e) => setB('bankBranch', e.target.value)} />
            </div>
            <div className="field">
              <label>Account number</label>
              <input type="text" className="mono" value={business.accountNo} onChange={(e) => setB('accountNo', e.target.value)} />
            </div>
            <div className="field">
              <label>IFSC code</label>
              <input
                type="text"
                className="mono"
                value={business.ifsc}
                onChange={(e) => setB('ifsc', e.target.value.toUpperCase())}
              />
            </div>
            <div className="field">
              <label>Account type</label>
              <input type="text" value={business.accountType} onChange={(e) => setB('accountType', e.target.value)} placeholder="Current Account" />
            </div>
          </div>
        </div>
      </div>

      <div className="card mt-16">
        <div className="card-head">
          <div>
            <h2>Tax &amp; credit defaults</h2>
            <div className="sub">Applied to bills issued from now on; existing bills keep their own tax snapshot</div>
          </div>
        </div>
        <div className="card-body">
          <div className="form-grid cols-3">
            <div className="field">
              <label>CGST rate</label>
              <div className="input-suffix">
                <input type="text" inputMode="decimal" value={cgst} onChange={(e) => setCgst(e.target.value)} />
                <span className="suffix">%</span>
              </div>
              <div className="hint">Current sample bill uses 2.50%.</div>
            </div>
            <div className="field">
              <label>SGST rate</label>
              <div className="input-suffix">
                <input type="text" inputMode="decimal" value={sgst} onChange={(e) => setSgst(e.target.value)} />
                <span className="suffix">%</span>
              </div>
              <div className="hint">Current sample bill uses 2.50%.</div>
            </div>
            <div className="field">
              <label>Default credit days</label>
              <input type="number" min={0} max={365} value={creditDays} onChange={(e) => setCreditDays(e.target.value)} />
              <div className="hint">Pre-filled on new clients; due date = bill date + credit days.</div>
            </div>
          </div>
          <div className="snapshot-note mt-16">
            GST is calculated on the subtotal of trips: CGST and SGST are each rounded to the nearest paise, then the gross total is rounded to the
            nearest rupee for the net amount. The sample bill − 1800.00 + 1915.00 = 3715.00, CGST 92.88, SGST 92.88, net 3901.00 − follows this
            method.
          </div>
        </div>
      </div>

      <div className="card mt-16">
        <div className="card-head">
          <div>
            <h2>Automatic backups</h2>
            <div className="sub">A safety copy is taken once a day into the app’s data folder</div>
          </div>
        </div>
        <div className="card-body">
          <label className="check-row">
            <input type="checkbox" checked={autoBackup} onChange={(e) => setAutoBackup(e.target.checked)} />
            <span>
              Keep a daily automatic backup
              <div className="hint" style={{ marginTop: 2 }}>
                The latest 14 daily copies are kept. Manual backups and restore live in the Backup &amp; data tab.
              </div>
            </span>
          </label>
        </div>
        <div className="card-foot">
          <div className="row-between wrap">
            <span className="small muted">Changes take effect for new bills and clients only.</span>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={busy}>
              <Save /> {busy ? 'Saving…' : 'Save business settings'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
