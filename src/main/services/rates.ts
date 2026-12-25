import { nowStamp } from '@shared/date'
import type { PricingBasis, Rate, RateInput } from '@shared/types'
import type { DB } from '../db'
import { logAudit } from './audit'

interface RateRow {
  id: number
  cab_type_id: number
  trip_type_id: number
  client_id: number | null
  basis: PricingBasis
  base_fare_paise: number
  included_km_x100: number
  included_minutes: number
  extra_km_rate_paise: number
  extra_hour_rate_paise: number
  per_km_rate_paise: number
  min_km_per_day_x100: number
  per_hour_rate_paise: number
  min_minutes: number
  driver_bata_paise: number
  night_charge_paise: number
  active: number
  updated_at: string
  cab_type_name: string
  trip_type_name: string
  client_name: string | null
}

function mapRate(r: RateRow): Rate {
  return {
    id: r.id,
    cabTypeId: r.cab_type_id,
    tripTypeId: r.trip_type_id,
    clientId: r.client_id,
    basis: r.basis,
    baseFarePaise: r.base_fare_paise,
    includedKmX100: r.included_km_x100,
    includedMinutes: r.included_minutes,
    extraKmRatePaise: r.extra_km_rate_paise,
    extraHourRatePaise: r.extra_hour_rate_paise,
    perKmRatePaise: r.per_km_rate_paise,
    minKmPerDayX100: r.min_km_per_day_x100,
    perHourRatePaise: r.per_hour_rate_paise,
    minMinutes: r.min_minutes,
    driverBataPaise: r.driver_bata_paise,
    nightChargePaise: r.night_charge_paise,
    active: Boolean(r.active),
    updatedAt: r.updated_at,
    cabTypeName: r.cab_type_name,
    tripTypeName: r.trip_type_name,
    clientName: r.client_name
  }
}

const RATE_SELECT = `
  SELECT r.*, c.name AS cab_type_name, tt.name AS trip_type_name, cl.name AS client_name
  FROM rates r
  JOIN cab_types c ON c.id = r.cab_type_id
  JOIN trip_types tt ON tt.id = r.trip_type_id
  LEFT JOIN clients cl ON cl.id = r.client_id
`

export function listRates(db: DB, filter: { clientId?: number | null } = {}): Rate[] {
  const rows = db.prepare(`${RATE_SELECT} ORDER BY c.sort_order, c.name COLLATE NOCASE, tt.sort_order, tt.name COLLATE NOCASE, cl.name COLLATE NOCASE`).all() as RateRow[]
  let rates = rows.map(mapRate)
  if (filter.clientId !== undefined && filter.clientId !== null) {
    rates = rates.filter((r) => r.clientId === filter.clientId || r.clientId === null)
  }
  return rates
}

const NON_NEGATIVE_FIELDS: (keyof RateInput)[] = [
  'baseFarePaise', 'includedKmX100', 'includedMinutes', 'extraKmRatePaise', 'extraHourRatePaise', 'perKmRatePaise',
  'minKmPerDayX100', 'perHourRatePaise', 'minMinutes', 'driverBataPaise', 'nightChargePaise'
]

export function saveRate(db: DB, input: RateInput): Rate {
  const basis = input.basis
  if (!['fixed', 'package', 'per_km', 'per_hour'].includes(basis)) throw new Error('Choose a valid pricing basis')
  const cab = db.prepare('SELECT id, name FROM cab_types WHERE id = ?').get(input.cabTypeId) as { id: number; name: string } | undefined
  if (!cab) throw new Error('Cab type not found')
  const trip = db.prepare('SELECT id, name FROM trip_types WHERE id = ?').get(input.tripTypeId) as { id: number; name: string } | undefined
  if (!trip) throw new Error('Trip type not found')
  const clientId = input.clientId ?? null
  let clientName = ''
  if (clientId !== null) {
    const cl = db.prepare('SELECT id, name FROM clients WHERE id = ?').get(clientId) as { id: number; name: string } | undefined
    if (!cl) throw new Error('Client not found')
    clientName = cl.name
  }
  const values: Record<string, number> = {}
  for (const field of NON_NEGATIVE_FIELDS) {
    const v = Number(input[field] ?? 0)
    if (!Number.isFinite(v) || v < 0 || !Number.isInteger(v)) throw new Error(`Invalid value for ${field}`)
    if (v > 9_999_999_900) throw new Error('A rate value is too large')
    values[field] = v
  }
  const now = nowStamp()
  const data = {
    cab_type_id: input.cabTypeId,
    trip_type_id: input.tripTypeId,
    client_id: clientId,
    basis,
    base_fare_paise: values.baseFarePaise,
    included_km_x100: values.includedKmX100,
    included_minutes: values.includedMinutes,
    extra_km_rate_paise: values.extraKmRatePaise,
    extra_hour_rate_paise: values.extraHourRatePaise,
    per_km_rate_paise: values.perKmRatePaise,
    min_km_per_day_x100: values.minKmPerDayX100,
    per_hour_rate_paise: values.perHourRatePaise,
    min_minutes: values.minMinutes,
    driver_bata_paise: values.driverBataPaise,
    night_charge_paise: values.nightChargePaise,
    active: input.active === false ? 0 : 1,
    updated_at: now
  }
  let id = input.id
  try {
    if (id) {
      const existing = db.prepare('SELECT id FROM rates WHERE id = ?').get(id)
      if (!existing) throw new Error('Rate not found')
      db.prepare(
        `UPDATE rates SET cab_type_id = @cab_type_id, trip_type_id = @trip_type_id, client_id = @client_id, basis = @basis,
          base_fare_paise = @base_fare_paise, included_km_x100 = @included_km_x100, included_minutes = @included_minutes,
          extra_km_rate_paise = @extra_km_rate_paise, extra_hour_rate_paise = @extra_hour_rate_paise,
          per_km_rate_paise = @per_km_rate_paise, min_km_per_day_x100 = @min_km_per_day_x100,
          per_hour_rate_paise = @per_hour_rate_paise, min_minutes = @min_minutes, driver_bata_paise = @driver_bata_paise,
          night_charge_paise = @night_charge_paise, active = @active, updated_at = @updated_at WHERE id = @id`
      ).run({ ...data, id })
    } else {
      const res = db
        .prepare(
          `INSERT INTO rates (cab_type_id, trip_type_id, client_id, basis, base_fare_paise, included_km_x100, included_minutes,
            extra_km_rate_paise, extra_hour_rate_paise, per_km_rate_paise, min_km_per_day_x100, per_hour_rate_paise,
            min_minutes, driver_bata_paise, night_charge_paise, active, updated_at)
           VALUES (@cab_type_id, @trip_type_id, @client_id, @basis, @base_fare_paise, @included_km_x100, @included_minutes,
            @extra_km_rate_paise, @extra_hour_rate_paise, @per_km_rate_paise, @min_km_per_day_x100, @per_hour_rate_paise,
            @min_minutes, @driver_bata_paise, @night_charge_paise, @active, @updated_at)`
        )
        .run(data)
      id = Number(res.lastInsertRowid)
    }
  } catch (err) {
    if (String(err).includes('UNIQUE')) {
      throw new Error(
        clientId
          ? `A custom rate for ${cab.name} / ${trip.name} already exists for ${clientName}`
          : `A standard rate for ${cab.name} / ${trip.name} already exists`
      )
    }
    throw err
  }
  const target = clientId ? `custom rate for ${clientName}` : 'standard rate'
  logAudit(db, input.id ? 'rate.updated' : 'rate.created', 'rate', id, `${cab.name} · ${trip.name} — ${target} saved`, { basis, clientId })
  return listRates(db).find((r) => r.id === id)!
}

export function deleteRate(db: DB, id: number): void {
  const rate = listRates(db).find((r) => r.id === id)
  if (!rate) throw new Error('Rate not found')
  db.prepare('DELETE FROM rates WHERE id = ?').run(id)
  logAudit(db, 'rate.deleted', 'rate', id, `${rate.cabTypeName} · ${rate.tripTypeName} ${rate.clientId ? `custom rate for ${rate.clientName}` : 'standard rate'} removed`)
}
