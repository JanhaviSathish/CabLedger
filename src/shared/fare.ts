import { formatAmount, formatHours, formatKm, roundDiv } from './money'
import type { FareBreakdown, FareLine, PricingBasis, RateSnapshot, TripExtra, TripInput } from './types'

export interface FareRateConfig {
  basis: PricingBasis
  baseFarePaise: number
  includedKmX100: number
  includedMinutes: number
  extraKmRatePaise: number
  extraHourRatePaise: number
  perKmRatePaise: number
  minKmPerDayX100: number
  perHourRatePaise: number
  minMinutes: number
  driverBataPaise: number
  nightChargePaise: number
}

export interface FareUsage {
  days: number
  actualKmX100: number
  actualMinutes: number
  extras: TripExtra[]
  overrideFarePaise?: number | null
}

export const EMPTY_RATE_CONFIG: FareRateConfig = {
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

export function rateToConfig(rate: RateSnapshot | FareRateConfig): FareRateConfig {
  return {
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
    nightChargePaise: rate.nightChargePaise
  }
}

/**
 * Pure fare calculation. All amounts are integer paise; km is in hundredths; time is in minutes.
 * The rate is snapshotted on the trip, so later rate edits never change saved trips.
 */
export function calculateFare(rate: FareRateConfig, usage: FareUsage): FareBreakdown {
  const days = Math.max(1, Math.trunc(usage.days || 1))
  const actualKmX100 = Math.max(0, Math.trunc(usage.actualKmX100 || 0))
  const actualMinutes = Math.max(0, Math.trunc(usage.actualMinutes || 0))
  const lines: FareLine[] = []

  if (rate.basis === 'fixed') {
    const amount = rate.baseFarePaise * days
    lines.push({
      label: days > 1 ? `Fixed fare × ${days} days` : 'Fixed fare',
      amountPaise: amount
    })
  } else if (rate.basis === 'package') {
    const base = rate.baseFarePaise * days
    lines.push({
      label: days > 1 ? `Package base × ${days} days` : 'Package base fare',
      detail: `Includes ${formatKm(rate.includedKmX100 * days)} / ${formatHours(rate.includedMinutes * days)}`,
      amountPaise: base
    })
    const includedKm = rate.includedKmX100 * days
    const extraKmX100 = Math.max(0, actualKmX100 - includedKm)
    if (extraKmX100 > 0 && rate.extraKmRatePaise > 0) {
      const amount = roundDiv(extraKmX100 * rate.extraKmRatePaise, 100)
      lines.push({
        label: 'Extra km',
        detail: `${formatKm(extraKmX100)} × ₹${formatAmount(rate.extraKmRatePaise)}/km`,
        amountPaise: amount
      })
    }
    const includedMinutes = rate.includedMinutes * days
    const extraMinutes = Math.max(0, actualMinutes - includedMinutes)
    if (extraMinutes > 0 && rate.extraHourRatePaise > 0) {
      const amount = roundDiv(extraMinutes * rate.extraHourRatePaise, 60)
      lines.push({
        label: 'Extra hours',
        detail: `${formatHours(extraMinutes)} × ₹${formatAmount(rate.extraHourRatePaise)}/hour`,
        amountPaise: amount
      })
    }
  } else if (rate.basis === 'per_km') {
    const minimumKmX100 = rate.minKmPerDayX100 * days
    const billableKmX100 = Math.max(actualKmX100, minimumKmX100)
    const amount = roundDiv(billableKmX100 * rate.perKmRatePaise, 100)
    const minimumApplied = billableKmX100 > actualKmX100
    lines.push({
      label: 'Per km fare',
      detail: `${formatKm(billableKmX100)} × ₹${formatAmount(rate.perKmRatePaise)}/km${minimumApplied ? ` (minimum ${formatKm(minimumKmX100)})` : ''}`,
      amountPaise: amount
    })
  } else if (rate.basis === 'per_hour') {
    const billableMinutes = Math.max(actualMinutes, rate.minMinutes)
    const amount = roundDiv(billableMinutes * rate.perHourRatePaise, 60)
    const minimumApplied = billableMinutes > actualMinutes
    lines.push({
      label: 'Hourly fare',
      detail: `${formatHours(billableMinutes)} × ₹${formatAmount(rate.perHourRatePaise)}/hour${minimumApplied ? ` (minimum ${formatHours(rate.minMinutes)})` : ''}`,
      amountPaise: amount
    })
  } else {
    throw new Error('Unknown pricing basis')
  }

  if (rate.driverBataPaise > 0) {
    lines.push({
      label: 'Driver bata',
      detail: days > 1 ? `${days} days × ₹${formatAmount(rate.driverBataPaise)}/day` : undefined,
      amountPaise: rate.driverBataPaise * days
    })
  }
  if (rate.nightChargePaise > 0) {
    lines.push({ label: 'Night charge', amountPaise: rate.nightChargePaise })
  }

  const extrasTotalPaise = usage.extras.reduce((sum, extra) => sum + Math.max(0, Math.trunc(extra.amountPaise || 0)), 0)
  for (const extra of usage.extras) {
    const amount = Math.max(0, Math.trunc(extra.amountPaise || 0))
    if (amount > 0) {
      lines.push({ label: extra.description.trim() || 'Extra charge', amountPaise: amount })
    }
  }

  const computedFarePaise = lines.reduce((sum, line) => sum + line.amountPaise, 0)
  const override = usage.overrideFarePaise
  const isOverride = override !== null && override !== undefined && Number.isFinite(override) && override >= 0
  const farePaise = isOverride ? Math.trunc(override as number) : computedFarePaise

  return { lines, computedFarePaise, extrasTotalPaise, farePaise, isOverride }
}

/** Recompute a trip locally before saving, using the shared engine. */
export function previewTripFare(input: TripInput, rate: FareRateConfig | null): FareBreakdown | null {
  if (!rate) return null
  return calculateFare(rate, {
    days: input.days,
    actualKmX100: input.actualKmX100,
    actualMinutes: input.actualMinutes,
    extras: input.extras,
    overrideFarePaise: input.overrideFarePaise
  })
}

export function validateTripInput(input: TripInput): string | null {
  if (!input.clientId) return 'Choose a client'
  if (!input.tripDate) return 'Trip date is required'
  if (!input.carNo.trim()) return 'Car number is required'
  if (!input.orderFormNo.trim()) return 'Order form number is required'
  if (!input.cabTypeId) return 'Choose a cab type'
  if (!input.tripTypeId) return 'Choose a trip type'
  if (!Number.isInteger(input.days) || input.days < 1) return 'Days must be at least 1'
  if (!Number.isFinite(input.actualKmX100) || input.actualKmX100 < 0) return 'Kilometres cannot be negative'
  if (!Number.isFinite(input.actualMinutes) || input.actualMinutes < 0) return 'Hours cannot be negative'
  for (const extra of input.extras) {
    if (!extra.description.trim()) return 'Every extra charge needs a description'
    if (!Number.isFinite(extra.amountPaise) || extra.amountPaise < 0) return 'Extra charge amounts cannot be negative'
  }
  if (input.overrideFarePaise !== null) {
    if (!Number.isFinite(input.overrideFarePaise) || input.overrideFarePaise < 0) return 'Override fare cannot be negative'
    if (!input.overrideReason.trim()) return 'A reason is required when overriding the fare'
  }
  return null
}

export function describeBasis(rate: FareRateConfig): string {
  switch (rate.basis) {
    case 'fixed':
      return `₹${formatAmount(rate.baseFarePaise)} fixed`
    case 'package':
      return `₹${formatAmount(rate.baseFarePaise)} · ${formatKm(rate.includedKmX100)} / ${formatHours(rate.includedMinutes)}`
    case 'per_km':
      return `₹${formatAmount(rate.perKmRatePaise)}/km · min ${formatKm(rate.minKmPerDayX100)}/day`
    case 'per_hour':
      return `₹${formatAmount(rate.perHourRatePaise)}/hour · min ${formatHours(rate.minMinutes)}`
  }
}
