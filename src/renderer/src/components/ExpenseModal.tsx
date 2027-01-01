import { useEffect, useMemo, useState } from 'react'
import { HandCoins } from 'lucide-react'
import { expenseCategoryKind } from '@shared/categories'
import { PAYMENT_METHODS, type Driver, type Expense, type ExpenseCategory, type ExpenseInput, type ExpenseMethod } from '@shared/types'
import { formatRupees } from '@shared/money'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, Modal, MoneyField } from './ui'

export interface ExpensePrefill extends Partial<ExpenseInput> {
  templateName?: string
}

export function ExpenseModal({
  expense,
  prefill,
  categories,
  drivers,
  carSuggestions,
  today,
  onClose,
  onSaved
}: {
  expense: Expense | null
  prefill?: ExpensePrefill | null
  categories: ExpenseCategory[]
  drivers: Driver[]
  carSuggestions: string[]
  today: string
  onClose: () => void
  onSaved: (expense: Expense) => void
}) {
  const { toast } = useApp()
  const editing = Boolean(expense)
  const firstActiveCategory = categories.find((c) => c.active)?.id ?? categories[0]?.id ?? 0

  const [expenseDate, setExpenseDate] = useState(expense?.expenseDate ?? prefill?.expenseDate ?? today)
  const [categoryId, setCategoryId] = useState<number>(expense?.categoryId ?? prefill?.categoryId ?? firstActiveCategory)
  const [amountPaise, setAmountPaise] = useState<number | null>(
    expense ? expense.amountPaise : prefill?.amountPaise && prefill.amountPaise > 0 ? prefill.amountPaise : null
  )
  const [payee, setPayee] = useState(expense?.payee ?? prefill?.payee ?? '')
  const [description, setDescription] = useState(expense?.description ?? prefill?.description ?? prefill?.templateName ?? '')
  const [method, setMethod] = useState<ExpenseMethod>(expense?.method ?? prefill?.method ?? 'cash')
  const initialCarNo = expense?.carNo ?? prefill?.carNo ?? ''
  const [carNo, setCarNo] = useState(initialCarNo)
  const [carOther, setCarOther] = useState(() => Boolean(initialCarNo && !carSuggestions.includes(initialCarNo)))
  const [driverId, setDriverId] = useState<number | null>(expense?.driverId ?? prefill?.driverId ?? null)
  const [status, setStatus] = useState<'paid' | 'unpaid'>(expense?.status ?? prefill?.status ?? 'paid')
  const [paidDate, setPaidDate] = useState(expense?.paidDate ?? prefill?.paidDate ?? today)
  const [dueDate, setDueDate] = useState(expense?.dueDate ?? prefill?.dueDate ?? '')
  const [notes, setNotes] = useState(expense?.notes ?? prefill?.notes ?? '')
  const [useAdvance, setUseAdvance] = useState(false)
  const [busy, setBusy] = useState(false)
  const [releasing, setReleasing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selectedCategory = categories.find((c) => c.id === categoryId)
  const kind = expenseCategoryKind(selectedCategory?.name ?? '')
  // Vehicle expenses (fuel, maintenance, insurance…) ask for the vehicle only; driver expenses (salary, batta, accommodation) ask for the driver only.
  const driverLockedByAdvance = Boolean(expense && expense.advancePaise > 0)
  const showCar = kind !== 'driver'
  const showDriver = kind !== 'vehicle' || driverLockedByAdvance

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
    } else if (nextKind === 'vehicle' && !driverLockedByAdvance) {
      setDriverId(null)
      setUseAdvance(false)
    }
  }

  const selectedDriver = useMemo(() => drivers.find((d) => d.id === driverId) ?? null, [drivers, driverId])
  const advanceLocked = Boolean(expense && expense.advancePaise > 0)
  const advanceAvailable = selectedDriver?.outstandingPaise ?? 0
  const canUseAdvance = !editing && status === 'paid' && showDriver && Boolean(driverId) && advanceAvailable > 0
  const amount = amountPaise ?? 0
  const advanceCover = useAdvance && canUseAdvance ? Math.min(amount, advanceAvailable) : 0
  const cashPortion = Math.max(0, amount - advanceCover)
  const existingAdvance = expense?.advancePaise ?? 0

  const categoryOptions = categories.filter((c) => c.active || c.id === categoryId)
  const driverOptions = drivers
  const methodOptions: { value: ExpenseMethod; label: string }[] = [...PAYMENT_METHODS]
  if (method === 'advance') methodOptions.push({ value: 'advance', label: 'Driver advance (covers the full amount)' })
  const showMethod =
    status === 'paid' &&
    !(useAdvance && canUseAdvance && cashPortion <= 0) &&
    !(editing && expense && expense.advancePaise >= expense.amountPaise)

  async function handleRelease() {
    if (!expense) return
    if (
      !window.confirm(
        `Release ${formatRupees(expense.advancePaise)} of driver advance from this expense? The advance becomes available to the driver again and this expense will be marked unpaid so you can record how it was paid.`
      )
    )
      return
    setReleasing(true)
    setError(null)
    try {
      const updated = await unwrap(api.expenses.releaseAdvance(expense.id))
      toast.success(`Advance of ${formatRupees(expense.advancePaise)} released`)
      onSaved(updated)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setReleasing(false)
    }
  }

  async function handleSubmit() {
    setError(null)
    if (!categoryId) return setError('Choose an expense category')
    if (!amountPaise || amountPaise <= 0) return setError('Enter an expense amount greater than zero')
    if (!expenseDate) return setError('Expense date is required')
    if (status === 'paid' && !paidDate) return setError('Paid date is required')
    if (status === 'unpaid' && dueDate && dueDate < expenseDate) {
      // Allowed (a bill can be entered late), but guard against obvious typos only when the date is unreadable.
      if (Number.isNaN(Date.parse(dueDate))) return setError('Due date is invalid')
    }
    if (useAdvance && canUseAdvance && !driverId) return setError('Choose a driver before using their advance')
    if (showCar && carOther && !carNo.trim()) return setError('Type the vehicle number or choose one from the list')
    const useAdvanceNow = !editing && status === 'paid' && useAdvance && canUseAdvance
    let submitMethod: ExpenseMethod
    if (status === 'unpaid') submitMethod = method === 'advance' ? 'cash' : method
    else if (useAdvanceNow && cashPortion <= 0) submitMethod = 'cash'
    else if (showMethod) submitMethod = method
    else submitMethod = method === 'advance' ? 'advance' : 'cash'
    if (submitMethod === 'advance' && !editing) submitMethod = 'cash'

    const payload: ExpenseInput = {
      id: expense?.id,
      expenseDate,
      categoryId,
      amountPaise: amountPaise!,
      payee: payee.trim(),
      description: description.trim(),
      method: submitMethod,
      carNo: showCar ? carNo.trim() : '',
      driverId: showDriver ? driverId : null,
      status,
      paidDate: status === 'paid' ? paidDate : null,
      dueDate: status === 'unpaid' ? dueDate || null : null,
      notes: notes.trim(),
      useAdvance: useAdvanceNow,
      templateId: !editing ? prefill?.templateId ?? null : undefined
    }
    setBusy(true)
    try {
      const saved = await unwrap(api.expenses.save(payload))
      toast.success(
        saved.advancePaise > 0 && saved.cashPaise === 0
          ? `Expense saved — paid from driver advance`
          : editing
            ? 'Expense updated'
            : 'Expense recorded'
      )
      onSaved(saved)
    } catch (err) {
      setError(errMessage(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={editing ? 'Edit expense' : prefill?.templateId ? 'Record recurring expense' : 'Add expense'}
      sub={
        prefill?.templateId
          ? `From recurring template “${prefill.templateName ?? description}”. Saving rolls the next due date forward.`
          : 'Expenses reduce your net profit in the period they are dated.'
      }
      size="lg"
      onClose={busy || releasing ? () => undefined : onClose}
      closeDisabled={busy || releasing}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy || releasing}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={busy || releasing}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Record expense'}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>

      <div className="form-section-title">Expense</div>
      <div className="form-grid cols-3">
        <div className="field">
          <label>
            Date<span className="req">*</span>
          </label>
          <input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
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
        <MoneyField label="Amount" valuePaise={amountPaise} onChange={setAmountPaise} required />
        <div className="field">
          <label>Paid to / payee</label>
          <input
            type="text"
            value={payee}
            placeholder={
              kind === 'driver' ? 'e.g. Ravi (driver)' : kind === 'vehicle' ? 'e.g. IOC petrol pump, mechanic' : 'e.g. IOC petrol pump, Ravi (driver)'
            }
            onChange={(e) => setPayee(e.target.value)}
          />
        </div>
        <div className="field span-2">
          <label>Description</label>
          <input
            type="text"
            value={description}
            placeholder={
              kind === 'driver'
                ? 'e.g. Salary for December, batta for Tirupati trip'
                : kind === 'vehicle'
                  ? 'e.g. Fuel fill — Chennai to Tirupati, brake pads'
                  : 'What was this expense for?'
            }
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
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
            <select
              value={driverId ?? ''}
              disabled={advanceLocked}
              onChange={(e) => {
                setDriverId(e.target.value ? Number(e.target.value) : null)
                setUseAdvance(false)
              }}
            >
              <option value="">No driver</option>
              {driverOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.outstandingPaise > 0 ? ` · ${formatRupees(d.outstandingPaise)} advance` : ''}
                  {d.active ? '' : ' (archived)'}
                </option>
              ))}
            </select>
            {driverOptions.length === 0 && (
              <div className="hint">No drivers yet — add one in Expenses → Driver advances.</div>
            )}
            {advanceLocked && <div className="hint">Release the advance below before changing the driver.</div>}
          </div>
        )}
      </div>
      <div className="hint">
        {kind === 'vehicle'
          ? 'Fuel, maintenance and other vehicle costs ask for the vehicle number only.'
          : kind === 'driver'
            ? 'Driver costs (salary, batta, accommodation) ask for the driver only — you can pay them from a driver advance.'
            : 'For other expenses, a vehicle number and driver are optional.'}
      </div>

      <div className="form-section-title">Payment</div>
      <div className="form-grid cols-3">
        <div className="field">
          <label>Status</label>
          <div className="seg">
            <button type="button" className={status === 'paid' ? 'active' : ''} onClick={() => setStatus('paid')}>
              Paid
            </button>
            <button type="button" className={status === 'unpaid' ? 'active' : ''} onClick={() => setStatus('unpaid')}>
              Unpaid
            </button>
          </div>
        </div>
        {status === 'paid' && (
          <div className="field">
            <label>
              Paid on<span className="req">*</span>
            </label>
            <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
          </div>
        )}
        {status === 'unpaid' && (
          <div className="field">
            <label>Due date</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            <div className="hint">Optional — used for reminders and overdue tracking.</div>
          </div>
        )}
        {showMethod && (
          <div className="field">
            <label>
              Paid by<span className="req">*</span>
            </label>
            <select value={method} onChange={(e) => setMethod(e.target.value as ExpenseMethod)}>
              {methodOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {canUseAdvance && (
        <div className="advance-box mt-12">
          <label className="check-row" style={{ alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={useAdvance}
              onChange={(e) => setUseAdvance(e.target.checked)}
            />
            <span>
              <strong>Paid from advance</strong> — {selectedDriver?.name} has {formatRupees(advanceAvailable)} outstanding. Draw from their
              oldest advances first.
            </span>
          </label>
          {useAdvance && (
            <div className="advance-split">
              <span>
                From advance <strong>{formatRupees(advanceCover)}</strong>
              </span>
              <span>
                By {method === 'advance' ? 'cash' : method.replace(/_/g, ' ')} <strong>{formatRupees(cashPortion)}</strong>
              </span>
            </div>
          )}
        </div>
      )}

      {existingAdvance > 0 && expense && (
        <div className="advance-box mt-12">
          <div className="row-between wrap" style={{ gap: 10 }}>
            <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
              <HandCoins size={16} style={{ marginTop: 2, color: 'var(--accent)' }} />
              <div>
                <strong>{formatRupees(existingAdvance)}</strong> of this expense was paid from {expense.driverName ?? 'the driver'}’s advance.
                <div className="hint">
                  {expense.cashPaise > 0
                    ? `${formatRupees(expense.cashPaise)} was paid by ${expense.method === 'advance' ? 'cash' : expense.method.replace(/_/g, ' ')}.`
                    : 'The full amount came from the advance.'}
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-danger" onClick={handleRelease} disabled={busy || releasing}>
              {releasing ? 'Releasing…' : 'Release advance'}
            </button>
          </div>
        </div>
      )}

      <div className="form-section-title">Notes</div>
      <div className="field">
        <textarea rows={2} value={notes} placeholder="Optional notes, bill number, meter reading…" onChange={(e) => setNotes(e.target.value)} />
      </div>
      {expense && expense.templateId && (
        <div className="hint mt-12">This expense was recorded from a recurring template. Editing it does not move the template’s next due date.</div>
      )}
    </Modal>
  )
}
