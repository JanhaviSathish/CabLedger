import { useEffect, useState } from 'react'
import { expenseCategoryKind } from '@shared/categories'
import type { Driver, ExpenseCategory, RecurringFrequency, RecurringTemplate, RecurringTemplateInput } from '@shared/types'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, Modal, MoneyField } from './ui'

const FREQUENCIES: { value: RecurringFrequency; label: string }[] = [
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
  { value: 'quarterly', label: 'Every quarter (3 months)' },
  { value: 'half_yearly', label: 'Every 6 months' },
  { value: 'yearly', label: 'Every year' },
  { value: 'custom_months', label: 'Every N months' }
]

export function RecurringModal({
  template,
  categories,
  drivers,
  carSuggestions,
  today,
  onClose,
  onSaved
}: {
  template: RecurringTemplate | null
  categories: ExpenseCategory[]
  drivers: Driver[]
  carSuggestions: string[]
  today: string
  onClose: () => void
  onSaved: (template: RecurringTemplate) => void
}) {
  const { toast } = useApp()
  const editing = Boolean(template)
  const firstActiveCategory = categories.find((c) => c.active)?.id ?? categories[0]?.id ?? 0
  const [name, setName] = useState(template?.name ?? '')
  const [categoryId, setCategoryId] = useState<number>(template?.categoryId ?? firstActiveCategory)
  const [amountPaise, setAmountPaise] = useState<number | null>(template && template.amountPaise > 0 ? template.amountPaise : null)
  const initialCarNo = template?.carNo ?? ''
  const [carNo, setCarNo] = useState(initialCarNo)
  const [carOther, setCarOther] = useState(() => Boolean(initialCarNo && !carSuggestions.includes(initialCarNo)))
  const [driverId, setDriverId] = useState<number | null>(template?.driverId ?? null)
  const [payee, setPayee] = useState(template?.payee ?? '')
  const [notes, setNotes] = useState(template?.notes ?? '')
  const [frequency, setFrequency] = useState<RecurringFrequency>(template?.frequency ?? 'monthly')
  const [intervalMonths, setIntervalMonths] = useState<number>(template?.intervalMonths && template.intervalMonths > 1 ? template.intervalMonths : 2)
  const [nextDueDate, setNextDueDate] = useState(template?.nextDueDate ?? today)
  const [active, setActive] = useState(template?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const categoryOptions = categories.filter((c) => c.active || c.id === categoryId)
  const selectedCategory = categories.find((c) => c.id === categoryId)
  const kind = expenseCategoryKind(selectedCategory?.name ?? '')
  const showCar = kind !== 'driver'
  const showDriver = kind !== 'vehicle'

  useEffect(() => {
    if (!carOther && carNo && !carSuggestions.includes(carNo)) setCarOther(true)
  }, [carOther, carNo, carSuggestions])

  function handleCategoryChange(nextId: number) {
    setCategoryId(nextId)
    setError(null)
    const nextKind = expenseCategoryKind(categories.find((c) => c.id === nextId)?.name ?? '')
    if (nextKind === 'driver') {
      setCarNo('')
      setCarOther(false)
    } else if (nextKind === 'vehicle') {
      setDriverId(null)
    }
  }

  async function submit() {
    setError(null)
    if (!name.trim()) return setError('Give this recurring expense a name, e.g. “Driver salary — Ravi”')
    if (!categoryId) return setError('Choose an expense category')
    if (!nextDueDate) return setError('Next due date is required')
    if (showCar && carOther && !carNo.trim()) return setError('Type the vehicle number or choose one from the list')
    if (frequency === 'custom_months' && (!Number.isFinite(intervalMonths) || intervalMonths < 1 || intervalMonths > 120)) {
      return setError('Enter a repeat interval between 1 and 120 months')
    }
    const payload: RecurringTemplateInput = {
      id: template?.id,
      name: name.trim(),
      categoryId,
      amountPaise: amountPaise ?? 0,
      carNo: showCar ? carNo.trim() : '',
      driverId: showDriver ? driverId : null,
      payee: payee.trim(),
      notes: notes.trim(),
      frequency,
      intervalMonths: frequency === 'custom_months' ? Math.trunc(intervalMonths) : 1,
      nextDueDate,
      active
    }
    setBusy(true)
    try {
      const saved = await unwrap(api.recurring.save(payload))
      toast.success(editing ? 'Recurring template updated' : 'Recurring template added')
      onSaved(saved)
    } catch (err) {
      setError(errMessage(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={editing ? 'Edit recurring template' : 'New recurring template'}
      sub="Use templates for expenses that repeat — insurance, driver salary, rent. They remind you and fill the expense form in one click."
      size="lg"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Save template'}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>
      <div className="form-section-title">What repeats</div>
      <div className="form-grid">
        <div className="field span-2">
          <label>
            Template name<span className="req">*</span>
          </label>
          <input
            type="text"
            value={name}
            placeholder="e.g. Innova insurance renewal, Driver salary — Ravi"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="field">
          <label>
            Category<span className="req">*</span>
          </label>
          <select value={categoryId} onChange={(e) => handleCategoryChange(Number(e.target.value))}>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.active ? '' : ' (hidden)'}
              </option>
            ))}
          </select>
        </div>
        <MoneyField label="Usual amount" valuePaise={amountPaise} onChange={setAmountPaise} hint="Optional — leave blank if it changes each time." />
        {showCar && (
          <div className="field">
            <label>Vehicle number</label>
            <select
              value={carOther ? '__other' : carNo}
              onChange={(e) => {
                const value = e.target.value
                if (value === '__other') {
                  setCarOther(true)
                  setCarNo('')
                } else {
                  setCarOther(false)
                  setCarNo(value)
                }
              }}
            >
              <option value="">Select vehicle</option>
              {carSuggestions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value="__other">Other vehicle number…</option>
            </select>
            {carOther && (
              <input
                type="text"
                value={carNo}
                autoFocus
                placeholder="Type vehicle number e.g. TN09CJ7557"
                style={{ marginTop: 8 }}
                onChange={(e) => setCarNo(e.target.value.toUpperCase())}
              />
            )}
            {carSuggestions.length === 0 && !carOther && (
              <div className="hint">No vehicle numbers yet — choose “Other vehicle number…” and type one.</div>
            )}
          </div>
        )}
        {showDriver && (
          <div className="field">
            <label>Driver</label>
            <select value={driverId ?? ''} onChange={(e) => setDriverId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">No driver</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.active ? '' : ' (archived)'}
                </option>
              ))}
            </select>
            {drivers.length === 0 && <div className="hint">No drivers yet — add one in Expenses → Driver advances.</div>}
          </div>
        )}
        <div className="field">
          <label>Paid to / payee</label>
          <input type="text" value={payee} placeholder="Optional" onChange={(e) => setPayee(e.target.value)} />
        </div>
        <div className="field">
          <label>Notes</label>
          <input type="text" value={notes} placeholder="Optional" onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>

      <div className="form-section-title">When it is due</div>
      <div className="form-grid cols-3">
        <div className="field">
          <label>Repeats</label>
          <select value={frequency} onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}>
            {FREQUENCIES.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
        {frequency === 'custom_months' && (
          <div className="field">
            <label>Every how many months?</label>
            <input
              type="number"
              min={1}
              max={120}
              value={intervalMonths}
              onChange={(e) => setIntervalMonths(Number(e.target.value))}
            />
          </div>
        )}
        <div className="field">
          <label>
            Next due date<span className="req">*</span>
          </label>
          <input type="date" value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} />
          <div className="hint">Reminders start from this date; after recording, it moves forward automatically.</div>
        </div>
      </div>
      <div className="mt-12">
        <label className="check-row" style={{ alignItems: 'center' }}>
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>Active — show this in upcoming dues and reminders</span>
        </label>
      </div>
    </Modal>
  )
}
