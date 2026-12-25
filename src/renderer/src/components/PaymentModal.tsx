import { useEffect, useMemo, useRef, useState } from 'react'
import { Landmark } from 'lucide-react'
import { planAutoAllocation } from '@shared/alloc'
import { formatDMY, todayISO } from '@shared/date'
import { formatRupees } from '@shared/money'
import { PAYMENT_METHODS, type Client, type OpenBill, type Payment, type PaymentMethod } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, Modal, MoneyField } from './ui'

export function PaymentModal({
  defaultClientId,
  presetBillId,
  onClose,
  onSaved
}: {
  defaultClientId?: number
  presetBillId?: number | null
  onClose: () => void
  onSaved: (payment: Payment) => void
}) {
  const { toast } = useApp()
  const [clients, setClients] = useState<Client[]>([])
  const [clientId, setClientId] = useState<number>(defaultClientId ?? 0)
  const [paymentDate, setPaymentDate] = useState(todayISO())
  const [amountPaise, setAmountPaise] = useState<number | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [mode, setMode] = useState<'auto' | 'manual'>('auto')
  const [manualAlloc, setManualAlloc] = useState<Record<number, number | null>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const presetApplied = useRef(false)

  useEffect(() => {
    let alive = true
    unwrap(api.clients.list(false))
      .then((list) => {
        if (alive) setClients(list)
      })
      .catch((err) => {
        if (alive) setError(errMessage(err))
      })
    return () => {
      alive = false
    }
  }, [])

  const { data: openBills, loading: billsLoading, error: billsError } = useAsync<OpenBill[]>(
    () => unwrap(api.payments.openBills(clientId)),
    [clientId],
    { enabled: clientId > 0 }
  )

  const bills = openBills ?? []
  const amount = amountPaise ?? 0

  // Apply the preset bill once the open bills arrive.
  useEffect(() => {
    if (!clientId || clientId !== defaultClientId || !openBills || presetApplied.current) return
    presetApplied.current = true
    if (presetBillId) {
      const bill = openBills.find((b) => b.id === presetBillId)
      if (bill) {
        setMode('manual')
        setManualAlloc({ [bill.id]: bill.duePaise })
      }
    }
  }, [openBills, clientId, defaultClientId, presetBillId])

  const autoPlan = useMemo(() => planAutoAllocation(bills, amount), [bills, amount])
  const autoMap = useMemo(() => new Map(autoPlan.map((a) => [a.billId, a.amountPaise])), [autoPlan])

  const allocations = useMemo(() => {
    if (mode === 'auto') return autoPlan
    return bills
      .map((b) => ({ billId: b.id, amountPaise: Math.max(0, Math.trunc(manualAlloc[b.id] ?? 0)) }))
      .filter((a) => a.amountPaise > 0)
  }, [mode, autoPlan, bills, manualAlloc])

  const allocated = allocations.reduce((s, a) => s + a.amountPaise, 0)
  const leftover = amount - allocated
  const manualOverDue = mode === 'manual' && bills.some((b) => (manualAlloc[b.id] ?? 0) > b.duePaise)

  const selectedClient = clients.find((c) => c.id === clientId)

  function switchToManual() {
    const initial: Record<number, number | null> = {}
    for (const b of bills) initial[b.id] = autoMap.get(b.id) ?? 0
    setManualAlloc(initial)
    setMode('manual')
  }

  function handleClientChange(next: number) {
    setClientId(next)
    setMode('auto')
    setManualAlloc({})
    presetApplied.current = next !== defaultClientId
  }

  async function handleSubmit() {
    setError(null)
    if (!clientId) {
      setError('Choose the client who made the payment')
      return
    }
    if (!paymentDate) {
      setError('Payment date is required')
      return
    }
    if (amount <= 0 || amountPaise === null) {
      setError('Enter a payment amount greater than zero')
      return
    }
    if (manualOverDue) {
      setError('An allocation is more than the bill’s outstanding balance')
      return
    }
    if (leftover < 0) {
      setError('Allocated amounts exceed the payment received. Reduce the allocations or increase the amount.')
      return
    }
    setBusy(true)
    try {
      const payment = await unwrap(
        api.payments.record({
          clientId,
          paymentDate,
          amountPaise: amount,
          method,
          reference,
          notes,
          allocations
        })
      )
      toast.success(`Receipt ${payment.receiptNo} recorded — ${formatRupees(payment.amountPaise)}`)
      onSaved(payment)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Record payment"
      sub="Payments are auto-allocated to the oldest unpaid bills first. Any excess is kept as an advance."
      size="lg"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <div className="left small muted">
            {amount > 0 ? (
              <>
                Applying <strong>{formatRupees(allocated)}</strong> to bills ·{' '}
                {leftover > 0 ? (
                  <span className="accent-text semibold">{formatRupees(leftover)} kept as advance</span>
                ) : leftover < 0 ? (
                  <span className="danger-text semibold">Over-allocated by {formatRupees(-leftover)}</span>
                ) : (
                  <span>fully allocated</span>
                )}
              </>
            ) : (
              'Enter the amount received'
            )}
          </div>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={busy || !clientId || amount <= 0 || leftover < 0 || manualOverDue}
          >
            {busy ? 'Recording…' : 'Record payment'}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>
      <div className="form-grid">
        <div className="field">
          <label>
            Client<span className="req">*</span>
          </label>
          <select value={clientId} onChange={(e) => handleClientChange(Number(e.target.value))} disabled={Boolean(defaultClientId)}>
            <option value={0}>Choose a client…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {selectedClient && (selectedClient.balancePaise ?? 0) > 0 && (
            <div className="hint">Outstanding: {formatRupees(selectedClient.balancePaise ?? 0)}</div>
          )}
        </div>
        <div className="field">
          <label>
            Payment date<span className="req">*</span>
          </label>
          <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        </div>
        <MoneyField
          label="Amount received"
          valuePaise={amountPaise}
          onChange={setAmountPaise}
          required
          placeholder="0.00"
        />
        <div className="field">
          <label>Method</label>
          <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Reference (optional)</label>
          <input
            type="text"
            value={reference}
            placeholder="UTR, cheque no., UPI reference…"
            onChange={(e) => setReference(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Notes (optional)</label>
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>

      <div className="form-section-title">Apply to open bills</div>

      {!clientId && <div className="muted small">Choose a client to see their unpaid bills. The payment can still be saved as an advance.</div>}
      {clientId > 0 && billsLoading && !openBills && <div className="muted small">Loading open bills…</div>}
      {billsError && <div className="form-error">{billsError}</div>}
      {clientId > 0 && openBills && bills.length === 0 && (
        <div className="trip-total-box" style={{ background: 'var(--panel-2)', borderColor: 'var(--line)' }}>
          <div className="row" style={{ gap: 8 }}>
            <Landmark size={16} />
            <span>
              <strong>{selectedClient?.name ?? 'This client'}</strong> has no unpaid bills. The whole payment will be kept as an
              advance and adjusted against future bills.
            </span>
          </div>
        </div>
      )}

      {clientId > 0 && openBills && bills.length > 0 && (
        <>
          <div className="row-between mb-12 wrap">
            <div className="seg">
              <button type="button" className={mode === 'auto' ? 'active' : ''} onClick={() => setMode('auto')}>
                Auto — oldest bills first
              </button>
              <button type="button" className={mode === 'manual' ? 'active' : ''} onClick={switchToManual}>
                Choose bills manually
              </button>
            </div>
            <span className="small muted">
              Total outstanding <strong className="ink">{formatRupees(bills.reduce((s, b) => s + b.duePaise, 0))}</strong>
            </span>
          </div>

          <div className="payment-alloc-table">
            <table className="data">
              <thead>
                <tr>
                  <th>Bill</th>
                  <th>Bill date</th>
                  <th className="num">Balance due</th>
                  <th className="num" style={{ width: 150 }}>
                    Allocate
                  </th>
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => {
                  const value = mode === 'auto' ? autoMap.get(b.id) ?? 0 : manualAlloc[b.id] ?? 0
                  const over = mode === 'manual' && (manualAlloc[b.id] ?? 0) > b.duePaise
                  return (
                    <tr key={b.id}>
                      <td>
                        <span className="bill-no">{b.billNo}</span>
                        <div className="cell-sub">Due {formatDMY(b.dueDate)}</div>
                      </td>
                      <td className="nowrap">{formatDMY(b.billDate)}</td>
                      <td className="num">{formatRupees(b.duePaise)}</td>
                      <td className="num">
                        {mode === 'auto' ? (
                          <span className={value > 0 ? 'semibold' : 'muted'}>{value > 0 ? formatRupees(value) : '—'}</span>
                        ) : (
                          <div>
                            <MoneyField
                              valuePaise={manualAlloc[b.id] ?? 0}
                              onChange={(v) => setManualAlloc((prev) => ({ ...prev, [b.id]: v }))}
                              allowNegative={false}
                            />
                            {over && <div className="hint danger-text right">More than due</div>}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Allocated to bills</td>
                  <td className="num">{formatRupees(allocated)}</td>
                  <td className="num">
                    {leftover > 0 ? `${formatRupees(leftover)} advance` : leftover < 0 ? `−${formatRupees(-leftover)}` : 'Nil'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="snapshot-note mt-8">
            Receipt numbers are assigned when you save, from the financial year of the payment date. Voided receipts keep their
            numbers and are never deleted.
          </div>
        </>
      )}
    </Modal>
  )
}
