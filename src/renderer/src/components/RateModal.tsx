import { useState } from 'react'
import { describeBasis } from '@shared/fare'
import { BASIS_LABELS, type Client, type PricingBasis, type Rate, type RateInput } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, KmField, Modal, MoneyField, TimeField } from './ui'

export function RateModal({
  rate,
  presetCabTypeId,
  presetTripTypeId,
  presetClientId,
  onClose,
  onSaved
}: {
  rate: Rate | null
  presetCabTypeId?: number
  presetTripTypeId?: number
  presetClientId?: number | null
  onClose: () => void
  onSaved: (rate: Rate) => void
}) {
  const { boot, toast } = useApp()
  const cabs = boot.cabTypes.filter((c) => c.active || c.id === rate?.cabTypeId)
  const tripTypes = boot.tripTypes.filter((t) => t.active || t.id === rate?.tripTypeId)

  const clientsState = useAsync<Client[]>(() => unwrap(api.clients.list(true)), [])
  const clients = (clientsState.data ?? []).filter((c) => c.active || c.id === rate?.clientId)

  const [cabTypeId, setCabTypeId] = useState(rate?.cabTypeId ?? presetCabTypeId ?? cabs[0]?.id ?? 0)
  const [tripTypeId, setTripTypeId] = useState(rate?.tripTypeId ?? presetTripTypeId ?? tripTypes[0]?.id ?? 0)
  const [clientId, setClientId] = useState(rate?.clientId ?? presetClientId ?? 0)
  const [basis, setBasis] = useState<PricingBasis>(rate?.basis ?? 'fixed')

  const [baseFarePaise, setBaseFarePaise] = useState<number | null>(rate?.baseFarePaise ?? null)
  const [includedKmX100, setIncludedKmX100] = useState<number | null>(rate?.includedKmX100 ?? null)
  const [includedMinutes, setIncludedMinutes] = useState(rate?.includedMinutes ?? 0)
  const [extraKmRatePaise, setExtraKmRatePaise] = useState<number | null>(rate?.extraKmRatePaise ?? 0)
  const [extraHourRatePaise, setExtraHourRatePaise] = useState<number | null>(rate?.extraHourRatePaise ?? 0)
  const [perKmRatePaise, setPerKmRatePaise] = useState<number | null>(rate?.perKmRatePaise ?? null)
  const [minKmPerDayX100, setMinKmPerDayX100] = useState<number | null>(rate?.minKmPerDayX100 ?? null)
  const [perHourRatePaise, setPerHourRatePaise] = useState<number | null>(rate?.perHourRatePaise ?? null)
  const [minMinutes, setMinMinutes] = useState(rate?.minMinutes ?? 0)
  const [driverBataPaise, setDriverBataPaise] = useState<number | null>(rate?.driverBataPaise ?? 0)
  const [nightChargePaise, setNightChargePaise] = useState<number | null>(rate?.nightChargePaise ?? 0)
  const [active, setActive] = useState(rate?.active ?? true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const preview =
    basis === 'fixed'
      ? baseFarePaise
        ? `Fixed fare ₹${(baseFarePaise / 100).toFixed(2)} per day`
        : 'Enter the fixed fare'
      : basis === 'package'
        ? baseFarePaise
          ? describeBasis({
              basis,
              baseFarePaise,
              includedKmX100: includedKmX100 ?? 0,
              includedMinutes,
              extraKmRatePaise: extraKmRatePaise ?? 0,
              extraHourRatePaise: extraHourRatePaise ?? 0,
              perKmRatePaise: 0,
              minKmPerDayX100: 0,
              perHourRatePaise: 0,
              minMinutes: 0,
              driverBataPaise: 0,
              nightChargePaise: 0
            })
          : 'Enter the package base fare'
        : basis === 'per_km'
          ? perKmRatePaise
            ? `₹${(perKmRatePaise / 100).toFixed(2)}/km · minimum ${(minKmPerDayX100 ?? 0) / 100} km/day`
            : 'Enter the per-km rate'
          : perHourRatePaise
            ? `₹${(perHourRatePaise / 100).toFixed(2)}/hour · minimum ${Math.floor(minMinutes / 60)}h ${minMinutes % 60}m`
            : 'Enter the per-hour rate'

  async function handleSave() {
    setError(null)
    if (!cabTypeId || !tripTypeId) return setError('Choose a cab type and trip type')
    if (basis === 'fixed' || basis === 'package') {
      if (baseFarePaise === null || baseFarePaise <= 0) return setError('Enter a base fare greater than zero')
    }
    if (basis === 'per_km' && (perKmRatePaise === null || perKmRatePaise <= 0)) {
      return setError('Enter a per-km rate greater than zero')
    }
    if (basis === 'per_hour' && (perHourRatePaise === null || perHourRatePaise <= 0)) {
      return setError('Enter a per-hour rate greater than zero')
    }
    const input: RateInput = {
      id: rate?.id,
      cabTypeId,
      tripTypeId,
      clientId: clientId === 0 ? null : clientId,
      basis,
      baseFarePaise: basis === 'fixed' || basis === 'package' ? baseFarePaise ?? 0 : 0,
      includedKmX100: basis === 'package' ? includedKmX100 ?? 0 : 0,
      includedMinutes: basis === 'package' ? includedMinutes : 0,
      extraKmRatePaise: basis === 'package' ? extraKmRatePaise ?? 0 : 0,
      extraHourRatePaise: basis === 'package' ? extraHourRatePaise ?? 0 : 0,
      perKmRatePaise: basis === 'per_km' ? perKmRatePaise ?? 0 : 0,
      minKmPerDayX100: basis === 'per_km' ? minKmPerDayX100 ?? 0 : 0,
      perHourRatePaise: basis === 'per_hour' ? perHourRatePaise ?? 0 : 0,
      minMinutes: basis === 'per_hour' ? minMinutes : 0,
      driverBataPaise: driverBataPaise ?? 0,
      nightChargePaise: nightChargePaise ?? 0,
      active
    }
    setBusy(true)
    try {
      const saved = await unwrap(api.rates.save(input))
      toast.success(
        rate
          ? `Rate for ${saved.cabTypeName} · ${saved.tripTypeName} updated`
          : `Rate added for ${saved.cabTypeName} · ${saved.tripTypeName}`
      )
      onSaved(saved)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const clientName = clients.find((c) => c.id === clientId)?.name

  return (
    <Modal
      title={rate ? 'Edit rate' : 'Add rate'}
      sub="A client-specific rate overrides the standard rate only for the selected cab type and trip type."
      size="lg"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <div className="left small muted">{preview}</div>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={busy}>
            {busy ? 'Saving…' : rate ? 'Save changes' : 'Add rate'}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>
      <div className="form-grid cols-3">
        <div className="field">
          <label>
            Cab type<span className="req">*</span>
          </label>
          <select value={cabTypeId} onChange={(e) => setCabTypeId(Number(e.target.value))}>
            {cabs.map((c) => (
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
            {tripTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Applies to</label>
          <select value={clientId} onChange={(e) => setClientId(Number(e.target.value))}>
            <option value={0}>Standard rate — all clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                Custom: {c.name}
                {!c.active ? ' (archived)' : ''}
              </option>
            ))}
          </select>
          <div className="hint">
            {clientId === 0
              ? 'Fallback for any client without a custom rate.'
              : `Overrides the standard rate for ${clientName ?? 'this client'} only.`}
          </div>
        </div>
      </div>

      <div className="form-section-title">Pricing</div>
      <div className="form-grid">
        <div className="field">
          <label>Pricing basis</label>
          <select value={basis} onChange={(e) => setBasis(e.target.value as PricingBasis)}>
            {(Object.keys(BASIS_LABELS) as PricingBasis[]).map((b) => (
              <option key={b} value={b}>
                {BASIS_LABELS[b]}
              </option>
            ))}
          </select>
        </div>
        <div />

        {basis === 'fixed' && (
          <MoneyField
            label="Fixed fare per day"
            valuePaise={baseFarePaise}
            onChange={setBaseFarePaise}
            required
            hint="Charged once per trip day."
          />
        )}

        {basis === 'package' && (
          <>
            <MoneyField label="Package base fare" valuePaise={baseFarePaise} onChange={setBaseFarePaise} required hint="Per day." />
            <KmField label="Included kilometres" valueX100={includedKmX100} onChange={setIncludedKmX100} hint="Per day." />
            <TimeField
              label="Included hours"
              valueMinutes={includedMinutes}
              onChange={(m) => setIncludedMinutes(m ?? 0)}
              hint="Per day, e.g. 08:00 for an 8h/80km package."
            />
            <MoneyField
              label="Extra km rate"
              valuePaise={extraKmRatePaise}
              onChange={setExtraKmRatePaise}
              suffix="₹/km"
              hint="Charged for each km beyond the included km."
            />
            <MoneyField
              label="Extra hour rate"
              valuePaise={extraHourRatePaise}
              onChange={setExtraHourRatePaise}
              suffix="₹/hr"
              hint="Charged for time beyond the included hours."
            />
          </>
        )}

        {basis === 'per_km' && (
          <>
            <MoneyField label="Rate per kilometre" valuePaise={perKmRatePaise} onChange={setPerKmRatePaise} required suffix="₹/km" />
            <KmField
              label="Minimum km per day"
              valueX100={minKmPerDayX100}
              onChange={setMinKmPerDayX100}
              hint="Actual km above this minimum are billed."
            />
          </>
        )}

        {basis === 'per_hour' && (
          <>
            <MoneyField label="Rate per hour" valuePaise={perHourRatePaise} onChange={setPerHourRatePaise} required suffix="₹/hr" />
            <TimeField
              label="Minimum billed time"
              valueMinutes={minMinutes}
              onChange={(m) => setMinMinutes(m ?? 0)}
              hint="e.g. 04:00 for a 4-hour minimum."
            />
          </>
        )}
      </div>

      <div className="form-section-title">Additional charges</div>
      <div className="form-grid cols-3">
        <MoneyField
          label="Driver bata (per day)"
          valuePaise={driverBataPaise}
          onChange={setDriverBataPaise}
          suffix="₹/day"
          hint="Multiplied by the number of trip days."
        />
        <MoneyField
          label="Night charge"
          valuePaise={nightChargePaise}
          onChange={setNightChargePaise}
          hint="Added once per trip when applicable."
        />
      </div>

      {rate && (
        <label className="check-row mt-16">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>
            Rate is active
            <div className="hint">Inactive rates are skipped when pricing new trips. Saved trips are never changed.</div>
          </span>
        </label>
      )}

      <div className="snapshot-note mt-16">
        Rate changes only affect future trips. Saved trips and issued bills keep the rate snapshot they were priced with.
      </div>
    </Modal>
  )
}
