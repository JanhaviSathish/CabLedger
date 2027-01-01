import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { addDays, todayISO } from '@shared/date'
import { DEFAULT_EXPENSE_CATEGORIES } from '@shared/defaults'
import type { DB } from '../src/main/db'
import { openDatabase } from '../src/main/db'
import { saveClient } from '../src/main/services/clients'
import { saveRate } from '../src/main/services/rates'
import { listCabTypes, listTripTypes, setBillSequence } from '../src/main/services/settings'
import { saveTrip } from '../src/main/services/trips'
import { cancelBill, createBill } from '../src/main/services/bills'
import { recordPayment } from '../src/main/services/payments'
import {
  applyAdvanceToExpense,
  deleteDriverAdvance,
  deleteExpense,
  getDueBadge,
  getExpenseSummary,
  listDriverAdvances,
  listDrivers,
  listExpenseCategories,
  listExpenses,
  listRecurringTemplates,
  listVehicleNumbers,
  markExpensePaid,
  recordDriverAdvance,
  releaseAdvanceFromExpense,
  saveDriver,
  saveExpense,
  saveExpenseCategory,
  saveRecurringTemplate,
  setRecurringTemplateActive,
  skipRecurringTemplate,
  deleteRecurringTemplate,
  getExpense,
  getRecurringTemplate
} from '../src/main/services/expenses'
import { expenseCategoryKind } from '@shared/categories'
import { getIncomeSummary, getPnL } from '../src/main/services/finance'
import { getDashboard } from '../src/main/services/reports'

const open: { db: DB; dir: string }[] = []

function freshDb(): DB {
  const dir = mkdtempSync(join(tmpdir(), 'cabledger-money-'))
  const db = openDatabase(join(dir, 'test.db'))
  setBillSequence(db, '2026-2027', 61)
  open.push({ db, dir })
  return db
}

afterEach(() => {
  while (open.length) {
    const item = open.pop()!
    try {
      item.db.close()
    } catch {
      /* already closed */
    }
    rmSync(item.dir, { recursive: true, force: true })
  }
})

const EMPTY_RATE = {
  cabTypeId: 0,
  tripTypeId: 0,
  basis: 'fixed' as const,
  baseFarePaise: 0,
  includedKmX100: 0,
  includedMinutes: 0,
  extraKmRatePaise: 0,
  extraHourRatePaise: 0,
  perKmRatePaise: 0,
  minKmPerDayX100: 0,
  perHourRatePaise: 0,
  minMinutes: 0,
  driverBataPaise: 0,
  nightChargePaise: 0
}

function billingSetup(db: DB) {
  const cab = listCabTypes(db).find((c) => c.name === 'Etios')!
  const airport = listTripTypes(db).find((t) => t.name === 'Airport Transfer')!
  saveRate(db, { ...EMPTY_RATE, cabTypeId: cab.id, tripTypeId: airport.id, baseFarePaise: 100000 })
  let seq = 0
  const client = saveClient(db, {
    name: 'Test Client',
    contactPerson: 'Test Person',
    salutation: 'Mr.',
    phone: '',
    email: '',
    addressLine1: '1 Test Road',
    addressLine2: '',
    city: 'Chennai',
    state: 'Tamil Nadu',
    stateCode: '33',
    pincode: '600001',
    gstin: '',
    openingBalancePaise: 0,
    creditDays: 15,
    notes: ''
  })
  function makeBill(billDate: string, farePaise: number, cancel = false): number {
    seq += 1
    const trip = saveTrip(db, {
      clientId: client.id,
      tripDate: billDate,
      carNo: 'tn09cj7557',
      orderFormNo: `AD${String(seq).padStart(5, '0')}`,
      cabTypeId: cab.id,
      tripTypeId: airport.id,
      days: 1,
      actualKmX100: 0,
      actualMinutes: 0,
      extras: [],
      overrideFarePaise: farePaise,
      overrideReason: 'test fare',
      notes: ''
    })
    const bill = createBill(db, { clientId: client.id, billDate, tripIds: [trip.id], clientLines: [], notes: '' })
    if (cancel) cancelBill(db, bill.id, 'test cancel')
    return bill.id
  }
  return { client, makeBill }
}

function categoryId(db: DB, name: string): number {
  return listExpenseCategories(db).find((c) => c.name === name)!.id
}

describe('v1 → v2 migration and seeded categories', () => {
  it('seeds the seven default categories on a new database', () => {
    const db = freshDb()
    const names = listExpenseCategories(db).map((c) => c.name)
    expect(names).toEqual(DEFAULT_EXPENSE_CATEGORIES)
    expect(names).toHaveLength(7)
    expect(names).not.toContain('Parking & tolls')
    expect(names).not.toContain('Permit & taxes')
  })

  it('upgrades a v1 database without touching existing clients', () => {
    const db = freshDb()
    const client = saveClient(db, {
      name: 'Existing Client',
      contactPerson: '',
      salutation: 'Mr.',
      phone: '',
      email: '',
      addressLine1: '',
      addressLine2: '',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      gstin: '',
      openingBalancePaise: 0,
      creditDays: 15,
      notes: ''
    })
    db.exec(`
      DROP TABLE driver_advance_adjustments;
      DROP TABLE driver_advances;
      DROP TABLE expenses;
      DROP TABLE recurring_templates;
      DROP TABLE drivers;
      DROP TABLE expense_categories;
      PRAGMA user_version = 1;
    `)
    db.close()
    const reopened = openDatabase(join(open[open.length - 1].dir, 'test.db'))
    open[open.length - 1].db = reopened
    expect(reopened.pragma('user_version', { simple: true })).toBe(2)
    expect((reopened.prepare('SELECT name FROM clients WHERE id = ?').get(client.id) as { name: string }).name).toBe('Existing Client')
    expect(listExpenseCategories(reopened).map((c) => c.name)).toEqual(DEFAULT_EXPENSE_CATEGORIES)
    expect(listExpenses(reopened)).toEqual([])
  })
})

describe('expense field rules by category', () => {
  it('classifies vehicle, driver and general categories for the form fields', () => {
    expect(expenseCategoryKind('Fuel')).toBe('vehicle')
    expect(expenseCategoryKind('Vehicle maintenance')).toBe('vehicle')
    expect(expenseCategoryKind('Challans & fines')).toBe('vehicle')
    expect(expenseCategoryKind('Insurance')).toBe('vehicle')
    expect(expenseCategoryKind('Driver charges')).toBe('driver')
    expect(expenseCategoryKind('Driver accommodation')).toBe('driver')
    expect(expenseCategoryKind('Driver salary & batta')).toBe('driver')
    expect(expenseCategoryKind('Other')).toBe('general')
    expect(expenseCategoryKind('Office rent')).toBe('general')
  })

  it('lists vehicle numbers from trips, expenses and recurring templates for the drop-down', () => {
    const db = freshDb()
    const { makeBill } = billingSetup(db)
    expect(listVehicleNumbers(db)).toEqual([])
    makeBill('2026-11-05', 100000) // trip with TN09CJ7557
    const fuel = categoryId(db, 'Fuel')
    saveExpense(db, {
      expenseDate: '2026-11-06',
      categoryId: fuel,
      amountPaise: 1000,
      payee: '',
      description: '',
      method: 'cash',
      carNo: 'tn01aa0001',
      driverId: null,
      status: 'paid',
      paidDate: '2026-11-06',
      dueDate: null,
      notes: ''
    })
    saveRecurringTemplate(db, {
      name: 'Insurance',
      categoryId: categoryId(db, 'Insurance'),
      amountPaise: 0,
      carNo: 'TN22BB2222',
      driverId: null,
      payee: '',
      notes: '',
      frequency: 'yearly',
      intervalMonths: 1,
      nextDueDate: '2027-01-01'
    })
    expect(listVehicleNumbers(db)).toEqual(['TN01AA0001', 'TN09CJ7557', 'TN22BB2222'])
  })
})

describe('expense categories', () => {
  it('allows rename, hide, restore and add; blocks duplicates and hiding the last active category', () => {
    const db = freshDb()
    const cats = listExpenseCategories(db)
    const fuel = cats.find((c) => c.name === 'Fuel')!
    expect(() => saveExpenseCategory(db, { id: fuel.id, name: 'other' })).toThrow(/already exists/i)
    expect(() => saveExpenseCategory(db, { name: '  ' })).toThrow(/required/i)
    const renamed = saveExpenseCategory(db, { id: fuel.id, name: 'Diesel & petrol' })
    expect(renamed.name).toBe('Diesel & petrol')
    const hidden = saveExpenseCategory(db, { id: fuel.id, name: 'Diesel & petrol', active: false })
    expect(hidden.active).toBe(false)
    expect(listExpenseCategories(db, false).some((c) => c.id === fuel.id)).toBe(false)
    const added = saveExpenseCategory(db, { name: 'Office rent' })
    expect(added.active).toBe(true)
    expect(added.sortOrder).toBe(cats.length)
    for (const c of listExpenseCategories(db)) {
      if (c.id !== added.id && c.active) saveExpenseCategory(db, { id: c.id, name: c.name, active: false })
    }
    expect(() => saveExpenseCategory(db, { id: added.id, name: added.name, active: false })).toThrow(/at least one/i)
  })

  it('refuses new expenses in a hidden category but keeps existing ones editable', () => {
    const db = freshDb()
    const fuel = categoryId(db, 'Fuel')
    const exp = saveExpense(db, {
      expenseDate: '2026-11-05',
      categoryId: fuel,
      amountPaise: 50000,
      payee: 'Pump',
      description: 'Fuel',
      method: 'cash',
      carNo: 'tn09cj7557',
      driverId: null,
      status: 'paid',
      paidDate: '2026-11-05',
      dueDate: null,
      notes: ''
    })
    saveExpenseCategory(db, { id: fuel, name: 'Fuel', active: false })
    expect(() =>
      saveExpense(db, {
        expenseDate: '2026-11-06',
        categoryId: fuel,
        amountPaise: 1000,
        payee: '',
        description: '',
        method: 'cash',
        carNo: '',
        driverId: null,
        status: 'paid',
        paidDate: '2026-11-06',
        dueDate: null,
        notes: ''
      })
    ).toThrow(/hidden/i)
    const updated = saveExpense(db, { ...exp, amountPaise: 60000 })
    expect(updated.amountPaise).toBe(60000)
  })
})

describe('expenses CRUD, due states and summary', () => {
  it('validates and normalises inputs, stores car no. uppercase and computes due states', () => {
    const db = freshDb()
    const fuel = categoryId(db, 'Fuel')
    const today = todayISO()
    expect(() =>
      saveExpense(db, {
        expenseDate: 'not-a-date',
        categoryId: fuel,
        amountPaise: 100,
        payee: '',
        description: '',
        method: 'cash',
        carNo: '',
        driverId: null,
        status: 'paid',
        paidDate: today,
        dueDate: null,
        notes: ''
      })
    ).toThrow(/date is invalid/i)
    expect(() =>
      saveExpense(db, {
        expenseDate: today,
        categoryId: fuel,
        amountPaise: 0,
        payee: '',
        description: '',
        method: 'cash',
        carNo: '',
        driverId: null,
        status: 'paid',
        paidDate: today,
        dueDate: null,
        notes: ''
      })
    ).toThrow(/greater than zero/i)
    expect(() =>
      saveExpense(db, {
        expenseDate: today,
        categoryId: fuel,
        amountPaise: 100,
        payee: '',
        description: '',
        method: 'advance',
        carNo: '',
        driverId: null,
        status: 'paid',
        paidDate: today,
        dueDate: null,
        notes: ''
      })
    ).toThrow(/driver/i)

    const paid = saveExpense(db, {
      expenseDate: today,
      categoryId: fuel,
      amountPaise: 12345,
      payee: ' IOC Pump ',
      description: 'Full tank',
      method: 'upi',
      carNo: ' tn09cj7557 ',
      driverId: null,
      status: 'paid',
      paidDate: today,
      dueDate: null,
      notes: 'note'
    })
    expect(paid.carNo).toBe('TN09CJ7557')
    expect(paid.payee).toBe('IOC Pump')
    expect(paid.dueState).toBe('paid')
    expect(paid.paidDate).toBe(today)

    const unpaidNoDue = saveExpense(db, {
      expenseDate: today,
      categoryId: fuel,
      amountPaise: 1000,
      payee: '',
      description: 'Cash purchase',
      method: 'cash',
      carNo: 'tn09cj7557',
      driverId: null,
      status: 'unpaid',
      paidDate: null,
      dueDate: null,
      notes: ''
    })
    expect(unpaidNoDue.dueState).toBe('no_due')

    const overdue = saveExpense(db, {
      expenseDate: addDays(today, -10),
      categoryId: fuel,
      amountPaise: 2000,
      payee: 'Mechanic',
      description: 'Service',
      method: 'cash',
      carNo: 'TN01AA0001',
      driverId: null,
      status: 'unpaid',
      paidDate: null,
      dueDate: addDays(today, -1),
      notes: ''
    })
    expect(overdue.dueState).toBe('overdue')

    const soon = saveExpense(db, {
      expenseDate: today,
      categoryId: fuel,
      amountPaise: 3000,
      payee: 'Mechanic',
      description: 'Tyres',
      method: 'cash',
      carNo: 'TN01AA0001',
      driverId: null,
      status: 'unpaid',
      paidDate: null,
      dueDate: addDays(today, 3),
      notes: ''
    })
    expect(soon.dueState).toBe('due_soon')
    const upcoming = saveExpense(db, {
      expenseDate: today,
      categoryId: fuel,
      amountPaise: 4000,
      payee: 'Insurer',
      description: 'Renewal',
      method: 'cash',
      carNo: '',
      driverId: null,
      status: 'unpaid',
      paidDate: null,
      dueDate: addDays(today, 20),
      notes: ''
    })
    expect(upcoming.dueState).toBe('upcoming')

    expect(listExpenses(db, { status: 'unpaid' }).map((e) => e.id).sort()).toEqual(
      [unpaidNoDue.id, overdue.id, soon.id, upcoming.id].sort()
    )
    expect(listExpenses(db, { status: 'overdue' }).map((e) => e.id)).toEqual([overdue.id])
    expect(listExpenses(db, { status: 'due_soon' }).map((e) => e.id)).toEqual([soon.id])
    expect(listExpenses(db, { status: 'paid' }).map((e) => e.id)).toEqual([paid.id])
    expect(listExpenses(db, { carNo: 'tn01aa0001' }).map((e) => e.id).sort()).toEqual([overdue.id, soon.id].sort())
    expect(listExpenses(db, { search: 'tyres' }).map((e) => e.id)).toEqual([soon.id])
    expect(listExpenses(db, { from: '2030-01-01', to: '2030-12-31' })).toEqual([])
    expect(() => listExpenses(db, { from: '2026-12-01', to: '2026-11-01' })).toThrow(/before/i)

    const summary = getExpenseSummary(db, { from: addDays(today, -30), to: today })
    expect(summary.count).toBe(5)
    expect(summary.totalPaise).toBe(12345 + 1000 + 2000 + 3000 + 4000)
    expect(summary.paidPaise).toBe(12345)
    expect(summary.unpaidPaise).toBe(10000)
    expect(summary.overduePaise).toBe(2000)
    expect(summary.dueSoonPaise).toBe(3000)
    expect(summary.byVehicle.find((v) => v.carNo === 'TN01AA0001')).toMatchObject({ amountPaise: 5000, count: 2 })

    const marked = markExpensePaid(db, { id: overdue.id, paidDate: today, method: 'bank_transfer' })
    expect(marked.status).toBe('paid')
    expect(marked.method).toBe('bank_transfer')
    expect(marked.dueState).toBe('paid')
    expect(() => markExpensePaid(db, { id: overdue.id, paidDate: today, method: 'cash' })).toThrow(/already/i)
  })

  it('edits and deletes expenses with audit entries', () => {
    const db = freshDb()
    const fuel = categoryId(db, 'Fuel')
    const e = saveExpense(db, {
      expenseDate: '2026-11-05',
      categoryId: fuel,
      amountPaise: 5000,
      payee: 'Pump',
      description: 'Fuel',
      method: 'cash',
      carNo: '',
      driverId: null,
      status: 'paid',
      paidDate: '2026-11-05',
      dueDate: null,
      notes: ''
    })
    const updated = saveExpense(db, { ...e, id: e.id, amountPaise: 6500, status: 'unpaid', paidDate: null, dueDate: '2026-11-20' })
    expect(updated.amountPaise).toBe(6500)
    expect(updated.status).toBe('unpaid')
    expect(getExpense(db, e.id).payee).toBe('Pump')
    deleteExpense(db, e.id)
    expect(listExpenses(db)).toEqual([])
    const actions = (db.prepare('SELECT action FROM audit_log').all() as { action: string }[]).map((a) => a.action)
    expect(actions).toContain('expense.recorded')
    expect(actions).toContain('expense.updated')
    expect(actions).toContain('expense.deleted')
  })
})

describe('recurring templates', () => {
  it('records through the template, rolls the next due forward, and supports skip, pause, resume and delete', () => {
    const db = freshDb()
    const insurance = categoryId(db, 'Insurance')
    const today = todayISO()
    const t = saveRecurringTemplate(db, {
      name: 'Innova insurance',
      categoryId: insurance,
      amountPaise: 1500000,
      carNo: 'tn09cj7557',
      driverId: null,
      payee: 'Insurer',
      notes: '',
      frequency: 'yearly',
      intervalMonths: 1,
      nextDueDate: addDays(today, -40),
      active: true
    })
    expect(t.carNo).toBe('TN09CJ7557')
    expect(t.dueState).toBe('overdue')
    expect(getDueBadge(db, today)).toMatchObject({ overdueCount: 1, dueSoonCount: 0, total: 1 })
    const due = getDashboard(db)
    expect(due.dueItems.some((d) => d.kind === 'recurring' && d.id === t.id && d.dueState === 'overdue')).toBe(true)

    // Saving a due item records an expense and rolls next due past the recorded date (not still overdue).
    const exp = saveExpense(db, {
      expenseDate: today,
      categoryId: insurance,
      amountPaise: 1500000,
      payee: 'Insurer',
      description: t.name,
      method: 'bank_transfer',
      carNo: t.carNo,
      driverId: null,
      status: 'paid',
      paidDate: today,
      dueDate: null,
      notes: '',
      templateId: t.id
    })
    expect(exp.templateId).toBe(t.id)
    const after = getRecurringTemplate(db, t.id)
    expect(after.lastRecordedDate).toBe(today)
    expect(after.nextDueDate > today).toBe(true)
    expect(after.dueState).not.toBe('overdue')

    const skipped = skipRecurringTemplate(db, t.id)
    expect(skipped.nextDueDate > after.nextDueDate).toBe(true)
    const paused = setRecurringTemplateActive(db, t.id, false)
    expect(paused.active).toBe(false)
    expect(paused.dueState).toBe('paused')
    expect(() => skipRecurringTemplate(db, t.id)).toThrow(/paused/i)
    expect(getDueBadge(db, today).total).toBe(0)
    const resumed = setRecurringTemplateActive(db, t.id, true)
    expect(resumed.active).toBe(true)

    deleteRecurringTemplate(db, t.id)
    expect(listRecurringTemplates(db)).toEqual([])
    expect(getExpense(db, exp.id).templateId).toBeNull()
    expect(listExpenses(db)).toHaveLength(1)
  })

  it('handles monthly clamping, custom intervals, weekly cadence and validation', () => {
    const db = freshDb()
    const fuel = categoryId(db, 'Fuel')
    const t = saveRecurringTemplate(db, {
      name: 'Monthly rent',
      categoryId: fuel,
      amountPaise: 0,
      carNo: '',
      driverId: null,
      payee: '',
      notes: '',
      frequency: 'monthly',
      intervalMonths: 1,
      nextDueDate: '2027-01-31'
    })
    expect(t.amountPaise).toBe(0)
    expect(skipRecurringTemplate(db, t.id).nextDueDate).toBe('2027-02-28')
    const monthly = getRecurringTemplate(db, t.id)
    expect(monthly.nextDueDate).toBe('2027-02-28')
    expect(() =>
      saveRecurringTemplate(db, {
        name: 'Bad',
        categoryId: fuel,
        amountPaise: 0,
        carNo: '',
        driverId: null,
        payee: '',
        notes: '',
        frequency: 'custom_months',
        intervalMonths: 0,
        nextDueDate: '2027-01-01'
      })
    ).toThrow(/between 1 and 120/i)
    const weekly = saveRecurringTemplate(db, {
      name: 'Weekly wash',
      categoryId: fuel,
      amountPaise: 50000,
      carNo: '',
      driverId: null,
      payee: '',
      notes: '',
      frequency: 'weekly',
      intervalMonths: 1,
      nextDueDate: '2027-01-01'
    })
    expect(skipRecurringTemplate(db, weekly.id).nextDueDate).toBe('2027-01-08')
    const custom = saveRecurringTemplate(db, {
      name: 'Every 4 months',
      categoryId: fuel,
      amountPaise: 0,
      carNo: '',
      driverId: null,
      payee: '',
      notes: '',
      frequency: 'custom_months',
      intervalMonths: 4,
      nextDueDate: '2027-01-31'
    })
    expect(skipRecurringTemplate(db, custom.id).nextDueDate).toBe('2027-05-31')
  })
})

describe('drivers and advances', () => {
  it('draws advances oldest first, tracks outstanding and blocks deleting used advances', () => {
    const db = freshDb()
    const charges = categoryId(db, 'Driver charges')
    const driver = saveDriver(db, { name: 'Ravi Kumar', phone: '9876543210' })
    expect(driver.outstandingPaise).toBe(0)
    const a1 = recordDriverAdvance(db, { driverId: driver.id, advanceDate: '2026-11-01', amountPaise: 100000, method: 'cash', note: 'first' })
    const a2 = recordDriverAdvance(db, { driverId: driver.id, advanceDate: '2026-11-05', amountPaise: 50000, method: 'upi', note: 'second' })
    expect(listDrivers(db)[0]).toMatchObject({ advancedPaise: 150000, adjustedPaise: 0, outstandingPaise: 150000 })
    expect(a1.outstandingPaise).toBe(100000)
    expect(a2.outstandingPaise).toBe(50000)

    // Expense 1200 paid from advance: clears first advance, uses 200 from second, rest by cash.
    const exp = saveExpense(db, {
      expenseDate: '2026-11-10',
      categoryId: charges,
      amountPaise: 120000,
      payee: 'Ravi',
      description: 'Driver batta',
      method: 'cash',
      carNo: 'TN09CJ7557',
      driverId: driver.id,
      status: 'paid',
      paidDate: '2026-11-10',
      dueDate: null,
      notes: '',
      useAdvance: true
    })
    expect(exp.advancePaise).toBe(120000)
    expect(exp.cashPaise).toBe(0)
    const advs = listDriverAdvances(db)
    expect(advs.find((a) => a.id === a1.id)!.outstandingPaise).toBe(0)
    expect(advs.find((a) => a.id === a2.id)!.outstandingPaise).toBe(30000)
    expect(listDrivers(db)[0]).toMatchObject({ adjustedPaise: 120000, outstandingPaise: 30000 })
    expect(() => deleteDriverAdvance(db, a1.id)).toThrow(/already been used/i)
    expect(() => deleteDriverAdvance(db, a2.id)).toThrow(/already been used/i)

    // A second expense partially covered by the remaining 300, rest recorded as cash.
    const exp2 = saveExpense(db, {
      expenseDate: '2026-11-11',
      categoryId: charges,
      amountPaise: 50000,
      payee: 'Ravi',
      description: 'Driver batta 2',
      method: 'cash',
      carNo: '',
      driverId: driver.id,
      status: 'paid',
      paidDate: '2026-11-11',
      dueDate: null,
      notes: '',
      useAdvance: true
    })
    expect(exp2.advancePaise).toBe(30000)
    expect(exp2.cashPaise).toBe(20000)
    expect(listDrivers(db)[0].outstandingPaise).toBe(0)

    // Over-using the advance is rejected when the expense has to be fully covered.
    expect(() =>
      saveExpense(db, {
        expenseDate: '2026-11-12',
        categoryId: charges,
        amountPaise: 10000,
        payee: '',
        description: '',
        method: 'advance',
        carNo: '',
        driverId: driver.id,
        status: 'paid',
        paidDate: '2026-11-12',
        dueDate: null,
        notes: '',
        useAdvance: true
      })
    ).toThrow(/not enough/i)
  })

  it('applies an existing advance to an unpaid driver expense and supports release', () => {
    const db = freshDb()
    const charges = categoryId(db, 'Driver charges')
    const driver = saveDriver(db, { name: 'Suresh', phone: '' })
    recordDriverAdvance(db, { driverId: driver.id, advanceDate: '2026-11-01', amountPaise: 40000, method: 'cash', note: '' })
    const exp = saveExpense(db, {
      expenseDate: '2026-11-10',
      categoryId: charges,
      amountPaise: 100000,
      payee: 'Suresh',
      description: 'Salary balance',
      method: 'cash',
      carNo: '',
      driverId: driver.id,
      status: 'unpaid',
      paidDate: null,
      dueDate: '2026-11-20',
      notes: ''
    })
    expect(exp.advancePaise).toBe(0)
    // Partial cover leaves the expense unpaid until the balance is paid.
    const partiallyCovered = applyAdvanceToExpense(db, exp.id)
    expect(partiallyCovered.advancePaise).toBe(40000)
    expect(partiallyCovered.cashPaise).toBe(60000)
    expect(partiallyCovered.status).toBe('unpaid')
    expect(listDrivers(db)[0].outstandingPaise).toBe(0)
    expect(() => applyAdvanceToExpense(db, exp.id)).toThrow(/no outstanding advance/i)

    // Releasing restores the advance and leaves the expense unpaid; then Recording more advance and full cover settles it.
    const released = releaseAdvanceFromExpense(db, exp.id)
    expect(released.advancePaise).toBe(0)
    expect(released.status).toBe('unpaid')
    expect(listDrivers(db)[0].outstandingPaise).toBe(40000)

    recordDriverAdvance(db, { driverId: driver.id, advanceDate: '2026-11-12', amountPaise: 60000, method: 'upi', note: '' })
    const paid = applyAdvanceToExpense(db, exp.id)
    expect(paid.advancePaise).toBe(100000)
    expect(paid.status).toBe('paid')
    expect(paid.method).toBe('advance')
    expect(listDrivers(db)[0].outstandingPaise).toBe(0)
    expect(() => applyAdvanceToExpense(db, exp.id)).toThrow(/already paid/i)

    // Editing amount below the applied advance is blocked.
    expect(() => saveExpense(db, { ...paid, id: paid.id, amountPaise: 50000 })).toThrow(/release the advance/i)

    // Deleting an expense releases its advance.
    deleteExpense(db, paid.id)
    expect(listDrivers(db)[0].outstandingPaise).toBe(100000)
  })
})

describe('income summary, profit & loss and dashboard', () => {
  function scenario(db: DB) {
    const { client, makeBill } = billingSetup(db)
    const billA = makeBill('2026-11-05', 123457)
    const billB = makeBill('2026-11-10', 100000)
    const billC = makeBill('2026-11-12', 50000, true)
    recordPayment(db, {
      clientId: client.id,
      paymentDate: '2026-11-12',
      amountPaise: 50000,
      method: 'bank_transfer',
      reference: 'NEFT1',
      notes: '',
      allocations: [{ billId: billA, amountPaise: 50000 }]
    })
    const fuel = categoryId(db, 'Fuel')
    const charges = categoryId(db, 'Driver charges')
    saveExpense(db, {
      expenseDate: '2026-11-06',
      categoryId: fuel,
      amountPaise: 800000,
      payee: 'IOC',
      description: 'Fuel',
      method: 'cash',
      carNo: 'TN09CJ7557',
      driverId: null,
      status: 'paid',
      paidDate: '2026-11-06',
      dueDate: null,
      notes: ''
    })
    const unpaid = saveExpense(db, {
      expenseDate: '2026-11-20',
      categoryId: charges,
      amountPaise: 300000,
      payee: 'Ravi',
      description: 'Batta',
      method: 'cash',
      carNo: 'TN09CJ7557',
      driverId: null,
      status: 'unpaid',
      paidDate: null,
      dueDate: '2026-11-25',
      notes: ''
    })
    saveExpense(db, {
      expenseDate: '2026-12-02',
      categoryId: fuel,
      amountPaise: 200000,
      payee: 'IOC',
      description: 'Fuel Dec',
      method: 'upi',
      carNo: '',
      driverId: null,
      status: 'paid',
      paidDate: '2026-12-02',
      dueDate: null,
      notes: ''
    })
    saveExpense(db, {
      expenseDate: '2026-10-31',
      categoryId: fuel,
      amountPaise: 99900,
      payee: 'IOC',
      description: 'Fuel Oct',
      method: 'cash',
      carNo: '',
      driverId: null,
      status: 'paid',
      paidDate: '2026-10-31',
      dueDate: null,
      notes: ''
    })
    // Unbilled trip should be flagged on Income but never enter P&L.
    const cab = listCabTypes(db).find((c) => c.name === 'Etios')!
    const airport = listTripTypes(db).find((t) => t.name === 'Airport Transfer')!
    saveTrip(db, {
      clientId: client.id,
      tripDate: '2026-11-25',
      carNo: 'TN09CJ7557',
      orderFormNo: 'AD99999',
      cabTypeId: cab.id,
      tripTypeId: airport.id,
      days: 1,
      actualKmX100: 0,
      actualMinutes: 0,
      extras: [],
      overrideFarePaise: 75000,
      overrideReason: 'unbilled test',
      notes: ''
    })
    return { billA, billB, billC, unpaid }
  }

  it('summarises issued bills in a period and excludes cancelled bills', () => {
    const db = freshDb()
    scenario(db)
    const income = getIncomeSummary(db, '2026-11-01', '2026-11-30')
    expect(income.totals.billsCount).toBe(2)
    expect(income.totals.cancelledCount).toBe(1)
    expect(income.bills.map((b) => b.billNo)).toEqual(['0061/2026-2027', '0062/2026-2027'])
    // 123457 + 3086 + 3086 = 129629 → round off -29 → 129600.
    expect(income.bills[0]).toMatchObject({
      subtotalPaise: 123457,
      cgstPaise: 3086,
      sgstPaise: 3086,
      roundOffPaise: -29,
      netTotalPaise: 129600,
      paidPaise: 50000,
      balancePaise: 79600
    })
    expect(income.bills[1]).toMatchObject({ subtotalPaise: 100000, netTotalPaise: 105000, balancePaise: 105000 })
    expect(income.totals.billedExclGstPaise).toBe(223457)
    expect(income.totals.gstPaise).toBe(6172 + 5000)
    expect(income.totals.roundOffPaise).toBe(-29)
    expect(income.totals.totalBilledPaise).toBe(234600)
    expect(income.totals.receivedInPeriodPaise).toBe(50000)
    expect(income.totals.outstandingOnBillsPaise).toBe(184600)
    expect(income.totals.outstandingTotalPaise).toBe(184600)
    // The cancelled bill's trip is released back to unbilled, so both the cancelled trip (50000) and the new one (75000) count.
    expect(income.unbilledTripsCount).toBe(2)
    expect(income.unbilledValuePaise).toBe(125000)
    expect(income.totals.billsCount).toBe(2)
  })

  it('computes P&L excluding GST with round-off, all expenses and monthly split', () => {
    const db = freshDb()
    scenario(db)
    const pnl = getPnL(db, '2026-11-01', '2026-12-31')
    expect(pnl.income).toMatchObject({ subtotalPaise: 223457, roundOffPaise: -29, totalIncomePaise: 223428, billsCount: 2 })
    expect(pnl.expenses.totalPaise).toBe(800000 + 300000 + 200000)
    expect(pnl.expenses.unpaidPaise).toBe(300000)
    expect(pnl.expenses.unpaidCount).toBe(1)
    expect(pnl.expenses.rows.find((r) => r.categoryName === 'Fuel')!.amountPaise).toBe(1000000)
    expect(pnl.expenses.rows.find((r) => r.categoryName === 'Driver charges')!.amountPaise).toBe(300000)
    expect(pnl.expenses.rows.reduce((s, r) => s + r.amountPaise, 0)).toBe(pnl.expenses.totalPaise)
    expect(pnl.netProfitPaise).toBe(223428 - 1300000)
    expect(pnl.months.map((m) => m.month)).toEqual(['2026-11', '2026-12'])
    expect(pnl.months[0]).toMatchObject({
      incomePaise: 223457,
      roundOffPaise: -29,
      totalIncomePaise: 223428,
      expensesPaise: 1100000,
      netProfitPaise: 223428 - 1100000
    })
    expect(pnl.months[1]).toMatchObject({ incomePaise: 0, expensesPaise: 200000, netProfitPaise: -200000 })
    expect(pnl.memo.gstPaise).toBe(11172)
    expect(pnl.memo.unpaidExpensesPaise).toBe(300000)
    expect(pnl.memo.driverAdvancesOutstandingPaise).toBe(0)

    // October fuel only counts when the period covers October.
    const novOnly = getPnL(db, '2026-11-01', '2026-11-30')
    expect(novOnly.expenses.totalPaise).toBe(1100000)
    expect(novOnly.expenses.rows.some((r) => r.categoryName === 'Insurance')).toBe(true)
    expect(novOnly.expenses.rows.find((r) => r.categoryName === 'Insurance')!.amountPaise).toBe(0)
  })

  it('feeds the dashboard month card, upcoming dues and advances outstanding', () => {
    const db = freshDb()
    const today = todayISO()
    const { makeBill } = billingSetup(db)
    const billId = makeBill(today, 100000)
    expect(billId).toBeGreaterThan(0)
    const fuel = categoryId(db, 'Fuel')
    const todayExpense = saveExpense(db, {
      expenseDate: today,
      categoryId: fuel,
      amountPaise: 40000,
      payee: 'Pump',
      description: 'Today fuel',
      method: 'cash',
      carNo: '',
      driverId: null,
      status: 'unpaid',
      paidDate: null,
      dueDate: addDays(today, -1),
      notes: ''
    })
    const driver = saveDriver(db, { name: 'Ravi', phone: '' })
    recordDriverAdvance(db, { driverId: driver.id, advanceDate: today, amountPaise: 100000, method: 'cash', note: '' })
    saveRecurringTemplate(db, {
      name: 'Monthly salary',
      categoryId: categoryId(db, 'Driver charges'),
      amountPaise: 200000,
      carNo: '',
      driverId: driver.id,
      payee: '',
      notes: '',
      frequency: 'monthly',
      intervalMonths: 1,
      nextDueDate: addDays(today, 2)
    })

    const month = getPnL(db, today.slice(0, 7) + '-01', today.slice(0, 7) + '-01')
    const dash = getDashboard(db)
    expect(dash.monthIncomePaise).toBe(100000)
    expect(dash.monthExpensesPaise).toBe(40000)
    expect(dash.monthNetProfitPaise).toBe(60000)
    expect(dash.driverAdvancesOutstandingPaise).toBe(100000)
    expect(dash.dueItems.some((d) => d.kind === 'expense' && d.id === todayExpense.id && d.dueState === 'overdue')).toBe(true)
    expect(dash.dueItems.some((d) => d.kind === 'recurring' && d.dueState === 'due_soon')).toBe(true)
    expect(dash.overdueDuesCount).toBe(1)
    expect(dash.dueSoonDuesCount).toBe(1)
    expect(month.netProfitPaise).toBe(60000)

    const pnlFull = getPnL(db, today.slice(0, 7) + '-01', addDays(today, 1))
    expect(pnlFull.memo.driverAdvancesOutstandingPaise).toBe(100000)
    const badge = getDueBadge(db, today)
    expect(badge).toMatchObject({ overdueCount: 1, dueSoonCount: 1, total: 2 })
  })
})
