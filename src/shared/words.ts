// Indian numbering system amount in words, e.g. "Rupees Three Thousand Nine Hundred One Only".

const ONES = [
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function twoDigits(n: number): string {
  if (n < 20) return ONES[n]
  const t = Math.floor(n / 10)
  const o = n % 10
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t]
}

function threeDigits(n: number): string {
  const h = Math.floor(n / 100)
  const rest = n % 100
  const parts: string[] = []
  if (h) parts.push(`${ONES[h]} Hundred`)
  if (rest) parts.push(twoDigits(rest))
  return parts.join(' ')
}

/** Convert a non-negative integer to words using Indian place values. */
export function integerToIndianWords(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Amount must be a non-negative integer')
  if (value === 0) return 'Zero'
  if (value >= 10000000) {
    const crore = Math.floor(value / 10000000)
    const rest = value % 10000000
    const croreWords = integerToIndianWords(crore)
    return `${croreWords} Crore${rest ? ' ' + integerToIndianWords(rest) : ''}`
  }
  if (value >= 100000) {
    const lakh = Math.floor(value / 100000)
    const rest = value % 100000
    return `${twoDigits(lakh)} Lakh${rest ? ' ' + integerToIndianWords(rest) : ''}`
  }
  if (value >= 1000) {
    const thousand = Math.floor(value / 1000)
    const rest = value % 1000
    return `${twoDigits(thousand)} Thousand${rest ? ' ' + threeDigits(rest) : ''}`
  }
  return threeDigits(value)
}

/** Convert paise into "Rupees ... Only" with paise included only when non-zero. */
export function amountInWords(paise: number, prefix = 'Rupees', suffix = 'Only'): string {
  const abs = Math.abs(Math.trunc(paise))
  const rupees = Math.floor(abs / 100)
  const p = abs % 100
  let out = `${prefix} ${integerToIndianWords(rupees)}`
  if (p > 0) out += ` and ${twoDigits(p)} Paise`
  return `${out} ${suffix}`.replace(/\s+/g, ' ').trim()
}
