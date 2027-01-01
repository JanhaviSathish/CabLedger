import type { CSSProperties } from 'react'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { formatDMY, formatDateShort } from '@shared/date'
import { formatAmount, formatHours, formatINR } from '@shared/money'
import { billDetailToRenderData } from '@shared/billView'
import {
  paginateRows,
  profileTransform,
  resolveFields,
  rowText,
  ruleBorderStyle
} from '@shared/template'
import type {
  AppSettings,
  BillDetail,
  BillPrintMode,
  BillRenderData,
  PrinterProfile,
  TemplateAlign,
  TemplateField,
  TemplateLayout
} from '@shared/types'

const PT_TO_MM = 25.4 / 72
const MM_TO_PX = 96 / 25.4
/** Courier Prime is monospaced with a 0.6em advance width. */
const COURIER_ADVANCE = 0.6

/** Rule strokes measured from the sample bill: 9 short dashes over the totals column. */
const RULE_STROKE_MM = 0.24
const SINGLE_DASH = '1.25 0.87'
const DOUBLE_DASH = '1.7 0.42'
/** Half the distance between the two dashed rows of the rule under the net amount. */
const DOUBLE_RULE_HALF_GAP_MM = 0.31

function anchor(align: TemplateAlign): 'start' | 'middle' | 'end' {
  return align === 'left' ? 'start' : align === 'center' ? 'middle' : 'end'
}

function anchorX(xMm: number, widthMm: number, align: TemplateAlign): number {
  if (align === 'left') return xMm
  if (align === 'center') return xMm + widthMm / 2
  return xMm + widthMm
}

function fitFontSize(text: string, widthMm: number, basePt: number): number {
  if (!text) return basePt
  const naturalMm = text.length * COURIER_ADVANCE * basePt * PT_TO_MM
  if (naturalMm <= widthMm || widthMm <= 0) return basePt
  return Math.max(4.5, basePt * (widthMm / naturalMm))
}

function helperBusiness(bill: BillDetail): AppSettings['business'] {
  return { ...DEFAULT_SETTINGS.business, ...(bill.businessSnapshot as Partial<AppSettings['business']>) }
}

function ReplicaChrome({ bill, layout }: { bill: BillDetail; layout: TemplateLayout }) {
  const b = helperBusiness(bill)
  const accent = layout.replica.accent
  const t = layout.table
  const W = layout.pageWidthMm
  const H = layout.pageHeightMm
  // Footer box sits directly under the table's double bottom rule, as on the printed pad.
  const footerTop = t.yMm + t.heightMm + 0.3
  const footerHeight = Math.max(14, H - footerTop - 5.1)
  const headerLabels = ['Particulars', 'Date', 'Car No.', 'Order Form No.', 'Rs.']
  let colX = t.xMm
  const colStarts = t.colWidthsMm.map((w) => {
    const start = colX
    colX += w
    return start
  })
  const sigWidth = 35

  return (
    <div className="replica-chrome" aria-hidden="true">
      <div className="rep-header" style={{ left: '16.2mm', top: '14.2mm', width: '160.7mm', height: '35.6mm', borderColor: accent }}>
        <div className="rep-logo" style={{ borderColor: accent }}>
          {b.logoDataUrl ? (
            <img src={b.logoDataUrl} alt="" />
          ) : (
            <svg viewBox="0 0 100 100" width="100%" height="100%">
              <circle cx="50" cy="50" r="47" fill="none" stroke={accent} strokeWidth="3.5" />
              <circle cx="50" cy="50" r="38" fill={accent} />
              <text x="48" y="63" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="44" fill="#ffffff" fontStyle="italic">
                Vc
              </text>
            </svg>
          )}
        </div>
        <div className="rep-biz">
          <div className="rep-biz-name" style={{ color: accent }}>{b.name}</div>
          {b.tagline && <div className="rep-biz-tagline" style={{ color: accent }}>{b.tagline}</div>}
          {b.addressLine1 && <div className="rep-biz-line" style={{ color: accent }}>{b.addressLine1}</div>}
          {b.addressLine2 && <div className="rep-biz-line" style={{ color: accent }}>{b.addressLine2}</div>}
          {b.phone && <div className="rep-biz-line rep-biz-bold" style={{ color: accent }}>Phone : {b.phone}</div>}
          {b.email && <div className="rep-biz-line rep-biz-bold" style={{ color: accent }}>E-mail : {b.email}</div>}
        </div>
        <div className="rep-tax-box" style={{ borderColor: accent, color: accent, right: '0.6mm', top: '-0.6mm', width: '51.2mm', height: '12.4mm' }}>
          {b.pan && <div>PAN No. : {b.pan}</div>}
          {b.gstin && <div>GST No. : {b.gstin}</div>}
        </div>
      </div>

      {/* Client "To" box: its three dotted rules are at y 60.0 / 69.55 / 79.0 mm, x 28.5 → 122.5 mm */}
      <div className="rep-client-box" style={{ left: '17mm', top: '50.2mm', width: '112mm', height: '31.5mm', borderColor: accent }}>
        <div className="rep-to" style={{ color: accent, top: '8.7mm', left: '5.9mm' }}>To</div>
        <div className="rep-dotted" style={{ borderColor: accent, top: '9.8mm', left: '11.5mm', width: '94mm' }} />
        <div className="rep-dotted" style={{ borderColor: accent, top: '19.35mm', left: '11.5mm', width: '94mm' }} />
        <div className="rep-dotted" style={{ borderColor: accent, top: '28.8mm', left: '11.5mm', width: '94mm' }} />
      </div>

      {/* Bill No / Date box */}
      <div className="rep-bill-box" style={{ left: '130.4mm', top: '50.2mm', width: '45.9mm', height: '31.5mm', borderColor: accent }}>
        <div className="rep-bill-label" style={{ color: accent, top: '2.05mm' }}>Bill No.</div>
        <div className="rep-bill-divider" style={{ borderColor: accent, top: '15.9mm', left: '0mm', right: '0mm' }} />
        <div className="rep-bill-label" style={{ color: accent, top: '17.5mm' }}>Date :</div>
      </div>

      {/* Table grid */}
      <div
        className="rep-table"
        style={{ left: `${t.xMm}mm`, top: `${t.yMm}mm`, width: `${t.widthMm}mm`, height: `${t.heightMm}mm`, borderColor: accent }}
      >
        <div className="rep-thead" style={{ height: `${t.headerHeightMm}mm`, background: accent }}>
          {headerLabels.map((label, i) => (
            <div key={label} className="rep-th" style={{ width: `${t.colWidthsMm[i]}mm` }}>
              {label}
            </div>
          ))}
        </div>
        {colStarts.slice(1).map((x, i) => (
          <div
            key={i}
            className="rep-vline"
            style={{ left: `${x - t.xMm}mm`, top: '0mm', height: `${t.heightMm}mm`, borderColor: accent }}
          />
        ))}
        <div className="rep-header-line" style={{ top: `${t.headerHeightMm}mm`, borderColor: accent }} />
      </div>

      {/* Footer */}
      {footerHeight >= 10 && (
        <div
          className="rep-footer"
          style={{ left: `${t.xMm}mm`, top: `${footerTop}mm`, width: `${t.widthMm}mm`, height: `${footerHeight}mm`, borderColor: accent, color: accent }}
        >
          <div className="rep-bank" style={{ width: `${t.widthMm - sigWidth}mm` }}>
            <div className="rep-bank-title">Our Bank Details :</div>
            {(b.bankName || b.bankBranch) && (
              <div className="rep-bank-row">
                {b.bankName && <span>Bank Name : {b.bankName}</span>}
                {b.bankBranch && <span>Branch : {b.bankBranch}</span>}
              </div>
            )}
            <div className="rep-bank-row">
              {b.accountNo && <span>Account No. : {b.accountNo}</span>}
              {b.ifsc && <span>IFSC Code : {b.ifsc}</span>}
            </div>
            <div className="rep-bank-row">
              {b.accountType && <span>Account Type : {b.accountType}</span>}
            </div>
          </div>
          <div className="rep-sign" style={{ width: `${sigWidth}mm`, borderColor: accent }}>
            <div className="rep-sign-top">For {b.name}</div>
            <div className="rep-sign-space" />
            <div className="rep-sign-bottom">{b.propLabel || 'Prop.'}</div>
          </div>
        </div>
      )}
      <div className="rep-page-size" style={{ width: `${W}mm`, height: `${H}mm` }} />
    </div>
  )
}

export interface BillSheetPageProps {
  bill: BillDetail
  layout: TemplateLayout
  mode: BillPrintMode
  profile?: PrinterProfile | null
  pageIndex: number
  totalPages: number
  pageRows?: BillRenderData['rows']
}

export function BillSheetPage({ bill, layout, mode, profile, pageIndex, totalPages, pageRows }: BillSheetPageProps) {
  const data = billDetailToRenderData(bill)
  const pages = paginateRows(data.rows, layout.rows.maxRows)
  const rows = pageRows ?? pages[pageIndex] ?? []
  const resolved = resolveFields(layout, data, pageIndex, totalPages)
  const W = layout.pageWidthMm
  const H = layout.pageHeightMm
  const transform = profileTransform(profile)
  const style: CSSProperties = {
    width: `${W}mm`,
    height: `${H}mm`,
    ['--bill-accent' as string]: layout.replica.accent
  }

  const renderTextField = (field: TemplateField, text: string) => {
    const anchorXPos = anchorX(field.xMm, field.widthMm, field.align)
    const fontSizeMm = fitFontSize(text, field.widthMm, field.fontSizePt) * PT_TO_MM
    return (
      <text
        key={field.id}
        x={anchorXPos}
        y={field.yMm}
        textAnchor={anchor(field.align)}
        fontFamily="'Courier Prime', 'Courier New', monospace"
        fontSize={fontSizeMm}
        fontWeight={field.bold ? 700 : 400}
        fill="#000000"
        xmlSpace="preserve"
      >
        {text}
      </text>
    )
  }

  const renderRule = (field: TemplateField) => {
    const x1 = field.xMm
    const x2 = field.xMm + field.widthMm
    const y = field.yMm
    if (field.ruleStyle === 'double') {
      // The sample's rule under the net amount is two closely spaced rows of long dashes.
      return (
        <g key={field.id}>
          <line
            x1={x1}
            y1={y - DOUBLE_RULE_HALF_GAP_MM}
            x2={x2}
            y2={y - DOUBLE_RULE_HALF_GAP_MM}
            stroke="#000"
            strokeWidth={RULE_STROKE_MM}
            strokeDasharray={DOUBLE_DASH}
          />
          <line
            x1={x1}
            y1={y + DOUBLE_RULE_HALF_GAP_MM}
            x2={x2}
            y2={y + DOUBLE_RULE_HALF_GAP_MM}
            stroke="#000"
            strokeWidth={RULE_STROKE_MM}
            strokeDasharray={DOUBLE_DASH}
          />
        </g>
      )
    }
    return (
      <line
        key={field.id}
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        stroke="#000"
        strokeWidth={RULE_STROKE_MM}
        strokeDasharray={ruleBorderStyle(field.ruleStyle) === 'dashed' ? SINGLE_DASH : undefined}
      />
    )
  }

  return (
    <div className={`bill-sheet bill-sheet-${mode}`} style={style} data-bill-page={pageIndex + 1}>
      <div className="bill-sheet-inner" style={{ transform }}>
        {mode === 'replica' && <ReplicaChrome bill={bill} layout={layout} />}
        <svg
          className="bill-fields-svg"
          width={`${W}mm`}
          height={`${H}mm`}
          viewBox={`0 0 ${W} ${H}`}
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Rows */}
          {rows.map((row, i) => {
            const baseline = layout.rows.startBaselineMm + i * layout.rows.rowHeightMm
            return (
              <g key={i}>
                {layout.rows.columns.map((col) => {
                  const text = rowText(col, row)
                  const sizeMm = fitFontSize(text, col.widthMm, col.fontSizePt) * PT_TO_MM
                  return (
                    <text
                      key={col.key}
                      x={anchorX(col.xMm, col.widthMm, col.align)}
                      y={baseline}
                      textAnchor={anchor(col.align)}
                      fontFamily="'Courier Prime', 'Courier New', monospace"
                      fontSize={sizeMm}
                      fontWeight={col.bold ? 700 : 400}
                      fill="#000000"
                    >
                      {text}
                    </text>
                  )
                })}
              </g>
            )
          })}
          {/* Fields */}
          {resolved.map(({ field, text, hidden }) => {
            if (hidden) return null
            if (mode === 'overlay' && !field.printInOverlay) return null
            if (field.kind === 'rule') return renderRule(field)
            return renderTextField(field, text)
          })}
        </svg>
      </div>
    </div>
  )
}

export interface BillPagesProps {
  bill: BillDetail
  layout: TemplateLayout
  mode: BillPrintMode
  profile?: PrinterProfile | null
}

export function BillPages({ bill, layout, mode, profile }: BillPagesProps) {
  const data = billDetailToRenderData(bill)
  const pages = paginateRows(data.rows, layout.rows.maxRows)
  return (
    <>
      {pages.map((pageRows, i) => (
        <BillSheetPage
          key={i}
          bill={bill}
          layout={layout}
          mode={mode}
          profile={profile}
          pageIndex={i}
          totalPages={pages.length}
          pageRows={pageRows}
        />
      ))}
    </>
  )
}

export interface BillPreviewProps extends BillPagesProps {
  targetWidthPx?: number
}

/** Scaled on-screen preview; print routes render BillPages directly at actual size. */
export function BillPreview({ bill, layout, mode, profile, targetWidthPx = 600 }: BillPreviewProps) {
  const pxWidth = layout.pageWidthMm * MM_TO_PX
  const pxHeight = layout.pageHeightMm * MM_TO_PX
  const scale = targetWidthPx / pxWidth
  const data = billDetailToRenderData(bill)
  const pages = paginateRows(data.rows, layout.rows.maxRows)
  return (
    <div className="bill-preview-pages">
      {pages.map((_, i) => (
        <div
          key={i}
          className="bill-scale-outer"
          style={{ width: `${pxWidth * scale}px`, height: `${pxHeight * scale}px` }}
        >
          <div className="bill-scale-inner" style={{ transform: `scale(${scale})`, width: `${pxWidth}px`, height: `${pxHeight}px` }}>
            <BillSheetPage
              bill={bill}
              layout={layout}
              mode={mode}
              profile={profile}
              pageIndex={i}
              totalPages={pages.length}
            />
          </div>
          {pages.length > 1 && (
            <div className="bill-preview-page-label">Page {i + 1} of {pages.length}</div>
          )}
        </div>
      ))}
    </div>
  )
}

export function BillHelperSummary({ bill }: { bill: BillDetail }) {
  return (
    <div className="muted small">
      {formatDateShort(bill.billDate)} · {bill.items.length} trips · {formatINR(bill.netTotalPaise, { symbol: true })}
      {' · '}
      {formatDMY(bill.dueDate)}
    </div>
  )
}
