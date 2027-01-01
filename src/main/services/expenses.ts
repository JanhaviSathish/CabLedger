import { addDays, addMonthsClamped, formatDMY, isISODate, nowStamp, todayISO } from '@shared/date'
import { formatRupees } from '@shared/money'
import type {
  Driver,
  DriverAdvance,
  DriverAdvanceInput,
  DriverInput,
  DueBadge,
  DueItem,
  Expense,
  ExpenseCategory,
  ExpenseCategoryInput,
  ExpenseDueState,
  ExpenseFilter,
  ExpenseInput,
  ExpenseMethod,
  ExpenseSummary,
  MarkExpensePaidInput,
  PaymentMethod,
  RecurringFrequency,
  RecurringTemplate,
  RecurringTemplateInput
} from '@shared/types'
import type { DB } from '../db'
import { logAudit } from './audit'

const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other']
const EXPENSE_METHODS: ExpenseMethod[] = [...PAYMENT_METHODS, 'advance']
const FREQUENCIES: RecurringFrequency[] = ['weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'custom_months']
const MAX_AMOUNT_PAISE = 9_999_999_900
const DUE_SOON_DAYS = 7

function clean(value: unknown): string {
  return String(value ?? '').trim()
}

function cleanCarNo(value: unknown): string {
  return clean(value).toUpperCase()
}

function roundInt(value: unknown): number {
  const n = Math.trunc(Number(value))
  return Number.isFinite(n) ? n : 0
}

function validateAmount(value: unknown, label: string): number {
  const amount = Math.trunc(Number(value))
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`${label} must be greater than zero`)
  if (amount > MAX_AMOUNT_PAISE) throw new Error(`${label} is too large`)
  return amount
}

/* ------------------------------------------------------------ Categories */

interface CategoryRow {
  id: number
  name: string
  sort_order: number
  active: number
  created_at: string
}

function mapCategory(r: CategoryRow): ExpenseCategory {
  return { id: r.id, name: r.name, sortOrder: r.sort_order, active: r.active === 1, createdAt: r.created_at }
}

export function listExpenseCategories(db: DB, includeInactive = true): ExpenseCategory[] {
  const rows = db
    .prepare(`SELECT * FROM expense_categories ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort_order, id`)
    .all() as CategoryRow[]
  return rows.map(mapCategory)
}

export function getExpenseCategory(db: DB, id: number): ExpenseCategory {
  const row = db.prepare('SELECT * FROM expense_categories WHERE id = ?').get(id) as CategoryRow | undefined
  if (!row) throw new Error('Expense category not found')
  return mapCategory(row)
}

export function saveExpenseCategory(db: DB, input: ExpenseCategoryInput): ExpenseCategory {
  const name = clean(input.name)
  if (!name) throw new Error('Category name is required')
  if (name.length > 60) throw new Error('Category name is too long')
  const id = input.id ? Math.trunc(Number(input.id)) : null
  const duplicate = db
    .prepare('SELECT id FROM expense_categories WHERE name = ? COLLATE NOCASE AND id != ?')
    .get(name, id ?? 0) as { id: number } | undefined
  if (duplicate) throw new Error(`A category named "${name}" already exists`)
  const now = nowStamp()

  if (id) {
    const existing = getExpenseCategory(db, id)
    const active = input.active === undefined ? existing.active : Boolean(input.active)
    if (existing.active && !active) {
      const others = (
        db.prepare('SELECT COUNT(*) AS c FROM expense_categories WHERE active = 1 AND id != ?').get(id) as { c: number }
      ).c
      if (others === 0) throw new Error('At least one expense category must stay active')
    }
    db.prepare('UPDATE expense_categories SET name = ?, active = ? WHERE id = ?').run(name, active ? 1 : 0, id)
    const changed =
      existing.name !== name
        ? active === existing.active
          ? `renamed to ${name}`
          : `${existing.name} renamed to ${name} and ${active ? 'restored' : 'hidden'}`
        : active
          ? 'restored'
          : 'hidden'
    logAudit(db, 'expense_category.saved', 'expense_category', id, `Expense category ${changed}`, { name, active })
    return getExpenseCategory(db, id)
  }

  const maxSort = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM expense_categories').get() as { m: number }).m
  const res = db
    .prepare('INSERT INTO expense_categories (name, sort_order, active, created_at) VALUES (?, ?, ?, ?)')
    .run(name, maxSort + 1, input.active === false ? 0 : 1, now)
  const newId = Number(res.lastInsertRowid)
  logAudit(db, 'expense_category.saved', 'expense_category', newId, `Expense category ${name} added`, { name })
  return getExpenseCategory(db, newId)
}

/* --------------------------------------------------------------- Drivers */

interface DriverRow {
  id: number
  name: string
  phone: string
  active: number
  created_at: string
  advanced_paise: number
  adjusted_paise: number
}

const DRIVER_SELECT = `
  SELECT d.*,
    COALESCE((SELECT SUM(a.amount_paise) FROM driver_advances a WHERE a.driver_id = d.id), 0) AS advanced_paise,
    COALESCE((
      SELECT SUM(adj.amount_paise) FROM driver_advance_adjustments adj
      JOIN driver_advances a ON a.id = adj.advance_id
      WHERE a.driver_id = d.id
    ), 0) AS adjusted_paise
  FROM drivers d
`

function mapDriver(r: DriverRow): Driver {
  const adjusted = Math.min(r.adjusted_paise, r.advanced_paise)
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    active: r.active === 1,
    advancedPaise: r.advanced_paise,
    adjustedPaise: adjusted,
    outstandingPaise: Math.max(0, r.advanced_paise - adjusted),
    createdAt: r.created_at
  }
}

export function listDrivers(db: DB): Driver[] {
  const rows = db.prepare(`${DRIVER_SELECT} ORDER BY d.active DESC, d.name COLLATE NOCASE, d.id`).all() as DriverRow[]
  return rows.map(mapDriver)
}

export function getDriver(db: DB, id: number): Driver {
  const row = db.prepare(`${DRIVER_SELECT} WHERE d.id = ?`).get(id) as DriverRow | undefined
  if (!row) throw new Error('Driver not found')
  return mapDriver(row)
}

export function saveDriver(db: DB, input: DriverInput): Driver {
  const name = clean(input.name)
  if (!name) throw new Error('Driver name is required')
  if (name.length > 80) throw new Error('Driver name is too long')
  const phone = clean(input.phone).slice(0, 40)
  const id = input.id ? Math.trunc(Number(input.id)) : null
  if (id) {
    const existing = getDriver(db, id)
    const active = input.active === undefined ? existing.active : Boolean(input.active)
    db.prepare('UPDATE drivers SET name = ?, phone = ?, active = ? WHERE id = ?').run(name, phone, active ? 1 : 0, id)
    logAudit(db, 'driver.saved', 'driver', id, `Driver ${name} updated`, { name, phone, active })
    return getDriver(db, id)
  }
  const res = db
    .prepare('INSERT INTO drivers (name, phone, active, created_at) VALUES (?, ?, ?, ?)')
    .run(name, phone, input.active === false ? 0 : 1, nowStamp())
  const newId = Number(res.lastInsertRowid)
  logAudit(db, 'driver.saved', 'driver', newId, `Driver ${name} added`, { name, phone })
  return getDriver(db, newId)
}

/* -------------------------------------------------------- Driver advances */

interface AdvanceRow {
  id: number
  driver_id: number
  driver_name: string
  advance_date: string
  amount_paise: number
  method: PaymentMethod
  note: string
  created_at: string
  adjusted_paise: number
}

const ADVANCE_SELECT = `
  SELECT a.*, d.name AS driver_name,
    COALESCE((SELECT SUM(adj.amount_paise) FROM driver_advance_adjustments adj WHERE adj.advance_id = a.id), 0) AS adjusted_paise
  FROM driver_advances a JOIN drivers d ON d.id = a.driver_id
`

function mapAdvance(r: AdvanceRow): DriverAdvance {
  const adjusted = Math.min(r.adjusted_paise, r.amount_paise)
  return {
    id: r.id,
    driverId: r.driver_id,
    driverName: r.driver_name,
    advanceDate: r.advance_date,
    amountPaise: r.amount_paise,
    method: r.method,
    note: r.note,
    adjustedPaise: adjusted,
    outstandingPaise: Math.max(0, r.amount_paise - adjusted),
    createdAt: r.created_at
  }
}

export function listDriverAdvances(db: DB, filter: { driverId?: number | null } = {}): DriverAdvance[] {
  const params: unknown[] = []
  let where = ''
  if (filter.driverId) {
    where = 'WHERE a.driver_id = ?'
    params.push(Math.trunc(Number(filter.driverId)))
  }
  const rows = db.prepare(`${ADVANCE_SELECT} ${where} ORDER BY a.advance_date DESC, a.id DESC`).all(...params) as AdvanceRow[]
  return rows.map(mapAdvance)
}

export function getDriverAdvance(db: DB, id: number): DriverAdvance {
  const row = db.prepare(`${ADVANCE_SELECT} WHERE a.id = ?`).get(id) as AdvanceRow | undefined
  if (!row) throw new Error('Advance not found')
  return mapAdvance(row)
}

export function recordDriverAdvance(db: DB, input: DriverAdvanceInput): DriverAdvance {
  const driverId = Math.trunc(Number(input.driverId))
  const driver = db.prepare('SELECT id, name FROM drivers WHERE id = ?').get(driverId) as { id: number; name: string } | undefined
  if (!driver) throw new Error('Choose a driver for this advance')
  if (!isISODate(input.advanceDate)) throw new Error('Advance date is invalid')
  const amount = validateAmount(input.amountPaise, 'Advance amount')
  if (!PAYMENT_METHODS.includes(input.method)) throw new Error('Choose a valid payment method')
  const note = clean(input.note)
  const res = db
    .prepare('INSERT INTO driver_advances (driver_id, advance_date, amount_paise, method, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(driverId, input.advanceDate, amount, input.method, note, nowStamp())
  const id = Number(res.lastInsertRowid)
  logAudit(db, 'advance.recorded', 'driver_advance', id, `Advance ${formatRupees(amount)} given to ${driver.name}`, {
    driverId,
    advanceDate: input.advanceDate,
    amountPaise: amount,
    method: input.method
  })
  return getDriverAdvance(db, id)
}

export function deleteDriverAdvance(db: DB, id: number): void {
  const advance = getDriverAdvance(db, id)
  if (advance.adjustedPaise > 0) {
    throw new Error('This advance has already been used against an expense. Release it from that expense first.')
  }
  db.prepare('DELETE FROM driver_advances WHERE id = ?').run(id)
  logAudit(db, 'advance.deleted', 'driver_advance', id, `Advance ${formatRupees(advance.amountPaise)} to ${advance.driverName} deleted`, {
    driverId: advance.driverId,
    amountPaise: advance.amountPaise
  })
}

export function driverAdvancesOutstanding(db: DB, driverId?: number | null): number {
  const filter = driverId ? 'WHERE a.driver_id = ?' : ''
  const params = driverId ? [Math.trunc(Number(driverId)), Math.trunc(Number(driverId))] : []
  const row = db
    .prepare(
      `SELECT COALESCE((SELECT SUM(a.amount_paise) FROM driver_advances a ${filter}), 0) -
              COALESCE((SELECT SUM(adj.amount_paise) FROM driver_advance_adjustments adj
                        JOIN driver_advances a ON a.id = adj.advance_id ${filter}), 0) AS outstanding`
    )
    .get(...params) as { outstanding: number }
  return Math.max(0, row.outstanding)
}

/** Draw down a driver's advances, oldest first, up to maxPaise. Must be called inside a transaction. */
function drawAdvances(db: DB, driverId: number, expenseId: number, maxPaise: number, now: string): number {
  if (maxPaise <= 0) return 0
  const rows = db
    .prepare(
      `SELECT a.id, a.amount_paise - COALESCE((
          SELECT SUM(adj.amount_paise) FROM driver_advance_adjustments adj WHERE adj.advance_id = a.id
        ), 0) AS outstanding
       FROM driver_advances a
       WHERE a.driver_id = ?
       ORDER BY a.advance_date ASC, a.id ASC`
    )
    .all(driverId) as { id: number; outstanding: number }[]
  const ins = db.prepare('INSERT INTO driver_advance_adjustments (advance_id, expense_id, amount_paise, created_at) VALUES (?, ?, ?, ?)')
  let remaining = maxPaise
  let applied = 0
  for (const row of rows) {
    if (remaining <= 0) break
    const take = Math.min(Math.max(0, row.outstanding), remaining)
    if (take <= 0) continue
    ins.run(row.id, expenseId, take, now)
    applied += take
    remaining -= take
  }
  return applied
}

/* -------------------------------------------------------------- Expenses */

interface ExpenseRow {
  id: number
  expense_date: string
  category_id: number
  category_name: string
  amount_paise: number
  payee: string
  description: string
  method: ExpenseMethod
  car_no: string
  driver_id: number | null
  driver_name: string | null
  status: 'paid' | 'unpaid'
  paid_date: string | null
  due_date: string | null
  notes: string
  template_id: number | null
  advance_paise: number
  created_at: string
  updated_at: string
}

const EXPENSE_SELECT = `
  SELECT e.*, c.name AS category_name, d.name AS driver_name,
    COALESCE((SELECT SUM(adj.amount_paise) FROM driver_advance_adjustments adj WHERE adj.expense_id = e.id), 0) AS advance_paise
  FROM expenses e
  JOIN expense_categories c ON c.id = e.category_id
  LEFT JOIN drivers d ON d.id = e.driver_id
`

function expenseDueState(status: 'paid' | 'unpaid', dueDate: string | null, today: string): ExpenseDueState {
  if (status === 'paid') return 'paid'
  if (!dueDate) return 'no_due'
  if (dueDate < today) return 'overdue'
  if (dueDate <= addDays(today, DUE_SOON_DAYS)) return 'due_soon'
  return 'upcoming'
}

function mapExpense(r: ExpenseRow, today: string): Expense {
  const advancePaise = Math.min(Math.max(0, r.advance_paise), r.amount_paise)
  return {
    id: r.id,
    expenseDate: r.expense_date,
    categoryId: r.category_id,
    categoryName: r.category_name,
    amountPaise: r.amount_paise,
    payee: r.payee,
    description: r.description,
    method: r.method,
    carNo: r.car_no,
    driverId: r.driver_id,
    driverName: r.driver_name,
    status: r.status,
    paidDate: r.paid_date,
    dueDate: r.due_date,
    notes: r.notes,
    templateId: r.template_id,
    advancePaise,
    cashPaise: r.amount_paise - advancePaise,
    dueState: expenseDueState(r.status, r.due_date, today),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export function listExpenses(db: DB, filter: ExpenseFilter = {}): Expense[] {
  const today = todayISO()
  const where: string[] = []
  const params: unknown[] = []
  if (filter.from) {
    if (!isISODate(filter.from)) throw new Error('Filter start date is invalid')
    where.push('e.expense_date >= ?')
    params.push(filter.from)
  }
  if (filter.to) {
    if (!isISODate(filter.to)) throw new Error('Filter end date is invalid')
    where.push('e.expense_date <= ?')
    params.push(filter.to)
  }
  if (filter.from && filter.to && filter.from > filter.to) throw new Error('Filter start date must be before the end date')
  if (filter.categoryId) {
    where.push('e.category_id = ?')
    params.push(Math.trunc(Number(filter.categoryId)))
  }
  if (filter.carNo?.trim()) {
    where.push('e.car_no = ?')
    params.push(cleanCarNo(filter.carNo))
  }
  if (filter.driverId) {
    where.push('e.driver_id = ?')
    params.push(Math.trunc(Number(filter.driverId)))
  }
  const soon = addDays(today, DUE_SOON_DAYS)
  const status = filter.status ?? 'all'
  if (status === 'paid') where.push("e.status = 'paid'")
  else if (status === 'unpaid') where.push("e.status = 'unpaid'")
  else if (status === 'overdue') {
    where.push("e.status = 'unpaid' AND e.due_date IS NOT NULL AND e.due_date < ?")
    params.push(today)
  } else if (status === 'due_soon') {
    where.push("e.status = 'unpaid' AND e.due_date IS NOT NULL AND e.due_date >= ? AND e.due_date <= ?")
    params.push(today, soon)
  }
  if (filter.search?.trim()) {
    where.push("(e.payee LIKE ? OR e.description LIKE ? OR e.notes LIKE ? OR e.car_no LIKE ? OR c.name LIKE ? OR IFNULL(d.name, '') LIKE ?)")
    const q = `%${filter.search.trim()}%`
    params.push(q, q, q, q, q, q)
  }
  const rows = db
    .prepare(`${EXPENSE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.expense_date DESC, e.id DESC`)
    .all(...params) as ExpenseRow[]
  return rows.map((r) => mapExpense(r, today))
}

export function getExpense(db: DB, id: number): Expense {
  const row = db.prepare(`${EXPENSE_SELECT} WHERE e.id = ?`).get(id) as ExpenseRow | undefined
  if (!row) throw new Error('Expense not found')
  return mapExpense(row, todayISO())
}

/** Every vehicle number the app has seen — trips, expenses and recurring templates — for the vehicle drop-down. */
export function listVehicleNumbers(db: DB): string[] {
  const rows = db
    .prepare(
      `SELECT car_no FROM (
         SELECT UPPER(TRIM(car_no)) AS car_no FROM trips WHERE TRIM(car_no) != ''
         UNION
         SELECT UPPER(TRIM(car_no)) AS car_no FROM expenses WHERE TRIM(car_no) != ''
         UNION
         SELECT UPPER(TRIM(car_no)) AS car_no FROM recurring_templates WHERE TRIM(car_no) != ''
       ) ORDER BY car_no`
    )
    .all() as { car_no: string }[]
  return rows.map((r) => r.car_no)
}

export function getExpenseSummary(db: DB, filter: { from: string; to: string; categoryId?: number | null; carNo?: string }): ExpenseSummary {
  if (!isISODate(filter.from) || !isISODate(filter.to)) throw new Error('Summary dates are invalid')
  if (filter.from > filter.to) throw new Error('Summary start date must be before the end date')
  const today = todayISO()
  const soon = addDays(today, DUE_SOON_DAYS)
  const where = ['e.expense_date >= ?', 'e.expense_date <= ?']
  const params: unknown[] = [filter.from, filter.to]
  if (filter.categoryId) {
    where.push('e.category_id = ?')
    params.push(Math.trunc(Number(filter.categoryId)))
  }
  if (filter.carNo?.trim()) {
    where.push('e.car_no = ?')
    params.push(cleanCarNo(filter.carNo))
  }
  const sql = `
    SELECT COUNT(*) AS count,
      COALESCE(SUM(e.amount_paise), 0) AS total_paise,
      COALESCE(SUM(CASE WHEN e.status = 'paid' THEN e.amount_paise ELSE 0 END), 0) AS paid_paise,
      COALESCE(SUM(CASE WHEN e.status = 'unpaid' THEN e.amount_paise ELSE 0 END), 0) AS unpaid_paise,
      COALESCE(SUM(CASE WHEN e.status = 'unpaid' AND e.due_date IS NOT NULL AND e.due_date < ? THEN e.amount_paise ELSE 0 END), 0) AS overdue_paise,
      COALESCE(SUM(CASE WHEN e.status = 'unpaid' AND e.due_date IS NOT NULL AND e.due_date >= ? AND e.due_date <= ? THEN e.amount_paise ELSE 0 END), 0) AS due_soon_paise
    FROM expenses e WHERE ${where.join(' AND ')}
  `
  const agg = db.prepare(sql).get(today, today, soon, ...params) as {
    count: number
    total_paise: number
    paid_paise: number
    unpaid_paise: number
    overdue_paise: number
    due_soon_paise: number
  }
  // Vehicle options always cover the whole date range so choosing a category never hides a vehicle.
  const vehicles = db
    .prepare(
      `SELECT car_no, COALESCE(SUM(amount_paise), 0) AS amount_paise, COUNT(*) AS count
       FROM expenses WHERE expense_date >= ? AND expense_date <= ?
       GROUP BY car_no ORDER BY amount_paise DESC, car_no`
    )
    .all(filter.from, filter.to) as { car_no: string; amount_paise: number; count: number }[]
  return {
    from: filter.from,
    to: filter.to,
    count: agg.count,
    totalPaise: agg.total_paise,
    paidPaise: agg.paid_paise,
    unpaidPaise: agg.unpaid_paise,
    overduePaise: agg.overdue_paise,
    dueSoonPaise: agg.due_soon_paise,
    byVehicle: vehicles.map((v) => ({ carNo: v.car_no, amountPaise: v.amount_paise, count: v.count }))
  }
}

interface NormalizedExpense {
  expenseDate: string
  categoryId: number
  categoryName: string
  amountPaise: number
  payee: string
  description: string
  method: ExpenseMethod
  carNo: string
  driverId: number | null
  status: 'paid' | 'unpaid'
  paidDate: string | null
  dueDate: string | null
  notes: string
}

function normalizeExpense(
  db: DB,
  input: ExpenseInput,
  existing: { categoryId: number; driverId: number | null } | null
): NormalizedExpense {
  const expenseDate = clean(input.expenseDate)
  if (!isISODate(expenseDate)) throw new Error('Expense date is invalid')
  const categoryId = Math.trunc(Number(input.categoryId))
  const cat = db.prepare('SELECT id, name, active FROM expense_categories WHERE id = ?').get(categoryId) as
    | { id: number; name: string; active: number }
    | undefined
  if (!cat) throw new Error('Choose an expense category')
  if (!cat.active && existing?.categoryId !== cat.id) throw new Error(`Category "${cat.name}" is hidden. Choose another category.`)
  const amountPaise = validateAmount(input.amountPaise, 'Expense amount')
  const status = input.status === 'paid' || input.status === 'unpaid' ? input.status : null
  if (!status) throw new Error('Expense status is invalid')
  let paidDate: string | null = null
  if (status === 'paid') {
    paidDate = clean(input.paidDate) || expenseDate
    if (!isISODate(paidDate)) throw new Error('Paid date is invalid')
  }
  const dueRaw = clean(input.dueDate)
  const dueDate = dueRaw || null
  if (dueDate && !isISODate(dueDate)) throw new Error('Due date is invalid')
  if (!EXPENSE_METHODS.includes(input.method)) throw new Error('Choose a valid payment method')
  if (input.method === 'advance' && status === 'unpaid') {
    throw new Error('An unpaid expense cannot be paid by driver advance. Choose how you will pay it.')
  }
  const driverId = input.driverId ? Math.trunc(Number(input.driverId)) : null
  if (driverId) {
    const driver = db.prepare('SELECT id FROM drivers WHERE id = ?').get(driverId)
    if (!driver) throw new Error('Driver not found')
  }
  if (!driverId && input.method === 'advance') {
    throw new Error('Choose a driver to use their advance')
  }
  return {
    expenseDate,
    categoryId,
    categoryName: cat.name,
    amountPaise,
    payee: clean(input.payee),
    description: clean(input.description),
    method: input.method,
    carNo: cleanCarNo(input.carNo),
    driverId,
    status,
    paidDate,
    dueDate,
    notes: clean(input.notes)
  }
}

interface TemplateRow {
  id: number
  name: string
  category_id: number
  amount_paise: number
  car_no: string
  driver_id: number | null
  payee: string
  notes: string
  frequency: RecurringFrequency
  interval_months: number
  next_due_date: string
  active: number
  last_recorded_date: string | null
  created_at: string
  updated_at: string
  category_name: string
  driver_name: string | null
}

function addRecurringInterval(iso: string, frequency: RecurringFrequency, intervalMonths: number): string {
  switch (frequency) {
    case 'weekly':
      return addDays(iso, 7)
    case 'monthly':
      return addMonthsClamped(iso, 1)
    case 'quarterly':
      return addMonthsClamped(iso, 3)
    case 'half_yearly':
      return addMonthsClamped(iso, 6)
    case 'yearly':
      return addMonthsClamped(iso, 12)
    case 'custom_months':
      return addMonthsClamped(iso, Math.max(1, Math.trunc(intervalMonths) || 1))
    default:
      return addMonthsClamped(iso, 1)
  }
}

/** Roll a template forward one cycle, then keep rolling past the recorded date so a late catch-up entry does not leave it overdue. */
function rollTemplateAfterRecord(db: DB, template: TemplateRow, recordedDate: string, now: string): void {
  let next = addRecurringInterval(template.next_due_date, template.frequency, template.interval_months)
  let guard = 0
  while (next <= recordedDate && guard < 600) {
    next = addRecurringInterval(next, template.frequency, template.interval_months)
    guard += 1
  }
  db.prepare('UPDATE recurring_templates SET next_due_date = ?, last_recorded_date = ?, updated_at = ? WHERE id = ?').run(
    next,
    recordedDate,
    now,
    template.id
  )
  logAudit(db, 'template.recorded', 'recurring_template', template.id, `${template.name} recorded — next due ${formatDMY(next)}`, {
    nextDueDate: next,
    recordedDate
  })
}

export function recordExpense(db: DB, input: ExpenseInput): Expense {
  const f = normalizeExpense(db, input, null)
  const useAdvance = Boolean(input.useAdvance)
  if (useAdvance && !f.driverId) throw new Error('Choose a driver to use their advance')
  if (input.method === 'advance' && !useAdvance) throw new Error('Choose how the expense was paid')
  let template: TemplateRow | null = null
  if (input.templateId) {
    template =
      (db.prepare('SELECT * FROM recurring_templates WHERE id = ?').get(Math.trunc(Number(input.templateId))) as TemplateRow | undefined) ?? null
    if (!template) throw new Error('Recurring template not found')
  }
  const now = nowStamp()
  const run = db.transaction(() => {
    const res = db
      .prepare(
        `INSERT INTO expenses (expense_date, category_id, amount_paise, payee, description, method, car_no, driver_id, status, paid_date, due_date, notes, template_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        f.expenseDate,
        f.categoryId,
        f.amountPaise,
        f.payee,
        f.description,
        f.method,
        f.carNo,
        f.driverId,
        f.status,
        f.paidDate,
        f.dueDate,
        f.notes,
        template ? template.id : null,
        now,
        now
      )
    const id = Number(res.lastInsertRowid)
    let applied = 0
    if (useAdvance && f.driverId) applied = drawAdvances(db, f.driverId, id, f.amountPaise, now)
    if (f.method === 'advance' && applied < f.amountPaise) {
      throw new Error('The driver’s advance is not enough to cover this expense. Choose how the rest was paid.')
    }
    if (template) rollTemplateAfterRecord(db, template, f.expenseDate, now)
    logAudit(
      db,
      'expense.recorded',
      'expense',
      id,
      `Expense ${formatRupees(f.amountPaise)} — ${f.categoryName}${f.payee ? ` (${f.payee})` : ''}`,
      { expenseDate: f.expenseDate, categoryId: f.categoryId, amountPaise: f.amountPaise, status: f.status, advanceAppliedPaise: applied, templateId: template?.id ?? null }
    )
    return id
  })
  return getExpense(db, run())
}

export function updateExpense(db: DB, input: ExpenseInput): Expense {
  const id = Math.trunc(Number(input.id))
  const existing = getExpense(db, id)
  const f = normalizeExpense(db, input, existing)
  if (f.amountPaise < existing.advancePaise) {
    throw new Error(
      `This expense has ${formatRupees(existing.advancePaise)} applied from a driver advance. Release the advance before reducing the amount below it.`
    )
  }
  if (existing.advancePaise > 0 && f.driverId !== existing.driverId) {
    throw new Error('Release the advance applied to this expense before changing its driver.')
  }
  if (f.method === 'advance' && f.amountPaise > existing.advancePaise) {
    throw new Error('Choose how the remaining amount was paid')
  }
  db.prepare(
    `UPDATE expenses SET expense_date = ?, category_id = ?, amount_paise = ?, payee = ?, description = ?, method = ?, car_no = ?,
       driver_id = ?, status = ?, paid_date = ?, due_date = ?, notes = ?, updated_at = ? WHERE id = ?`
  ).run(
    f.expenseDate,
    f.categoryId,
    f.amountPaise,
    f.payee,
    f.description,
    f.method,
    f.carNo,
    f.driverId,
    f.status,
    f.paidDate,
    f.dueDate,
    f.notes,
    nowStamp(),
    id
  )
  logAudit(db, 'expense.updated', 'expense', id, `Expense ${formatRupees(f.amountPaise)} — ${f.categoryName} updated`, {
    expenseDate: f.expenseDate,
    categoryId: f.categoryId,
    amountPaise: f.amountPaise,
    status: f.status
  })
  return getExpense(db, id)
}

export function saveExpense(db: DB, input: ExpenseInput): Expense {
  return input.id ? updateExpense(db, input) : recordExpense(db, input)
}

export function markExpensePaid(db: DB, input: MarkExpensePaidInput): Expense {
  const id = Math.trunc(Number(input.id))
  const existing = getExpense(db, id)
  if (existing.status === 'paid') throw new Error('This expense is already marked as paid')
  const paidDate = clean(input.paidDate)
  if (!isISODate(paidDate)) throw new Error('Paid date is invalid')
  let method: ExpenseMethod = input.method
  if (existing.advancePaise >= existing.amountPaise) {
    method = 'advance'
  } else if (!PAYMENT_METHODS.includes(input.method)) {
    throw new Error('Choose a valid payment method')
  }
  db.prepare("UPDATE expenses SET status = 'paid', paid_date = ?, method = ?, updated_at = ? WHERE id = ?").run(
    paidDate,
    method,
    nowStamp(),
    id
  )
  logAudit(db, 'expense.paid', 'expense', id, `Expense ${formatRupees(existing.amountPaise)} — ${existing.categoryName} marked paid`, {
    paidDate,
    method,
    advancePaise: existing.advancePaise,
    cashPaise: existing.cashPaise
  })
  return getExpense(db, id)
}

export function applyAdvanceToExpense(db: DB, expenseId: number): Expense {
  const id = Math.trunc(Number(expenseId))
  const existing = getExpense(db, id)
  if (!existing.driverId) throw new Error('Assign a driver to this expense before applying an advance')
  if (existing.status === 'paid') throw new Error('This expense is already paid. Advances can only be applied to unpaid expenses.')
  const remaining = existing.amountPaise - existing.advancePaise
  if (remaining <= 0) throw new Error('This expense is already covered by an advance')
  const now = nowStamp()
  const run = db.transaction(() => {
    const applied = drawAdvances(db, existing.driverId!, id, remaining, now)
    if (applied <= 0) throw new Error(`${existing.driverName ?? 'This driver'} has no outstanding advance to apply`)
    const newAdvance = existing.advancePaise + applied
    if (newAdvance >= existing.amountPaise) {
      db.prepare("UPDATE expenses SET status = 'paid', paid_date = ?, method = 'advance', updated_at = ? WHERE id = ?").run(
        todayISO(),
        now,
        id
      )
    } else {
      db.prepare('UPDATE expenses SET updated_at = ? WHERE id = ?').run(now, id)
    }
    logAudit(
      db,
      'expense.advance_applied',
      'expense',
      id,
      `Advance ${formatRupees(applied)} applied to ${existing.categoryName} expense`,
      { appliedPaise: applied, advancePaise: newAdvance, settled: newAdvance >= existing.amountPaise }
    )
    return applied
  })
  run()
  return getExpense(db, id)
}

export function releaseAdvanceFromExpense(db: DB, expenseId: number): Expense {
  const id = Math.trunc(Number(expenseId))
  const existing = getExpense(db, id)
  if (existing.advancePaise <= 0) throw new Error('No advance is applied to this expense')
  const now = nowStamp()
  const run = db.transaction(() => {
    db.prepare('DELETE FROM driver_advance_adjustments WHERE expense_id = ?').run(id)
    const method: ExpenseMethod = existing.method === 'advance' ? 'cash' : existing.method
    // Releasing an advance leaves the expense unpaid again so the cash portion can be recorded correctly.
    db.prepare("UPDATE expenses SET status = 'unpaid', paid_date = NULL, method = ?, updated_at = ? WHERE id = ?").run(method, now, id)
    logAudit(
      db,
      'expense.advance_released',
      'expense',
      id,
      `Advance ${formatRupees(existing.advancePaise)} released from ${existing.categoryName} expense`,
      { releasedPaise: existing.advancePaise }
    )
  })
  run()
  return getExpense(db, id)
}

export function deleteExpense(db: DB, id: number): void {
  const existing = getExpense(db, id)
  const run = db.transaction(() => {
    db.prepare('DELETE FROM driver_advance_adjustments WHERE expense_id = ?').run(id)
    db.prepare('DELETE FROM expenses WHERE id = ?').run(id)
    logAudit(
      db,
      'expense.deleted',
      'expense',
      id,
      `Expense ${formatRupees(existing.amountPaise)} — ${existing.categoryName} deleted`,
      { expenseDate: existing.expenseDate, amountPaise: existing.amountPaise, advanceReleasedPaise: existing.advancePaise }
    )
  })
  run()
}

/* ----------------------------------------------------- Recurring templates */

const TEMPLATE_SELECT = `
  SELECT t.*, c.name AS category_name, d.name AS driver_name
  FROM recurring_templates t
  JOIN expense_categories c ON c.id = t.category_id
  LEFT JOIN drivers d ON d.id = t.driver_id
`

function templateDueState(active: boolean, nextDueDate: string, today: string): ExpenseDueState {
  if (!active) return 'paused'
  if (nextDueDate < today) return 'overdue'
  if (nextDueDate <= addDays(today, DUE_SOON_DAYS)) return 'due_soon'
  return 'upcoming'
}

function mapTemplate(r: TemplateRow, today: string): RecurringTemplate {
  const active = r.active === 1
  return {
    id: r.id,
    name: r.name,
    categoryId: r.category_id,
    categoryName: r.category_name,
    amountPaise: r.amount_paise,
    carNo: r.car_no,
    driverId: r.driver_id,
    driverName: r.driver_name,
    payee: r.payee,
    notes: r.notes,
    frequency: r.frequency,
    intervalMonths: r.interval_months,
    nextDueDate: r.next_due_date,
    active,
    lastRecordedDate: r.last_recorded_date,
    dueState: templateDueState(active, r.next_due_date, today),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export function listRecurringTemplates(db: DB): RecurringTemplate[] {
  const today = todayISO()
  const rows = db.prepare(`${TEMPLATE_SELECT} ORDER BY t.active DESC, t.next_due_date ASC, t.id ASC`).all() as TemplateRow[]
  return rows.map((r) => mapTemplate(r, today))
}

export function getRecurringTemplate(db: DB, id: number): RecurringTemplate {
  const row = db.prepare(`${TEMPLATE_SELECT} WHERE t.id = ?`).get(id) as TemplateRow | undefined
  if (!row) throw new Error('Recurring template not found')
  return mapTemplate(row, todayISO())
}

export function saveRecurringTemplate(db: DB, input: RecurringTemplateInput): RecurringTemplate {
  const id = input.id ? Math.trunc(Number(input.id)) : null
  const existing = id ? db.prepare('SELECT * FROM recurring_templates WHERE id = ?').get(id) as TemplateRow | undefined : undefined
  if (id && !existing) throw new Error('Recurring template not found')
  const name = clean(input.name)
  if (!name) throw new Error('Template name is required')
  if (name.length > 120) throw new Error('Template name is too long')
  const categoryId = Math.trunc(Number(input.categoryId))
  const cat = db.prepare('SELECT id, name, active FROM expense_categories WHERE id = ?').get(categoryId) as
    | { id: number; name: string; active: number }
    | undefined
  if (!cat) throw new Error('Choose an expense category')
  if (!cat.active && existing?.category_id !== cat.id) throw new Error(`Category "${cat.name}" is hidden. Choose another category.`)
  const amountPaise = Math.trunc(Number(input.amountPaise) || 0)
  if (amountPaise < 0) throw new Error('Template amount cannot be negative')
  if (amountPaise > MAX_AMOUNT_PAISE) throw new Error('Template amount is too large')
  if (!FREQUENCIES.includes(input.frequency)) throw new Error('Choose how often this expense repeats')
  let intervalMonths = 1
  if (input.frequency === 'custom_months') {
    intervalMonths = Math.trunc(Number(input.intervalMonths))
    if (!Number.isFinite(intervalMonths) || intervalMonths < 1 || intervalMonths > 120) {
      throw new Error('Enter a repeat interval between 1 and 120 months')
    }
  }
  const nextDueDate = clean(input.nextDueDate)
  if (!isISODate(nextDueDate)) throw new Error('Next due date is invalid')
  const driverId = input.driverId ? Math.trunc(Number(input.driverId)) : null
  if (driverId) {
    const driver = db.prepare('SELECT id FROM drivers WHERE id = ?').get(driverId)
    if (!driver) throw new Error('Driver not found')
  }
  const carNo = cleanCarNo(input.carNo)
  const payee = clean(input.payee)
  const notes = clean(input.notes)
  const active = input.active === undefined ? (existing ? existing.active === 1 : true) : Boolean(input.active)
  const now = nowStamp()
  if (id && existing) {
    db.prepare(
      `UPDATE recurring_templates SET name = ?, category_id = ?, amount_paise = ?, car_no = ?, driver_id = ?, payee = ?, notes = ?,
         frequency = ?, interval_months = ?, next_due_date = ?, active = ?, updated_at = ? WHERE id = ?`
    ).run(name, categoryId, amountPaise, carNo, driverId, payee, notes, input.frequency, intervalMonths, nextDueDate, active ? 1 : 0, now, id)
    logAudit(db, 'template.saved', 'recurring_template', id, `Recurring template ${name} updated`, { frequency: input.frequency, nextDueDate })
    return getRecurringTemplate(db, id)
  }
  const res = db
    .prepare(
      `INSERT INTO recurring_templates (name, category_id, amount_paise, car_no, driver_id, payee, notes, frequency, interval_months, next_due_date, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(name, categoryId, amountPaise, carNo, driverId, payee, notes, input.frequency, intervalMonths, nextDueDate, active ? 1 : 0, now, now)
  const newId = Number(res.lastInsertRowid)
  logAudit(db, 'template.saved', 'recurring_template', newId, `Recurring template ${name} added`, { frequency: input.frequency, nextDueDate })
  return getRecurringTemplate(db, newId)
}

export function skipRecurringTemplate(db: DB, id: number): RecurringTemplate {
  const existing = getRecurringTemplate(db, id)
  if (!existing.active) throw new Error('This template is paused. Resume it before skipping a cycle.')
  const next = addRecurringInterval(existing.nextDueDate, existing.frequency, existing.intervalMonths)
  db.prepare('UPDATE recurring_templates SET next_due_date = ?, updated_at = ? WHERE id = ?').run(next, nowStamp(), id)
  logAudit(db, 'template.skipped', 'recurring_template', id, `${existing.name} skipped — next due ${formatDMY(next)}`, {
    previousDueDate: existing.nextDueDate,
    nextDueDate: next
  })
  return getRecurringTemplate(db, id)
}

export function setRecurringTemplateActive(db: DB, id: number, active: boolean): RecurringTemplate {
  const existing = getRecurringTemplate(db, id)
  db.prepare('UPDATE recurring_templates SET active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, nowStamp(), id)
  logAudit(
    db,
    active ? 'template.resumed' : 'template.paused',
    'recurring_template',
    id,
    `Recurring template ${existing.name} ${active ? 'resumed' : 'paused'}`,
    { active }
  )
  return getRecurringTemplate(db, id)
}

export function deleteRecurringTemplate(db: DB, id: number): void {
  const existing = getRecurringTemplate(db, id)
  db.prepare('DELETE FROM recurring_templates WHERE id = ?').run(id)
  logAudit(db, 'template.deleted', 'recurring_template', id, `Recurring template ${existing.name} deleted`, {
    frequency: existing.frequency,
    nextDueDate: existing.nextDueDate
  })
}

/* -------------------------------------------------------------- Due items */

export function listDueItems(
  db: DB,
  today: string = todayISO()
): { items: DueItem[]; overdueCount: number; dueSoonCount: number } {
  const soon = addDays(today, DUE_SOON_DAYS)
  const items: DueItem[] = []

  const unpaidExpenses = db
    .prepare(
      `SELECT e.id, e.description, e.payee, e.amount_paise, e.due_date, e.car_no, c.name AS category_name, d.name AS driver_name
       FROM expenses e JOIN expense_categories c ON c.id = e.category_id LEFT JOIN drivers d ON d.id = e.driver_id
       WHERE e.status = 'unpaid'`
    )
    .all() as {
    id: number
    description: string
    payee: string
    amount_paise: number
    due_date: string | null
    car_no: string
    category_name: string
    driver_name: string | null
  }[]
  for (const e of unpaidExpenses) {
    const title = e.description || e.payee || e.category_name
    const subParts: string[] = []
    if (title !== e.category_name) subParts.push(e.category_name)
    if (e.payee && title !== e.payee) subParts.push(e.payee)
    if (e.driver_name) subParts.push(e.driver_name)
    items.push({
      kind: 'expense',
      id: e.id,
      title,
      sub: subParts.join(' · ') || 'Unpaid expense',
      categoryName: e.category_name,
      carNo: e.car_no,
      amountPaise: e.amount_paise,
      date: e.due_date,
      dueState: expenseDueState('unpaid', e.due_date, today)
    })
  }

  const templates = db
    .prepare(
      `SELECT t.id, t.name, t.amount_paise, t.next_due_date, t.car_no, c.name AS category_name
       FROM recurring_templates t JOIN expense_categories c ON c.id = t.category_id
       WHERE t.active = 1`
    )
    .all() as { id: number; name: string; amount_paise: number; next_due_date: string; car_no: string; category_name: string }[]
  for (const t of templates) {
    items.push({
      kind: 'recurring',
      id: t.id,
      title: t.name,
      sub: `${t.category_name} · Recurring`,
      categoryName: t.category_name,
      carNo: t.car_no,
      amountPaise: t.amount_paise,
      date: t.next_due_date,
      dueState: templateDueState(true, t.next_due_date, today)
    })
  }

  items.sort((a, b) => {
    const ad = a.date ?? '9999-12-31'
    const bd = b.date ?? '9999-12-31'
    if (ad !== bd) return ad.localeCompare(bd)
    if (a.kind !== b.kind) return a.kind === 'expense' ? -1 : 1
    return a.id - b.id
  })

  let overdueCount = 0
  let dueSoonCount = 0
  for (const it of items) {
    if (!it.date) continue
    if (it.date < today) overdueCount += 1
    else if (it.date <= soon) dueSoonCount += 1
  }
  return { items, overdueCount, dueSoonCount }
}

export function getDueBadge(db: DB, today: string = todayISO()): DueBadge {
  const { overdueCount, dueSoonCount } = listDueItems(db, today)
  return { overdueCount, dueSoonCount, total: overdueCount + dueSoonCount }
}
