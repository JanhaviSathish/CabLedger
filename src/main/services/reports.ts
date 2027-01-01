import { diffDays, formatDMY, isISODate, monthRange, nowStamp, startOfMonth, todayISO } from '@shared/date'
import { formatRupees } from '@shared/money'
import type {
  AgingRow,
  Bill,
  DashboardData,
  GstReportRow,
  PaymentMethod,
  ReportsData,
  Statement,
  StatementLine
} from '@shared/types'
import type { DB } from '../db'
import { listAudit } from './audit'
import { listBills } from './bills'
import { getClient, listClients } from './clients'
import { listDueItems } from './expenses'
import { getPnL } from './finance'
import { listPayments } from './payments'

function monthBounds(iso: string): { from: string; next: string } {
  const from = startOfMonth(iso)
  const [y, m] = from.split('-').map(Number)
  const ny = m === 12 ? y + 1 : y
  const nm = m === 12 ? 1 : m + 1
  const next = `${ny}-${String(nm).padStart(2, '0')}-01`
  return { from, next }
}

export function getDashboard(db: DB): DashboardData {
  const today = todayISO()
  const clients = listClients(db, true)
  const activeClients = clients.filter((c) => c.active)
  let totalReceivablePaise = 0
  let totalAdvancePaise = 0
  for (const c of clients) {
    const bal = c.balancePaise ?? 0
    if (bal > 0) totalReceivablePaise += bal
    else totalAdvancePaise += -bal
  }
  const overdueRows = db
    .prepare(
      `SELECT b.client_id, COALESCE(SUM(b.net_total_paise - COALESCE((
          SELECT SUM(pa.amount_paise) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
        ), 0)), 0) AS due
       FROM bills b
       WHERE b.status = 'issued' AND b.due_date < ? AND b.net_total_paise > COALESCE((
          SELECT SUM(pa.amount_paise) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
        ), 0)
       GROUP BY b.client_id`
    )
    .all(today) as { client_id: number; due: number }[]
  const overdueByClient = new Map(overdueRows.map((r) => [r.client_id, r.due]))
  const totalOverduePaise = overdueRows.reduce((s, r) => s + r.due, 0)

  const unbilled = db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(fare_paise), 0) AS v FROM trips WHERE bill_id IS NULL').get() as {
    c: number
    v: number
  }
  const activeRatesCount = (db.prepare('SELECT COUNT(*) AS c FROM rates WHERE active = 1').get() as { c: number }).c
  const todayTripsCount = (db.prepare('SELECT COUNT(*) AS c FROM trips WHERE trip_date = ?').get(today) as { c: number }).c
  const { from: monthFrom, next: monthNext } = monthBounds(today)
  const monthBilledPaise = (
    db
      .prepare("SELECT COALESCE(SUM(net_total_paise), 0) AS v FROM bills WHERE status = 'issued' AND bill_date >= ? AND bill_date < ?")
      .get(monthFrom, monthNext) as { v: number }
  ).v
  const monthCollectedPaise = (
    db
      .prepare("SELECT COALESCE(SUM(amount_paise), 0) AS v FROM payments WHERE status = 'active' AND payment_date >= ? AND payment_date < ?")
      .get(monthFrom, monthNext) as { v: number }
  ).v
  const thisMonth = monthRange(today.slice(0, 7))
  const monthPnl = getPnL(db, thisMonth.from, thisMonth.to)
  const dues = listDueItems(db, today)

  const topDebtors = activeClients
    .filter((c) => (c.balancePaise ?? 0) > 0)
    .sort((a, b) => (b.balancePaise ?? 0) - (a.balancePaise ?? 0))
    .slice(0, 6)
    .map((c) => ({
      clientId: c.id,
      clientName: c.name,
      balancePaise: c.balancePaise ?? 0,
      overduePaise: overdueByClient.get(c.id) ?? 0
    }))

  return {
    totalReceivablePaise,
    totalOverduePaise,
    totalAdvancePaise,
    unbilledTripsCount: unbilled.c,
    unbilledValuePaise: unbilled.v,
    clientsCount: activeClients.length,
    activeRatesCount,
    todayTripsCount,
    monthBilledPaise,
    monthCollectedPaise,
    monthIncomePaise: monthPnl.income.totalIncomePaise,
    monthExpensesPaise: monthPnl.expenses.totalPaise,
    monthNetProfitPaise: monthPnl.netProfitPaise,
    driverAdvancesOutstandingPaise: monthPnl.memo.driverAdvancesOutstandingPaise,
    dueItems: dues.items.slice(0, 6),
    overdueDuesCount: dues.overdueCount,
    dueSoonDuesCount: dues.dueSoonCount,
    recentBills: listBills(db, { limit: 6 }),
    recentPayments: listPayments(db, { limit: 6 }),
    recentActivity: listAudit(db, 12),
    topDebtors
  }
}

export function getStatement(db: DB, clientId: number, from: string, to: string): Statement {
  if (!isISODate(from) || !isISODate(to)) throw new Error('Statement dates are invalid')
  if (from > to) throw new Error('Statement start date must be before the end date')
  const client = getClient(db, clientId)

  const billsBefore = (
    db.prepare("SELECT COALESCE(SUM(net_total_paise), 0) AS v FROM bills WHERE client_id = ? AND status = 'issued' AND bill_date < ?").get(clientId, from) as { v: number }
  ).v
  const paymentsBefore = (
    db.prepare("SELECT COALESCE(SUM(amount_paise), 0) AS v FROM payments WHERE client_id = ? AND status = 'active' AND payment_date < ?").get(clientId, from) as { v: number }
  ).v
  const openingBalancePaise = client.openingBalancePaise + billsBefore - paymentsBefore

  const billRows = db
    .prepare("SELECT * FROM bills WHERE client_id = ? AND status = 'issued' AND bill_date >= ? AND bill_date <= ? ORDER BY bill_date, id")
    .all(clientId, from, to) as {
    id: number
    bill_no: string
    bill_date: string
    net_total_paise: number
    item_count?: number
  }[]
  const billIds = billRows.map((b) => b.id)
  let itemCounts = new Map<number, number>()
  if (billIds.length) {
    const ph = billIds.map(() => '?').join(',')
    const counts = db.prepare(`SELECT bill_id, COUNT(*) AS c FROM bill_items WHERE bill_id IN (${ph}) GROUP BY bill_id`).all(...billIds) as { bill_id: number; c: number }[]
    itemCounts = new Map(counts.map((c) => [c.bill_id, c.c]))
  }
  const payRows = db
    .prepare("SELECT * FROM payments WHERE client_id = ? AND status = 'active' AND payment_date >= ? AND payment_date <= ? ORDER BY payment_date, id")
    .all(clientId, from, to) as { id: number; receipt_no: string; payment_date: string; amount_paise: number; method: PaymentMethod; reference: string }[]

  type Sortable = { date: string; order: number; id: number; line: Omit<StatementLine, 'balancePaise'> }
  const items: Sortable[] = []
  for (const b of billRows) {
    const count = itemCounts.get(b.id) ?? 0
    items.push({
      date: b.bill_date,
      order: 0,
      id: b.id,
      line: {
        date: b.bill_date,
        type: 'bill',
        refNo: b.bill_no,
        description: `Bill — ${count} ${count === 1 ? 'trip' : 'trips'}`,
        debitPaise: b.net_total_paise,
        creditPaise: 0,
        billId: b.id
      }
    })
  }
  for (const p of payRows) {
    const method =
      { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', cheque: 'Cheque', card: 'Card', other: 'Other' }[p.method] ??
      String(p.method).replace(/_/g, ' ')
    items.push({
      date: p.payment_date,
      order: 1,
      id: p.id,
      line: {
        date: p.payment_date,
        type: 'payment',
        refNo: p.receipt_no,
        description: `Payment received — ${method}${p.reference ? ` (${p.reference})` : ''}`,
        debitPaise: 0,
        creditPaise: p.amount_paise,
        paymentId: p.id
      }
    })
  }
  items.sort((a, b) => (a.date === b.date ? (a.order === b.order ? a.id - b.id : a.order - b.order) : a.date.localeCompare(b.date)))

  let running = openingBalancePaise
  const lines: StatementLine[] = items.map((it) => {
    running += it.line.debitPaise - it.line.creditPaise
    return { ...it.line, balancePaise: running }
  })
  const totalBillsPaise = billRows.reduce((s, b) => s + b.net_total_paise, 0)
  const totalPaymentsPaise = payRows.reduce((s, p) => s + p.amount_paise, 0)

  return {
    client,
    from,
    to,
    openingBalancePaise,
    closingBalancePaise: openingBalancePaise + totalBillsPaise - totalPaymentsPaise,
    totalBillsPaise,
    totalPaymentsPaise,
    lines,
    generatedAt: nowStamp()
  }
}

function emptyAging(): Omit<AgingRow, 'clientId' | 'clientName'> {
  return { currentPaise: 0, d1To30Paise: 0, d31To60Paise: 0, d61To90Paise: 0, d90PlusPaise: 0, totalDuePaise: 0, advancePaise: 0, ledgerBalancePaise: 0 }
}

export function getReports(db: DB, from: string, to: string): ReportsData {
  if (!isISODate(from) || !isISODate(to)) throw new Error('Report dates are invalid')
  if (from > to) throw new Error('Report start date must be before the end date')
  const today = todayISO()
  const clients = listClients(db, true)

  const unpaidBills = db
    .prepare(
      `SELECT b.client_id, b.due_date, b.net_total_paise - COALESCE((
          SELECT SUM(pa.amount_paise) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
        ), 0) AS due
       FROM bills b
       WHERE b.status = 'issued'
         AND b.net_total_paise > COALESCE((
          SELECT SUM(pa.amount_paise) FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
        ), 0)`
    )
    .all() as { client_id: number; due_date: string; due: number }[]

  const dueByClient = new Map<number, { due_date: string; due: number }[]>()
  for (const b of unpaidBills) {
    const list = dueByClient.get(b.client_id) ?? []
    list.push({ due_date: b.due_date, due: b.due })
    dueByClient.set(b.client_id, list)
  }

  const rows: AgingRow[] = []
  for (const c of clients) {
    const buckets = emptyAging()
    const opening = c.openingBalancePaise
    buckets.currentPaise += Math.max(0, opening)
    for (const b of dueByClient.get(c.id) ?? []) {
      if (b.due_date >= today) buckets.currentPaise += b.due
      else {
        const late = diffDays(b.due_date, today)
        if (late <= 30) buckets.d1To30Paise += b.due
        else if (late <= 60) buckets.d31To60Paise += b.due
        else if (late <= 90) buckets.d61To90Paise += b.due
        else buckets.d90PlusPaise += b.due
      }
    }
    buckets.totalDuePaise = buckets.currentPaise + buckets.d1To30Paise + buckets.d31To60Paise + buckets.d61To90Paise + buckets.d90PlusPaise
    buckets.ledgerBalancePaise = c.balancePaise ?? 0
    buckets.advancePaise = Math.max(0, -buckets.ledgerBalancePaise)
    if (buckets.totalDuePaise !== 0 || buckets.advancePaise !== 0 || buckets.ledgerBalancePaise !== 0) {
      rows.push({ clientId: c.id, clientName: c.name, ...buckets })
    }
  }
  rows.sort((a, b) => b.totalDuePaise - a.totalDuePaise || a.clientName.localeCompare(b.clientName))
  const totals = emptyAging()
  for (const r of rows) {
    totals.currentPaise += r.currentPaise
    totals.d1To30Paise += r.d1To30Paise
    totals.d31To60Paise += r.d31To60Paise
    totals.d61To90Paise += r.d61To90Paise
    totals.d90PlusPaise += r.d90PlusPaise
    totals.totalDuePaise += r.totalDuePaise
    totals.advancePaise += r.advancePaise
    totals.ledgerBalancePaise += r.ledgerBalancePaise
  }

  const gstRowsRaw = db
    .prepare(
      `SELECT b.id, b.bill_no, b.bill_date, cl.name AS client_name, b.subtotal_paise, b.cgst_paise, b.sgst_paise,
        b.round_off_paise, b.net_total_paise, b.status
       FROM bills b JOIN clients cl ON cl.id = b.client_id
       WHERE b.bill_date >= ? AND b.bill_date <= ?
       ORDER BY b.bill_date, b.id`
    )
    .all(from, to) as {
    id: number
    bill_no: string
    bill_date: string
    client_name: string
    subtotal_paise: number
    cgst_paise: number
    sgst_paise: number
    round_off_paise: number
    net_total_paise: number
    status: 'issued' | 'cancelled'
  }[]
  const gstRows: GstReportRow[] = gstRowsRaw.map((r) => ({
    billId: r.id,
    billNo: r.bill_no,
    billDate: r.bill_date,
    clientName: r.client_name,
    subtotalPaise: r.subtotal_paise,
    cgstPaise: r.cgst_paise,
    sgstPaise: r.sgst_paise,
    roundOffPaise: r.round_off_paise,
    netTotalPaise: r.net_total_paise,
    status: r.status
  }))
  const gstTotals = {
    billsCount: 0,
    cancelledCount: 0,
    subtotalPaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    roundOffPaise: 0,
    netTotalPaise: 0
  }
  for (const r of gstRows) {
    if (r.status === 'cancelled') {
      gstTotals.cancelledCount += 1
      continue
    }
    gstTotals.billsCount += 1
    gstTotals.subtotalPaise += r.subtotalPaise
    gstTotals.cgstPaise += r.cgstPaise
    gstTotals.sgstPaise += r.sgstPaise
    gstTotals.roundOffPaise += r.roundOffPaise
    gstTotals.netTotalPaise += r.netTotalPaise
  }

  return {
    asOf: today,
    from,
    to,
    aging: { rows, totals },
    gst: { rows: gstRows, totals: gstTotals }
  }
}

export function describeBillForCsv(b: Bill): string {
  return `${b.billNo} — ${formatDMY(b.billDate)} — ${formatRupees(b.netTotalPaise)}`
}
