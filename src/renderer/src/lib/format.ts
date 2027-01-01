import type { BillDerivedStatus, PaymentMethod, Trip } from '@shared/types'

export const STATUS_LABEL: Record<BillDerivedStatus, string> = {
  paid: 'Paid',
  partial: 'Part paid',
  unpaid: 'Unpaid',
  overdue: 'Overdue',
  cancelled: 'Cancelled'
}

export type Tone = 'green' | 'amber' | 'red' | 'gray' | 'blue'

export const STATUS_TONE: Record<BillDerivedStatus, Tone> = {
  paid: 'green',
  partial: 'amber',
  unpaid: 'blue',
  overdue: 'red',
  cancelled: 'gray'
}

export function methodLabel(method: PaymentMethod | string): string {
  switch (method) {
    case 'cash':
      return 'Cash'
    case 'upi':
      return 'UPI'
    case 'bank_transfer':
      return 'Bank transfer'
    case 'cheque':
      return 'Cheque'
    case 'card':
      return 'Card'
    case 'advance':
      return 'Driver advance'
    case 'other':
      return 'Other'
    default:
      return String(method).replace(/_/g, ' ')
  }
}

export function rateSourceLabel(source: Trip['rateSource']): string {
  switch (source) {
    case 'client':
      return 'Client rate'
    case 'standard':
      return 'Standard rate'
    case 'manual':
      return 'Manual fare'
    default:
      return 'No rate'
  }
}

export function initials(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

export function balanceLabel(paise: number): { text: string; tone: 'red' | 'green' | 'muted'; sub: string } {
  if (paise > 0) return { text: '', tone: 'red', sub: 'Outstanding' }
  if (paise < 0) return { text: '', tone: 'green', sub: 'Advance held' }
  return { text: '', tone: 'muted', sub: 'Settled' }
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : plural ?? singular + 's'}`
}

export function pctFromInput(text: string): number | null {
  const raw = text.trim()
  if (raw === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null
  const [whole, frac = ''] = raw.split('.')
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2))
}

export function pctInputFromBps(bps: number): string {
  return (bps / 100).toFixed(2).replace(/\.00$/, '')
}
