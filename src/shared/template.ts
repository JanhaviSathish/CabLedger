import { formatDMY } from './date'
import { formatAmount, formatPercentFromBps } from './money'
import type {
  BillRenderData,
  BillRenderRow,
  FieldBinding,
  PrinterProfile,
  RowColumn,
  TemplateField,
  TemplateLayout
} from './types'

/**
 * Default overlay template measured for the Vidya Cabs bill book:
 * sheet 192 × 256 mm, table block 157 × 146 mm. Every value is in millimetres
 * from the top-left corner of the sheet. Adjust in Settings → Print & Alignment.
 */
export function createDefaultTemplate(): TemplateLayout {
  const text = (
    id: string,
    label: string,
    binding: FieldBinding,
    xMm: number,
    yMm: number,
    widthMm: number,
    align: TemplateField['align'],
    fontSizePt: number,
    bold = false
  ): TemplateField => ({
    id,
    label,
    kind: 'text',
    binding,
    xMm,
    yMm,
    widthMm,
    align,
    fontSizePt,
    bold,
    printInOverlay: true
  })
  const rule = (id: string, label: string, binding: FieldBinding, yMm: number, ruleStyle: 'dashed' | 'solid' | 'double'): TemplateField => ({
    id,
    label,
    kind: 'rule',
    binding,
    xMm: 149.2,
    yMm,
    widthMm: 18.8,
    align: 'left',
    fontSizePt: 10,
    bold: false,
    printInOverlay: true,
    ruleStyle
  })

  return {
    version: 1,
    pageWidthMm: 192,
    pageHeightMm: 256,
    fields: [
      text('client1', 'Client line 1', 'client.line1', 30, 68.2, 132, 'center', 10.5),
      text('client2', 'Client line 2', 'client.line2', 30, 72.9, 132, 'center', 10.5),
      text('client3', 'Client line 3', 'client.line3', 30, 77.3, 132, 'center', 10.5),
      text('billNo', 'Bill number', 'bill.no', 127, 61.2, 43, 'center', 10.5, true),
      text('billDate', 'Bill date', 'bill.date', 127, 73.8, 43, 'center', 10.5),
      rule('ruleSubtotal', 'Dashes above subtotal', 'rule.subtotal', 152.0, 'dashed'),
      text('subtotal', 'Subtotal amount', 'totals.subtotal', 142, 156.3, 25.4, 'right', 10.5),
      text('cgstLabel', 'CGST label', 'totals.cgstLabel', 32, 162.1, 80, 'center', 10),
      text('cgstAmount', 'CGST amount', 'totals.cgst', 142, 161.8, 25.4, 'right', 10.5),
      text('sgstLabel', 'SGST label', 'totals.sgstLabel', 32, 167.5, 80, 'center', 10),
      text('sgstAmount', 'SGST amount', 'totals.sgst', 142, 167.2, 25.4, 'right', 10.5),
      rule('ruleTax', 'Dashes below tax', 'rule.tax', 170.8, 'dashed'),
      text('netLabel', 'Net amount label', 'totals.netLabel', 32, 174.3, 105, 'center', 10),
      text('netAmount', 'Net amount', 'totals.net', 142, 178.2, 25.4, 'right', 10.5, true),
      rule('ruleNet', 'Double rule below net', 'rule.net', 182.0, 'double'),
      text('words', 'Amount in words', 'totals.words', 23, 184.2, 128, 'left', 9.5),
      text('thanks', 'Thanking you', 'totals.thanks', 23, 187.6, 60, 'left', 10),
      text('pageInfo', 'Page info (multi-page only)', 'page.info', 100, 191.2, 80, 'center', 8.5)
    ],
    rows: {
      startBaselineMm: 103.8,
      rowHeightMm: 8.4,
      maxRows: 6,
      columns: [
        { key: 'date', label: 'Date', xMm: 49.7, widthMm: 31.5, align: 'center', fontSizePt: 9.8, bold: false },
        { key: 'carNo', label: 'Car No.', xMm: 81.2, widthMm: 27.5, align: 'center', fontSizePt: 9.8, bold: false },
        { key: 'orderFormNo', label: 'Order Form No.', xMm: 108.7, widthMm: 31.2, align: 'center', fontSizePt: 9.8, bold: false },
        { key: 'amount', label: 'Rs.', xMm: 140.2, widthMm: 27.2, align: 'right', fontSizePt: 9.8, bold: false }
      ]
    },
    table: {
      xMm: 17.5,
      yMm: 83,
      widthMm: 157,
      heightMm: 146,
      headerHeightMm: 10,
      colWidthsMm: [32.2, 31.5, 27.5, 31.2, 34.6]
    },
    replica: {
      accent: '#0f6b4f'
    },
    referenceImageDataUrl: null
  }
}

/** Fields which belong to the totals block and are only printed on the final page of a bill. */
const FINAL_PAGE_ONLY: FieldBinding[] = [
  'rule.subtotal',
  'totals.subtotal',
  'totals.cgstLabel',
  'totals.cgst',
  'totals.sgstLabel',
  'totals.sgst',
  'rule.tax',
  'totals.netLabel',
  'totals.net',
  'rule.net',
  'totals.thanks'
]

export function displayAmountWords(amountWords: string): string {
  if (/^Rupees\s+/i.test(amountWords)) {
    return `(Rs. ${amountWords.replace(/^Rupees\s+/i, '')} )`
  }
  return `(${amountWords})`
}

export function fieldText(
  field: TemplateField,
  data: BillRenderData,
  pageIndex: number,
  totalPages: number
): string {
  switch (field.binding) {
    case 'client.line1':
      return data.clientLines[0] ?? ''
    case 'client.line2':
      return data.clientLines[1] ?? ''
    case 'client.line3':
      return data.clientLines[2] ?? ''
    case 'bill.no':
      return data.billNo
    case 'bill.date':
      return formatDMY(data.billDate)
    case 'totals.subtotal':
      return formatAmount(data.subtotalPaise)
    case 'totals.cgstLabel':
      return `CGST @ ${formatPercentFromBps(data.cgstRateBps)}%`
    case 'totals.cgst':
      return formatAmount(data.cgstPaise)
    case 'totals.sgstLabel':
      return `SGST @ ${formatPercentFromBps(data.sgstRateBps)}%`
    case 'totals.sgst':
      return formatAmount(data.sgstPaise)
    case 'totals.netLabel':
      return 'NET AMOUNT (Rounded off in Rs.)'
    case 'totals.net':
      return formatAmount(data.netTotalPaise)
    case 'totals.words':
      return displayAmountWords(data.amountWords)
    case 'totals.thanks':
      return 'Thanking You'
    case 'page.info':
      return totalPages > 1 ? `Page ${pageIndex + 1} of ${totalPages}` : ''
    default:
      return ''
  }
}

export interface ResolvedField {
  field: TemplateField
  text: string
  hidden: boolean
}

/** Decide which fields appear on a given page and what they contain. */
export function resolveFields(
  layout: TemplateLayout,
  data: BillRenderData,
  pageIndex: number,
  totalPages: number
): ResolvedField[] {
  const isFinal = pageIndex === totalPages - 1
  return layout.fields.map((field) => {
    if (field.kind === 'rule') {
      const text = ''
      const hidden =
        !isFinal &&
        (FINAL_PAGE_ONLY.includes(field.binding) || field.binding === 'totals.words' || field.binding === 'page.info')
      return { field, text, hidden }
    }
    if (!isFinal) {
      if (FINAL_PAGE_ONLY.includes(field.binding)) return { field, text: '', hidden: true }
      if (field.binding === 'totals.words') {
        return { field, text: `Continued on page ${pageIndex + 2} of ${totalPages}`, hidden: false }
      }
    }
    if (field.binding === 'page.info' && totalPages <= 1) {
      return { field, text: '', hidden: true }
    }
    const text = fieldText(field, data, pageIndex, totalPages)
    return { field, text, hidden: text.trim() === '' }
  })
}

export function rowText(column: RowColumn, row: BillRenderRow): string {
  switch (column.key) {
    case 'date':
      return formatDMY(row.date)
    case 'carNo':
      return row.carNo
    case 'orderFormNo':
      return row.orderFormNo
    case 'amount':
      return formatAmount(row.amountPaise)
  }
}

export function paginateRows(rows: BillRenderRow[], maxRows: number): BillRenderRow[][] {
  const perPage = Math.max(1, Math.trunc(maxRows || 1))
  if (rows.length === 0) return [[]]
  const pages: BillRenderRow[][] = []
  for (let i = 0; i < rows.length; i += perPage) {
    pages.push(rows.slice(i, i + perPage))
  }
  return pages
}

export function billPageCount(rowCount: number, layout: TemplateLayout): number {
  return Math.max(1, Math.ceil(rowCount / Math.max(1, layout.rows.maxRows)))
}

export function ruleBorderStyle(style: TemplateField['ruleStyle']): string {
  if (style === 'double') return 'double'
  if (style === 'solid') return 'solid'
  return 'dashed'
}

export function profileTransform(profile: PrinterProfile | null | undefined): string | undefined {
  if (!profile) return undefined
  const sx = (profile.scaleXPercent || 100) / 100
  const sy = (profile.scaleYPercent || 100) / 100
  if (!profile.offsetXMm && !profile.offsetYMm && sx === 1 && sy === 1) return undefined
  return `translate(${profile.offsetXMm}mm, ${profile.offsetYMm}mm) scale(${sx}, ${sy})`
}

export function clampLayout(layout: TemplateLayout): TemplateLayout {
  return {
    ...layout,
    pageWidthMm: Math.min(1000, Math.max(50, Number(layout.pageWidthMm) || 192)),
    pageHeightMm: Math.min(1000, Math.max(50, Number(layout.pageHeightMm) || 256)),
    rows: {
      ...layout.rows,
      maxRows: Math.max(1, Math.min(60, Math.trunc(Number(layout.rows.maxRows) || 6))),
      rowHeightMm: Math.max(2, Number(layout.rows.rowHeightMm) || 8.4)
    }
  }
}
