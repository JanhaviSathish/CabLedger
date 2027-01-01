import { isISODate, nextMonthKey, todayISO } from '@shared/date'
import type { BillDerivedStatus, IncomeBillRow, IncomeSummary, PnLCategoryRow, PnLData, PnLMonthRow } from '@shared/types'
import type { DB } from '../db'
import { driverAdvancesOutstanding } from './expenses'

function validateRange(from: string, to: string, label: string): void {
  if (!isISODate(from) || !isISODate(to)) throw new Error(`${label} dates are invalid`)
  if (from > to) throw new Error(`${label} start date must be before the end date`)
}

interface IncomeBillSqlRow {
  id: number
  bill_no: string
  bill_date: string
  due_date: string
  client_id: number
  client_name: string
  subtotal_paise: number
  cgst_paise: number
  sgst_paise: number
  round_off_paise: number
  net_total_paise: number
  paid_paise: number
}

function billStatus(r: Pick<IncomeBillSqlRow, 'net_total_paise' | 'paid_paise' | 'due_date'>, today: string): BillDerivedStatus {
  const due = r.net_total_paise - r.paid_paise
  if (due <= 0) return 'paid'
  if (r.paid_paise > 0) return 'partial'
  if (r.due_date < today) return 'overdue'
  return 'unpaid'
}

export function getIncomeSummary(db: DB, from: string, to: string): IncomeSummary {
  validateRange(from, to, 'Income')
  const today = todayISO()
  const rows = db
    .prepare(
      `SELECT b.id, b.bill_no, b.bill_date, b.due_date, b.client_id, cl.name AS client_name,
         b.subtotal_paise, b.cgst_paise, b.sgst_paise, b.round_off_paise, b.net_total_paise,
         COALESCE((
           SELECT SUM(pa.amount_paise) FROM payment_allocations pa
           JOIN payments p ON p.id = pa.payment_id
           WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
         ), 0) AS paid_paise
       FROM bills b JOIN clients cl ON cl.id = b.client_id
       WHERE b.status = 'issued' AND b.bill_date >= ? AND b.bill_date <= ?
       ORDER BY b.bill_date, b.id`
    )
    .all(from, to) as IncomeBillSqlRow[]

  const bills: IncomeBillRow[] = rows.map((r) => ({
    billId: r.id,
    billNo: r.bill_no,
    billDate: r.bill_date,
    clientId: r.client_id,
    clientName: r.client_name,
    subtotalPaise: r.subtotal_paise,
    cgstPaise: r.cgst_paise,
    sgstPaise: r.sgst_paise,
    roundOffPaise: r.round_off_paise,
    netTotalPaise: r.net_total_paise,
    paidPaise: r.paid_paise,
    balancePaise: Math.max(0, r.net_total_paise - r.paid_paise),
    derivedStatus: billStatus(r, today)
  }))

  const billsCount = bills.length
  const billedExclGstPaise = bills.reduce((s, b) => s + b.subtotalPaise, 0)
  const cgstPaise = bills.reduce((s, b) => s + b.cgstPaise, 0)
  const sgstPaise = bills.reduce((s, b) => s + b.sgstPaise, 0)
  const roundOffPaise = bills.reduce((s, b) => s + b.roundOffPaise, 0)
  const totalBilledPaise = bills.reduce((s, b) => s + b.netTotalPaise, 0)
  const outstandingOnBillsPaise = bills.reduce((s, b) => s + b.balancePaise, 0)

  const cancelledCount = (
    db
      .prepare("SELECT COUNT(*) AS c FROM bills WHERE status = 'cancelled' AND bill_date >= ? AND bill_date <= ?")
      .get(from, to) as { c: number }
  ).c

  const receivedInPeriodPaise = (
    db
      .prepare("SELECT COALESCE(SUM(amount_paise), 0) AS v FROM payments WHERE status = 'active' AND payment_date >= ? AND payment_date <= ?")
      .get(from, to) as { v: number }
  ).v

  const outstandingTotalPaise = (
    db
      .prepare(
        `SELECT COALESCE(SUM(
           CASE WHEN b.net_total_paise > COALESCE((
             SELECT SUM(pa.amount_paise) FROM payment_allocations pa
             JOIN payments p ON p.id = pa.payment_id
             WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
           ), 0)
           THEN b.net_total_paise - COALESCE((
             SELECT SUM(pa.amount_paise) FROM payment_allocations pa
             JOIN payments p ON p.id = pa.payment_id
             WHERE pa.bill_id = b.id AND pa.active = 1 AND p.status = 'active'
           ), 0) ELSE 0 END
         ), 0) AS v
         FROM bills b WHERE b.status = 'issued'`
      )
      .get() as { v: number }
  ).v

  const unbilled = db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(fare_paise), 0) AS v FROM trips WHERE bill_id IS NULL').get() as {
    c: number
    v: number
  }

  return {
    from,
    to,
    bills,
    totals: {
      billsCount,
      cancelledCount,
      billedExclGstPaise,
      cgstPaise,
      sgstPaise,
      gstPaise: cgstPaise + sgstPaise,
      roundOffPaise,
      totalBilledPaise,
      receivedInPeriodPaise,
      outstandingOnBillsPaise,
      outstandingTotalPaise
    },
    unbilledTripsCount: unbilled.c,
    unbilledValuePaise: unbilled.v
  }
}

export function getPnL(db: DB, from: string, to: string): PnLData {
  validateRange(from, to, 'Profit & loss')

  const billAgg = db
    .prepare(
      `SELECT COUNT(*) AS bills_count,
         COALESCE(SUM(subtotal_paise), 0) AS subtotal_paise,
         COALESCE(SUM(round_off_paise), 0) AS round_off_paise,
         COALESCE(SUM(cgst_paise + sgst_paise), 0) AS gst_paise
       FROM bills WHERE status = 'issued' AND bill_date >= ? AND bill_date <= ?`
    )
    .get(from, to) as { bills_count: number; subtotal_paise: number; round_off_paise: number; gst_paise: number }

  const expenseAgg = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise,
         COALESCE(SUM(CASE WHEN status = 'unpaid' THEN amount_paise ELSE 0 END), 0) AS unpaid_paise,
         COALESCE(SUM(CASE WHEN status = 'unpaid' THEN 1 ELSE 0 END), 0) AS unpaid_count
       FROM expenses WHERE expense_date >= ? AND expense_date <= ?`
    )
    .get(from, to) as { total_paise: number; unpaid_paise: number; unpaid_count: number }

  const categoryRows = db
    .prepare(
      `SELECT c.id AS category_id, c.name AS category_name, COALESCE(SUM(e.amount_paise), 0) AS amount_paise
       FROM expense_categories c
       LEFT JOIN expenses e ON e.category_id = c.id AND e.expense_date >= ? AND e.expense_date <= ?
       GROUP BY c.id
       HAVING c.active = 1 OR COALESCE(SUM(e.amount_paise), 0) > 0
       ORDER BY c.sort_order, c.id`
    )
    .all(from, to) as { category_id: number; category_name: string; amount_paise: number }[]
  const rows: PnLCategoryRow[] = categoryRows.map((r) => ({
    categoryId: r.category_id,
    categoryName: r.category_name,
    amountPaise: r.amount_paise
  }))

  const incomeByMonth = new Map(
    (
      db
        .prepare(
          `SELECT substr(bill_date, 1, 7) AS month, COALESCE(SUM(subtotal_paise), 0) AS subtotal_paise,
             COALESCE(SUM(round_off_paise), 0) AS round_off_paise
           FROM bills WHERE status = 'issued' AND bill_date >= ? AND bill_date <= ? GROUP BY month`
        )
        .all(from, to) as { month: string; subtotal_paise: number; round_off_paise: number }[]
    ).map((r) => [r.month, r])
  )
  const expensesByMonth = new Map(
    (
      db
        .prepare(
          `SELECT substr(expense_date, 1, 7) AS month, COALESCE(SUM(amount_paise), 0) AS amount_paise
           FROM expenses WHERE expense_date >= ? AND expense_date <= ? GROUP BY month`
        )
        .all(from, to) as { month: string; amount_paise: number }[]
    ).map((r) => [r.month, r.amount_paise])
  )

  const months: PnLMonthRow[] = []
  let cursor = from.slice(0, 7)
  const lastMonth = to.slice(0, 7)
  let guard = 0
  while (cursor <= lastMonth && guard < 600) {
    const inc = incomeByMonth.get(cursor)
    const incomePaise = inc?.subtotal_paise ?? 0
    const roundOffPaise = inc?.round_off_paise ?? 0
    const expensesPaise = expensesByMonth.get(cursor) ?? 0
    const totalIncomePaise = incomePaise + roundOffPaise
    months.push({
      month: cursor,
      incomePaise,
      roundOffPaise,
      totalIncomePaise,
      expensesPaise,
      netProfitPaise: totalIncomePaise - expensesPaise
    })
    cursor = nextMonthKey(cursor)
    guard += 1
  }

  const totalIncomePaise = billAgg.subtotal_paise + billAgg.round_off_paise
  return {
    from,
    to,
    income: {
      subtotalPaise: billAgg.subtotal_paise,
      roundOffPaise: billAgg.round_off_paise,
      totalIncomePaise,
      billsCount: billAgg.bills_count
    },
    expenses: {
      rows,
      totalPaise: expenseAgg.total_paise,
      unpaidPaise: expenseAgg.unpaid_paise,
      unpaidCount: expenseAgg.unpaid_count
    },
    netProfitPaise: totalIncomePaise - expenseAgg.total_paise,
    months,
    memo: {
      gstPaise: billAgg.gst_paise,
      unpaidExpensesPaise: expenseAgg.unpaid_paise,
      driverAdvancesOutstandingPaise: driverAdvancesOutstanding(db)
    }
  }
}
