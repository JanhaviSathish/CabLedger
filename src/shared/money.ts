// Money is always stored as integer paise. These helpers never use floating point for rupee amounts.

/** Divide and round half away from zero for integers (d > 0). */
export function roundDiv(n: number, d: number): number {
  if (d <= 0) throw new Error('Divisor must be positive')
  if (n >= 0) return Math.floor((n + d / 2) / d)
  return -Math.floor((-n + d / 2) / d)
}

export function roundToRupee(paise: number): number {
  if (paise >= 0) return Math.floor((paise + 50) / 100) * 100
  return -Math.floor((-paise + 50) / 100) * 100
}

/** Parse a user-typed rupee amount like "1,800.50" into paise. Returns null if invalid. */
export function parseRupeesToPaise(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null
  const raw = String(input).trim().replace(/,/g, '').replace(/₹/g, '').trim()
  if (raw === '') return null
  if (!/^-?\d+(\.\d{0,2})?$/.test(raw)) return null
  const negative = raw.startsWith('-')
  const unsigned = negative ? raw.slice(1) : raw
  const [whole, frac = ''] = unsigned.split('.')
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2))
  if (!Number.isSafeInteger(paise)) return null
  return negative ? -paise : paise
}

/** Parse km with up to two decimals into hundredths of a km. */
export function parseKmToX100(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null
  const raw = String(input).trim()
  if (raw === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null
  const [whole, frac = ''] = raw.split('.')
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2))
}

/** Format paise as a plain rupee number with two decimals and no grouping: 1800.00 */
export function formatAmount(paise: number): string {
  const negative = paise < 0
  const abs = Math.abs(Math.trunc(paise))
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${negative ? '-' : ''}${whole}.${frac}`
}

/** Format paise without paise decimals when whole: 1800 */
export function amountInputValue(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return ''
  const negative = paise < 0
  const abs = Math.abs(paise)
  const whole = Math.floor(abs / 100)
  const frac = abs % 100
  return `${negative ? '-' : ''}${whole}${frac ? '.' + String(frac).padStart(2, '0') : ''}`
}

/** Indian digit grouping for paise amounts: 12,34,567.89 */
export function formatINR(paise: number, opts: { decimals?: boolean; symbol?: boolean } = {}): string {
  const { decimals = true, symbol = false } = opts
  const negative = paise < 0
  const abs = Math.abs(Math.trunc(paise))
  const whole = Math.floor(abs / 100)
  const frac = abs % 100
  const grouped = groupIndian(String(whole))
  let out = grouped
  if (decimals) out += '.' + String(frac).padStart(2, '0')
  return `${negative ? '-' : ''}${symbol ? '₹' : ''}${out}`
}

export function formatRupees(paise: number, opts: { decimals?: boolean } = {}): string {
  return formatINR(paise, { ...opts, symbol: true })
}

export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits
  const last3 = digits.slice(-3)
  let rest = digits.slice(0, -3)
  const groups: string[] = []
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2))
    rest = rest.slice(0, -2)
  }
  if (rest) groups.unshift(rest)
  return [...groups, last3].join(',')
}

export function kmX100ToInput(kmX100: number | null | undefined): string {
  if (kmX100 === null || kmX100 === undefined) return ''
  const whole = Math.floor(kmX100 / 100)
  const frac = kmX100 % 100
  return `${whole}${frac ? '.' + String(frac).padStart(2, '0').replace(/0$/, '') : ''}`
}

export function formatKm(kmX100: number): string {
  return `${kmX100ToInput(kmX100)} km`
}

export function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

export function minutesToHhmm(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function hhmmToMinutes(value: string): number | null {
  const raw = value.trim()
  if (raw === '') return null
  const m = raw.match(/^(\d{1,3}):([0-5]?\d)$/)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  if (/^\d+(\.\d{1,2})?$/.test(raw)) return Math.round(Number(raw) * 60)
  return null
}

export function formatPercentFromBps(bps: number): string {
  return (bps / 100).toFixed(2)
}
