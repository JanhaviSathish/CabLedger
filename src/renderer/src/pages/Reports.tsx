import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, Clock, FileDown, RefreshCw } from 'lucide-react'
import { addDays, currentMonth, formatDateShort, formatDMY, fyRange, monthRange, startOfMonth } from '@shared/date'
import { formatAmount, formatRupees } from '@shared/money'
import type { AgingRow, ReportsData } from '@shared/types'
import { api, downloadCsv, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { ErrorBlock, FormError, LoadingBlock, PageHeader } from '../components/ui'
import { pluralize } from '../lib/format'

type Tab = 'aging' | 'gst'

function csvAmount(paise: number): string {
  return formatAmount(paise)
}

export default function Reports() {
  const { boot, settings } = useApp()
  const today = boot.today
  const fy = fyRange(boot.currentFy)
  const initialTo = today <= fy.to ? today : fy.to

  const [tab, setTab] = useState<Tab>('aging')
  const [from, setFrom] = useState(fy.from)
  const [to, setTo] = useState(initialTo)
  const [applied, setApplied] = useState({ from: fy.from, to: initialTo })
  const [formError, setFormError] = useState<string | null>(null)

  const reportsState = useAsync<ReportsData>(
    () => unwrap(api.reports.get({ from: applied.from, to: applied.to })),
    [applied.from, applied.to]
  )
  const data = reportsState.data
  const dirty = from !== applied.from || to !== applied.to

  useEffect(() => {
    setFormError(null)
  }, [from, to])

  const presets = useMemo(() => {
    const prevMonth = (() => {
      const [y, m] = currentMonth().split('-').map(Number)
      const py = m === 1 ? y - 1 : y
      const pm = m === 1 ? 12 : m - 1
      return monthRange(`${py}-${String(pm).padStart(2, '0')}`)
    })()
    const lastFyYear = Number(boot.currentFy.slice(0, 4)) - 1
    const lastFy = fyRange(`${lastFyYear}-${lastFyYear + 1}`)
    return [
      { label: 'This financial year', from: fy.from, to: initialTo },
      { label: 'This month', from: startOfMonth(today), to: today },
      { label: 'Last month', from: prevMonth.from, to: prevMonth.to },
      { label: 'Last 30 days', from: addDays(today, -29), to: today },
      { label: 'Last financial year', from: lastFy.from, to: lastFy.to }
    ]
  }, [boot.currentFy, fy.from, initialTo, today])

  function applyPreset(p: { from: string; to: string }) {
    setFrom(p.from)
    setTo(p.to)
    setFormError(null)
    setApplied({ from: p.from, to: p.to })
  }

  function runReport() {
    setFormError(null)
    if (!from || !to) {
      setFormError('Both the start and end dates are required')
      return
    }
    if (from > to) {
      setFormError('The start date must be on or before the end date')
      return
    }
    if (from === applied.from && to === applied.to) {
      reportsState.reload()
    } else {
      setApplied({ from, to })
    }
  }

  function exportAgingCsv() {
    if (!data) return
    const rows: (string | number)[][] = [
      ['Client', 'Current', '1-30 days', '31-60 days', '61-90 days', '90+ days', 'Total due', 'Advance held', 'Ledger balance'],
      ...data.aging.rows.map((r) => [
        r.clientName,
        csvAmount(r.currentPaise),
        csvAmount(r.d1To30Paise),
        csvAmount(r.d31To60Paise),
        csvAmount(r.d61To90Paise),
        csvAmount(r.d90PlusPaise),
        csvAmount(r.totalDuePaise),
        csvAmount(r.advancePaise),
        csvAmount(r.ledgerBalancePaise)
      ]),
      [
        'TOTAL',
        csvAmount(data.aging.totals.currentPaise),
        csvAmount(data.aging.totals.d1To30Paise),
        csvAmount(data.aging.totals.d31To60Paise),
        csvAmount(data.aging.totals.d61To90Paise),
        csvAmount(data.aging.totals.d90PlusPaise),
        csvAmount(data.aging.totals.totalDuePaise),
        csvAmount(data.aging.totals.advancePaise),
        csvAmount(data.aging.totals.ledgerBalancePaise)
      ]
    ]
    downloadCsv(`CabLedger-outstanding-ageing-as-of-${data.asOf}.csv`, rows)
  }

  function exportGstCsv() {
    if (!data) return
    const rows: (string | number)[][] = [
      ['Bill No.', 'Bill Date', 'Client', 'Taxable value', 'CGST', 'SGST', 'Round off', 'Net total', 'Status'],
      ...data.gst.rows.map((r) => [
        r.billNo,
        formatDMY(r.billDate),
        r.clientName,
        csvAmount(r.subtotalPaise),
        csvAmount(r.cgstPaise),
        csvAmount(r.sgstPaise),
        csvAmount(r.roundOffPaise),
        csvAmount(r.netTotalPaise),
        r.status === 'issued' ? 'Issued' : 'Cancelled'
      ]),
      [
        'TOTAL (issued bills only)',
        '',
        `${data.gst.totals.billsCount} bills`,
        csvAmount(data.gst.totals.subtotalPaise),
        csvAmount(data.gst.totals.cgstPaise),
        csvAmount(data.gst.totals.sgstPaise),
        csvAmount(data.gst.totals.roundOffPaise),
        csvAmount(data.gst.totals.netTotalPaise),
        ''
      ]
    ]
    downloadCsv(`CabLedger-GST-summary-${data.from}-to-${data.to}.csv`, rows)
  }

  return (
    <div className="page">
      <PageHeader
        title="Reports"
        sub="Outstanding receivables by age and a period-wise GST summary, built from issued bills and active receipts. Export either report as CSV for your accountant."
      />

      <div className="card mb-20">
        <div className="card-body">
          <FormError>{formError}</FormError>
          <div className="filter-bar" style={{ marginBottom: 12 }}>
            <div className="field">
              <label>From date</label>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="field">
              <label>To date</label>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <button type="button" className="btn btn-primary" onClick={runReport}>
              <RefreshCw /> {dirty ? 'Update report' : 'Refresh'}
            </button>
            <div className="grow" />
            <span className="small muted">
              Period <strong className="ink">{formatDateShort(applied.from)}</strong> to <strong className="ink">{formatDateShort(applied.to)}</strong>
            </span>
          </div>
          <div className="row wrap" style={{ gap: 7 }}>
            <span className="xsmall bold muted" style={{ letterSpacing: '0.07em', textTransform: 'uppercase', marginRight: 3 }}>
              Quick periods
            </span>
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                className={`btn btn-sm${applied.from === p.from && applied.to === p.to ? ' btn-dark' : ''}`}
                onClick={() => applyPreset(p)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab${tab === 'aging' ? ' active' : ''}`} onClick={() => setTab('aging')}>
          <Clock size={14} /> Outstanding &amp; ageing
        </button>
        <button className={`tab${tab === 'gst' ? ' active' : ''}`} onClick={() => setTab('gst')}>
          <BarChart3 size={14} /> GST summary
        </button>
      </div>

      {reportsState.loading && !data && (
        <div className="card">
          <LoadingBlock label="Building reports…" />
        </div>
      )}
      {reportsState.error && !data && (
        <div className="card">
          <ErrorBlock message={reportsState.error} onRetry={reportsState.reload} />
        </div>
      )}

      {data && tab === 'aging' && (
        <>
          <div className="report-summary">
            <div className="report-tile">
              <div className="k">Total due</div>
              <div className="v">{formatRupees(data.aging.totals.totalDuePaise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">Current (not yet due)</div>
              <div className="v">{formatRupees(data.aging.totals.currentPaise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">1 – 30 days late</div>
              <div className="v">{formatRupees(data.aging.totals.d1To30Paise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">31 – 60 days late</div>
              <div className="v">{formatRupees(data.aging.totals.d31To60Paise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">61 – 90 days late</div>
              <div className="v">{formatRupees(data.aging.totals.d61To90Paise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">Over 90 days late</div>
              <div className="v" style={{ color: data.aging.totals.d90PlusPaise > 0 ? 'var(--red)' : undefined }}>
                {formatRupees(data.aging.totals.d90PlusPaise)}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>Outstanding receivables by age</h2>
                <div className="sub">
                  Calculated against each unpaid bill’s due date as of {formatDateShort(data.asOf)}. The selected period does not change this
                  report.
                </div>
              </div>
              <button type="button" className="btn" onClick={exportAgingCsv} disabled={data.aging.rows.length === 0}>
                <FileDown /> Export CSV
              </button>
            </div>
            {data.aging.rows.length === 0 ? (
              <div className="table-empty">
                <Clock size={22} style={{ opacity: 0.6, marginBottom: 6 }} />
                <div>Nothing outstanding — every client account is settled.</div>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th className="num">Current</th>
                      <th className="num">1–30 days</th>
                      <th className="num">31–60 days</th>
                      <th className="num">61–90 days</th>
                      <th className="num">90+ days</th>
                      <th className="num">Total due</th>
                      <th className="num">Advance held</th>
                      <th className="num">Ledger balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.aging.rows.map((r: AgingRow) => (
                      <tr key={r.clientId}>
                        <td>
                          <Link to={`/clients/${r.clientId}`} className="semibold ink" style={{ textDecoration: 'none' }}>
                            {r.clientName}
                          </Link>
                        </td>
                        <td className="num">{r.currentPaise ? formatRupees(r.currentPaise) : '—'}</td>
                        <td className={`num${r.d1To30Paise ? ' amber-text' : ''}`}>{r.d1To30Paise ? formatRupees(r.d1To30Paise) : '—'}</td>
                        <td className={`num${r.d31To60Paise ? ' amber-text' : ''}`}>{r.d31To60Paise ? formatRupees(r.d31To60Paise) : '—'}</td>
                        <td className={`num${r.d61To90Paise ? ' danger-text' : ''}`}>{r.d61To90Paise ? formatRupees(r.d61To90Paise) : '—'}</td>
                        <td className={`num${r.d90PlusPaise ? ' danger-text semibold' : ''}`}>{r.d90PlusPaise ? formatRupees(r.d90PlusPaise) : '—'}</td>
                        <td className="num semibold">{formatRupees(r.totalDuePaise)}</td>
                        <td className={`num${r.advancePaise ? ' accent-text' : ''}`}>{r.advancePaise ? formatRupees(r.advancePaise) : '—'}</td>
                        <td className="num">{formatRupees(r.ledgerBalancePaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td className="num">{formatRupees(data.aging.totals.currentPaise)}</td>
                      <td className="num">{formatRupees(data.aging.totals.d1To30Paise)}</td>
                      <td className="num">{formatRupees(data.aging.totals.d31To60Paise)}</td>
                      <td className="num">{formatRupees(data.aging.totals.d61To90Paise)}</td>
                      <td className="num">{formatRupees(data.aging.totals.d90PlusPaise)}</td>
                      <td className="num">{formatRupees(data.aging.totals.totalDuePaise)}</td>
                      <td className="num">{formatRupees(data.aging.totals.advancePaise)}</td>
                      <td className="num">{formatRupees(data.aging.totals.ledgerBalancePaise)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            <div className="card-foot">
              <div className="snapshot-note">
                Ageing buckets count days past each bill’s due date (bill date + the client’s credit days). Opening balances owed by a client are
                shown under “Current”. Ledger balance is what the client owes you overall; a negative figure is an advance you hold.
              </div>
            </div>
          </div>
        </>
      )}

      {data && tab === 'gst' && (
        <>
          <div className="report-summary">
            <div className="report-tile">
              <div className="k">Taxable value</div>
              <div className="v">{formatRupees(data.gst.totals.subtotalPaise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">CGST @ {settings.cgstRateBps / 100}%</div>
              <div className="v">{formatRupees(data.gst.totals.cgstPaise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">SGST @ {settings.sgstRateBps / 100}%</div>
              <div className="v">{formatRupees(data.gst.totals.sgstPaise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">Round off</div>
              <div className="v">{formatRupees(data.gst.totals.roundOffPaise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">Net billed</div>
              <div className="v">{formatRupees(data.gst.totals.netTotalPaise)}</div>
            </div>
            <div className="report-tile">
              <div className="k">Bills issued</div>
              <div className="v">{data.gst.totals.billsCount}</div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>GST summary · {formatDateShort(data.from)} – {formatDateShort(data.to)}</h2>
                <div className="sub">
                  Taxable value, CGST, SGST and rounding for each bill dated in the selected period. Rate changes apply to bills issued after the
                  change. {data.gst.totals.cancelledCount > 0 ? `${pluralize(data.gst.totals.cancelledCount, 'cancelled bill')} excluded from totals.` : ''}
                </div>
              </div>
              <button type="button" className="btn" onClick={exportGstCsv} disabled={data.gst.rows.length === 0}>
                <FileDown /> Export CSV
              </button>
            </div>
            {data.gst.rows.length === 0 ? (
              <div className="table-empty">
                <BarChart3 size={22} style={{ opacity: 0.6, marginBottom: 6 }} />
                <div>No bills were issued in this period.</div>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Bill No.</th>
                      <th>Bill date</th>
                      <th>Client</th>
                      <th className="num">Taxable value</th>
                      <th className="num">CGST</th>
                      <th className="num">SGST</th>
                      <th className="num">Round off</th>
                      <th className="num">Net total</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.gst.rows.map((r) => (
                      <tr key={r.billId} className={r.status === 'cancelled' ? 'cancelled-row' : undefined}>
                        <td>
                          <Link to={`/bills/${r.billId}`} className="bill-no">
                            {r.billNo}
                          </Link>
                        </td>
                        <td className="nowrap">{formatDMY(r.billDate)}</td>
                        <td>{r.clientName}</td>
                        <td className="num">{formatRupees(r.subtotalPaise)}</td>
                        <td className="num">{formatRupees(r.cgstPaise)}</td>
                        <td className="num">{formatRupees(r.sgstPaise)}</td>
                        <td className="num">
                          {r.roundOffPaise === 0 ? '—' : `${r.roundOffPaise > 0 ? '+' : '−'}${formatRupees(Math.abs(r.roundOffPaise))}`}
                        </td>
                        <td className="num semibold">{formatRupees(r.netTotalPaise)}</td>
                        <td>
                          {r.status === 'cancelled' ? <span className="badge badge-gray">Cancelled</span> : <span className="badge badge-green">Issued</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>
                        Total · {pluralize(data.gst.totals.billsCount, 'issued bill')}
                        {data.gst.totals.cancelledCount > 0 ? ` (${data.gst.totals.cancelledCount} cancelled excluded)` : ''}
                      </td>
                      <td className="num">{formatRupees(data.gst.totals.subtotalPaise)}</td>
                      <td className="num">{formatRupees(data.gst.totals.cgstPaise)}</td>
                      <td className="num">{formatRupees(data.gst.totals.sgstPaise)}</td>
                      <td className="num">{formatRupees(data.gst.totals.roundOffPaise)}</td>
                      <td className="num">{formatRupees(data.gst.totals.netTotalPaise)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            <div className="card-foot">
              <div className="snapshot-note">
                Each bill stores the CGST and SGST rates applied when it was issued, so this summary stays accurate even if the rates change later.
                Cancelled bills remain listed for the audit trail but are left out of totals. Use the CSV export as a working sheet for your
                accountant; check your filing portal for the exact return format.
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
