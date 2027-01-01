/**
 * What kind of supporting fields an expense category needs.
 * - 'vehicle': fuel, maintenance, insurance, fines… → vehicle number only, no driver.
 * - 'driver': driver charges, batta, accommodation… → driver only, no vehicle number.
 * - 'general': everything else (including "Other" and custom names) → both optional.
 */
export type ExpenseCategoryKind = 'vehicle' | 'driver' | 'general'

const DRIVER_RE = /(driver|chauffeur|salary|batta|bata|accommodation)/i
const VEHICLE_RE =
  /(fuel|diesel|petrol|cng|gas|maintenance|repair|service|insurance|challan|fine|tyre|tire|vehicle|car|wash|permit|tax|parking|toll)/i

export function expenseCategoryKind(categoryName: string): ExpenseCategoryKind {
  const name = String(categoryName ?? '')
  if (DRIVER_RE.test(name)) return 'driver'
  if (VEHICLE_RE.test(name)) return 'vehicle'
  return 'general'
}

export function categoryKindLabel(kind: ExpenseCategoryKind): string {
  if (kind === 'vehicle') return 'Vehicle expense — vehicle number only'
  if (kind === 'driver') return 'Driver expense — driver only'
  return 'Other expense — vehicle number and driver are optional'
}
