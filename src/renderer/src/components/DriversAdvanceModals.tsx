import { useState } from 'react'
import { PAYMENT_METHODS, type Driver, type PaymentMethod } from '@shared/types'
import { formatRupees } from '@shared/money'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, Modal, MoneyField } from './ui'

export function DriverModal({
  driver,
  onClose,
  onSaved
}: {
  driver: Driver | null
  onClose: () => void
  onSaved: (driver: Driver) => void
}) {
  const { toast } = useApp()
  const editing = Boolean(driver)
  const [name, setName] = useState(driver?.name ?? '')
  const [phone, setPhone] = useState(driver?.phone ?? '')
  const [active, setActive] = useState(driver?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    if (!name.trim()) return setError('Driver name is required')
    setBusy(true)
    try {
      const saved = await unwrap(api.drivers.save({ id: driver?.id, name: name.trim(), phone: phone.trim(), active }))
      toast.success(editing ? 'Driver updated' : 'Driver added')
      onSaved(saved)
    } catch (err) {
      setError(errMessage(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={editing ? 'Edit driver' : 'Add driver'}
      sub="Drivers let you give cash advances and recover them against fuel, batta and other driver expenses."
      size="sm"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add driver'}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>
      <div className="form-grid">
        <div className="field span-2">
          <label>
            Driver name<span className="req">*</span>
          </label>
          <input type="text" autoFocus value={name} placeholder="e.g. Ravi Kumar" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field span-2">
          <label>Phone</label>
          <input type="tel" value={phone} placeholder="Optional" onChange={(e) => setPhone(e.target.value)} />
        </div>
      </div>
      {editing && (
        <div className="mt-12">
          <label className="check-row" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>Active driver</span>
          </label>
        </div>
      )}
    </Modal>
  )
}

export function AdvanceModal({
  drivers,
  defaultDriverId,
  today,
  onClose,
  onSaved
}: {
  drivers: Driver[]
  defaultDriverId?: number | null
  today: string
  onClose: () => void
  onSaved: () => void
}) {
  const { toast } = useApp()
  const activeDrivers = drivers.filter((d) => d.active || d.id === defaultDriverId)
  const [driverId, setDriverId] = useState<number | ''>(defaultDriverId ?? (activeDrivers[0]?.id ?? ''))
  const [advanceDate, setAdvanceDate] = useState(today)
  const [amountPaise, setAmountPaise] = useState<number | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    if (!driverId) return setError('Choose a driver')
    if (!advanceDate) return setError('Advance date is required')
    if (!amountPaise || amountPaise <= 0) return setError('Enter an advance amount greater than zero')
    setBusy(true)
    try {
      const saved = await unwrap(
        api.advances.record({ driverId: Number(driverId), advanceDate, amountPaise: amountPaise!, method, note: note.trim() })
      )
      toast.success(`Advance of ${formatRupees(saved.amountPaise)} recorded for ${saved.driverName}`)
      onSaved()
    } catch (err) {
      setError(errMessage(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Record driver advance"
      sub="Money given to a driver up front. It is not an expense yet — it becomes one when you record a driver expense paid from this advance."
      size="sm"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : 'Record advance'}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>
      <div className="form-grid">
        <div className="field">
          <label>
            Driver<span className="req">*</span>
          </label>
          <select value={driverId} onChange={(e) => setDriverId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Choose a driver</option>
            {activeDrivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.outstandingPaise > 0 ? ` · ${formatRupees(d.outstandingPaise)} outstanding` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>
            Date<span className="req">*</span>
          </label>
          <input type="date" value={advanceDate} onChange={(e) => setAdvanceDate(e.target.value)} />
        </div>
        <MoneyField label="Amount" valuePaise={amountPaise} onChange={setAmountPaise} required />
        <div className="field">
          <label>Given by</label>
          <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field span-2">
          <label>Note</label>
          <input type="text" value={note} placeholder="e.g. Fuel and batta for Tirupati trip" onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </Modal>
  )
}
