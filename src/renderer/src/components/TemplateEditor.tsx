import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Image as ImageIcon,
  RotateCcw,
  Save,
  Trash2,
  Upload
} from 'lucide-react'
import type { RowColumn, TemplateAlign, TemplateField, TemplateLayout } from '@shared/types'
import { api, errMessage, unwrap } from '../lib/api'
import { useApp } from '../context/AppContext'
import { BillSheetPage } from './BillSheet'
import { sampleBillDetail } from '../lib/sampleBill'
import { FormError } from './ui'

const MM_TO_PX = 96 / 25.4
const ALIGN_OPTIONS: TemplateAlign[] = ['left', 'center', 'right']

/** Number input that tolerates partial typing ("10.") and re-syncs when the value changes elsewhere (e.g. nudge buttons). */
function GridNum({
  value,
  onChange,
  step = 0.1,
  ariaLabel,
  style
}: {
  value: number
  onChange: (value: number) => void
  step?: number
  ariaLabel?: string
  style?: React.CSSProperties
}) {
  const [text, setText] = useState(() => String(value))
  const last = useRef(value)
  useEffect(() => {
    if (value !== last.current) {
      last.current = value
      setText(String(value))
    }
  }, [value])
  return (
    <input
      type="number"
      step={step}
      value={text}
      aria-label={ariaLabel}
      style={style}
      onChange={(e) => {
        const t = e.target.value
        setText(t)
        const n = Number(t)
        if (t.trim() !== '' && Number.isFinite(n)) {
          last.current = n
          onChange(n)
        }
      }}
    />
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="editor-field-row">
      <div className="editor-field-head" style={{ marginBottom: 9 }}>
        <strong style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--muted)' }}>{title}</strong>
      </div>
      {children}
    </div>
  )
}

export function TemplateEditor() {
  const { template, reloadTemplate, toast } = useApp()
  const [draft, setDraft] = useState<TemplateLayout>(() => JSON.parse(JSON.stringify(template)) as TemplateLayout)
  const [previewMode, setPreviewMode] = useState<'overlay' | 'replica'>('overlay')
  const [showReference, setShowReference] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bill = useMemo(() => sampleBillDetail(), [])

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(template), [draft, template])

  function updateField(id: string, patch: Partial<TemplateField>) {
    setDraft((d) => ({ ...d, fields: d.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) }))
  }

  function nudge(id: string, dx: number, dy: number) {
    setDraft((d) => ({
      ...d,
      fields: d.fields.map((f) =>
        f.id === id ? { ...f, xMm: Math.round((f.xMm + dx) * 100) / 100, yMm: Math.round((f.yMm + dy) * 100) / 100 } : f
      )
    }))
  }

  function updateColumn(key: RowColumn['key'], patch: Partial<RowColumn>) {
    setDraft((d) => ({
      ...d,
      rows: { ...d.rows, columns: d.rows.columns.map((c) => (c.key === key ? { ...c, ...patch } : c)) }
    }))
  }

  function updateRows(patch: Partial<TemplateLayout['rows']>) {
    setDraft((d) => ({ ...d, rows: { ...d.rows, ...patch } }))
  }

  function updateTable(patch: Partial<TemplateLayout['table']>) {
    setDraft((d) => ({ ...d, table: { ...d.table, ...patch } }))
  }

  function onReferenceFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file (PNG or JPG scan of the blank bill sheet)')
      return
    }
    if (file.size > 4_000_000) {
      setError('Reference image is too large. Please use a scan under 4 MB.')
      return
    }
    setError(null)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((d) => ({ ...d, referenceImageDataUrl: reader.result as string }))
        setShowReference(true)
      } else {
        setError('Could not read the reference image')
      }
    }
    reader.onerror = () => setError('Could not read the reference image')
    reader.readAsDataURL(file)
  }

  async function handleSave() {
    setError(null)
    setBusy(true)
    try {
      const saved = await unwrap(api.template.save(draft))
      setDraft(JSON.parse(JSON.stringify(saved)) as TemplateLayout)
      await reloadTemplate()
      toast.success('Print template saved — new prints and PDFs use the updated layout')
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleReset() {
    if (
      !window.confirm(
        'Reset every field position, font size, row and table measurement back to the Vidya Cabs bill book default (192 × 256 mm)? Any unsaved edits are lost.'
      )
    )
      return
    setError(null)
    setBusy(true)
    try {
      const fresh = await unwrap(api.template.reset())
      setDraft(JSON.parse(JSON.stringify(fresh)) as TemplateLayout)
      await reloadTemplate()
      toast.success('Print template reset to the bill book default')
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const previewColRef = useRef<HTMLDivElement>(null)
  const [previewColWidth, setPreviewColWidth] = useState(560)
  useEffect(() => {
    const el = previewColRef.current
    if (!el) return
    const update = () => setPreviewColWidth(el.clientWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const pxWidth = draft.pageWidthMm * MM_TO_PX
  const pxHeight = draft.pageHeightMm * MM_TO_PX
  const targetWidth = Math.max(220, Math.min(560, previewColWidth - 76))
  const scale = targetWidth / pxWidth
  const underlay = previewMode === 'overlay' && showReference && Boolean(draft.referenceImageDataUrl)
  const colLabels: Record<RowColumn['key'], string> = { date: 'Date', carNo: 'Car No.', orderFormNo: 'Order Form No.', amount: 'Rs.' }

  return (
    <div className="settings-section template-editor">
      <h2>Print template &amp; alignment</h2>
      <div className="section-sub">
        Every printed value sits at a millimetre position measured from the top-left corner of the 192 × 256 mm sheet. Adjust a field if your
        pre-printed pad’s lines are slightly different, then save. Use the nudge buttons for fine 0.5 mm steps and printer profiles for whole-sheet
        offsets.
      </div>

      <FormError>{error}</FormError>

      <div className="row-between wrap mb-16">
        <div className="row wrap">
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={!dirty || busy}>
            <Save /> {busy ? 'Saving…' : 'Save template'}
          </button>
          <button type="button" className="btn" onClick={handleReset} disabled={busy}>
            <RotateCcw /> Reset to default
          </button>
          {dirty ? <span className="badge badge-amber">Unsaved changes</span> : <span className="badge badge-green">Saved</span>}
        </div>
        <Link to="/settings?tab=printers" className="btn btn-sm btn-ghost">
          Printer calibration <ArrowRight size={13} />
        </Link>
      </div>

      <div className="editor-layout">
        <div className="editor-fields">
          {draft.fields.map((f) => (
            <div className="editor-field-row" key={f.id}>
              <div className="editor-field-head">
                <strong>{f.label}</strong>
                {f.kind === 'text' ? (
                  <label className="check-row" title="Also print this field in pre-printed overlay mode">
                    <input
                      type="checkbox"
                      checked={f.printInOverlay}
                      onChange={(e) => updateField(f.id, { printInOverlay: e.target.checked })}
                    />
                    <span className="xsmall muted">Overlay</span>
                  </label>
                ) : (
                  <span className="xsmall muted">dashed rule</span>
                )}
              </div>
              <div className="editor-field-grid">
                <label>
                  X mm
                  <GridNum value={f.xMm} onChange={(v) => updateField(f.id, { xMm: v })} ariaLabel={`${f.label} X position`} />
                </label>
                <label>
                  Y mm
                  <GridNum value={f.yMm} onChange={(v) => updateField(f.id, { yMm: v })} ariaLabel={`${f.label} Y position`} />
                </label>
                <label>
                  Width mm
                  <GridNum value={f.widthMm} onChange={(v) => updateField(f.id, { widthMm: v })} ariaLabel={`${f.label} width`} />
                </label>
                <label>
                  Font pt
                  <GridNum value={f.fontSizePt} step={0.5} onChange={(v) => updateField(f.id, { fontSizePt: v })} ariaLabel={`${f.label} font size`} />
                </label>
              </div>
              <div className="nudge-row">
                {f.kind === 'text' ? (
                  <>
                    <select
                      value={f.align}
                      aria-label={`${f.label} alignment`}
                      style={{ width: 84, height: 28, fontSize: 11.5, padding: '0 24px 0 7px' }}
                      onChange={(e) => updateField(f.id, { align: e.target.value as TemplateAlign })}
                    >
                      {ALIGN_OPTIONS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                    <label className="check-row" title="Bold text">
                      <input type="checkbox" checked={f.bold} onChange={(e) => updateField(f.id, { bold: e.target.checked })} />
                      <span className="xsmall">Bold</span>
                    </label>
                  </>
                ) : (
                  <select
                    value={f.ruleStyle ?? 'dashed'}
                    aria-label={`${f.label} line style`}
                    style={{ width: 100, height: 28, fontSize: 11.5, padding: '0 24px 0 7px' }}
                    onChange={(e) => updateField(f.id, { ruleStyle: e.target.value as TemplateField['ruleStyle'] })}
                  >
                    <option value="dashed">dashed</option>
                    <option value="solid">solid</option>
                    <option value="double">double</option>
                  </select>
                )}
                <span className="xsmall muted" style={{ marginLeft: 'auto' }}>
                  Nudge
                </span>
                <button type="button" className="nudge-btn" title={`Move ${f.label} left 0.5 mm`} onClick={() => nudge(f.id, -0.5, 0)}>
                  <ArrowLeft size={12} />
                </button>
                <button type="button" className="nudge-btn" title={`Move ${f.label} up 0.5 mm`} onClick={() => nudge(f.id, 0, -0.5)}>
                  <ArrowUp size={12} />
                </button>
                <button type="button" className="nudge-btn" title={`Move ${f.label} down 0.5 mm`} onClick={() => nudge(f.id, 0, 0.5)}>
                  <ArrowDown size={12} />
                </button>
                <button type="button" className="nudge-btn" title={`Move ${f.label} right 0.5 mm`} onClick={() => nudge(f.id, 0.5, 0)}>
                  <ArrowRight size={12} />
                </button>
              </div>
            </div>
          ))}

          <Group title="Table rows (trip lines)">
            <div className="editor-field-grid cols-3" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <label>
                First baseline Y
                <GridNum value={draft.rows.startBaselineMm} onChange={(v) => updateRows({ startBaselineMm: v })} ariaLabel="First row baseline" />
              </label>
              <label>
                Row height mm
                <GridNum value={draft.rows.rowHeightMm} onChange={(v) => updateRows({ rowHeightMm: v })} ariaLabel="Row height" />
              </label>
              <label>
                Rows per page
                <GridNum value={draft.rows.maxRows} step={1} onChange={(v) => updateRows({ maxRows: Math.round(v) })} ariaLabel="Rows per page" />
              </label>
            </div>
            <div className="snapshot-note mt-8">
              Extra trips continue on another sheet; the totals block is printed only on the last page.
            </div>
            {draft.rows.columns.map((c) => (
              <div key={c.key} style={{ marginTop: 10 }}>
                <div className="xsmall bold muted mb-8" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Column · {colLabels[c.key]}
                </div>
                <div className="editor-field-grid">
                  <label>
                    X mm
                    <GridNum value={c.xMm} onChange={(v) => updateColumn(c.key, { xMm: v })} ariaLabel={`${c.label} column X`} />
                  </label>
                  <label>
                    Width mm
                    <GridNum value={c.widthMm} onChange={(v) => updateColumn(c.key, { widthMm: v })} ariaLabel={`${c.label} column width`} />
                  </label>
                  <label>
                    Font pt
                    <GridNum value={c.fontSizePt} step={0.5} onChange={(v) => updateColumn(c.key, { fontSizePt: v })} ariaLabel={`${c.label} font size`} />
                  </label>
                  <label>
                    Align
                    <select value={c.align} onChange={(e) => updateColumn(c.key, { align: e.target.value as TemplateAlign })}>
                      {ALIGN_OPTIONS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="check-row" style={{ marginTop: 6 }}>
                  <input type="checkbox" checked={c.bold} onChange={(e) => updateColumn(c.key, { bold: e.target.checked })} />
                  <span className="xsmall">Bold</span>
                </label>
              </div>
            ))}
          </Group>

          <Group title="Sheet & table block">
            <div className="editor-field-grid">
              <label>
                Sheet width mm
                <GridNum value={draft.pageWidthMm} onChange={(v) => setDraft((d) => ({ ...d, pageWidthMm: v }))} ariaLabel="Sheet width" />
              </label>
              <label>
                Sheet height mm
                <GridNum value={draft.pageHeightMm} onChange={(v) => setDraft((d) => ({ ...d, pageHeightMm: v }))} ariaLabel="Sheet height" />
              </label>
              <label>
                Table X mm
                <GridNum value={draft.table.xMm} onChange={(v) => updateTable({ xMm: v })} ariaLabel="Table X" />
              </label>
              <label>
                Table Y mm
                <GridNum value={draft.table.yMm} onChange={(v) => updateTable({ yMm: v })} ariaLabel="Table Y" />
              </label>
              <label>
                Table width mm
                <GridNum value={draft.table.widthMm} onChange={(v) => updateTable({ widthMm: v })} ariaLabel="Table width" />
              </label>
              <label>
                Table height mm
                <GridNum value={draft.table.heightMm} onChange={(v) => updateTable({ heightMm: v })} ariaLabel="Table height" />
              </label>
              <label>
                Header height mm
                <GridNum value={draft.table.headerHeightMm} onChange={(v) => updateTable({ headerHeightMm: v })} ariaLabel="Table header height" />
              </label>
            </div>
            <div className="xsmall bold muted" style={{ margin: '10px 0 6px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Replica table column widths (mm)
            </div>
            <div className="editor-field-grid cols-5" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
              {['Particulars', 'Date', 'Car No.', 'Order F.', 'Rs.'].map((label, i) => (
                <label key={label}>
                  {label}
                  <GridNum
                    value={draft.table.colWidthsMm[i] ?? 0}
                    onChange={(v) => updateTable({ colWidthsMm: draft.table.colWidthsMm.map((w, idx) => (idx === i ? v : w)) })}
                    ariaLabel={`${label} column width`}
                  />
                </label>
              ))}
            </div>
            <div className="snapshot-note mt-8">
              The sheet size and table block are used for the blank-paper replica (and the green header/footer artwork). The overlay only uses the
              field positions above.
            </div>
          </Group>

          <Group title="Blank-paper replica artwork">
            <div className="row wrap" style={{ gap: 10 }}>
              <div className="field" style={{ width: 150 }}>
                <label>Form green</label>
                <div className="row" style={{ gap: 6 }}>
                  <input
                    type="color"
                    value={draft.replica.accent}
                    aria-label="Replica accent colour"
                    style={{ width: 40, height: 34, padding: 2, borderRadius: 8, border: '1px solid var(--line)', background: '#fff' }}
                    onChange={(e) => setDraft((d) => ({ ...d, replica: { ...d.replica, accent: e.target.value } }))}
                  />
                  <input
                    type="text"
                    className="mono"
                    value={draft.replica.accent}
                    aria-label="Replica accent hex"
                    onChange={(e) => setDraft((d) => ({ ...d, replica: { ...d.replica, accent: e.target.value } }))}
                  />
                </div>
              </div>
            </div>
            <div className="row wrap" style={{ marginTop: 12 }}>
              <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                <Upload /> {draft.referenceImageDataUrl ? 'Replace reference sheet' : 'Upload reference sheet scan'}
                <input type="file" accept="image/*" onChange={onReferenceFile} style={{ display: 'none' }} />
              </label>
              {draft.referenceImageDataUrl && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setDraft((d) => ({ ...d, referenceImageDataUrl: null }))}
                >
                  <Trash2 /> Remove reference
                </button>
              )}
            </div>
            <div className="snapshot-note mt-8">
              <ImageIcon size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              Optional: upload a flat scan of your blank pre-printed sheet. In the preview it sits underneath the overlay text so you can line
              fields up against the real dashed lines. It is stored with the template and never printed.
            </div>
          </Group>
        </div>

        <div className="template-preview-col" ref={previewColRef}>
          <div className="card">
            <div className="card-head">
              <div>
                <h2>Live preview</h2>
                <div className="sub">
                  Sample bill · {draft.pageWidthMm} × {draft.pageHeightMm} mm
                </div>
              </div>
              <div className="preview-tabs">
                <button type="button" className={previewMode === 'overlay' ? 'active' : ''} onClick={() => setPreviewMode('overlay')}>
                  Overlay
                </button>
                <button type="button" className={previewMode === 'replica' ? 'active' : ''} onClick={() => setPreviewMode('replica')}>
                  Replica
                </button>
              </div>
            </div>
            <div className="card-body">
              {draft.referenceImageDataUrl && previewMode === 'overlay' && (
                <label className="check-row mb-12">
                  <input type="checkbox" checked={showReference} onChange={(e) => setShowReference(e.target.checked)} />
                  <span>Show reference sheet scan underneath the overlay text</span>
                </label>
              )}
              {previewMode === 'overlay' && !draft.referenceImageDataUrl && (
                <div className="snapshot-note mb-12">
                  Overlay preview shows only the black variable text, exactly as it is printed onto your pre-printed sheet.
                </div>
              )}
              <div className={`preview-stage template-stage${underlay ? ' ghost' : ''}`}>
                <div className="bill-scale-outer" style={{ width: targetWidth, height: pxHeight * scale }}>
                  <div
                    className="bill-scale-inner"
                    style={{ transform: `scale(${scale})`, width: `${pxWidth}px`, height: `${pxHeight}px` }}
                  >
                    {underlay && draft.referenceImageDataUrl && (
                      <img
                        src={draft.referenceImageDataUrl}
                        alt="Reference sheet"
                        style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', objectFit: 'fill', zIndex: 0 }}
                      />
                    )}
                    <BillSheetPage bill={bill} layout={draft} mode={previewMode} pageIndex={0} totalPages={1} />
                  </div>
                </div>
              </div>
              <div className="snapshot-note mt-12">
                X grows to the right, Y grows downward and is the text baseline. Width is the room a field has before its font shrinks to fit.
                Printer offsets from the alignment profile are not applied in this preview.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
