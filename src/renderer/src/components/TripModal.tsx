import { useMemo, useState } from 'react'
import { AlertTriangle, Plus, Trash2 } from 'lucide-react'
import { todayISO } from '@shared/date'
import { EXTRA_CHARGE_TYPES } from '@shared/defaults'
import { calculateFare, describeBasis, type FareRateConfig } from '@shared/fare'
import { formatRupees } from '@shared/money'
import { pickEffectiveRate } from '@shared/rates'
import type { Client, Rate, Trip, TripExtra, TripInput } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, KmField, Modal, MoneyField, TimeField } from './ui'

interface ExtraDraft {
  description: string
  amountPaise: number | null
  /** True when the charge is not one of the preset types and the description is typed by hand. */
  custom: boolean
}

const EXTRA_TYPE_SET = new Set<string>(EXTRA_CHARGE_TYPES)

function extraDraft(description: string, amountPaise: number | null): ExtraDraft {
  return { description, amountPaise, custom: Boolean(description) && !EXTRA_TYPE_SET.has(description) }
}

interface FormData {
  clients: Client[]
  rates: Rate[]
}

export function TripModal({
  trip,
  defaultClientId,
  onClose,
  onSaved
}: {
  trip: Trip | null
  defaultClientId?: number
  onClose: () => void
  onSaved: (trip: Trip) => void
}) {
  const { boot, toast } = useApp()
  const activeCabs = boot.cabTypes.filter((c) => c.active || c.id === trip?.cabTypeId)
  const activeTripTypes = boot.tripTypes.filter((t) => t.active || t.id === trip?.tripTypeId)

  const { data, loading, error: loadError, reload } = useAsync<FormData>(async () => {
    const [clients, rates] = await Promise.all([unwrap(api.clients.list(true)), unwrap(api.rates.list({}))])
    return { clients, rates }
  }, [])

  const [clientId, setClientId] = useState<number>(trip?.clientId ?? defaultClientId ?? 0)
  const [tripDate, setTripDate] = useState(trip?.tripDate ?? todayISO())
  const [carNo, setCarNo] = useState(trip?.carNo ?? '')
  const [orderFormNo, setOrderFormNo] = useState(trip?.orderFormNo ?? '')
  const [cabTypeId, setCabTypeId] = useState<number>(trip?.cabTypeId ?? activeCabs[0]?.id ?? 0)
  const [tripTypeId, setTripTypeId] = useState<number>(trip?.tripTypeId ?? activeTripTypes[0]?.id ?? 0)
  const [days, setDays] = useState(String(trip?.days ?? 1))
  const [actualKmX100, setActualKmX100] = useState<number | null>(trip ? trip.actualKmX100 : null)
  const [actualMinutes, setActualMinutes] = useState(trip?.actualMinutes ?? 0)
  const [extras, setExtras] = useState<ExtraDraft[]>(
    trip ? trip.extras.map((e) => extraDraft(e.description, e.amountPaise)) : []
  )
  const [overrideOn, setOverrideOn] = useState(Boolean(trip && trip.overrideFarePaise !== null))
  const [overridePaise, setOverridePaise] = useState<number | null>(trip?.overrideFarePaise ?? null)
  const [overrideReason, setOverrideReason] = useState(trip?.overrideReason ?? '')
  const [notes, setNotes] = useState(trip?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const rates = useMemo(() => data?.rates ?? [], [data])
  const clients = data?.clients ?? []

  // An existing trip keeps its saved rate snapshot until its cab or trip type changes.
  const keepSnapshot = Boolean(
    trip && trip.rateSnapshot && trip.cabTypeId === cabTypeId && trip.tripTypeId === tripTypeId
  )
  const picked = useMemo(
    () => pickEffectiveRate(rates, cabTypeId, tripTypeId, clientId),
    [rates, cabTypeId, tripTypeId, clientId]
  )
  const rateConfig: FareRateConfig | null = keepSnapshot ? trip!.rateSnapshot : picked.rate ?? null
  const source: 'client' | 'standard' | 'none' = keepSnapshot ? trip!.rateSnapshot!.source : picked.source
  const basis = rateConfig?.basis ?? 'fixed'
  const hasRate = Boolean(rateConfig)
  const cabTypeName = boot.cabTypes.find((c) => c.id === cabTypeId)?.name ?? 'Cab'
  const tripTypeName = boot.tripTypes.find((t) => t.id === tripTypeId)?.name ?? 'Trip'

  const daysNum = Math.max(1, Math.trunc(Number(days) || 1))
  const km = actualKmX100 ?? 0
  const minutes = actualMinutes ?? 0
  const effectiveOverrideOn = overrideOn || !hasRate
  const overrideValue = effectiveOverrideOn ? overridePaise : null

  const calcExtras: TripExtra[] = useMemo(
    () =>
      extras
        .map((e) => ({ description: e.description.trim(), amountPaise: Math.max(0, e.amountPaise ?? 0) }))
        .filter((e) => e.description || e.amountPaise > 0),
    [extras]
  )

  const breakdown = useMemo(() => {
    if (!rateConfig) return null
    return calculateFare(rateConfig, {
      days: daysNum,
      actualKmX100: km,
      actualMinutes: minutes,
      extras: calcExtras,
      overrideFarePaise: overrideValue
    })
  }, [rateConfig, daysNum, km, minutes, calcExtras, overrideValue])

  const manualLines = calcExtras.filter((e) => e.amountPaise > 0)
  const computedFare = breakdown ? breakdown.computedFarePaise : manualLines.reduce((s, l) => s + l.amountPaise, 0)
  const finalFare = breakdown ? breakdown.farePaise : effectiveOverrideOn ? overridePaise ?? 0 : 0

  function addExtra() {
    setExtras((list) => [...list, { description: '', amountPaise: null, custom: false }])
  }

  function updateExtra(index: number, patch: Partial<ExtraDraft>) {
    setExtras((list) => list.map((e, i) => (i === index ? { ...e, ...patch } : e)))
  }

  function removeExtra(index: number) {
    setExtras((list) => list.filter((_, i) => i !== index))
  }

  async function handleSave() {
    setError(null)
    if (trip?.billId) return setError(`This trip is already billed on ${trip.billNo ?? 'a bill'}. Cancel that bill first to edit it.`)
    if (!clientId) return setError('Choose a client')
    if (!tripDate) return setError('Trip date is required')
    if (!carNo.trim()) return setError('Car number is required')
    if (!orderFormNo.trim()) return setError('Order form number is required')
    if (!cabTypeId || !tripTypeId) return setError('Choose a cab type and trip type')
    if (!Number.isInteger(Number(days)) || Number(days) < 1) return setError('Days must be at least 1')
    if (actualKmX100 === null && (basis === 'package' || basis === 'per_km')) {
      return setError('Enter the actual kilometres run')
    }
    if (extras.some((e) => e.description.trim() && !((e.amountPaise ?? 0) > 0))) {
      return setError('Enter an amount for each extra charge')
    }
    if (extras.some((e) => (e.amountPaise ?? 0) > 0 && !e.description.trim())) {
      return setError('Choose the extra charge type, or describe the other charge')
    }
    if (effectiveOverrideOn) {
      if (overridePaise === null) {
        return setError(hasRate ? 'Enter the overridden fare amount' : 'Enter the manual fare amount')
      }
      if (!overrideReason.trim()) {
        return setError('A reason is required when overriding the fare')
      }
    }
    const cleanedExtras: TripExtra[] = extras
      .map((e) => ({ description: e.description.trim(), amountPaise: e.amountPaise ?? 0 }))
      .filter((e) => e.description || e.amountPaise > 0)

    const input: TripInput = {
      id: trip?.id,
      clientId,
      tripDate,
      carNo,
      orderFormNo,
      cabTypeId,
      tripTypeId,
      days: daysNum,
      actualKmX100: km,
      actualMinutes: minutes,
      extras: cleanedExtras,
      overrideFarePaise: effectiveOverrideOn ? overridePaise : null,
      overrideReason: effectiveOverrideOn ? overrideReason.trim() : '',
      notes: notes.trim()
    }
    setBusy(true)
    try {
      const saved = await unwrap(api.trips.save(input))
      toast.success(trip ? `Trip ${saved.orderFormNo} updated` : `Trip ${saved.orderFormNo} added — ${formatRupees(saved.farePaise)}`)
      onSaved(saved)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const sourceBadge =
    source === 'client' ? (
      <span className="badge badge-green">Client-specific rate</span>
    ) : source === 'standard' ? (
      <span className="badge badge-blue">Standard rate</span>
    ) : (
      <span className="badge badge-red">No rate card</span>
    )

  return (
    <Modal
      title={trip ? `Edit trip ${trip.orderFormNo}` : 'Add trip'}
      sub="Fares are calculated from the effective rate card and saved with the trip as a snapshot."
      size="xl"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <div className="left small muted">
            {hasRate
              ? 'The rate used for this trip is stored on the trip. Later rate-card changes will not alter it.'
              : 'No rate card exists for this combination — a manual fare with a reason is required.'}
          </div>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={busy || loading || Boolean(trip?.billId)}
          >
            {busy ? 'Saving…' : trip ? 'Save changes' : 'Add trip'}
          </button>
        </>
      }
    >
      {loading && !data ? (
        <div className="loading-block">
          <span className="spinner" /> Loading clients and rate cards…
        </div>
      ) : loadError && !data ? (
        <div className="form-error">
          {loadError}{' '}
          <button className="link-btn" onClick={reload}>
            Try again
          </button>
        </div>
      ) : (
        <div className="trip-form-grid">
          <div>
            <FormError>{error}</FormError>
            {clients.length === 0 && (
              <div className="form-error">Add a client before recording a trip.</div>
            )}
            <div className="form-grid">
              <div className="field span-2">
                <label>
                  Client<span className="req">*</span>
                </label>
                <select value={clientId} onChange={(e) => setClientId(Number(e.target.value))}>
                  <option value={0}>Choose a client…</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id} disabled={!c.active && c.id !== clientId}>
                      {c.name}
                      {!c.active ? ' (archived)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>
                  Trip date<span className="req">*</span>
                </label>
                <input type="date" value={tripDate} onChange={(e) => setTripDate(e.target.value)} />
              </div>
              <div className="field">
                <label>
                  Days<span className="req">*</span>
                </label>
                <input type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
                <div className="hint">Multi-day trips multiply the base fare and bata.</div>
              </div>
              <div className="field">
                <label>
                  Car number<span className="req">*</span>
                </label>
                <input
                  type="text"
                  value={carNo}
                  placeholder="e.g. TN09CJ7557"
                  onChange={(e) => setCarNo(e.target.value.toUpperCase())}
                />
              </div>
              <div className="field">
                <label>
                  Order form number<span className="req">*</span>
                </label>
                <input
                  type="text"
                  value={orderFormNo}
                  placeholder="e.g. AD03169"
                  onChange={(e) => setOrderFormNo(e.target.value.toUpperCase())}
                />
              </div>
              <div className="field">
                <label>
                  Cab type<span className="req">*</span>
                </label>
                <select value={cabTypeId} onChange={(e) => setCabTypeId(Number(e.target.value))}>
                  {activeCabs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>
                  Trip type<span className="req">*</span>
                </label>
                <select value={tripTypeId} onChange={(e) => setTripTypeId(Number(e.target.value))}>
                  {activeTripTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-section-title">Usage</div>
            {basis === 'fixed' && (
              <div className="snapshot-note">
                This rate is a <strong>fixed fare</strong> per day, so kilometres and hours are not needed.
              </div>
            )}
            <div className="form-grid">
              {(basis === 'package' || basis === 'per_km') && (
                <KmField
                  label="Actual kilometres run"
                  valueX100={actualKmX100}
                  onChange={setActualKmX100}
                  hint={
                    rateConfig && rateConfig.includedKmX100 > 0
                      ? `Package includes ${(rateConfig.includedKmX100 * daysNum) / 100} km.`
                      : rateConfig && rateConfig.minKmPerDayX100 > 0
                        ? `Minimum billed ${(rateConfig.minKmPerDayX100 * daysNum) / 100} km.`
                        : undefined
                  }
                />
              )}
              {(basis === 'package' || basis === 'per_hour') && (
                <TimeField
                  label="Actual hours"
                  valueMinutes={minutes}
                  onChange={(m) => setActualMinutes(m ?? 0)}
                  hint={
                    rateConfig && rateConfig.includedMinutes > 0
                      ? `Package includes ${Math.floor((rateConfig.includedMinutes * daysNum) / 60)}h ${(rateConfig.includedMinutes * daysNum) % 60}m.`
                      : rateConfig && rateConfig.minMinutes > 0
                        ? `Minimum billed ${Math.floor(rateConfig.minMinutes / 60)}h ${rateConfig.minMinutes % 60}m.`
                        : undefined
                  }
                />
              )}
            </div>

            <div className="form-section-title">Extra charges</div>
            {extras.length === 0 && <div className="snapshot-note mb-8">No extras added.</div>}
            {extras.map((extra, i) => (
              <div className="extra-row" key={i}>
                <div className="extra-desc">
                  <select
                    value={extra.custom ? '__other' : extra.description}
                    aria-label="Extra charge type"
                    onChange={(e) => {
                      const value = e.target.value
                      if (value === '__other') updateExtra(i, { custom: true, description: '' })
                      else updateExtra(i, { custom: false, description: value })
                    }}
                  >
                    <option value="">Select charge</option>
                    {EXTRA_CHARGE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                    <option value="__other">Other charge…</option>
                  </select>
                  {extra.custom && (
                    <input
                      type="text"
                      value={extra.description}
                      placeholder="Describe the charge, e.g. Border tax"
                      onChange={(e) => updateExtra(i, { description: e.target.value })}
                    />
                  )}
                </div>
                <MoneyField
                  valuePaise={extra.amountPaise ?? 0}
                  onChange={(v) => updateExtra(i, { amountPaise: v })}
                />
                <button
                  type="button"
                  className="btn btn-icon btn-ghost"
                  title="Remove extra"
                  onClick={() => removeExtra(i)}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <button type="button" className="btn btn-sm" onClick={addExtra}>
              <Plus /> Add extra charge
            </button>

            <div className="form-section-title">Manual fare override</div>
            {!hasRate && (
              <div className="calibration-note mb-12">
                <strong>No rate card</strong> is set for this cab type and trip type for the selected client. Enter the fare you
                agreed with the client and a reason. It is saved with the trip as a manual fare.
              </div>
            )}
            <label className="check-row mb-12">
              <input
                type="checkbox"
                checked={effectiveOverrideOn}
                disabled={!hasRate}
                onChange={(e) => setOverrideOn(e.target.checked)}
              />
              <span>
                Charge a different amount than the calculated fare
                {hasRate && breakdown ? ` (calculated ${formatRupees(breakdown.computedFarePaise)})` : ''}
              </span>
            </label>
            {effectiveOverrideOn && (
              <div className="form-grid">
                <MoneyField
                  label={hasRate ? 'Overridden fare' : 'Manual fare'}
                  valuePaise={overridePaise}
                  onChange={setOverridePaise}
                  required
                />
                <div className="field">
                  <label>
                    Reason for override<span className="req">*</span>
                  </label>
                  <input
                    type="text"
                    value={overrideReason}
                    placeholder="e.g. Flat rate agreed with client"
                    onChange={(e) => setOverrideReason(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="form-section-title">Notes</div>
            <input
              type="text"
              value={notes}
              placeholder="Internal note (not printed on the bill)"
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="stack" style={{ gap: 12 }}>
            <div className="trip-total-box">
              <div className="row-between mb-8">
                <span className="xsmall bold muted" style={{ letterSpacing: '0.08em' }}>
                  FARE FOR THIS TRIP
                </span>
                {sourceBadge}
              </div>
              <div className="amount">{formatRupees(finalFare)}</div>
              {rateConfig && (
                <div className="snapshot-note mt-8">
                  {cabTypeName} · {tripTypeName}
                  <br />
                  {describeBasis(rateConfig)}
                  {keepSnapshot ? ' · saved with this trip' : source === 'client' ? ' · client override' : ''}
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-head" style={{ padding: '12px 14px' }}>
                <h3 style={{ fontSize: 13 }}>Fare breakdown</h3>
              </div>
              <div className="card-body" style={{ padding: '10px 14px 14px' }}>
                {!rateConfig && (
                  <div className="small muted row" style={{ gap: 6, alignItems: 'flex-start' }}>
                    <AlertTriangle size={14} style={{ marginTop: 2, color: 'var(--amber)', flex: '0 0 14px' }} />
                    <span>No rate card found, so no breakdown can be calculated. Extras and the manual fare are charged as entered.</span>
                  </div>
                )}
                {rateConfig && breakdown && breakdown.lines.length === 0 && (
                  <div className="small muted">No charges yet — enter usage or choose a rate.</div>
                )}
                {rateConfig &&
                  breakdown &&
                  breakdown.lines.map((line, i) => (
                    <div className="breakdown-line" key={i}>
                      <div>
                        <div className="lbl">{line.label}</div>
                        {line.detail && <div className="detail">{line.detail}</div>}
                      </div>
                      <div className="nowrap">{formatRupees(line.amountPaise)}</div>
                    </div>
                  ))}
                {!rateConfig &&
                  manualLines.map((line, i) => (
                    <div className="breakdown-line" key={i}>
                      <div className="lbl">{line.description || 'Extra charge'}</div>
                      <div className="nowrap">{formatRupees(line.amountPaise)}</div>
                    </div>
                  ))}
                {rateConfig && breakdown && (
                  <>
                    <div className="breakdown-line total">
                      <div>Calculated fare</div>
                      <div className="nowrap">{formatRupees(breakdown.computedFarePaise)}</div>
                    </div>
                    {breakdown.isOverride && (
                      <div className="breakdown-line" style={{ color: 'var(--accent-dark)', fontWeight: 700 }}>
                        <div>Overridden fare charged</div>
                        <div className="nowrap">{formatRupees(breakdown.farePaise)}</div>
                      </div>
                    )}
                  </>
                )}
                {!rateConfig && (
                  <div className="breakdown-line total">
                    <div>Manual fare charged</div>
                    <div className="nowrap">{formatRupees(effectiveOverrideOn ? overridePaise ?? 0 : 0)}</div>
                  </div>
                )}
              </div>
            </div>

            <div className="snapshot-note">
              {trip?.billId ? (
                <>
                  This trip is billed on <strong>{trip.billNo}</strong>. Cancel that bill before editing it.
                </>
              ) : (
                <>
                  {trip ? 'Saving recalculates the fare with the rate shown above.' : 'Saved trips keep this rate even if the rate card changes later.'}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
