import type { Rate, RateSnapshot, TripInput } from './types'

/** Pick the client-specific override when present, otherwise the standard rate. */
export function pickEffectiveRate(
  rates: Rate[],
  cabTypeId: number,
  tripTypeId: number,
  clientId: number
): { rate: Rate | null; source: 'client' | 'standard' | 'none' } {
  const active = rates.filter((r) => r.active && r.cabTypeId === cabTypeId && r.tripTypeId === tripTypeId)
  const override = active.find((r) => r.clientId === clientId)
  if (override) return { rate: override, source: 'client' }
  const standard = active.find((r) => r.clientId === null)
  if (standard) return { rate: standard, source: 'standard' }
  return { rate: null, source: 'none' }
}

export function rateToSnapshot(rate: Rate, source: 'client' | 'standard'): RateSnapshot {
  return {
    id: rate.id,
    cabTypeId: rate.cabTypeId,
    cabTypeName: rate.cabTypeName,
    tripTypeId: rate.tripTypeId,
    tripTypeName: rate.tripTypeName,
    basis: rate.basis,
    baseFarePaise: rate.baseFarePaise,
    includedKmX100: rate.includedKmX100,
    includedMinutes: rate.includedMinutes,
    extraKmRatePaise: rate.extraKmRatePaise,
    extraHourRatePaise: rate.extraHourRatePaise,
    perKmRatePaise: rate.perKmRatePaise,
    minKmPerDayX100: rate.minKmPerDayX100,
    perHourRatePaise: rate.perHourRatePaise,
    minMinutes: rate.minMinutes,
    driverBataPaise: rate.driverBataPaise,
    nightChargePaise: rate.nightChargePaise,
    source
  }
}

export function rateForTrip(rates: Rate[], input: Pick<TripInput, 'cabTypeId' | 'tripTypeId' | 'clientId'>): { rate: Rate | null; source: 'client' | 'standard' | 'none' } {
  return pickEffectiveRate(rates, input.cabTypeId, input.tripTypeId, input.clientId)
}
