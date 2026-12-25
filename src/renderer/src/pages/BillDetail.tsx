import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Ban, Car, FileDown, Info, Printer, Receipt, Wallet, XCircle } from 'lucide-react'
import { formatDMY, formatDateTime } from '@shared/date'
import { formatPercentFromBps, formatRupees } from '@shared/money'
import type { BillDetail as BillDetailType, BillPrintMode, PrintJobResult } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { BillPreview } from '../components/BillSheet'
import { PaymentModal } from '../components/PaymentModal'
import { ErrorBlock, LoadingBlock, PageHeader, ReasonModal, StatusBadge } from '../components/ui'
import { methodLabel, pluralize } from '../lib/format'

const MM_TO_PX = 96 / 25.4

export default function BillDetail() {
  const { id } = useParams()
  const billId = Number(id)
  const { template, profiles, refresh, toast } = useApp()
  const { data: bill, loading, error, reload } = useAsync<BillDetailType>(() => unwrap(api.bills.get(billId)), [billId])

  const [mode, setMode] = useState<BillPrintMode>('overlay')
  const [profileId, setProfileId] = useState<number | null>(null)
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [paymentOpen, setPaymentOpen] = useState(false)

  useEffect(() => {
    if (profiles.length === 0) return
    if (profileId === null || !profiles.some((p) => p.id === profileId)) {
      setProfileId((profiles.find((p) => p.isDefault) ?? profiles[0]).id)
    }
  }, [profiles, profileId])

  const selectedProfile = useMemo(() => profiles.find((p) => p.id === profileId) ?? null, [profiles, profileId])
  const previewWidth = Math.min(640, Math.max(440, Math.round(template.pageWidthMm * MM_TO_PX * 0.84)))

  if (loading && !bill) {
    return (
      <div className="page">
        <PageHeader title="Bill" back={{ to: '/bills', label: 'All bills' }} />
        <div className="card">
          <LoadingBlock label="Opening bill…" />
        </div>
      </div>
    )
  }

  if (error && !bill) {
    return (
      <div className="page">
        <PageHeader title="Bill" back={{ to: '/bills', label: 'All bills' }} />
        <div className="card">
          <ErrorBlock message={error} onRetry={reload} />
        </div>
      </div>
    )
  }

  if (!bill) return null
  const cancelled = bill.status === 'cancelled'
  const due = bill.duePaise

  async function handlePrint(action: 'print' | 'pdf') {
    if (!bill || cancelled) return
    setBusy(action)
    try {
      const res: PrintJobResult = await unwrap(
        api.print.bill({
          billId: bill.id,
          mode,
          action,
          profileId: profileId
        })
      )
      if (res.canceled) {
        toast.info(action === 'pdf' ? 'PDF save was cancelled' : 'Printing was cancelled')
        return
      }
      if (action === 'pdf') {
        toast.success(res.path ? `PDF saved to ${res.path}` : 'PDF saved')
      } else {
        toast.success(
          res.printed
            ? `Sent bill ${bill.billNo} to the printer (${pluralize(res.pages ?? 1, 'page')})`
            : `Sent bill ${bill.billNo} to the printer (${pluralize(res.pages ?? 1, 'page')})`
        )
        reload()
      }
    } catch (err) {
      toast.error(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function handleCancel(reason: string) {
    if (!bill) return
    setCancelError(null)
    setCancelBusy(true)
    try {
      await unwrap(api.bills.cancel(bill.id, reason))
      toast.success(`Bill ${bill.billNo} cancelled — its trips are unbilled again and the number is retired`)
      setCancelOpen(false)
      reload()
      void refresh()
    } catch (err) {
      setCancelError(errMessage(err))
    } finally {
      setCancelBusy(false)
    }
  }

  return (
    <div className="page">
      <PageHeader
        back={{ to: '/bills', label: 'All bills' }}
        title={
          <span className="row wrap" style={{ gap: 10 }}>
            <span className="mono" style={{ letterSpacing: '-0.02em' }}>
              Bill {bill.billNo}
            </span>
            <StatusBadge status={bill.derivedStatus} />
          </span>
        }
        sub={
          <>
            <strong style={{ color: 'var(--ink-2)' }}>{bill.clientName}</strong> · Bill date {formatDMY(bill.billDate)} · Due{' '}
            {formatDMY(bill.dueDate)} · FY {bill.fy}
          </>
        }
        actions={
          <>
            {!cancelled && (
              <>
                <button className="btn btn-danger" onClick={() => setCancelOpen(true)}>
                  <Ban /> Cancel bill
                </button>
                {due > 0 && (
                  <button className="btn btn-primary" onClick={() => setPaymentOpen(true)}>
                    <Wallet /> Record payment
                  </button>
                )}
              </>
            )}
          </>
        }
      />

      {cancelled && (
        <div className="calibration-note mb-16">
          <strong>This bill was cancelled{timeSuffix(bill.cancelledAt)}.</strong> Reason: {bill.cancelReason || '—'}. The bill number{' '}
          <strong className="mono">{bill.billNo}</strong> is retired and never reused; its trips were returned to unbilled status. Cancelled bills
          cannot be printed as invoices or receive payments.
        </div>
      )}

      <div className="detail-grid">
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <div>
                <h2>Print preview</h2>
                <div className="sub">
                  Sheet {template.pageWidthMm} × {template.pageHeightMm} mm · {pluralize(bill.items.length, 'trip')} across multiple pages
                  if needed
                </div>
              </div>
              <div className="preview-tabs" role="tablist" aria-label="Print mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'overlay'}
                  className={mode === 'overlay' ? 'active' : ''}
                  onClick={() => setMode('overlay')}
                >
                  <Printer /> Pre-printed overlay
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'replica'}
                  className={mode === 'replica' ? 'active' : ''}
                  onClick={() => setMode('replica')}
                >
                  <Receipt /> Blank-paper replica
                </button>
              </div>
            </div>
            <div className="card-body">
              <div className="preview-pane">
                <div className="preview-stage">
                  <BillPreview bill={bill} layout={template} mode={mode} profile={selectedProfile} targetWidthPx={previewWidth} />
                </div>
                <div className="row-between wrap" style={{ alignItems: 'flex-start' }}>
                  <div className="small muted" style={{ maxWidth: 520, lineHeight: 1.55 }}>
                    {mode === 'overlay' ? (
                      <>
                        <strong className="ink">Overlay mode</strong> prints only the black variable text — client lines, bill number, date, table
                        rows and totals — positioned for your pre-printed green Vidya Cabs sheet. Load that sheet in the printer and print at 100%
                        (actual size, no scaling).
                      </>
                    ) : (
                      <>
                        <strong className="ink">Replica mode</strong> prints a complete bill, including the green form artwork, on plain white
                        paper. Use it when you run out of pre-printed stationery or want to share the bill as a PDF.
                      </>
                    )}
                  </div>
                  {profiles.length > 0 && (
                    <div className="field" style={{ minWidth: 230 }}>
                      <label htmlFor="bill-profile">Printer alignment profile</label>
                      <select
                        id="bill-profile"
                        value={profileId ?? ''}
                        onChange={(e) => setProfileId(Number(e.target.value) || null)}
                      >
                        {profiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.isDefault ? ' (default)' : ''}
                          </option>
                        ))}
                      </select>
                      <div className="hint">
                        {selectedProfile
                          ? `Offset ${fmtMm(selectedProfile.offsetXMm)} mm, ${fmtMm(selectedProfile.offsetYMm)} mm · scale ${selectedProfile.scaleXPercent}% × ${selectedProfile.scaleYPercent}%. PDFs ignore printer offsets.`
                          : 'PDFs ignore printer offsets.'}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="card-foot">
              <div className="row-between wrap">
                <div className="row small muted" style={{ gap: 7 }}>
                  <Info size={14} />
                  {mode === 'overlay'
                    ? 'Printing uses your pre-printed sheet; the alignment profile nudges the text to fit it.'
                    : 'The blank-paper replica uses the same layout plus the green form artwork.'}
                </div>
                <div className="row wrap">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => handlePrint('pdf')}
                    disabled={Boolean(busy) || cancelled}
                    title={cancelled ? 'Cancelled bills cannot be printed' : 'Save a shareable PDF copy'}
                  >
                    <FileDown /> {busy === 'pdf' ? 'Preparing PDF…' : mode === 'overlay' ? 'Save overlay PDF' : 'Save replica PDF'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handlePrint('print')}
                    disabled={Boolean(busy) || cancelled}
                    title={cancelled ? 'Cancelled bills cannot be printed' : 'Open the system print dialog'}
                  >
                    <Printer /> {busy === 'print' ? 'Opening printer…' : 'Print bill'}
                  </button>
                </div>
              </div>
              {cancelled && (
                <div className="xsmall muted mt-8">
                  Printing is disabled for cancelled bills. Cancel information is kept for your records.
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>Trips on this bill</h2>
                <div className="sub">
                  Each trip’s fare is a pre-GST snapshot taken when it was recorded. Particulars are left blank on the printed column.
                </div>
              </div>
              <span className="badge badge-gray">{pluralize(bill.items.length, 'trip')}</span>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>#</th>
                    <th>Date</th>
                    <th>Car No.</th>
                    <th>Order Form No.</th>
                    <th>Particulars</th>
                    <th className="num">Rs. (pre-GST)</th>
                  </tr>
                </thead>
                <tbody>
                  {bill.items.map((item) => (
                    <tr key={item.id}>
                      <td className="muted">{item.lineNo}</td>
                      <td className="nowrap">{formatDMY(item.tripDate)}</td>
                      <td className="mono semibold">{item.carNo}</td>
                      <td className="mono">{item.orderFormNo}</td>
                      <td>{item.particulars || <span className="muted">—</span>}</td>
                      <td className="num">{formatRupees(item.baseAmountPaise)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5}>Subtotal (pre-GST)</td>
                    <td className="num">{formatRupees(bill.subtotalPaise)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head">
              <div>
                <h2>Bill summary</h2>
                <div className="sub">
                  {bill.items.length > 0 ? `${bill.items[0].orderFormNo}${bill.items.length > 1 ? ` … ${bill.items[bill.items.length - 1].orderFormNo}` : ''} · ` : ''}
                  issued {formatDMY(bill.billDate)}
                </div>
              </div>
              <StatusBadge status={bill.derivedStatus} />
            </div>
            <div className="card-body">
              <div className="breakdown-line">
                <span className="lbl">Subtotal (pre-GST)</span>
                <span className="nowrap">{formatRupees(bill.subtotalPaise)}</span>
              </div>
              <div className="breakdown-line">
                <span className="lbl">CGST @ {formatPercentFromBps(bill.cgstRateBps)}%</span>
                <span className="nowrap">{formatRupees(bill.cgstPaise)}</span>
              </div>
              <div className="breakdown-line">
                <span className="lbl">SGST @ {formatPercentFromBps(bill.sgstRateBps)}%</span>
                <span className="nowrap">{formatRupees(bill.sgstPaise)}</span>
              </div>
              <div className="breakdown-line">
                <span className="lbl">Gross total</span>
                <span className="nowrap">{formatRupees(bill.grossPaise)}</span>
              </div>
              <div className="breakdown-line">
                <span className="lbl">Rounded off</span>
                <span className="nowrap">
                  {bill.roundOffPaise === 0
                    ? '—'
                    : `${bill.roundOffPaise > 0 ? '+' : '−'}${formatRupees(Math.abs(bill.roundOffPaise))}`}
                </span>
              </div>
              <div className="breakdown-line total" style={{ alignItems: 'baseline' }}>
                <span>Net amount</span>
                <span className="nowrap" style={{ fontSize: 19, color: 'var(--accent-dark)' }}>
                  {formatRupees(bill.netTotalPaise)}
                </span>
              </div>
              <div className="snapshot-note mt-8" style={{ fontStyle: 'italic' }}>
                {bill.amountWords ? `(${bill.amountWords})` : ''}
              </div>

              {!cancelled && (
                <div className="payment-summary mt-16">
                  <div className="row-between">
                    <span className="muted">Paid so far</span>
                    <strong>{formatRupees(bill.paidPaise)}</strong>
                  </div>
                  <div className="row-between">
                    <span className="muted">{due > 0 ? 'Balance due' : 'Balance'}</span>
                    <strong className={due > 0 ? 'danger-text' : 'accent-text'}>{formatRupees(due)}</strong>
                  </div>
                  <div className="row-between">
                    <span className="muted">Due date</span>
                    <strong>{formatDMY(bill.dueDate)}</strong>
                  </div>
                </div>
              )}

              <div className="info-list mt-16">
                <div className="info-row">
                  <span className="k">Bill number</span>
                  <span className="v mono">{bill.billNo}</span>
                </div>
                <div className="info-row">
                  <span className="k">Issued on</span>
                  <span className="v">{formatDateTime(bill.createdAt)}</span>
                </div>
                <div className="info-row">
                  <span className="k">Times printed</span>
                  <span className="v">{bill.printCount}</span>
                </div>
                {bill.notes && (
                  <div className="info-row">
                    <span className="k">Internal notes</span>
                    <span className="v">{bill.notes}</span>
                  </div>
                )}
              </div>
            </div>
            {!cancelled && due > 0 && (
              <div className="card-foot">
                <button className="btn btn-primary btn-block" onClick={() => setPaymentOpen(true)}>
                  <Wallet /> Record payment for this client
                </button>
                <div className="snapshot-note mt-8">
                  Payments are applied to the oldest unpaid bills first; you can also choose bills manually.
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>Payments applied</h2>
                <div className="sub">Live payment allocations against this bill</div>
              </div>
              <Wallet size={16} style={{ color: 'var(--muted)' }} />
            </div>
            <div className="card-body" style={{ paddingTop: 8, paddingBottom: 8 }}>
              {bill.payments.length === 0 ? (
                <div className="small muted" style={{ padding: '10px 0' }}>
                  {cancelled ? 'No payments were applied to this bill.' : 'No payments applied yet.'}
                </div>
              ) : (
                bill.payments.map((p) => (
                  <div className="debtor-row" key={p.paymentId}>
                    <div>
                      <div className="mono semibold" style={{ fontSize: 12.5 }}>
                        {p.receiptNo}
                      </div>
                      <div className="cell-sub">
                        {formatDMY(p.paymentDate)} · {methodLabel(p.method)}
                      </div>
                    </div>
                    <div className="semibold nowrap">{formatRupees(p.amountPaise)}</div>
                  </div>
                ))
              )}
            </div>
            <div className="card-foot">
              <div className="row small muted" style={{ gap: 7, alignItems: 'flex-start' }}>
                <Car size={14} style={{ marginTop: 2, flex: '0 0 14px' }} />
                <span>
                  To edit or delete a trip on this bill, cancel the bill first — issued bills and their trip snapshots are locked.
                </span>
              </div>
            </div>
          </div>

          {cancelled && (
            <div className="card">
              <div className="card-head">
                <h2>Cancellation</h2>
                <XCircle size={16} style={{ color: 'var(--red)' }} />
              </div>
              <div className="card-body">
                <div className="info-list">
                  <div className="info-row">
                    <span className="k">Cancelled on</span>
                    <span className="v">{formatDateTime(bill.cancelledAt)}</span>
                  </div>
                  <div className="info-row">
                    <span className="k">Reason</span>
                    <span className="v">{bill.cancelReason || '—'}</span>
                  </div>
                  <div className="info-row">
                    <span className="k">Bill number</span>
                    <span className="v">Retired, never reused</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {cancelOpen && (
        <ReasonModal
          title={`Cancel bill ${bill.billNo}?`}
          sub="All trips on this bill go back to the unbilled list so they can be corrected and billed again. The bill and its number stay on record forever."
          label="Reason for cancelling"
          placeholder="e.g. Wrong car number on order form AD03169"
          confirmLabel="Cancel bill"
          busy={cancelBusy}
          error={cancelError}
          onClose={() => {
            setCancelOpen(false)
            setCancelError(null)
          }}
          onConfirm={handleCancel}
        />
      )}

      {paymentOpen && (
        <PaymentModal
          defaultClientId={bill.clientId}
          presetBillId={bill.id}
          onClose={() => setPaymentOpen(false)}
          onSaved={() => {
            setPaymentOpen(false)
            reload()
            void refresh()
          }}
        />
      )}
    </div>
  )
}

function fmtMm(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return `${rounded > 0 ? '+' : ''}${rounded}`
}

function timeSuffix(iso: string | null): string {
  return iso ? ` on ${formatDateTime(iso)}` : ''
}
