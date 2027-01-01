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
 * Template version. Version 1 was the first, eyeballed calibration. Version 2 was measured
 * against a rectified scan of the pre-printed Vidya Cabs bill sheet, with the table block
 * anchored at (17.5, 83) mm on the 192 × 256 mm sheet:
 * - the three client lines sit on the three green dotted rules of the "To" box
 *   (y 60.0 / 69.55 / 79.0 mm), centred on x = 92 mm
 * - Bill No. and Date share one right edge at x = 172.5 mm (the sample typed them left-aligned
 *   from x = 139.7 mm; the user asked for both to sit further right, right-aligned)
 * - the totals dashes (y 152.75 / 166.75 mm) and the double dashed rule (y 173.81 mm) sit where
 *   the sample's rules are; the amounts are right-aligned at x 169.6 mm so the printed digits end
 *   where the sample's digits end (x 169.1–169.5 mm)
 * - table columns end just before the real green column rules: date x 75.2, car 105.0, order form
 *   136.9, amount 169.6 mm (the sample's digits end at 169.1); first row baseline 105.15 mm,
 *   row pitch 7.12 mm
 */
export const TEMPLATE_VERSION = 2

function textField(
  id: string,
  label: string,
  binding: FieldBinding,
  xMm: number,
  yMm: number,
  widthMm: number,
  align: TemplateField['align'],
  fontSizePt: number,
  bold = false
): TemplateField {
  return {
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
  }
}

function ruleField(
  id: string,
  label: string,
  binding: FieldBinding,
  xMm: number,
  yMm: number,
  widthMm: number,
  ruleStyle: 'dashed' | 'solid' | 'double'
): TemplateField {
  return {
    id,
    label,
    kind: 'rule',
    binding,
    xMm,
    yMm,
    widthMm,
    align: 'left',
    fontSizePt: 10,
    bold: false,
    printInOverlay: true,
    ruleStyle
  }
}

/**
 * Default overlay template measured for the Vidya Cabs bill book:
 * sheet 192 × 256 mm, table block 157 × 146 mm. Every value is in millimetres
 * from the top-left corner of the sheet. Adjust in Settings → Print & Alignment.
 */
export function createDefaultTemplate(): TemplateLayout {
  const text = textField
  const rule = ruleField
  return {
    version: TEMPLATE_VERSION,
    pageWidthMm: 192,
    pageHeightMm: 256,
    fields: [
      text('client1', 'Client line 1', 'client.line1', 32, 60.0, 120, 'center', 10.5),
      text('client2', 'Client line 2', 'client.line2', 32, 69.55, 120, 'center', 10.5),
      text('client3', 'Client line 3', 'client.line3', 32, 79.0, 120, 'center', 10.5),
      text('billNo', 'Bill number', 'bill.no', 140.5, 61.4, 32, 'right', 10.5, true),
      text('billDate', 'Bill date', 'bill.date', 140.5, 76.15, 32, 'right', 10.5),
      rule('ruleSubtotal', 'Dashes above subtotal', 'rule.subtotal', 150.88, 152.75, 18.21, 'dashed'),
      text('subtotal', 'Subtotal amount', 'totals.subtotal', 144.3, 157.4, 25.3, 'right', 10.5),
      text('cgstLabel', 'CGST label', 'totals.cgstLabel', 32.6, 161.7, 80, 'center', 10),
      text('cgstAmount', 'CGST amount', 'totals.cgst', 144.3, 160.95, 25.3, 'right', 10.5),
      text('sgstLabel', 'SGST label', 'totals.sgstLabel', 32.75, 165.25, 80, 'center', 10),
      text('sgstAmount', 'SGST amount', 'totals.sgst', 144.3, 164.35, 25.3, 'right', 10.5),
      rule('ruleTax', 'Dashes below tax', 'rule.tax', 150.88, 166.75, 18.21, 'dashed'),
      text('netLabel', 'Net amount label', 'totals.netLabel', 32.4, 171.9, 120, 'center', 10),
      text('netAmount', 'Net amount', 'totals.net', 144.3, 171.4, 25.3, 'right', 10.5, true),
      rule('ruleNet', 'Double rule below net', 'rule.net', 150.88, 173.81, 18.66, 'double'),
      text('words', 'Amount in words', 'totals.words', 24.4, 176.35, 112, 'left', 10.5),
      text('thanks', 'Thanking you', 'totals.thanks', 24.1, 180.0, 60, 'left', 10),
      text('pageInfo', 'Page info (multi-page only)', 'page.info', 110, 184.8, 64, 'center', 8.5)
    ],
    rows: {
      startBaselineMm: 105.15,
      rowHeightMm: 7.12,
      maxRows: 7,
      columns: [
        { key: 'date', label: 'Date', xMm: 48.0, widthMm: 27.2, align: 'right', fontSizePt: 9.8, bold: false },
        { key: 'carNo', label: 'Car No.', xMm: 76.5, widthMm: 28.5, align: 'right', fontSizePt: 9.8, bold: false },
        { key: 'orderFormNo', label: 'Order Form No.', xMm: 108.0, widthMm: 28.9, align: 'right', fontSizePt: 9.8, bold: false },
        { key: 'amount', label: 'Rs.', xMm: 144.3, widthMm: 25.3, align: 'right', fontSizePt: 9.8, bold: false }
      ]
    },
    table: {
      xMm: 17.5,
      yMm: 83,
      widthMm: 157,
      heightMm: 146,
      headerHeightMm: 10.5,
      colWidthsMm: [30.3, 28.0, 31.9, 31.8, 35.0]
    },
    replica: {
      accent: '#0f6b4f'
    },
    referenceImageDataUrl: null
  }
}

/** The untouched first calibration (version 1), kept only so upgrades can recognise it. */
export function createLegacyDefaultTemplate(): TemplateLayout {
  const text = textField
  const rule = (id: string, label: string, binding: FieldBinding, yMm: number, ruleStyle: 'dashed' | 'solid' | 'double'): TemplateField =>
    ruleField(id, label, binding, 149.2, yMm, 18.8, ruleStyle)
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

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Everything that affects where ink lands (not the accent colour, scan underlay or version). */
function geometrySignature(layout: TemplateLayout): string {
  const fields = [...layout.fields]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((f) =>
      [f.id, f.kind, f.binding, round2(f.xMm), round2(f.yMm), round2(f.widthMm), f.align, round2(f.fontSizePt), Boolean(f.bold), Boolean(f.printInOverlay), f.ruleStyle ?? ''].join(':')
    )
  const columns = layout.rows.columns.map((c) =>
    [c.key, round2(c.xMm), round2(c.widthMm), c.align, round2(c.fontSizePt), Boolean(c.bold)].join(':')
  )
  return JSON.stringify({
    page: [round2(layout.pageWidthMm), round2(layout.pageHeightMm)],
    fields,
    rows: [round2(layout.rows.startBaselineMm), round2(layout.rows.rowHeightMm), layout.rows.maxRows, columns],
    table: [
      round2(layout.table.xMm),
      round2(layout.table.yMm),
      round2(layout.table.widthMm),
      round2(layout.table.heightMm),
      round2(layout.table.headerHeightMm),
      (layout.table.colWidthsMm ?? []).map(round2)
    ]
  })
}

/**
 * Bring a stored template up to the current version. A template that still carries the
 * untouched first calibration is replaced by the measured layout (keeping its accent colour
 * and reference scan); a template someone has already edited is left exactly as it is.
 */
export function upgradeTemplate(input: TemplateLayout): TemplateLayout {
  if (!input || typeof input !== 'object' || !Array.isArray(input.fields)) return createDefaultTemplate()
  const version = Number(input.version) || 1
  if (version >= TEMPLATE_VERSION) return input
  let untouched = false
  try {
    untouched = geometrySignature(input) === geometrySignature(createLegacyDefaultTemplate())
  } catch {
    untouched = false
  }
  if (!untouched) {
    return { ...input, version: TEMPLATE_VERSION }
  }
  const fresh = createDefaultTemplate()
  return {
    ...fresh,
    replica: {
      accent: /^#[0-9a-fA-F]{6}$/.test(input.replica?.accent ?? '') ? input.replica.accent : fresh.replica.accent
    },
    referenceImageDataUrl: typeof input.referenceImageDataUrl === 'string' ? input.referenceImageDataUrl : null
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
