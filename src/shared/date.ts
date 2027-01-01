// Date helpers. Dates are ISO calendar days in local time (YYYY-MM-DD), never UTC-shifted.

export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function todayISO(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m, d]
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = parts(iso)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

/** Whole days from a to b (b - a). */
export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = parts(a)
  const [by, bm, bd] = parts(b)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000)
}

/** Indian financial year label for a date: 2026-04-01 -> "2026-2027". */
export function financialYear(iso: string): string {
  const [y, m] = parts(iso)
  const start = m >= 4 ? y : y - 1
  return `${start}-${start + 1}`
}

/** First and last day of a financial year. */
export function fyRange(fy: string): { from: string; to: string } {
  const start = Number(fy.slice(0, 4))
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` }
}

export function formatDMY(iso: string | null | undefined): string {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-').map(Number)
  return `${pad2(d)} ${MONTHS_SHORT[m - 1]} ${y}`
}

export function formatDateTime(isoDateTime: string | null | undefined): string {
  if (!isoDateTime) return '—'
  const dt = new Date(isoDateTime)
  if (Number.isNaN(dt.getTime())) return isoDateTime
  return `${pad2(dt.getDate())} ${MONTHS_SHORT[dt.getMonth()]} ${dt.getFullYear()}, ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`
}

/** Month input YYYY-MM -> first and last date. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${y}-${pad2(m)}-01`, to: `${y}-${pad2(m)}-${pad2(last)}` }
}

export function currentMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`
}

export function nowStamp(): string {
  return new Date().toISOString()
}

/** Add calendar months to an ISO date, clamping the day to the end of the target month (31 Jan + 1 -> 28/29 Feb). */
export function addMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = parts(iso)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = ((total % 12) + 12) % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${ny}-${pad2(nm + 1)}-${pad2(Math.min(d, last))}`
}

/** The YYYY-MM key of the following month. */
export function nextMonthKey(month: string): string {
  return addMonthsClamped(`${month}-01`, 1).slice(0, 7)
}
