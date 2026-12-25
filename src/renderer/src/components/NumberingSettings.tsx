import { useState } from 'react'
import { Car, Hash, Plus, Save, Tags } from 'lucide-react'
import type { BillSequence, CabType, TripType } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { ErrorBlock, FormError, LoadingBlock } from './ui'

/* ----------------------------------------------------------- Bill numbering */

function BillNumbering() {
  const { boot, refresh, toast } = useApp()
  const seqState = useAsync<BillSequence[]>(() => unwrap(api.settings.sequences()), [])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [busyFy, setBusyFy] = useState<string | null>(null)
  const [newFy, setNewFy] = useState('')
  const [newSeq, setNewSeq] = useState('1')
  const [error, setError] = useState<string | null>(null)

  const sequences = seqState.data ?? []
  const current = boot.currentSequence

  async function saveRow(fy: string, raw: string | number) {
    setError(null)
    const next = Number(raw)
    if (!Number.isInteger(next) || next < 1 || next > 99999) {
      setError('Next bill number must be a whole number between 1 and 99999')
      return
    }
    setBusyFy(fy)
    try {
      const list = await unwrap(api.settings.setSequence(fy, next))
      seqState.setData(list)
      setEdits((prev) => {
        const copy = { ...prev }
        delete copy[fy]
        return copy
      })
      await refresh()
      toast.success(`Next bill number for ${fy} set to ${String(next).padStart(4, '0')}/${fy}`)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusyFy(null)
    }
  }

  async function addFy() {
    setError(null)
    const fy = newFy.trim()
    if (!/^\d{4}-\d{4}$/.test(fy) || Number(fy.slice(5)) !== Number(fy.slice(0, 4)) + 1) {
      setError('Financial year must look like 2027-2028')
      return
    }
    if (sequences.some((s) => s.fy === fy)) {
      setError(`${fy} already has a number series — edit its next number in the list below`)
      return
    }
    const next = Number(newSeq)
    if (!Number.isInteger(next) || next < 1 || next > 99999) {
      setError('Next bill number must be a whole number between 1 and 99999')
      return
    }
    setBusyFy(fy)
    try {
      const list = await unwrap(api.settings.setSequence(fy, next))
      seqState.setData(list)
      setNewFy('')
      setNewSeq('1')
      await refresh()
      toast.success(`Number series for ${fy} now starts at ${String(next).padStart(4, '0')}/${fy}`)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusyFy(null)
    }
  }

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Bill numbering</h2>
          <div className="sub">
            One series per financial year (April–March), formatted <span className="mono">0061/2026-2027</span>. Numbers only ever move
            forward — they are never reused, even for cancelled bills.
          </div>
        </div>
        <Hash size={16} style={{ color: 'var(--muted)' }} />
      </div>
      <div className="card-body">
        <FormError>{error}</FormError>
        <div className="calibration-note mb-16">
          <strong>Continuing from your existing bill book:</strong> the series is seeded so that after{' '}
          <strong className="mono">0060/2026-2027</strong> the next bill is <strong className="mono">0061/2026-2027</strong>. The current
          financial year is <strong>{current.fy}</strong> and its next bill will be{' '}
          <strong className="mono">
            {String(current.nextSeq).padStart(4, '0')}/{current.fy}
          </strong>
          .
        </div>

        {seqState.loading && !seqState.data && <LoadingBlock label="Loading number series…" />}
        {seqState.error && !seqState.data && <ErrorBlock message={seqState.error} onRetry={seqState.reload} />}
        {seqState.data &&
          sequences.map((s) => {
            const value = edits[s.fy] ?? String(s.nextSeq)
            const dirty = value.trim() !== String(s.nextSeq)
            return (
              <div className="sequence-row" key={s.fy}>
                <div style={{ minWidth: 150 }}>
                  <div className="bold">
                    FY {s.fy}{' '}
                    {s.fy === current.fy && (
                      <span className="badge badge-green" style={{ marginLeft: 4 }}>
                        Current
                      </span>
                    )}
                  </div>
                  <div className="cell-sub">
                    Last used: {s.lastSeq > 0 ? `${String(s.lastSeq).padStart(4, '0')}/${s.fy}` : 'none yet'}
                  </div>
                </div>
                <div className="grow" />
                <label className="small muted" htmlFor={`seq-${s.fy}`}>
                  Next bill
                </label>
                <div className="input-suffix" style={{ width: 190 }}>
                  <input
                    id={`seq-${s.fy}`}
                    type="text"
                    inputMode="numeric"
                    className="mono"
                    value={value}
                    onChange={(e) => setEdits((prev) => ({ ...prev, [s.fy]: e.target.value.replace(/[^\d]/g, '') }))}
                  />
                  <span className="suffix">/ {s.fy}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!dirty || busyFy === s.fy}
                  onClick={() => saveRow(s.fy, value)}
                >
                  <Save /> {busyFy === s.fy ? 'Saving…' : 'Save'}
                </button>
                <div className="xsmall muted" style={{ flexBasis: '100%' }}>
                  Preview: <strong className="mono ink">{String(Number(value) || 0).padStart(4, '0')}/{s.fy}</strong>
                </div>
              </div>
            )
          })}

        <div className="form-section-title">Start a new financial year series</div>
        <div className="row wrap" style={{ gap: 10 }}>
          <div className="field" style={{ width: 170 }}>
            <label>Financial year</label>
            <input type="text" className="mono" value={newFy} placeholder="2027-2028" onChange={(e) => setNewFy(e.target.value)} />
          </div>
          <div className="field" style={{ width: 150 }}>
            <label>First bill number</label>
            <input
              type="text"
              inputMode="numeric"
              className="mono"
              value={newSeq}
              onChange={(e) => setNewSeq(e.target.value.replace(/[^\d]/g, ''))}
            />
          </div>
          <button type="button" className="btn" style={{ alignSelf: 'flex-end' }} onClick={addFy} disabled={busyFy !== null}>
            <Plus /> Add series
          </button>
        </div>
        <div className="snapshot-note mt-12">
          A series is also created automatically the first time you issue a bill dated in a new financial year; the next number is shown in
          New bill and on the dashboard. Bills from a past year stay on their original series.
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------- Cab types & trip types */

function CabTypesCard() {
  const { boot, refresh, toast } = useApp()
  const [edits, setEdits] = useState<Record<number, { name: string; notes: string; active: boolean }>>({})
  const [newName, setNewName] = useState('')
  const [newNotes, setNewNotes] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function draftFor(c: CabType) {
    return edits[c.id] ?? { name: c.name, notes: c.notes, active: c.active }
  }

  async function save(c: CabType) {
    setError(null)
    const draft = draftFor(c)
    if (!draft.name.trim()) {
      setError('Cab type name is required')
      return
    }
    setBusy(`cab-${c.id}`)
    try {
      await unwrap(api.cabTypes.save({ id: c.id, name: draft.name, notes: draft.notes, active: draft.active }))
      setEdits((prev) => {
        const copy = { ...prev }
        delete copy[c.id]
        return copy
      })
      await refresh()
      toast.success(`Cab type “${draft.name.trim()}” saved`)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function add() {
    setError(null)
    if (!newName.trim()) {
      setError('Enter a name for the new cab type')
      return
    }
    setBusy('cab-new')
    try {
      await unwrap(api.cabTypes.save({ name: newName, notes: newNotes }))
      setNewName('')
      setNewNotes('')
      await refresh()
      toast.success('Cab type added')
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="card mt-16">
      <div className="card-head">
        <div>
          <h2>Cab types</h2>
          <div className="sub">The vehicle categories offered when recording a trip; rates are set per cab type and trip type.</div>
        </div>
        <Car size={16} style={{ color: 'var(--muted)' }} />
      </div>
      <div className="card-body">
        <FormError>{error}</FormError>
        {boot.cabTypes.map((c) => {
          const draft = draftFor(c)
          const dirty = draft.name !== c.name || draft.notes !== c.notes || draft.active !== c.active
          return (
            <div className="type-row" key={c.id}>
              <input
                type="text"
                value={draft.name}
                aria-label={`Cab type name ${c.name}`}
                onChange={(e) => setEdits((prev) => ({ ...prev, [c.id]: { ...draft, name: e.target.value } }))}
              />
              <input
                type="text"
                value={draft.notes}
                placeholder="Notes (optional), e.g. 4 seater sedan"
                aria-label={`Cab type notes ${c.name}`}
                onChange={(e) => setEdits((prev) => ({ ...prev, [c.id]: { ...draft, notes: e.target.value } }))}
              />
              <label className="check-row nowrap" title="Inactive cab types are hidden for new trips; past trips are unchanged">
                <input
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) => setEdits((prev) => ({ ...prev, [c.id]: { ...draft, active: e.target.checked } }))}
                />
                <span className="small">Active</span>
              </label>
              <button type="button" className="btn btn-sm" disabled={!dirty || busy === `cab-${c.id}`} onClick={() => save(c)}>
                {busy === `cab-${c.id}` ? 'Saving…' : 'Save'}
              </button>
            </div>
          )
        })}
        <div className="type-row type-row-new">
          <input
            type="text"
            value={newName}
            placeholder="New cab type, e.g. Tempo Traveller"
            aria-label="New cab type name"
            onChange={(e) => setNewName(e.target.value)}
          />
          <input
            type="text"
            value={newNotes}
            placeholder="Notes (optional)"
            aria-label="New cab type notes"
            onChange={(e) => setNewNotes(e.target.value)}
          />
          <span />
          <button type="button" className="btn btn-sm btn-primary" onClick={add} disabled={busy === 'cab-new' || !newName.trim()}>
            <Plus /> Add
          </button>
        </div>
        <div className="snapshot-note mt-12">
          Deactivating a type keeps it on existing trips and bills but hides it when recording new trips. Renaming updates how the type is
          labelled everywhere; saved trips keep the rate snapshot they were priced with.
        </div>
      </div>
    </div>
  )
}

function TripTypesCard() {
  const { boot, refresh, toast } = useApp()
  const [edits, setEdits] = useState<Record<number, { name: string; active: boolean }>>({})
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function draftFor(t: TripType) {
    return edits[t.id] ?? { name: t.name, active: t.active }
  }

  async function save(t: TripType) {
    setError(null)
    const draft = draftFor(t)
    if (!draft.name.trim()) {
      setError('Trip type name is required')
      return
    }
    setBusy(`trip-${t.id}`)
    try {
      await unwrap(api.tripTypes.save({ id: t.id, name: draft.name, active: draft.active }))
      setEdits((prev) => {
        const copy = { ...prev }
        delete copy[t.id]
        return copy
      })
      await refresh()
      toast.success(`Trip type “${draft.name.trim()}” saved`)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function add() {
    setError(null)
    if (!newName.trim()) {
      setError('Enter a name for the new trip type')
      return
    }
    setBusy('trip-new')
    try {
      await unwrap(api.tripTypes.save({ name: newName }))
      setNewName('')
      await refresh()
      toast.success('Trip type added')
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="card mt-16">
      <div className="card-head">
        <div>
          <h2>Trip types</h2>
          <div className="sub">How a trip is priced — for example a fixed local trip, a package, per-km or per-hour.</div>
        </div>
        <Tags size={16} style={{ color: 'var(--muted)' }} />
      </div>
      <div className="card-body">
        <FormError>{error}</FormError>
        {boot.tripTypes.map((t) => {
          const draft = draftFor(t)
          const dirty = draft.name !== t.name || draft.active !== t.active
          return (
            <div className="type-row" key={t.id}>
              <input
                type="text"
                value={draft.name}
                aria-label={`Trip type name ${t.name}`}
                onChange={(e) => setEdits((prev) => ({ ...prev, [t.id]: { ...draft, name: e.target.value } }))}
              />
              <label className="check-row nowrap" title="Inactive trip types are hidden for new trips">
                <input
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) => setEdits((prev) => ({ ...prev, [t.id]: { ...draft, active: e.target.checked } }))}
                />
                <span className="small">Active</span>
              </label>
              <button type="button" className="btn btn-sm" disabled={!dirty || busy === `trip-${t.id}`} onClick={() => save(t)}>
                {busy === `trip-${t.id}` ? 'Saving…' : 'Save'}
              </button>
            </div>
          )
        })}
        <div className="type-row type-row-new">
          <input
            type="text"
            value={newName}
            placeholder="New trip type, e.g. Airport transfer"
            aria-label="New trip type name"
            onChange={(e) => setNewName(e.target.value)}
          />
          <span />
          <button type="button" className="btn btn-sm btn-primary" onClick={add} disabled={busy === 'trip-new' || !newName.trim()}>
            <Plus /> Add
          </button>
        </div>
      </div>
    </div>
  )
}

export function NumberingSettings() {
  return (
    <div className="settings-section">
      <h2>Numbering &amp; lists</h2>
      <div className="section-sub">
        Control where bill numbers continue and maintain the cab types and trip types used when recording trips. Receipt numbers follow their own
        series and are never reused either.
      </div>
      <BillNumbering />
      <CabTypesCard />
      <TripTypesCard />
    </div>
  )
}
