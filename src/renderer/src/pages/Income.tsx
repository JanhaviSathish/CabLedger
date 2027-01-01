import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Car, FileDown, TrendingUp } from 'lucide-react'
import { formatDateShort, formatDMY, fyRange } from '@shared/date'
import { formatAmount, formatRupees } from '@shared/money'
import type { IncomeSummary } from '@shared/types'
import { api, downloadCsv, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { PeriodBar, type Period } from '../components/PeriodBar'
import { ErrorBlock, LoadingBlock, PageHeader, StatusBadge } from '../components/ui'
import { pluralize } from '../lib/format'

export default function Income() {
  const { boot } = useApp()
  const fy = fyRange(boot.currentFy)
  const initialTo = boot.today <= fy.to ? boot.today : fy.to
  const [applied, setApplied] = useState<Period>({ from: fy.from, to: initialTo })

  const state = useAsync<IncomeSummary>(() => unwrap(api.finance.income(applied)), [applied.from, applied.to])
  const data = state.data

  function handleApply(p: Period) {
    if (p.from === applied.from && p.to === applied.to) state.reload()
    else setApplied(p)
  }

  function exportCsv() {
    if (!data) return
    const rows: (string | number)[][] = [
      ['Bill No.', 'Bill Date', 'Client', 'Taxable value', 'CGST', 'SGST', 'Round off', 'Net total', 'Received', 'Balance', 'Status'],
      ...data.bills.map((b) => [
        b.billNo,
        formatDMY(b.billDate),
        b.clientName,
        formatAmount(b.subtotalPaise),
        formatAmount(b.cgstPaise),
        formatAmount(b.sgstPaise),
        formatAmount(b.roundOffPaise),
        formatAmount(b.netTotalPaise),
        formatAmount(b.paidPaise),
        formatAmount(b.balancePaise),
        b.derivedStatus
      ]),
      [
        'TOTAL (issued bills only)',
        '',
        `${data.totals.billsCount} bills`,
        formatAmount(data.totals.billedExclGstPaise),
        formatAmount(data.totals.cgstPaise),
        formatAmount(data.totals.sgstPaise),
        formatAmount(data.totals.roundOffPaise),
        formatAmount(data.totals.totalBilledPaise),
        formatAmount(data.totals.receivedInPeriodPaise),
        formatAmount(data.totals.outstandingOnBillsPaise),
        ''
      ]
    ]
    downloadCsv(`CabLedger-income-${data.from}-to-${data.to}.csv`, rows)
  }

  return (
    <div className="page">
      <PageHeader
        title="Income"
        sub="What you billed in a period and what has come back. Built from issued GST bills and active receipts — cancelled bills and unbilled trips are left out."
      />

      <PeriodBar applied={applied} today={boot.today} currentFy={boot.currentFy} onApply={handleApply} />

      {state.loading && !data && (
        <div className="card">
          <LoadingBlock label="Adding up your income…" />
        </div>
      )}
      {state.error && !data && (
        <div className="card">
          <ErrorBlock message={state.error} onRetry={state.reload} />
        </div>
      )}

      {data && (
        <>
          <div className="report-summary">
            <div className="report-tile">
              <div className="k">Billed excl. GST</div>
              <div className="v">{formatRupees(data.totals.billedExclGstPaise)}</div>
              <div className="s">{pluralize(data.totals.billsCount, 'issued bill')}</div>
            </div>
            <div className="report-tile">
              <div className="k">GST collected</div>
              <div className="v">{formatRupees(data.totals.gstPaise)}</div>
              <div className="s">
                CGST {formatRupees(data.totals.cgstPaise)} · SGST {formatRupees(data.totals.sgstPaise)}
              </div>
            </div>
            <div className="report-tile">
              <div className="k">Total billed (incl. GST)</div>
              <div className="v">{formatRupees(data.totals.totalBilledPaise)}</div>
              <div className="s">Round-off {data.totals.roundOffPaise >= 0 ? '+' : '−'}{formatRupees(Math.abs(data.totals.roundOffPaise))}</div>
            </div>
            <div className="report-tile">
              <div className="k">Received in period</div>
              <div className="v accent-text">{formatRupees(data.totals.receivedInPeriodPaise)}</div>
              <div className="s">Active receipts dated in this period</div>
            </div>
            <div className="report-tile">
              <div className="k">Outstanding (all bills)</div>
              <div className="v">{formatRupees(data.totals.outstandingTotalPaise)}</div>
              <div className="s">As of today · {formatRupees(data.totals.outstandingOnBillsPaise)} on period bills</div>
            </div>
            <div className="report-tile">
              <div className="k">Unbilled trips</div>
              <div className="v">{data.unbilledTripsCount}</div>
              <div className="s">{formatRupees(data.unbilledValuePaise)} waiting to be billed</div>
            </div>
          </div>

          {data.unbilledTripsCount > 0 && (
            <div className="notice-strip">
              <Car size={16} />
              <div className="grow">
                <strong>{pluralize(data.unbilledTripsCount, 'unbilled trip')}</strong> worth{' '}
                {formatRupees(data.unbilledValuePaise)} {data.unbilledTripsCount === 1 ? 'is' : 'are'} not included in the figures above. They
                become income once billed.
              </div>
              <Link to="/trips" className="btn btn-sm">
                View trips
              </Link>
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <div>
                <h2>
                  Bills issued · {formatDateShort(data.from)} – {formatDateShort(data.to)}
                </h2>
                <div className="sub">
                  Taxable value, GST and the balance still due on each bill dated in the period. Amounts received are allocated across bills
                  oldest first.
                  {data.totals.cancelledCount > 0
                    ? ` ${pluralize(data.totals.cancelledCount, 'cancelled bill')} in this period excluded — see Reports → GST summary.`
                    : ''}
                </div>
              </div>
              <button type="button" className="btn" onClick={exportCsv} disabled={data.bills.length === 0}>
                <FileDown /> Export CSV
              </button>
            </div>
            {data.bills.length === 0 ? (
              <div className="table-empty">
                <TrendingUp size={22} style={{ opacity: 0.6, marginBottom: 6 }} />
                <div>No bills were issued in this period.</div>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Bill No.</th>
                      <th>Date</th>
                      <th>Client</th>
                      <th className="num">Taxable value</th>
                      <th className="num">GST</th>
                      <th className="num">Round off</th>
                      <th className="num">Net total</th>
                      <th className="num">Received</th>
                      <th className="num">Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bills.map((b) => (
                      <tr key={b.billId}>
                        <td>
                          <Link to={`/bills/${b.billId}`} className="bill-no">
                            {b.billNo}
                          </Link>
                        </td>
                        <td className="nowrap">{formatDMY(b.billDate)}</td>
                        <td>
                          <Link to={`/clients/${b.clientId}`} className="ink semibold" style={{ textDecoration: 'none' }}>
                            {b.clientName}
                          </Link>
                        </td>
                        <td className="num">{formatRupees(b.subtotalPaise)}</td>
                        <td className="num">{formatRupees(b.cgstPaise + b.sgstPaise)}</td>
                        <td className="num">
                          {b.roundOffPaise === 0 ? '—' : `${b.roundOffPaise > 0 ? '+' : '−'}${formatRupees(Math.abs(b.roundOffPaise))}`}
                        </td>
                        <td className="num semibold">{formatRupees(b.netTotalPaise)}</td>
                        <td className="num">{b.paidPaise ? formatRupees(b.paidPaise) : '—'}</td>
                        <td className="num">{b.balancePaise ? formatRupees(b.balancePaise) : '—'}</td>
                        <td>
                          <StatusBadge status={b.derivedStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>Total · {pluralize(data.totals.billsCount, 'issued bill')}</td>
                      <td className="num">{formatRupees(data.totals.billedExclGstPaise)}</td>
                      <td className="num">{formatRupees(data.totals.gstPaise)}</td>
                      <td className="num">{formatRupees(data.totals.roundOffPaise)}</td>
                      <td className="num">{formatRupees(data.totals.totalBilledPaise)}</td>
                      <td className="num" title="Payments dated in the selected period">
                        {formatRupees(data.totals.receivedInPeriodPaise)}
                      </td>
                      <td className="num">{formatRupees(data.totals.outstandingOnBillsPaise)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            <div className="card-foot">
              <div className="snapshot-note">
                “Billed excl. GST” is the taxable value of issued bills — this is the income figure used in Profit &amp; loss. “Received in
                period” counts payments received during the selected dates, which may settle bills issued earlier. “Balance” is what remains
                unpaid on each bill today.
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
