import { isISODate, addDays, financialYear, formatDMY, nowStamp, todayISO } from '@shared/date'
import { calculateBillTotals } from '@shared/gst'
import { amountInWords } from '@shared/words'
import type {
  Bill,
  BillCreateInput,
  BillDerivedStatus,
  BillDetail,
  BillItem,
  BillPaymentLine,
  ClientSnapshot
} from '@shared/types'
import type { DB } from '../db'
import { logAudit } from './audit'
import { buildClientLines } from './clients'
import { ensureBillSequence, getSettings } from './settings'
import { getTrip } from './trips'

interface BillRow {
  id: number
  bill_no: string
  bill_date: string
  fy: string
  seq: number
  client_id: number
  client_name: string
  status: 'issued' | 'cancelled'
  subtotal_paise: number
  cgst_rate_bps: number
  sgst_rate_bps: number
  cgst_paise: number
  sgst_paise: number
  gross_paise: number
  round_off_paise: number
  net_total_paise: number
  amount_words: string
  due_date: string
  client_lines_json: string
  client_snapshot_json: string
  business_snapshot_json: string
  notes: string
  print_count: number
  created_at: string
  cancelled_at: string | null
  cancel_reason: string
  paid_paise: number
  item_count: number
}

const BILL_SELECT = `
  SELECT b.*, cl.name AS client_name,
    COALESCE((
      SELECT SUM(pa.amount_paise) FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
    ), 0) AS paid_paise,
    (SELECT COUNT(*) FROM bill_items bi WHERE bi.bill_id = b.id) AS item_count
  FROM bills b
  JOIN clients cl ON cl.id = b.client_id
`

function derivedStatus(row: Pick<BillRow, 'status' | 'net_total_paise' | 'paid_paise' | 'due_date'>): BillDerivedStatus {
  if (row.status === 'cancelled') return 'cancelled'
  const due = row.net_total_paise - row.paid_paise
  if (due <= 0) return 'paid'
  if (row.paid_paise > 0) return 'partial'
  if (row.due_date < todayISO()) return 'overdue'
  return 'unpaid'
}

function safeJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

function mapBill(r: BillRow): Bill {
  const due = Math.max(0, r.net_total_paise - r.paid_paise)
  return {
    id: r.id,
    billNo: r.bill_no,
    billDate: r.bill_date,
    fy: r.fy,
    seq: r.seq,
    clientId: r.client_id,
    clientName: r.client_name,
    status: r.status,
    subtotalPaise: r.subtotal_paise,
    cgstRateBps: r.cgst_rate_bps,
    sgstRateBps: r.sgst_rate_bps,
    cgstPaise: r.cgst_paise,
    sgstPaise: r.sgst_paise,
    grossPaise: r.gross_paise,
    roundOffPaise: r.round_off_paise,
    netTotalPaise: r.net_total_paise,
    amountWords: r.amount_words,
    dueDate: r.due_date,
    clientLines: safeJson<string[]>(r.client_lines_json, []),
    notes: r.notes,
    createdAt: r.created_at,
    cancelledAt: r.cancelled_at,
    cancelReason: r.cancel_reason,
    printCount: r.print_count,
    paidPaise: r.paid_paise,
    duePaise: r.status === 'cancelled' ? 0 : due,
    derivedStatus: derivedStatus(r),
    itemCount: r.item_count
  }
}

export interface BillFilters {
  clientId?: number | null
  search?: string
  limit?: number
  excludeCancelled?: boolean
}

export function listBills(db: DB, filter: BillFilters = {}): Bill[] {
  const where: string[] = []
  const params: Record<string, unknown> = {}
  if (filter.clientId) {
    where.push('b.client_id = @clientId')
    params.clientId = filter.clientId
  }
  if (filter.excludeCancelled) where.push("b.status = 'issued'")
  if (filter.search?.trim()) {
    where.push('(b.bill_no LIKE @q OR cl.name LIKE @q)')
    params.q = `%${filter.search.trim()}%`
  }
  const limit = filter.limit && filter.limit > 0 ? `LIMIT ${Math.trunc(filter.limit)}` : ''
  const rows = db
    .prepare(`${BILL_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.bill_date DESC, b.id DESC ${limit}`)
    .all(params) as BillRow[]
  return rows.map(mapBill)
}

export function getBill(db: DB, id: number): Bill {
  const row = db.prepare(`${BILL_SELECT} WHERE b.id = ?`).get(id) as BillRow | undefined
  if (!row) throw new Error('Bill not found')
  return mapBill(row)
}

interface BillItemRow {
  id: number
  bill_id: number
  trip_id: number | null
  line_no: number
  trip_date: string
  car_no: string
  order_form_no: string
  particulars: string
  base_amount_paise: number
}

export function getBillDetail(db: DB, id: number): BillDetail {
  const bill = getBill(db, id)
  const row = db.prepare('SELECT client_snapshot_json, business_snapshot_json FROM bills WHERE id = ?').get(id) as {
    client_snapshot_json: string
    business_snapshot_json: string
  }
  const items = (db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY line_no, id').all(id) as BillItemRow[]).map(
    (r): BillItem => ({
      id: r.id,
      billId: r.bill_id,
      tripId: r.trip_id,
      lineNo: r.line_no,
      tripDate: r.trip_date,
      carNo: r.car_no,
      orderFormNo: r.order_form_no,
      particulars: r.particulars,
      baseAmountPaise: r.base_amount_paise
    })
  )
  const paymentRows = db
    .prepare(
      `SELECT p.id AS payment_id, p.receipt_no, p.payment_date, p.method, p.amount_paise, pa.amount_paise AS allocated_paise, p.status
       FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
       WHERE pa.bill_id = ? AND pa.active = 1 AND p.status = 'active'
       ORDER BY p.payment_date, p.id`
    )
    .all(id) as {
    payment_id: number
    receipt_no: string
    payment_date: string
    method: string
    amount_paise: number
    allocated_paise: number
    status: 'active'
  }[]
  const payments: BillPaymentLine[] = paymentRows.map((p) => ({
    paymentId: p.payment_id,
    receiptNo: p.receipt_no,
    paymentDate: p.payment_date,
    method: p.method,
    amountPaise: p.allocated_paise,
    allocatedToBillPaise: p.allocated_paise,
    status: p.status
  }))
  return {
    ...bill,
    items,
    payments,
    clientSnapshot: safeJson<Record<string, unknown>>(row.client_snapshot_json, {}),
    businessSnapshot: safeJson<Record<string, unknown>>(row.business_snapshot_json, {})
  }
}

export function createBill(db: DB, input: BillCreateInput): BillDetail {
  const tripIds = Array.from(new Set((input.tripIds ?? []).map((id) => Math.trunc(Number(id))).filter((id) => id > 0)))
  if (tripIds.length === 0) throw new Error('Select at least one unbilled trip for this bill')
  if (!isISODate(input.billDate)) throw new Error('Bill date is invalid')
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(input.clientId) as
    | {
        id: number
        name: string
        contact_person: string
        salutation: string
        phone: string
        email: string
        address_line1: string
        address_line2: string
        city: string
        state: string
        state_code: string
        pincode: string
        gstin: string
        credit_days: number
      }
    | undefined
  if (!client) throw new Error('Client not found')

  const trips = tripIds.map((id) => getTrip(db, id))
  for (const trip of trips) {
    if (trip.clientId !== client.id) throw new Error(`Trip ${trip.orderFormNo} belongs to ${trip.clientName}, not ${client.name}`)
    if (trip.billId) throw new Error(`Trip ${trip.orderFormNo} is already billed on ${trip.billNo ?? 'another bill'}`)
    if (!trip.orderFormNo.trim()) throw new Error(`Trip ${trip.id} has no order form number`)
  }
  trips.sort((a, b) => (a.tripDate === b.tripDate ? a.id - b.id : a.tripDate.localeCompare(b.tripDate)))

  const settings = getSettings(db)
  const subtotalPaise = trips.reduce((sum, t) => sum + t.farePaise, 0)
  const totals = calculateBillTotals(subtotalPaise, settings.cgstRateBps, settings.sgstRateBps)
  const amountWords = amountInWords(totals.netTotalPaise)
  const fy = financialYear(input.billDate)
  const dueDate = addDays(input.billDate, client.credit_days)

  const clientForLines = {
    name: client.name,
    contactPerson: client.contact_person,
    salutation: client.salutation,
    addressLine1: client.address_line1,
    addressLine2: client.address_line2,
    city: client.city,
    pincode: client.pincode
  }
  const defaultLines = buildClientLines(clientForLines)
  const provided = Array.isArray(input.clientLines) ? input.clientLines : defaultLines
  const clientLines = [0, 1, 2].map((i) => String(provided[i] ?? defaultLines[i] ?? '').trim()).map((l) => l.toUpperCase())

  const snapshot: ClientSnapshot = {
    id: client.id,
    name: client.name,
    contactPerson: client.contact_person,
    phone: client.phone,
    email: client.email,
    gstin: client.gstin,
    addressLines: [client.address_line1, client.address_line2, [client.city, client.pincode].filter(Boolean).join(' ')].filter(Boolean),
    state: client.state,
    stateCode: client.state_code
  }
  const businessSnapshot = { ...settings.business, cgstRateBps: settings.cgstRateBps, sgstRateBps: settings.sgstRateBps }
  const now = nowStamp()
  const notes = String(input.notes ?? '').trim()

  const run = db.transaction(() => {
    const seq = ensureBillSequence(db, fy)
    const billNo = `${String(seq).padStart(4, '0')}/${fy}`
    const res = db
      .prepare(
        `INSERT INTO bills (bill_no, bill_date, fy, seq, client_id, status, subtotal_paise, cgst_rate_bps, sgst_rate_bps,
          cgst_paise, sgst_paise, gross_paise, round_off_paise, net_total_paise, amount_words, due_date, client_lines_json,
          client_snapshot_json, business_snapshot_json, notes, created_at)
         VALUES (@bill_no, @bill_date, @fy, @seq, @client_id, 'issued', @subtotal_paise, @cgst_rate_bps, @sgst_rate_bps,
          @cgst_paise, @sgst_paise, @gross_paise, @round_off_paise, @net_total_paise, @amount_words, @due_date, @client_lines_json,
          @client_snapshot_json, @business_snapshot_json, @notes, @created_at)`
      )
      .run({
        bill_no: billNo,
        bill_date: input.billDate,
        fy,
        seq,
        client_id: client.id,
        subtotal_paise: totals.subtotalPaise,
        cgst_rate_bps: totals.cgstRateBps,
        sgst_rate_bps: totals.sgstRateBps,
        cgst_paise: totals.cgstPaise,
        sgst_paise: totals.sgstPaise,
        gross_paise: totals.grossPaise,
        round_off_paise: totals.roundOffPaise,
        net_total_paise: totals.netTotalPaise,
        amount_words: amountWords,
        due_date: dueDate,
        client_lines_json: JSON.stringify(clientLines),
        client_snapshot_json: JSON.stringify(snapshot),
        business_snapshot_json: JSON.stringify(businessSnapshot),
        notes,
        created_at: now
      })
    const billId = Number(res.lastInsertRowid)
    db.prepare('UPDATE bill_sequences SET next_seq = ? WHERE fy = ?').run(seq + 1, fy)
    const insItem = db.prepare(
      `INSERT INTO bill_items (bill_id, trip_id, line_no, trip_date, car_no, order_form_no, particulars, base_amount_paise, snapshot_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    trips.forEach((trip, index) => {
      insItem.run(
        billId,
        trip.id,
        index + 1,
        trip.tripDate,
        trip.carNo,
        trip.orderFormNo,
        '',
        trip.farePaise,
        JSON.stringify({ trip, rateSnapshot: trip.rateSnapshot })
      )
    })
    const link = db.prepare('UPDATE trips SET bill_id = ?, updated_at = ? WHERE id = ? AND bill_id IS NULL')
    for (const trip of trips) {
      const info = link.run(billId, now, trip.id)
      if (info.changes !== 1) throw new Error(`Trip ${trip.orderFormNo} was billed by another operation`)
    }
    logAudit(
      db,
      'bill.issued',
      'bill',
      billId,
      `Bill ${billNo} issued to ${client.name} — ₹${(totals.netTotalPaise / 100).toFixed(2)}`,
      { billNo, billDate: input.billDate, tripIds: trips.map((t) => t.id), subtotalPaise: totals.subtotalPaise, netTotalPaise: totals.netTotalPaise }
    )
    return billId
  })

  return getBillDetail(db, run())
}

export function cancelBill(db: DB, id: number, reasonRaw: string): BillDetail {
  const reason = String(reasonRaw ?? '').trim()
  if (!reason) throw new Error('A reason is required to cancel a bill')
  const bill = getBill(db, id)
  if (bill.status === 'cancelled') throw new Error('This bill is already cancelled')
  const allocations = (
    db
      .prepare(
        `SELECT COALESCE(SUM(pa.amount_paise), 0) AS paid FROM payment_allocations pa
         JOIN payments p ON p.id = pa.payment_id
         WHERE pa.bill_id = ? AND pa.active = 1 AND p.status = 'active'`
      )
      .get(id) as { paid: number }
  ).paid
  if (allocations > 0) {
    throw new Error('This bill has payments applied. Void or reallocate those payments before cancelling it.')
  }
  const now = nowStamp()
  const run = db.transaction(() => {
    db.prepare("UPDATE bills SET status = 'cancelled', cancelled_at = ?, cancel_reason = ? WHERE id = ?").run(now, reason, id)
    db.prepare('UPDATE trips SET bill_id = NULL, updated_at = ? WHERE bill_id = ?').run(now, id)
    logAudit(
      db,
      'bill.cancelled',
      'bill',
      id,
      `Bill ${bill.billNo} cancelled — ${reason}`,
      { billNo: bill.billNo, reason, netTotalPaise: bill.netTotalPaise }
    )
  })
  run()
  return getBillDetail(db, id)
}

export function markBillPrinted(db: DB, id: number): void {
  const bill = getBill(db, id)
  db.prepare('UPDATE bills SET print_count = print_count + 1 WHERE id = ?').run(id)
  logAudit(db, 'bill.printed', 'bill', id, `Bill ${bill.billNo} printed`)
}

/** Human readable client lines for PDFs and on-screen detail. */
export function describeBillPeriod(bill: Pick<Bill, 'billDate'>): string {
  return formatDMY(bill.billDate)
}
