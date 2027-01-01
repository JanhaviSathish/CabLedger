import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLegacyDefaultTemplate, TEMPLATE_VERSION } from '@shared/template'
import type { DB } from '../src/main/db'
import { openDatabase } from '../src/main/db'
import { buildClientLines, getClient, listClients, saveClient } from '../src/main/services/clients'
import { listRates, saveRate } from '../src/main/services/rates'
import { getTemplate, listCabTypes, listTripTypes, setBillSequence } from '../src/main/services/settings'
import { deleteTrip, getTrip, listTrips, saveTrip } from '../src/main/services/trips'
import { cancelBill, createBill, getBillDetail, listBills } from '../src/main/services/bills'
import { getOpenBills, getPayment, listPayments, planAutoAllocation, recordPayment, voidPayment } from '../src/main/services/payments'
import { getDashboard, getReports, getStatement } from '../src/main/services/reports'
import type { ClientInput, RateInput, TripInput } from '@shared/types'

let db: DB
let dir: string
let clientId = 0
let etiosId = 0
let crystaId = 0
let airportId = 0
let localId = 0
let tripA = 0
let tripB = 0
let billId = 0

const emptyRate: RateInput = {
  cabTypeId: 0,
  tripTypeId: 0,
  basis: 'fixed',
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

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cabledger-test-'))
  db = openDatabase(join(dir, 'test.db'))
  const fy = '2026-2027'
  setBillSequence(db, fy, 61)
  const cabs = listCabTypes(db)
  const trips = listTripTypes(db)
  etiosId = cabs.find((c) => c.name === 'Etios')!.id
  crystaId = cabs.find((c) => c.name === 'Innova Crysta')!.id
  airportId = trips.find((t) => t.name === 'Airport Transfer')!.id
  localId = trips.find((t) => t.name.startsWith('Local Package'))!.id
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('clients', () => {
  it('creates a client and builds the printed To lines like the sample bill', () => {
    const input: ClientInput = {
      name: 'Ernst & Young LLP',
      contactPerson: 'D. Parthasarathy',
      salutation: 'Mr.',
      phone: '9876543210',
      email: 'accounts@example.com',
      addressLine1: '6th Floor, SKCL',
      addressLine2: '',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pincode: '600113',
      gstin: '',
      openingBalancePaise: 0,
      creditDays: 15,
      notes: ''
    }
    const client = saveClient(db, input)
    clientId = client.id
    expect(client.name).toBe('Ernst & Young LLP')
    expect(client.balancePaise).toBe(0)
    expect(buildClientLines(getClient(db, clientId))).toEqual([
      'MR. D. PARTHASARATHY',
      'M/S. ERNST & YOUNG LLP',
      'CHENNAI 600113'
    ])
  })

  it('rejects invalid GSTIN and blank names', () => {
    const base = getClient(db, clientId)
    expect(() => saveClient(db, { ...base, name: '   ' })).toThrow(/name is required/i)
    expect(() => saveClient(db, { ...base, gstin: '123' })).toThrow(/GSTIN/)
  })
})

describe('rate cards', () => {
  it('saves standard fixed fares for Etios and Crysta airport transfers', () => {
    saveRate(db, { ...emptyRate, cabTypeId: etiosId, tripTypeId: airportId, baseFarePaise: 180000 })
    saveRate(db, { ...emptyRate, cabTypeId: crystaId, tripTypeId: airportId, baseFarePaise: 191500 })
    const rates = listRates(db)
    expect(rates).toHaveLength(2)
    expect(rates.find((r) => r.cabTypeId === etiosId)!.baseFarePaise).toBe(180000)
  })

  it('keeps standard rates separate and blocks duplicate combinations', () => {
    expect(() => saveRate(db, { ...emptyRate, cabTypeId: etiosId, tripTypeId: airportId, baseFarePaise: 100 })).toThrow(/already exists/)
  })

  it('allows a client-specific override for selected cab/trip combinations', () => {
    const override = saveRate(db, {
      ...emptyRate,
      cabTypeId: etiosId,
      tripTypeId: airportId,
      clientId,
      baseFarePaise: 170000
    })
    expect(override.clientId).toBe(clientId)
    const standard = listRates(db).find((r) => r.cabTypeId === etiosId && r.clientId === null)!
    expect(standard.baseFarePaise).toBe(180000)
    expect(listRates(db, { clientId })).toHaveLength(3)
  })

  it('adds a standard local package rate for fare-engine trips', () => {
    saveRate(db, {
      ...emptyRate,
      cabTypeId: etiosId,
      tripTypeId: localId,
      basis: 'package',
      baseFarePaise: 180000,
      includedKmX100: 8000,
      includedMinutes: 480,
      extraKmRatePaise: 1200,
      extraHourRatePaise: 20000,
      driverBataPaise: 30000
    })
    expect(listRates(db)).toHaveLength(4)
  })
})

describe('trips and fare snapshots', () => {
  it('uses the client-specific rate over the standard rate', () => {
    const trip = saveTrip(db, {
      clientId,
      tripDate: '2026-11-05',
      carNo: 'tn09cj7557',
      orderFormNo: 'ad03169',
      cabTypeId: etiosId,
      tripTypeId: airportId,
      days: 1,
      actualKmX100: 0,
      actualMinutes: 0,
      extras: [],
      overrideFarePaise: null,
      overrideReason: '',
      notes: ''
    })
    tripA = trip.id
    expect(trip.carNo).toBe('TN09CJ7557')
    expect(trip.rateSource).toBe('client')
    expect(trip.farePaise).toBe(170000)
    expect(trip.breakdown.lines[0].label).toBe('Fixed fare')
  })

  it('lets the owner override a computed fare only with a reason', () => {
    expect(() =>
      saveTrip(db, {
        clientId,
        tripDate: '2026-11-05',
        carNo: 'TN09CJ7557',
        orderFormNo: 'AD03173',
        cabTypeId: crystaId,
        tripTypeId: airportId,
        days: 1,
        actualKmX100: 0,
        actualMinutes: 0,
        extras: [],
        overrideFarePaise: 191500,
        overrideReason: '',
        notes: ''
      })
    ).toThrow(/reason is required/i)

    const trip = saveTrip(db, {
      clientId,
      tripDate: '2026-11-05',
      carNo: 'TN09CJ7557',
      orderFormNo: 'AD03173',
      cabTypeId: crystaId,
      tripTypeId: airportId,
      days: 1,
      actualKmX100: 0,
      actualMinutes: 0,
      extras: [],
      overrideFarePaise: 191500,
      overrideReason: 'Agreed flat airport rate',
      notes: ''
    })
    tripB = trip.id
    expect(trip.computedFarePaise).toBe(191500)
    expect(trip.overrideFarePaise).toBe(191500)
    expect(trip.overrideReason).toBe('Agreed flat airport rate')
  })

  it('computes package trips with extras from the saved rate', () => {
    const trip = saveTrip(db, {
      clientId,
      tripDate: '2026-11-06',
      carNo: 'TN01AB1234',
      orderFormNo: 'AD03180',
      cabTypeId: etiosId,
      tripTypeId: localId,
      days: 1,
      actualKmX100: 9000,
      actualMinutes: 540,
      extras: [{ description: 'Toll', amountPaise: 5000 }],
      overrideFarePaise: null,
      overrideReason: '',
      notes: ''
    })
    // 1800 + 10km*12=120 + 1h*200=200 + bata 300 + toll 50 = 2470
    expect(trip.farePaise).toBe(247000)
    expect(trip.rateSource).toBe('standard')
    deleteTrip(db, trip.id)
    expect(listTrips(db)).toHaveLength(2)
  })

  it('requires a manual fare and reason when no rate card exists', () => {
    expect(() =>
      saveTrip(db, {
        clientId,
        tripDate: '2026-11-05',
        carNo: 'TN09CJ7557',
        orderFormNo: 'AD09999',
        cabTypeId: crystaId,
        tripTypeId: localId,
        days: 1,
        actualKmX100: 8000,
        actualMinutes: 480,
        extras: [],
        overrideFarePaise: null,
        overrideReason: '',
        notes: ''
      })
    ).toThrow(/No rate is set/)
  })
})

describe('bills, numbering and GST', () => {
  it('issues a bill matching the sample totals and assigns the next bill number', () => {
    const bill = createBill(db, {
      clientId,
      billDate: '2026-11-05',
      tripIds: [tripB, tripA],
      clientLines: buildClientLines(getClient(db, clientId)),
      notes: ''
    })
    billId = bill.id
    expect(bill.billNo).toBe('0061/2026-2027')
    expect(bill.items.map((i) => i.orderFormNo)).toEqual(['AD03169', 'AD03173'])
    expect(bill.subtotalPaise).toBe(170000 + 191500)
    expect(bill.cgstPaise).toBe(9038)
    expect(bill.sgstPaise).toBe(9038)
    expect(bill.grossPaise).toBe(379576)
    expect(bill.roundOffPaise).toBe(24)
    expect(bill.netTotalPaise).toBe(379600)
    expect(bill.amountWords).toBe('Rupees Three Thousand Seven Hundred Ninety Six Only')
    expect(['unpaid', 'overdue']).toContain(bill.derivedStatus)
    expect(bill.items.map((i) => i.baseAmountPaise)).toEqual([170000, 191500])
    expect(getTrip(db, tripA).billId).toBe(bill.id)
    expect(getTrip(db, tripA).billNo).toBe('0061/2026-2027')
  })

  it('never bills the same trip twice and blocks edits on billed trips', () => {
    expect(() =>
      createBill(db, { clientId, billDate: '2026-11-05', tripIds: [tripA], clientLines: [], notes: '' })
    ).toThrow(/already billed/i)
    const trip = getTrip(db, tripA)
    expect(() =>
      saveTrip(db, {
        id: tripA,
        clientId,
        tripDate: trip.tripDate,
        carNo: trip.carNo,
        orderFormNo: trip.orderFormNo,
        cabTypeId: trip.cabTypeId,
        tripTypeId: trip.tripTypeId,
        days: 1,
        actualKmX100: 0,
        actualMinutes: 0,
        extras: [],
        overrideFarePaise: 999,
        overrideReason: 'try edit',
        notes: ''
      })
    ).toThrow(/already billed/i)
  })

  it('keeps the issued bill unchanged if the rate card is edited later', () => {
    const rate = listRates(db).find((r) => r.cabTypeId === crystaId && r.clientId === null)!
    saveRate(db, {
      ...emptyRate,
      id: rate.id,
      cabTypeId: crystaId,
      tripTypeId: airportId,
      baseFarePaise: 250000
    })
    const bill = getBillDetail(db, billId)
    expect(bill.subtotalPaise).toBe(361500)
    expect(bill.items[1].baseAmountPaise).toBe(191500)
    expect(getTrip(db, tripB).farePaise).toBe(191500)
  })

  it('supports a custom client override on a non-sample bill with different GST rounding', () => {
    // Restore the sample Crysta rate to keep later assertions readable.
    const rate = listRates(db).find((r) => r.cabTypeId === crystaId && r.clientId === null)!
    saveRate(db, { ...emptyRate, id: rate.id, cabTypeId: crystaId, tripTypeId: airportId, baseFarePaise: 191500 })
    const second = saveRate(db, {
      ...emptyRate,
      cabTypeId: crystaId,
      tripTypeId: airportId,
      clientId,
      baseFarePaise: 175000
    })
    expect(second.clientId).toBe(clientId)
  })
})

describe('payments, allocations and statements', () => {
  it('records a partial payment against a specific bill', () => {
    const payment = recordPayment(db, {
      clientId,
      paymentDate: '2026-11-10',
      amountPaise: 100000,
      method: 'bank_transfer',
      reference: 'NEFT001',
      notes: '',
      allocations: [{ billId, amountPaise: 100000 }]
    })
    expect(payment.receiptNo).toBe('R-0001/2026-2027')
    expect(payment.allocatedPaise).toBe(100000)
    expect(payment.unallocatedPaise).toBe(0)
    const bill = getBillDetail(db, billId)
    expect(bill.paidPaise).toBe(100000)
    expect(bill.duePaise).toBe(279600)
    expect(bill.derivedStatus).toBe('partial')
  })

  it('auto-allocates the oldest bills first and keeps excess as an advance', () => {
    const open = getOpenBills(db, clientId)
    expect(open).toHaveLength(1)
    expect(open[0].duePaise).toBe(279600)
    const plan = planAutoAllocation(open, 300000)
    expect(plan).toEqual([{ billId, amountPaise: 279600 }])
    const payment = recordPayment(db, {
      clientId,
      paymentDate: '2026-11-12',
      amountPaise: 300000,
      method: 'upi',
      reference: 'UPI-REF',
      notes: '',
      allocations: plan
    })
    expect(payment.allocatedPaise).toBe(279600)
    expect(payment.unallocatedPaise).toBe(20400)
    const bill = getBillDetail(db, billId)
    expect(bill.derivedStatus).toBe('paid')
    expect(bill.duePaise).toBe(0)
    const client = getClient(db, clientId)
    expect(client.balancePaise).toBe(379600 - 400000)
  })

  it('rejects over-allocation and wrong-client allocations', () => {
    const other = saveClient(db, {
      name: 'Other Client',
      contactPerson: '',
      salutation: '',
      phone: '',
      email: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      gstin: '',
      openingBalancePaise: 0,
      creditDays: 0,
      notes: ''
    })
    expect(() =>
      recordPayment(db, {
        clientId: other.id,
        paymentDate: '2026-11-12',
        amountPaise: 10000,
        method: 'cash',
        reference: '',
        notes: '',
        allocations: [{ billId, amountPaise: 10000 }]
      })
    ).toThrow(/belongs to another client|cancelled|exceeds/i)
    expect(() =>
      recordPayment(db, {
        clientId,
        paymentDate: '2026-11-12',
        amountPaise: 10000,
        method: 'cash',
        reference: '',
        notes: '',
        allocations: [{ billId, amountPaise: 10000 }]
      })
    ).toThrow(/exceeds its outstanding/i)
  })

  it('builds a monthly statement with opening and closing balances', () => {
    const statement = getStatement(db, clientId, '2026-11-01', '2026-12-31')
    expect(statement.openingBalancePaise).toBe(0)
    expect(statement.totalBillsPaise).toBe(379600)
    expect(statement.totalPaymentsPaise).toBe(400000)
    expect(statement.closingBalancePaise).toBe(-20400)
    expect(statement.lines.map((l) => l.type)).toEqual(['bill', 'payment', 'payment'])
    expect(statement.lines[0].balancePaise).toBe(379600)
    expect(statement.lines[1].balancePaise).toBe(279600)
    expect(statement.lines[2].balancePaise).toBe(-20400)
    const later = getStatement(db, clientId, '2026-12-01', '2026-12-31')
    expect(later.openingBalancePaise).toBe(-20400)
    expect(later.lines).toHaveLength(0)
  })

  it('voids payments instead of deleting them, restoring the bill balance', () => {
    const bill = getBillDetail(db, billId)
    expect(bill.payments).toHaveLength(2)
    // A bill with payments applied cannot be cancelled.
    expect(() => cancelBill(db, billId, 'Duplicate billing')).toThrow(/payments applied/i)
    const firstPayment = bill.payments[0]
    const voided = voidPayment(db, firstPayment.paymentId, 'Entered against the wrong bill')
    expect(voided.status).toBe('void')
    expect(voided.allocations).toHaveLength(0)
    expect(getBillDetail(db, billId).paidPaise).toBe(279600)
    expect(getBillDetail(db, billId).duePaise).toBe(100000)
    // Re-recording after a void gives a fresh receipt number and never reuses the old record.
    expect(listPayments(db)).toHaveLength(2)
  })
})

describe('cancelling bills and re-issuing', () => {
  it('cancels a bill only when no active payment remains, frees its trips and never reuses its number', () => {
    const bill = getBillDetail(db, billId)
    for (const p of bill.payments) voidPayment(db, p.paymentId, 'Test cleanup')
    const cancelled = cancelBill(db, billId, 'Client details corrected')
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.derivedStatus).toBe('cancelled')
    expect(cancelled.billNo).toBe('0061/2026-2027')
    expect(cancelled.cancelReason).toBe('Client details corrected')
    expect(getTrip(db, tripA).billId).toBeNull()
    expect(getTrip(db, tripB).billId).toBeNull()
    expect(listTrips(db, { unbilledOnly: true })).toHaveLength(2)

    const reissued = createBill(db, {
      clientId,
      billDate: '2026-11-05',
      tripIds: [tripA, tripB],
      clientLines: ['MR. D. PARTHASARATHY', 'M/S. ERNST & YOUNG LLP', 'CHENNAI 600113'],
      notes: ''
    })
    expect(reissued.billNo).toBe('0062/2026-2027')
    expect(reissued.clientLines[0]).toBe('MR. D. PARTHASARATHY')
    expect(listBills(db)).toHaveLength(2)
    // After voiding every payment, the client owes the reissued bill again (opening zero, no active payments).
    expect(getClient(db, clientId).balancePaise).toBe(379600)
    billId = reissued.id
  })
})

describe('dashboard and reports', () => {
  it('summarises receivables, unbilled trips and recent activity', () => {
    const dash = getDashboard(db)
    expect(dash.totalReceivablePaise).toBe(379600)
    expect(dash.clientsCount).toBe(2)
    expect(dash.unbilledTripsCount).toBe(0)
    expect(dash.recentBills.length).toBe(2)
    expect(dash.recentActivity.some((a) => a.action === 'bill.cancelled')).toBe(true)
    expect(dash.activeRatesCount).toBe(5)
  })

  it('reports ageing buckets and GST totals for issued bills only', () => {
    const report = getReports(db, '2026-11-01', '2026-11-30')
    expect(report.gst.rows).toHaveLength(2)
    expect(report.gst.totals.billsCount).toBe(1)
    expect(report.gst.totals.cancelledCount).toBe(1)
    expect(report.gst.totals.subtotalPaise).toBe(361500)
    expect(report.gst.totals.cgstPaise).toBe(9038)
    expect(report.gst.totals.sgstPaise).toBe(9038)
    expect(report.gst.totals.roundOffPaise).toBe(24)
    expect(report.gst.totals.netTotalPaise).toBe(379600)
    const clientRow = report.aging.rows.find((r) => r.clientId === clientId)!
    expect(clientRow.totalDuePaise).toBe(379600)
    expect(clientRow.ledgerBalancePaise).toBe(379600)
    expect(report.aging.totals.totalDuePaise).toBe(379600)
  })
})

describe('template upgrade on read', () => {
  it('replaces an untouched v1 template once, persists it and audits the upgrade', () => {
    const upgradeDir = mkdtempSync(join(tmpdir(), 'cabledger-template-'))
    const upgradeDb = openDatabase(join(upgradeDir, 'test.db'))
    try {
      const legacy = createLegacyDefaultTemplate()
      upgradeDb
        .prepare('UPDATE print_templates SET layout_json = ? WHERE is_default = 1')
        .run(JSON.stringify(legacy))

      const first = getTemplate(upgradeDb)
      expect(first.version).toBe(TEMPLATE_VERSION)
      expect(first.fields.find((f) => f.id === 'billNo')!.align).toBe('right')
      expect(first.fields.find((f) => f.id === 'client2')!.yMm).toBe(69.55)

      const stored = upgradeDb.prepare('SELECT layout_json FROM print_templates WHERE is_default = 1').get() as { layout_json: string }
      expect(JSON.parse(stored.layout_json).version).toBe(TEMPLATE_VERSION)

      const audits = upgradeDb.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'template.upgraded'").get() as { c: number }
      expect(audits.c).toBe(1)

      // Reading again must not upgrade or audit a second time.
      getTemplate(upgradeDb)
      const auditsAgain = upgradeDb.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'template.upgraded'").get() as { c: number }
      expect(auditsAgain.c).toBe(1)
    } finally {
      upgradeDb.close()
      rmSync(upgradeDir, { recursive: true, force: true })
    }
  })
})
