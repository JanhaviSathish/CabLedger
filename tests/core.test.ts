import { describe, expect, it } from 'vitest'
import { addDays, diffDays, financialYear, formatDMY, isISODate, monthRange } from '@shared/date'
import { calculateFare, EMPTY_RATE_CONFIG } from '@shared/fare'
import { calculateBillTotals } from '@shared/gst'
import {
  amountInputValue,
  formatAmount,
  formatINR,
  formatRupees,
  hhmmToMinutes,
  minutesToHhmm,
  parseKmToX100,
  parseRupeesToPaise,
  roundDiv,
  roundToRupee
} from '@shared/money'
import { billPageCount, createDefaultTemplate, displayAmountWords, fieldText, paginateRows, resolveFields } from '@shared/template'
import { amountInWords, integerToIndianWords } from '@shared/words'
import type { BillRenderData } from '@shared/types'

describe('money helpers', () => {
  it('parses rupee input without floating point errors', () => {
    expect(parseRupeesToPaise('1,800.50')).toBe(180050)
    expect(parseRupeesToPaise('0.1')).toBe(10)
    expect(parseRupeesToPaise('₹2,50,000')).toBe(25000000)
    expect(parseRupeesToPaise('12.345')).toBeNull()
    expect(parseRupeesToPaise('abc')).toBeNull()
    expect(parseRupeesToPaise('')).toBeNull()
  })

  it('formats bill amounts without grouping and UI amounts with Indian grouping', () => {
    expect(formatAmount(180000)).toBe('1800.00')
    expect(formatAmount(9288)).toBe('92.88')
    expect(formatINR(123456789)).toBe('12,34,567.89')
    expect(formatRupees(390100)).toBe('₹3,901.00')
    expect(formatRupees(390100, { decimals: false })).toBe('₹3,901')
    expect(amountInputValue(180050)).toBe('1800.50')
  })

  it('rounds integer divisions half away from zero', () => {
    expect(roundDiv(92875, 100)).toBe(929)
    expect(roundDiv(92874, 100)).toBe(929)
    expect(roundDiv(92849, 100)).toBe(928)
    expect(roundToRupee(390076)).toBe(390100)
    expect(roundToRupee(390049)).toBe(390000)
    expect(roundToRupee(-390076)).toBe(-390100)
  })

  it('parses km and time inputs', () => {
    expect(parseKmToX100('80')).toBe(8000)
    expect(parseKmToX100('82.5')).toBe(8250)
    expect(parseKmToX100('-4')).toBeNull()
    expect(hhmmToMinutes('08:30')).toBe(510)
    expect(hhmmToMinutes('2.5')).toBe(150)
    expect(hhmmToMinutes('')).toBeNull()
    expect(minutesToHhmm(510)).toBe('08:30')
  })

})

describe('Indian amount in words', () => {
  it('formats the sample bill net amount', () => {
    expect(amountInWords(390100)).toBe('Rupees Three Thousand Nine Hundred One Only')
  })

  it('uses lakh and crore grouping', () => {
    expect(integerToIndianWords(0)).toBe('Zero')
    expect(integerToIndianWords(19)).toBe('Nineteen')
    expect(integerToIndianWords(105)).toBe('One Hundred Five')
    expect(integerToIndianWords(123456)).toBe('One Lakh Twenty Three Thousand Four Hundred Fifty Six')
    expect(integerToIndianWords(12345678)).toBe('One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight')
  })

  it('wraps the words in the pre-printed bill style', () => {
    expect(displayAmountWords('Rupees Three Thousand Nine Hundred One Only')).toBe('(Rs. Three Thousand Nine Hundred One Only )')
  })
})

describe('GST bill totals', () => {
  it('matches the Vidya Cabs sample bill exactly', () => {
    const total = calculateBillTotals(371500, 250, 250)
    expect(total.cgstPaise).toBe(9288)
    expect(total.sgstPaise).toBe(9288)
    expect(total.grossPaise).toBe(390076)
    expect(total.netTotalPaise).toBe(390100)
    expect(total.roundOffPaise).toBe(24)
  })

  it('rounds CGST and SGST independently', () => {
    const total = calculateBillTotals(100, 250, 250)
    expect(total.cgstPaise).toBe(3)
    expect(total.sgstPaise).toBe(3)
    expect(total.grossPaise).toBe(106)
    expect(total.netTotalPaise).toBe(100)
    expect(total.roundOffPaise).toBe(-6)
  })
})

describe('fare engine', () => {
  const base = { ...EMPTY_RATE_CONFIG, driverBataPaise: 0, nightChargePaise: 0 }

  it('calculates a package with extra km and extra hours', () => {
    const fare = calculateFare(
      {
        ...base,
        basis: 'package',
        baseFarePaise: 180000,
        includedKmX100: 8000,
        includedMinutes: 480,
        extraKmRatePaise: 1200,
        extraHourRatePaise: 20000,
        driverBataPaise: 30000
      },
      { days: 1, actualKmX100: 10000, actualMinutes: 570, extras: [{ description: 'Toll', amountPaise: 12000 }] }
    )
    // 1800 base + 20km * 12 (240) + 1.5h * 200 (300) + 300 bata + 120 toll
    expect(fare.computedFarePaise).toBe(180000 + 24000 + 30000 + 30000 + 12000)
    expect(fare.extrasTotalPaise).toBe(12000)
    expect(fare.farePaise).toBe(276000)
    expect(fare.isOverride).toBe(false)
  })

  it('does not charge extra km or hours inside the package', () => {
    const fare = calculateFare(
      { ...base, basis: 'package', baseFarePaise: 180000, includedKmX100: 8000, includedMinutes: 480, extraKmRatePaise: 1200, extraHourRatePaise: 20000 },
      { days: 1, actualKmX100: 7500, actualMinutes: 450, extras: [] }
    )
    expect(fare.farePaise).toBe(180000)
    expect(fare.lines).toHaveLength(1)
  })

  it('applies the minimum km per day for per-km rates', () => {
    const fare = calculateFare(
      { ...base, basis: 'per_km', perKmRatePaise: 1500, minKmPerDayX100: 10000, driverBataPaise: 40000, nightChargePaise: 25000 },
      { days: 2, actualKmX100: 18000, actualMinutes: 600, extras: [] }
    )
    // minimum 2 x 100km = 200km x 15 = 3000; bata 2 x 400 = 800; night 250
    expect(fare.farePaise).toBe(300000 + 80000 + 25000)
  })

  it('uses actual km above the minimum for per-km rates', () => {
    const fare = calculateFare(
      { ...base, basis: 'per_km', perKmRatePaise: 1500, minKmPerDayX100: 10000 },
      { days: 1, actualKmX100: 12350, actualMinutes: 0, extras: [] }
    )
    expect(fare.farePaise).toBe(185250)
  })

  it('applies the minimum hours for hourly rates', () => {
    const fare = calculateFare(
      { ...base, basis: 'per_hour', perHourRatePaise: 30000, minMinutes: 240 },
      { days: 1, actualKmX100: 0, actualMinutes: 90, extras: [] }
    )
    expect(fare.farePaise).toBe(120000)
  })

  it('honours an explicit override while preserving the computed breakdown', () => {
    const fare = calculateFare(
      { ...base, basis: 'fixed', baseFarePaise: 180000 },
      { days: 1, actualKmX100: 0, actualMinutes: 0, extras: [], overrideFarePaise: 175000 }
    )
    expect(fare.computedFarePaise).toBe(180000)
    expect(fare.farePaise).toBe(175000)
    expect(fare.isOverride).toBe(true)
  })
})

describe('dates and financial years', () => {
  it('handles Indian financial year boundaries', () => {
    expect(financialYear('2026-04-01')).toBe('2026-2027')
    expect(financialYear('2026-03-31')).toBe('2025-2026')
    expect(financialYear('2026-11-05')).toBe('2026-2027')
  })

  it('formats and validates dates without timezone drift', () => {
    expect(formatDMY('2026-11-05')).toBe('05/11/2026')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(diffDays('2026-11-05', '2026-12-25')).toBe(50)
    expect(isISODate('2026-02-29')).toBe(false)
    expect(isISODate('2028-02-29')).toBe(true)
    expect(monthRange('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  })
})

describe('bill print template', () => {
  const layout = createDefaultTemplate()
  const data: BillRenderData = {
    billNo: '0060/2026-2027',
    billDate: '2026-11-05',
    clientLines: ['MR. D. PARTHASARATHY', 'M/S. ERNST & YOUNG LLP', 'CHENNAI 600113'],
    rows: [
      { date: '2026-11-05', carNo: 'TN09CJ7557', orderFormNo: 'AD03169', amountPaise: 180000, particulars: '' },
      { date: '2026-11-05', carNo: 'TN09CJ7557', orderFormNo: 'AD03173', amountPaise: 191500, particulars: '' }
    ],
    subtotalPaise: 371500,
    cgstRateBps: 250,
    sgstRateBps: 250,
    cgstPaise: 9288,
    sgstPaise: 9288,
    netTotalPaise: 390100,
    amountWords: 'Rupees Three Thousand Nine Hundred One Only'
  }

  it('uses the measured custom sheet size, not A4', () => {
    expect(layout.pageWidthMm).toBe(192)
    expect(layout.pageHeightMm).toBe(256)
    expect(layout.table.widthMm).toBe(157)
    expect(layout.table.heightMm).toBe(146)
  })

  it('renders the sample values in the right fields', () => {
    const f = (id: string) => layout.fields.find((x) => x.id === id)!
    expect(fieldText(f('billNo'), data, 0, 1)).toBe('0060/2026-2027')
    expect(fieldText(f('billDate'), data, 0, 1)).toBe('05/11/2026')
    expect(fieldText(f('cgstLabel'), data, 0, 1)).toBe('CGST @ 2.50%')
    expect(fieldText(f('cgstAmount'), data, 0, 1)).toBe('92.88')
    expect(fieldText(f('subtotal'), data, 0, 1)).toBe('3715.00')
    expect(fieldText(f('netAmount'), data, 0, 1)).toBe('3901.00')
    expect(fieldText(f('words'), data, 0, 1)).toBe('(Rs. Three Thousand Nine Hundred One Only )')
  })

  it('paginates long bills and only prints totals on the final page', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ ...data.rows[0], orderFormNo: `AD0${i}` }))
    const pages = paginateRows(many, 6)
    expect(pages.map((p) => p.length)).toEqual([6, 6, 2])
    expect(billPageCount(14, layout)).toBe(3)
    const first = resolveFields(layout, { ...data, rows: many }, 0, 3)
    expect(first.find((x) => x.field.id === 'netAmount')!.hidden).toBe(true)
    expect(first.find((x) => x.field.id === 'words')!.text).toBe('Continued on page 2 of 3')
    expect(first.find((x) => x.field.id === 'pageInfo')!.text).toBe('Page 1 of 3')
    const last = resolveFields(layout, { ...data, rows: many }, 2, 3)
    expect(last.find((x) => x.field.id === 'netAmount')!.text).toBe('3901.00')
    expect(last.find((x) => x.field.id === 'pageInfo')!.text).toBe('Page 3 of 3')
    const single = resolveFields(layout, data, 0, 1)
    expect(single.find((x) => x.field.id === 'pageInfo')!.hidden).toBe(true)
  })
})
