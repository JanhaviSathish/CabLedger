import { planAutoAllocation } from '@shared/alloc'
import { financialYear, isISODate, nowStamp } from '@shared/date'
import { formatRupees } from '@shared/money'
import type { OpenBill, Payment, PaymentAllocationView, PaymentInput, PaymentMethod } from '@shared/types'
import type { DB } from '../db'
import { logAudit } from './audit'
import { ensureReceiptSequence } from './settings'

const METHODS: PaymentMethod[] = ['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other']

interface PaymentRow {
  id: number
  receipt_no: string
  client_id: number
  client_name: string
  payment_date: string
  amount_paise: number
  method: PaymentMethod
  reference: string
  notes: string
  status: 'active' | 'void'
  void_reason: string
  created_at: string
  voided_at: string | null
}

interface AllocationRow {
  payment_id: number
  bill_id: number
  bill_no: string
  bill_date: string
  amount_paise: number
}

function allocationsByPayment(db: DB, paymentIds: number[]): Map<number, PaymentAllocationView[]> {
  const map = new Map<number, PaymentAllocationView[]>()
  if (paymentIds.length === 0) return map
  const placeholders = paymentIds.map(() => '?').join(',')
  const rows = db
    .prepare(
      `SELECT pa.payment_id, pa.bill_id, b.bill_no, b.bill_date, pa.amount_paise
       FROM payment_allocations pa JOIN bills b ON b.id = pa.bill_id
       WHERE pa.active = 1 AND pa.payment_id IN (${placeholders})
       ORDER BY b.bill_date, b.id`
    )
    .all(...paymentIds) as AllocationRow[]
  for (const r of rows) {
    const list = map.get(r.payment_id) ?? []
    list.push({ billId: r.bill_id, billNo: r.bill_no, billDate: r.bill_date, amountPaise: r.amount_paise })
    map.set(r.payment_id, list)
  }
  return map
}

function mapPayment(r: PaymentRow, allocations: PaymentAllocationView[]): Payment {
  const allocated = allocations.reduce((sum, a) => sum + a.amountPaise, 0)
  return {
    id: r.id,
    receiptNo: r.receipt_no,
    clientId: r.client_id,
    clientName: r.client_name,
    paymentDate: r.payment_date,
    amountPaise: r.amount_paise,
    method: r.method,
    reference: r.reference,
    notes: r.notes,
    status: r.status,
    voidReason: r.void_reason,
    createdAt: r.created_at,
    voidedAt: r.voided_at,
    allocatedPaise: r.status === 'active' ? allocated : 0,
    unallocatedPaise: r.status === 'active' ? r.amount_paise - allocated : 0,
    allocations: r.status === 'active' ? allocations : []
  }
}

const PAYMENT_SELECT = `
  SELECT p.*, cl.name AS client_name FROM payments p JOIN clients cl ON cl.id = p.client_id
`

export function listPayments(db: DB, filter: { clientId?: number | null; limit?: number } = {}): Payment[] {
  const where: string[] = []
  const params: Record<string, unknown> = {}
  if (filter.clientId) {
    where.push('p.client_id = @clientId')
    params.clientId = filter.clientId
  }
  const limit = filter.limit && filter.limit > 0 ? `LIMIT ${Math.trunc(filter.limit)}` : ''
  const rows = db
    .prepare(`${PAYMENT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.payment_date DESC, p.id DESC ${limit}`)
    .all(params) as PaymentRow[]
  const map = allocationsByPayment(db, rows.map((r) => r.id))
  return rows.map((r) => mapPayment(r, map.get(r.id) ?? []))
}

export function getPayment(db: DB, id: number): Payment {
  const row = db.prepare(`${PAYMENT_SELECT} WHERE p.id = ?`).get(id) as PaymentRow | undefined
  if (!row) throw new Error('Payment not found')
  const map = allocationsByPayment(db, [id])
  return mapPayment(row, map.get(id) ?? [])
}

export function getOpenBills(db: DB, clientId: number): OpenBill[] {
  const rows = db
    .prepare(
      `SELECT b.id, b.bill_no, b.bill_date, b.due_date, b.net_total_paise,
        COALESCE((
          SELECT SUM(pa.amount_paise) FROM payment_allocations pa
          JOIN payments p ON p.id = pa.payment_id
          WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
        ), 0) AS paid_paise
       FROM bills b
       WHERE b.client_id = ? AND b.status = 'issued'
       ORDER BY b.bill_date, b.id`
    )
    .all(clientId) as {
    id: number
    bill_no: string
    bill_date: string
    due_date: string
    net_total_paise: number
    paid_paise: number
  }[]
  return rows
    .map((r) => ({
      id: r.id,
      billNo: r.bill_no,
      billDate: r.bill_date,
      dueDate: r.due_date,
      netTotalPaise: r.net_total_paise,
      paidPaise: r.paid_paise,
      duePaise: Math.max(0, r.net_total_paise - r.paid_paise)
    }))
    .filter((b) => b.duePaise > 0)
}

export { planAutoAllocation }

export function recordPayment(db: DB, input: PaymentInput): Payment {
  if (!isISODate(input.paymentDate)) throw new Error('Payment date is invalid')
  const amount = Math.trunc(Number(input.amountPaise))
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Payment amount must be greater than zero')
  if (amount > 9_999_999_900) throw new Error('Payment amount is too large')
  if (!METHODS.includes(input.method)) throw new Error('Choose a valid payment method')
  const client = db.prepare('SELECT id, name, active FROM clients WHERE id = ?').get(input.clientId) as
    | { id: number; name: string; active: number }
    | undefined
  if (!client) throw new Error('Client not found')
  if (!client.active) throw new Error('This client is archived. Restore the client before recording payments.')

  // Merge duplicate bill allocations and validate every entry.
  const merged = new Map<number, number>()
  for (const a of input.allocations ?? []) {
    const billId = Math.trunc(Number(a.billId))
    const amt = Math.trunc(Number(a.amountPaise))
    if (!billId || !Number.isFinite(amt)) throw new Error('Payment allocation is invalid')
    if (amt < 0) throw new Error('Allocation amount cannot be negative')
    if (amt === 0) continue
    merged.set(billId, (merged.get(billId) ?? 0) + amt)
  }
  const allocations = Array.from(merged.entries()).map(([billId, amountPaise]) => ({ billId, amountPaise }))
  const allocatedTotal = allocations.reduce((sum, a) => sum + a.amountPaise, 0)
  if (allocatedTotal > amount) throw new Error('Allocated amount cannot exceed the payment received')

  for (const a of allocations) {
    const bill = db
      .prepare(
        `SELECT b.id, b.bill_no, b.client_id, b.status, b.bill_date, b.net_total_paise,
          COALESCE((
            SELECT SUM(pa.amount_paise) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
            WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
          ), 0) AS paid_paise
         FROM bills b WHERE b.id = ?`
      )
      .get(a.billId) as
      | { id: number; bill_no: string; client_id: number; status: string; bill_date: string; net_total_paise: number; paid_paise: number }
      | undefined
    if (!bill) throw new Error('A selected bill no longer exists')
    if (bill.client_id !== client.id) throw new Error(`Bill ${bill.bill_no} belongs to another client`)
    if (bill.status !== 'issued') throw new Error(`Bill ${bill.bill_no} is cancelled and cannot receive payments`)
    if (bill.bill_date > input.paymentDate) throw new Error(`Payment date cannot be before the date of bill ${bill.bill_no}`)
    const due = bill.net_total_paise - bill.paid_paise
    if (a.amountPaise > due) throw new Error(`Allocation to bill ${bill.bill_no} exceeds its outstanding balance of ${formatRupees(due)}`)
  }

  const now = nowStamp()
  const fy = financialYear(input.paymentDate)
  const run = db.transaction(() => {
    const seq = ensureReceiptSequence(db, fy)
    const receiptNo = `R-${String(seq).padStart(4, '0')}/${fy}`
    const res = db
      .prepare(
        `INSERT INTO payments (receipt_no, client_id, payment_date, amount_paise, method, reference, notes, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        receiptNo,
        client.id,
        input.paymentDate,
        amount,
        input.method,
        String(input.reference ?? '').trim(),
        String(input.notes ?? '').trim(),
        now
      )
    const paymentId = Number(res.lastInsertRowid)
    db.prepare('UPDATE receipt_sequences SET next_seq = ? WHERE fy = ?').run(seq + 1, fy)
    const ins = db.prepare('INSERT INTO payment_allocations (payment_id, bill_id, amount_paise, active, created_at) VALUES (?, ?, ?, 1, ?)')
    for (const a of allocations) ins.run(paymentId, a.billId, a.amountPaise, now)
    logAudit(
      db,
      'payment.recorded',
      'payment',
      paymentId,
      `Payment ${receiptNo} of ${formatRupees(amount)} received from ${client.name}`,
      { receiptNo, clientId: client.id, amountPaise: amount, allocations }
    )
    return paymentId
  })
  return getPayment(db, run())
}

export function voidPayment(db: DB, id: number, reasonRaw: string): Payment {
  const reason = String(reasonRaw ?? '').trim()
  if (!reason) throw new Error('A reason is required to void a payment')
  const payment = getPayment(db, id)
  if (payment.status === 'void') throw new Error('This payment is already void')
  const now = nowStamp()
  const run = db.transaction(() => {
    db.prepare("UPDATE payments SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?").run(reason, now, id)
    db.prepare('UPDATE payment_allocations SET active = 0 WHERE payment_id = ?').run(id)
    logAudit(
      db,
      'payment.voided',
      'payment',
      id,
      `Payment ${payment.receiptNo} of ${formatRupees(payment.amountPaise)} from ${payment.clientName} voided — ${reason}`,
      { receiptNo: payment.receiptNo, reason, amountPaise: payment.amountPaise }
    )
  })
  run()
  return getPayment(db, id)
}
