import { useState } from 'react'
import { PAYMENT_METHODS, type Expense, type PaymentMethod } from '@shared/types'
import { formatDMY } from '@shared/date'
import { formatRupees } from '@shared/money'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, Modal } from './ui'

export function MarkPaidModal({
  expense,
  today,
  onClose,
  onSaved
}: {
  expense: Expense
  today: string
  onClose: () => void
  onSaved: (expense: Expense) => void
}) {
  const { toast } = useApp()
  const [paidDate, setPaidDate] = useState(today)
  const [method, setMethod] = useState<PaymentMethod>(expense.method === 'advance' ? 'cash' : expense.method)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const covered = expense.advancePaise >= expense.amountPaise

  async function submit() {
    setError(null)
    if (!paidDate) return setError('Paid date is required')
    setBusy(true)
    try {
      const saved = await unwrap(api.expenses.markPaid({ id: expense.id, paidDate, method }))
      toast.success(`Expense of ${formatRupees(saved.amountPaise)} marked paid`)
      onSaved(saved)
    } catch (err) {
      setError(errMessage(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Mark expense as paid"
      sub={`${expense.categoryName}${expense.description || expense.payee ? ` — ${expense.description || expense.payee}` : ''} · dated ${formatDMY(expense.expenseDate)}`}
      size="sm"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Saving…' : 'Mark as paid'}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>
      <div className="payment-summary mb-16">
        <div className="row-between">
          <span className="muted">Expense amount</span>
          <strong>{formatRupees(expense.amountPaise)}</strong>
        </div>
        {expense.advancePaise > 0 && (
          <div className="row-between">
            <span className="muted">Already paid from driver advance</span>
            <strong>{formatRupees(expense.advancePaise)}</strong>
          </div>
        )}
        <div className="row-between">
          <span className="muted">Cash / bank to pay now</span>
          <strong>{formatRupees(covered ? 0 : expense.cashPaise)}</strong>
        </div>
      </div>
      {covered ? (
        <div className="hint">This expense is fully covered by the driver’s advance. No cash is being paid.</div>
      ) : (
        <div className="form-grid">
          <div className="field">
            <label>
              Paid on<span className="req">*</span>
            </label>
            <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
          </div>
          <div className="field">
            <label>Paid by</label>
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </Modal>
  )
}
