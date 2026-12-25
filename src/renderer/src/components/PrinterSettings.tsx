import { useEffect, useMemo, useState } from 'react'
import { FileDown, Plus, Printer, Ruler, Save, ScanLine, Star, Trash2 } from 'lucide-react'
import type { PrinterProfile, PrinterProfileInput, PrintJobResult } from '@shared/types'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError } from './ui'

interface ProfileDraft {
  name: string
  offsetXMm: string
  offsetYMm: string
  scaleXPercent: string
  scaleYPercent: string
}

function toDraft(p: { name: string; offsetXMm: number; offsetYMm: number; scaleXPercent: number; scaleYPercent: number }): ProfileDraft {
  return {
    name: p.name,
    offsetXMm: String(p.offsetXMm),
    offsetYMm: String(p.offsetYMm),
    scaleXPercent: String(p.scaleXPercent),
    scaleYPercent: String(p.scaleYPercent)
  }
}

function parseDraft(d: ProfileDraft): { input: Omit<PrinterProfileInput, 'id'> } | { error: string } {
  const name = d.name.trim()
  if (!name) return { error: 'Profile name is required' }
  const nums: Record<string, number> = {}
  for (const [key, label] of [
    ['offsetXMm', 'Offset X'],
    ['offsetYMm', 'Offset Y'],
    ['scaleXPercent', 'Scale X'],
    ['scaleYPercent', 'Scale Y']
  ] as const) {
    const raw = d[key].trim()
    const n = Number(raw)
    if (raw === '' || !Number.isFinite(n)) return { error: `${label} must be a number` }
    nums[key] = n
  }
  if (Math.abs(nums.offsetXMm) > 30 || Math.abs(nums.offsetYMm) > 30) {
    return { error: 'Offsets must be between −30 mm and +30 mm' }
  }
  if (nums.scaleXPercent < 90 || nums.scaleXPercent > 110 || nums.scaleYPercent < 90 || nums.scaleYPercent > 110) {
    return { error: 'Scale must be between 90% and 110%' }
  }
  return {
    input: {
      name,
      offsetXMm: nums.offsetXMm,
      offsetYMm: nums.offsetYMm,
      scaleXPercent: nums.scaleXPercent,
      scaleYPercent: nums.scaleYPercent
    }
  }
}

function fmtMm(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return `${rounded > 0 ? '+' : ''}${rounded}`
}

function ProfileCard({
  profile,
  canDelete,
  onChanged
}: {
  profile: PrinterProfile
  canDelete: boolean
  onChanged: () => Promise<void>
}) {
  const { toast } = useApp()
  const [draft, setDraft] = useState<ProfileDraft>(() => toDraft(profile))
  const [busy, setBusy] = useState<'save' | 'default' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDraft(toDraft(profile))
  }, [profile])

  const base = useMemo(() => toDraft(profile), [profile])
  const dirty =
    draft.name !== base.name ||
    draft.offsetXMm !== base.offsetXMm ||
    draft.offsetYMm !== base.offsetYMm ||
    draft.scaleXPercent !== base.scaleXPercent ||
    draft.scaleYPercent !== base.scaleYPercent

  function set<K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setError(null)
  }

  async function save() {
    setError(null)
    const parsed = parseDraft(draft)
    if ('error' in parsed) {
      setError(parsed.error)
      return
    }
    setBusy('save')
    try {
      await unwrap(api.profiles.save({ ...parsed.input, id: profile.id }))
      await onChanged()
      toast.success(`Printer profile “${parsed.input.name}” saved`)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function makeDefault() {
    setError(null)
    setBusy('default')
    try {
      await unwrap(api.profiles.setDefault(profile.id))
      await onChanged()
      toast.success(`“${profile.name}” is now the default alignment profile`)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    if (
      !window.confirm(
        `Delete the printer profile “${profile.name}”? Bills already printed with it are unaffected; the profile’s offsets and scaling are simply forgotten.`
      )
    )
      return
    setError(null)
    setBusy('delete')
    try {
      await unwrap(api.profiles.delete(profile.id))
      await onChanged()
      toast.success(`Printer profile “${profile.name}” removed`)
    } catch (err) {
      setError(errMessage(err))
      setBusy(null)
    }
  }

  return (
    <div className={`profile-card${profile.isDefault ? ' active' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="grow">
          <strong>
            {profile.name}{' '}
            {profile.isDefault && (
              <span className="badge badge-green" style={{ marginLeft: 4 }}>
                Default
              </span>
            )}
          </strong>
          <div className="cell-sub">
            Offset {fmtMm(profile.offsetXMm)} mm, {fmtMm(profile.offsetYMm)} mm · scale {profile.scaleXPercent}% × {profile.scaleYPercent}%
          </div>
        </div>
        {!profile.isDefault && (
          <button type="button" className="btn btn-sm" onClick={makeDefault} disabled={busy !== null}>
            <Star /> {busy === 'default' ? 'Setting…' : 'Make default'}
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={remove}
            disabled={busy !== null}
            title="Delete this profile"
          >
            <Trash2 /> Delete
          </button>
        )}
      </div>

      {error && <FormError>{error}</FormError>}

      <div className="form-grid cols-4" style={{ gap: 10 }}>
        <div className="field" style={{ gridColumn: 'span 1', minWidth: 120 }}>
          <label>Name</label>
          <input type="text" value={draft.name} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="field">
          <label>Offset X (mm)</label>
          <input
            type="number"
            step={0.1}
            min={-30}
            max={30}
            value={draft.offsetXMm}
            onChange={(e) => set('offsetXMm', e.target.value)}
            title="Positive moves text right; negative moves it left"
          />
        </div>
        <div className="field">
          <label>Offset Y (mm)</label>
          <input
            type="number"
            step={0.1}
            min={-30}
            max={30}
            value={draft.offsetYMm}
            onChange={(e) => set('offsetYMm', e.target.value)}
            title="Positive moves text down; negative moves it up"
          />
        </div>
        <div className="field">
          <label>Scale X (%)</label>
          <input
            type="number"
            step={0.1}
            min={90}
            max={110}
            value={draft.scaleXPercent}
            onChange={(e) => set('scaleXPercent', e.target.value)}
          />
        </div>
        <div className="field">
          <label>Scale Y (%)</label>
          <input
            type="number"
            step={0.1}
            min={90}
            max={110}
            value={draft.scaleYPercent}
            onChange={(e) => set('scaleYPercent', e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, gridColumn: 'span 3' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={!dirty || busy !== null}>
            <Save /> {busy === 'save' ? 'Saving…' : 'Save profile'}
          </button>
          {dirty && <span className="xsmall muted">Offsets ±30 mm · scale 90–110%</span>}
        </div>
      </div>
    </div>
  )
}

export function PrinterSettings() {
  const { profiles, reloadProfiles, toast } = useApp()
  const [draft, setDraft] = useState<ProfileDraft>({ name: '', offsetXMm: '0', offsetYMm: '0', scaleXPercent: '100', scaleYPercent: '100' })
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [calProfileId, setCalProfileId] = useState<number>(0)
  const [calBusy, setCalBusy] = useState<'print' | 'pdf' | null>(null)

  useEffect(() => {
    if (profiles.length === 0) return
    if (!profiles.some((p) => p.id === calProfileId)) {
      setCalProfileId((profiles.find((p) => p.isDefault) ?? profiles[0]).id)
    }
  }, [profiles, calProfileId])

  async function addProfile() {
    setAddError(null)
    const parsed = parseDraft(draft)
    if ('error' in parsed) {
      setAddError(parsed.error)
      return
    }
    setAddBusy(true)
    try {
      const created = await unwrap(api.profiles.save(parsed.input))
      await reloadProfiles()
      setDraft({ name: '', offsetXMm: '0', offsetYMm: '0', scaleXPercent: '100', scaleYPercent: '100' })
      setCalProfileId(created.id)
      toast.success(`Printer profile “${created.name}” added`)
    } catch (err) {
      setAddError(errMessage(err))
    } finally {
      setAddBusy(false)
    }
  }

  async function runCalibration(action: 'print' | 'pdf') {
    setCalBusy(action)
    try {
      const res: PrintJobResult = await unwrap(api.print.calibration({ action, profileId: calProfileId || null }))
      if (res.canceled) {
        toast.info(action === 'pdf' ? 'PDF save was cancelled' : 'Printing was cancelled')
        return
      }
      if (action === 'pdf') {
        toast.success(res.path ? `Alignment test sheet saved to ${res.path}` : 'Alignment test sheet saved')
      } else {
        toast.success('Sent the alignment test sheet to the printer')
      }
    } catch (err) {
      toast.error(errMessage(err))
    } finally {
      setCalBusy(null)
    }
  }

  const calProfile = profiles.find((p) => p.id === calProfileId) ?? null

  return (
    <div className="settings-section">
      <h2>Printers &amp; alignment</h2>
      <div className="section-sub">
        Every printer feeds a sheet slightly differently. A profile stores a whole-sheet nudge (offset in millimetres) and a small scale correction.
        It is applied only when printing bills — PDFs and on-screen previews always use the exact template. Run a test sheet to measure what your
        printer needs.
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h2>Step 1 · Run an alignment test sheet</h2>
            <div className="sub">
              Print the test sheet on a pre-printed bill and compare where the red marks land against the dashed lines and boxes.
            </div>
          </div>
          <ScanLine size={16} style={{ color: 'var(--muted)' }} />
        </div>
        <div className="card-body">
          <ol className="xsmall muted" style={{ paddingLeft: 18, lineHeight: 1.75, marginBottom: 14 }}>
            <li>Load a pre-printed Vidya Cabs bill sheet into the printer exactly as you would for a real bill.</li>
            <li>
              Choose the profile you want to test (start with <strong>Default</strong>) and click <strong>Print test sheet</strong>. In the system
              print dialog pick the right printer, the 192 × 256 mm paper size and <strong>100% / Actual size</strong> — never “Fit to page”.
            </li>
            <li>
              On the printed sheet, find the red anchor cross for a field like <em>Bill No.</em> If the text sits to the left of the dashed line,
              increase Offset X; if it sits too low, decrease Offset Y. A vertical drift that grows down the page is corrected with Scale Y, and a
              horizontal drift that grows across the page with Scale X.
            </li>
            <li>Enter the corrections in Step 2, save, and print another test sheet until every red mark lines up.</li>
          </ol>
          <div className="row wrap" style={{ gap: 10 }}>
            <div className="field" style={{ minWidth: 220 }}>
              <label htmlFor="cal-profile">Profile to test</label>
              <select id="cal-profile" value={calProfileId} onChange={(e) => setCalProfileId(Number(e.target.value))}>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isDefault ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ alignSelf: 'flex-end', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={() => runCalibration('pdf')} disabled={calBusy !== null}>
                <FileDown /> {calBusy === 'pdf' ? 'Preparing PDF…' : 'Save test sheet PDF'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => runCalibration('print')} disabled={calBusy !== null}>
                <Printer /> {calBusy === 'print' ? 'Opening printer…' : 'Print test sheet'}
              </button>
            </div>
          </div>
          <div className="snapshot-note mt-12">
            {calProfile
              ? `Test sheet for “${calProfile.name}”: offset ${fmtMm(calProfile.offsetXMm)} mm, ${fmtMm(calProfile.offsetYMm)} mm · scale ${calProfile.scaleXPercent}% × ${calProfile.scaleYPercent}%. The same sheet is printed at the bottom of the test page.`
              : 'Choose a profile to test.'}{' '}
            A saved PDF always shows the unadjusted test grid so you can verify the template itself; offsets are only applied when printing.
          </div>
        </div>
      </div>

      <div className="mt-20">
        <div className="form-section-title" style={{ marginTop: 0 }}>
          Step 2 · Alignment profiles
        </div>
        <div className="stack">
          {profiles.map((p) => (
            <ProfileCard key={p.id} profile={p} canDelete={profiles.length > 1} onChanged={reloadProfiles} />
          ))}
        </div>
      </div>

      <div className="card mt-20">
        <div className="card-head">
          <div>
            <h2>Add a profile for another printer</h2>
            <div className="sub">For example “Office laser” for plain-paper replicas and “Bill book inkjet” for the pre-printed sheets.</div>
          </div>
          <Plus size={16} style={{ color: 'var(--muted)' }} />
        </div>
        <div className="card-body">
          <FormError>{addError}</FormError>
          <div className="form-grid cols-4" style={{ gap: 10 }}>
            <div className="field">
              <label>
                Profile name<span className="req">*</span>
              </label>
              <input
                type="text"
                value={draft.name}
                placeholder="e.g. Office laser"
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Offset X (mm)</label>
              <input
                type="number"
                step={0.1}
                min={-30}
                max={30}
                value={draft.offsetXMm}
                onChange={(e) => setDraft((d) => ({ ...d, offsetXMm: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Offset Y (mm)</label>
              <input
                type="number"
                step={0.1}
                min={-30}
                max={30}
                value={draft.offsetYMm}
                onChange={(e) => setDraft((d) => ({ ...d, offsetYMm: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Scale X (%)</label>
              <input
                type="number"
                step={0.1}
                min={90}
                max={110}
                value={draft.scaleXPercent}
                onChange={(e) => setDraft((d) => ({ ...d, scaleXPercent: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Scale Y (%)</label>
              <input
                type="number"
                step={0.1}
                min={90}
                max={110}
                value={draft.scaleYPercent}
                onChange={(e) => setDraft((d) => ({ ...d, scaleYPercent: e.target.value }))}
              />
            </div>
            <div style={{ alignSelf: 'flex-end' }}>
              <button type="button" className="btn btn-primary" onClick={addProfile} disabled={addBusy}>
                <Plus /> {addBusy ? 'Adding…' : 'Add profile'}
              </button>
            </div>
          </div>
        </div>
        <div className="card-foot">
          <div className="row small muted" style={{ gap: 7, alignItems: 'flex-start' }}>
            <Ruler size={14} style={{ marginTop: 2, flex: '0 0 14px' }} />
            <span>
              Need to move an individual field? Use <strong>Print template &amp; alignment</strong> to change the base layout. Use a printer profile
              for the small, whole-sheet shift that belongs to a particular printer.
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
