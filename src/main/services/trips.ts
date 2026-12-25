import { nowStamp } from '@shared/date'
import { calculateFare, EMPTY_RATE_CONFIG, validateTripInput } from '@shared/fare'
import { pickEffectiveRate, rateToSnapshot } from '@shared/rates'
import type { FareBreakdown, RateSnapshot, Trip, TripExtra, TripInput } from '@shared/types'
import type { DB } from '../db'
import { logAudit } from './audit'
import { listRates } from './rates'

interface TripRow {
  id: number
  client_id: number
  client_name: string
  trip_date: string
  car_no: string
  order_form_no: string
  cab_type_id: number
  cab_type_name: string
  trip_type_id: number
  trip_type_name: string
  rate_id: number | null
  rate_source: Trip['rateSource']
  days: number
  actual_km_x100: number
  actual_minutes: number
  extras_json: string
  rate_snapshot_json: string | null
  breakdown_json: string
  computed_fare_paise: number
  override_fare_paise: number | null
  override_reason: string
  fare_paise: number
  notes: string
  bill_id: number | null
  bill_no: string | null
  created_at: string
  updated_at: string
}

const TRIP_SELECT = `
  SELECT t.*, cl.name AS client_name, c.name AS cab_type_name, tt.name AS trip_type_name, b.bill_no AS bill_no
  FROM trips t
  JOIN clients cl ON cl.id = t.client_id
  JOIN cab_types c ON c.id = t.cab_type_id
  JOIN trip_types tt ON tt.id = t.trip_type_id
  LEFT JOIN bills b ON b.id = t.bill_id
`

function safeParse<T>(value: string | null, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function mapTrip(r: TripRow): Trip {
  return {
    id: r.id,
    clientId: r.client_id,
    clientName: r.client_name,
    tripDate: r.trip_date,
    carNo: r.car_no,
    orderFormNo: r.order_form_no,
    cabTypeId: r.cab_type_id,
    cabTypeName: r.cab_type_name,
    tripTypeId: r.trip_type_id,
    tripTypeName: r.trip_type_name,
    rateId: r.rate_id,
    rateSource: r.rate_source,
    days: r.days,
    actualKmX100: r.actual_km_x100,
    actualMinutes: r.actual_minutes,
    extras: safeParse<TripExtra[]>(r.extras_json, []),
    rateSnapshot: safeParse<RateSnapshot | null>(r.rate_snapshot_json, null),
    breakdown: safeParse<FareBreakdown>(r.breakdown_json, {
      lines: [],
      computedFarePaise: 0,
      extrasTotalPaise: 0,
      farePaise: 0,
      isOverride: false
    }),
    computedFarePaise: r.computed_fare_paise,
    overrideFarePaise: r.override_fare_paise,
    overrideReason: r.override_reason,
    farePaise: r.fare_paise,
    notes: r.notes,
    billId: r.bill_id,
    billNo: r.bill_no,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export interface TripFilters {
  clientId?: number | null
  unbilledOnly?: boolean
  search?: string
  from?: string
  to?: string
  limit?: number
}

export function listTrips(db: DB, filter: TripFilters = {}): Trip[] {
  const where: string[] = []
  const params: Record<string, unknown> = {}
  if (filter.clientId) {
    where.push('t.client_id = @clientId')
    params.clientId = filter.clientId
  }
  if (filter.unbilledOnly) where.push('t.bill_id IS NULL')
  if (filter.from) {
    where.push('t.trip_date >= @from')
    params.from = filter.from
  }
  if (filter.to) {
    where.push('t.trip_date <= @to')
    params.to = filter.to
  }
  if (filter.search?.trim()) {
    where.push('(cl.name LIKE @q OR t.car_no LIKE @q OR t.order_form_no LIKE @q OR tt.name LIKE @q)')
    params.q = `%${filter.search.trim()}%`
  }
  const limit = filter.limit && filter.limit > 0 ? `LIMIT ${Math.trunc(filter.limit)}` : ''
  const rows = db
    .prepare(`${TRIP_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.trip_date DESC, t.id DESC ${limit}`)
    .all(params) as TripRow[]
  return rows.map(mapTrip)
}

export function getTrip(db: DB, id: number): Trip {
  const row = db.prepare(`${TRIP_SELECT} WHERE t.id = ?`).get(id) as TripRow | undefined
  if (!row) throw new Error('Trip not found')
  return mapTrip(row)
}

export function saveTrip(db: DB, rawInput: TripInput): Trip {
  const input: TripInput = {
    ...rawInput,
    carNo: String(rawInput.carNo ?? '').trim().toUpperCase(),
    orderFormNo: String(rawInput.orderFormNo ?? '').trim().toUpperCase(),
    days: Math.trunc(Number(rawInput.days) || 0),
    actualKmX100: Math.trunc(Number(rawInput.actualKmX100) || 0),
    actualMinutes: Math.trunc(Number(rawInput.actualMinutes) || 0),
    overrideFarePaise:
      rawInput.overrideFarePaise === null || rawInput.overrideFarePaise === undefined
        ? null
        : Math.trunc(Number(rawInput.overrideFarePaise)),
    overrideReason: String(rawInput.overrideReason ?? '').trim(),
    notes: String(rawInput.notes ?? '').trim(),
    extras: (rawInput.extras ?? [])
      .map((e) => ({ description: String(e.description ?? '').trim(), amountPaise: Math.trunc(Number(e.amountPaise) || 0) }))
      .filter((e) => e.description || e.amountPaise)
  }
  if (input.overrideFarePaise !== null && !Number.isFinite(input.overrideFarePaise)) throw new Error('Override fare is invalid')
  if (isNaN(input.overrideFarePaise as number)) input.overrideFarePaise = null
  const error = validateTripInput(input)
  if (error) throw new Error(error)

  const client = db.prepare('SELECT id, name, active FROM clients WHERE id = ?').get(input.clientId) as
    | { id: number; name: string; active: number }
    | undefined
  if (!client) throw new Error('Client not found')
  const existing = input.id ? getTrip(db, input.id) : null
  if (existing?.billId) throw new Error(`This trip is already billed on ${existing.billNo ?? 'a bill'}. Cancel that bill first to edit it.`)
  if (!existing && !client.active) throw new Error('This client is archived. Restore the client before adding trips.')

  const cab = db.prepare('SELECT id, name FROM cab_types WHERE id = ?').get(input.cabTypeId) as { id: number; name: string } | undefined
  if (!cab) throw new Error('Cab type not found')
  const tripType = db.prepare('SELECT id, name FROM trip_types WHERE id = ?').get(input.tripTypeId) as { id: number; name: string } | undefined
  if (!tripType) throw new Error('Trip type not found')

  const rates = listRates(db)
  const picked = pickEffectiveRate(rates, input.cabTypeId, input.tripTypeId, input.clientId)
  // A saved trip keeps the rate it was priced with. The rate card is only re-read when the cab
  // or trip type changes, so later rate revisions never silently re-price an existing trip.
  const keepSnapshot = Boolean(
    existing && existing.rateSnapshot && existing.cabTypeId === input.cabTypeId && existing.tripTypeId === input.tripTypeId
  )
  const rateSnapshot: RateSnapshot | null = keepSnapshot
    ? existing!.rateSnapshot
    : picked.rate
      ? rateToSnapshot(picked.rate, picked.source as 'client' | 'standard')
      : null
  const rateSource = keepSnapshot ? existing!.rateSnapshot!.source : picked.source
  const rateId = keepSnapshot ? existing!.rateId : picked.rate?.id ?? null
  if (!rateSnapshot && input.overrideFarePaise === null) {
    throw new Error(`No rate is set for ${cab.name} / ${tripType.name}. Add a rate card, or enter a manual fare with a reason.`)
  }
  if (!rateSnapshot && input.overrideFarePaise !== null && !input.overrideReason.trim()) {
    throw new Error('A reason is required for a manual fare when no rate card exists')
  }

  let breakdown: FareBreakdown
  if (rateSnapshot) {
    breakdown = calculateFare(rateSnapshot, {
      days: input.days,
      actualKmX100: input.actualKmX100,
      actualMinutes: input.actualMinutes,
      extras: input.extras,
      overrideFarePaise: input.overrideFarePaise
    })
  } else {
    const lines = input.extras
      .filter((e) => e.amountPaise > 0)
      .map((e) => ({ label: e.description || 'Extra charge', amountPaise: e.amountPaise }))
    const extrasTotal = lines.reduce((s, l) => s + l.amountPaise, 0)
    breakdown = {
      lines,
      computedFarePaise: extrasTotal,
      extrasTotalPaise: extrasTotal,
      farePaise: input.overrideFarePaise as number,
      isOverride: true
    }
  }

  const now = nowStamp()
  const data = {
    client_id: input.clientId,
    trip_date: input.tripDate,
    car_no: input.carNo,
    order_form_no: input.orderFormNo,
    cab_type_id: input.cabTypeId,
    trip_type_id: input.tripTypeId,
    rate_id: rateId,
    rate_source: rateSnapshot ? rateSource : 'manual',
    days: input.days,
    actual_km_x100: input.actualKmX100,
    actual_minutes: input.actualMinutes,
    extras_json: JSON.stringify(input.extras),
    rate_snapshot_json: rateSnapshot ? JSON.stringify(rateSnapshot) : null,
    breakdown_json: JSON.stringify(breakdown),
    computed_fare_paise: breakdown.computedFarePaise,
    override_fare_paise: input.overrideFarePaise,
    override_reason: input.overrideReason,
    fare_paise: breakdown.farePaise,
    notes: input.notes,
    updated_at: now
  }
  let id = input.id
  if (id) {
    db.prepare(
      `UPDATE trips SET client_id = @client_id, trip_date = @trip_date, car_no = @car_no, order_form_no = @order_form_no,
        cab_type_id = @cab_type_id, trip_type_id = @trip_type_id, rate_id = @rate_id, rate_source = @rate_source,
        days = @days, actual_km_x100 = @actual_km_x100, actual_minutes = @actual_minutes, extras_json = @extras_json,
        rate_snapshot_json = @rate_snapshot_json, breakdown_json = @breakdown_json, computed_fare_paise = @computed_fare_paise,
        override_fare_paise = @override_fare_paise, override_reason = @override_reason, fare_paise = @fare_paise,
        notes = @notes, updated_at = @updated_at WHERE id = @id`
    ).run({ ...data, id })
    logAudit(
      db,
      breakdown.isOverride ? 'trip.updated_with_override' : 'trip.updated',
      'trip',
      id,
      `Trip ${input.orderFormNo} for ${client.name} updated — ₹${(breakdown.farePaise / 100).toFixed(2)}`,
      { orderFormNo: input.orderFormNo, override: breakdown.isOverride, overrideReason: input.overrideReason }
    )
  } else {
    const res = db
      .prepare(
        `INSERT INTO trips (client_id, trip_date, car_no, order_form_no, cab_type_id, trip_type_id, rate_id, rate_source,
          days, actual_km_x100, actual_minutes, extras_json, rate_snapshot_json, breakdown_json, computed_fare_paise,
          override_fare_paise, override_reason, fare_paise, notes, created_at, updated_at)
         VALUES (@client_id, @trip_date, @car_no, @order_form_no, @cab_type_id, @trip_type_id, @rate_id, @rate_source,
          @days, @actual_km_x100, @actual_minutes, @extras_json, @rate_snapshot_json, @breakdown_json, @computed_fare_paise,
          @override_fare_paise, @override_reason, @fare_paise, @notes, @created_at, @updated_at)`
      )
      .run({ ...data, created_at: now })
    id = Number(res.lastInsertRowid)
    logAudit(
      db,
      breakdown.isOverride ? 'trip.created_with_override' : 'trip.created',
      'trip',
      id,
      `Trip ${input.orderFormNo} for ${client.name} added — ₹${(breakdown.farePaise / 100).toFixed(2)}`,
      { orderFormNo: input.orderFormNo, override: breakdown.isOverride, overrideReason: input.overrideReason }
    )
  }
  return getTrip(db, id)
}

export function deleteTrip(db: DB, id: number): void {
  const trip = getTrip(db, id)
  if (trip.billId) throw new Error(`This trip is already billed on ${trip.billNo ?? 'a bill'} and cannot be deleted`)
  db.prepare('DELETE FROM trips WHERE id = ?').run(id)
  logAudit(db, 'trip.deleted', 'trip', id, `Unbilled trip ${trip.orderFormNo} for ${trip.clientName} deleted`)
}

/** Used by tests and manual fare fallback. */
export function emptyRate() {
  return { ...EMPTY_RATE_CONFIG }
}
