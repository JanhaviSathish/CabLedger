import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChartNoAxesCombined, FileDown } from 'lucide-react'
import { formatDateShort, fyRange } from '@shared/date'
import { formatAmount, formatRupees } from '@shared/money'
import type { PnLData } from '@shared/types'
import { api, downloadCsv, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { PeriodBar, type Period } from '../components/PeriodBar'
import { ErrorBlock, LoadingBlock, PageHeader } from '../components/ui'
import { pluralize } from '../lib/format'

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}`
}

export default function PnL() {
  const { boot } = useApp()
  const fy = fyRange(boot.currentFy)
  const initialTo = boot.today <= fy.to ? boot.today : fy.to
  const [applied, setApplied] = useState<Period>({ from: fy.from, to: initialTo })

  const state = useAsync<PnLData>(() => unwrap(api.finance.pnl(applied)), [applied.from, applied.to])
  const data = state.data

  function handleApply(p: Period) {
    if (p.from === applied.from && p.to === applied.to) state.reload()
    else setApplied(p)
  }

  function exportCsv() {
    if (!data) return
    const totalIncome = data.income.totalIncomePaise
    const pct = (amount: number) => (totalIncome > 0 ? `${((amount / totalIncome) * 100).toFixed(1)}%` : '')
    const rows: (string | number)[][] = [
      ['Profit & loss (excluding GST)', '', ''],
      ['Period', formatDateShort(data.from), formatDateShort(data.to)],
      ['Particulars', '% of income', 'Amount'],
      ['Income', '', ''],
      [`Income from bills (taxable value) — ${pluralize(data.income.billsCount, 'issued bill')}`, pct(data.income.subtotalPaise), formatAmount(data.income.subtotalPaise)],
      ['Round-off', pct(data.income.roundOffPaise), formatAmount(data.income.roundOffPaise)],
      ['Total income (excl. GST)', '100.0%', formatAmount(totalIncome)],
      ['Expenses', '', ''],
      ...data.expenses.rows.map((r) => [r.categoryName, pct(r.amountPaise), formatAmount(r.amountPaise)]),
      ['Total expenses', pct(data.expenses.totalPaise), formatAmount(data.expenses.totalPaise)],
      [data.netProfitPaise < 0 ? 'Net loss' : 'Net profit', totalIncome > 0 ? `${((data.netProfitPaise / totalIncome) * 100).toFixed(1)}%` : '', formatAmount(data.netProfitPaise)],
      [],
      ['Month', 'Income (excl. GST)', 'Expenses', 'Net profit / loss'],
      ...data.months.map((m) => [monthLabel(m.month), formatAmount(m.totalIncomePaise), formatAmount(m.expensesPaise), formatAmount(m.netProfitPaise)]),
      [],
      ['Memo (not part of net profit)', '', ''],
      ['GST collected on issued bills', '', formatAmount(data.memo.gstPaise)],
      ['Unpaid expenses included above', '', formatAmount(data.memo.unpaidExpensesPaise)],
      ['Driver advances outstanding (as of today)', '', formatAmount(data.memo.driverAdvancesOutstandingPaise)]
    ]
    downloadCsv(`CabLedger-profit-loss-${data.from}-to-${data.to}.csv`, rows)
  }

  const net = data?.netProfitPaise ?? 0
  const isLoss = net < 0
  const totalIncome = data?.income.totalIncomePaise ?? 0
  const margin = data && totalIncome > 0 ? `${((net / totalIncome) * 100).toFixed(1)}%` : null
  const maxBar = data ? Math.max(1, ...data.months.map((m) => Math.max(m.totalIncomePaise, m.expensesPaise))) : 1
  const sharePct = (amount: number) => (totalIncome > 0 ? `${((amount / totalIncome) * 100).toFixed(1)}%` : '—')

  return (
    <div className="page">
      <PageHeader
        title="Profit & loss"
        sub="Income from issued bills (excluding GST) minus money spent on the fleet. See at a glance whether the business made a profit, and where the money went."
        actions={
          data ? (
            <button type="button" className="btn" onClick={exportCsv}>
              <FileDown /> Export CSV
            </button>
          ) : undefined
        }
      />

      <PeriodBar applied={applied} today={boot.today} currentFy={boot.currentFy} onApply={handleApply} />

      {state.loading && !data && (
        <div className="card">
          <LoadingBlock label="Working out profit & loss…" />
        </div>
      )}
      {state.error && !data && (
        <div className="card">
          <ErrorBlock message={state.error} onRetry={state.reload} />
        </div>
      )}

      {data && (
        <>
          <div className="card pnl-hero-card mb-20">
            <div className="pnl-hero">
              <div>
                <div className="pnl-kicker">
                  {formatDateShort(data.from)} – {formatDateShort(data.to)} · excluding GST
                </div>
                <div className={`pnl-net ${isLoss ? 'loss' : 'profit'}`}>{formatRupees(Math.abs(net))}</div>
                <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
                  <span className={`badge ${isLoss ? 'badge-red' : 'badge-green'}`}>{isLoss ? 'Net loss' : 'Net profit'}</span>
                  {margin && <span className="small muted">Margin {margin} of income</span>}
                  {data.income.billsCount === 0 && data.expenses.totalPaise === 0 && (
                    <span className="small muted">No bills or expenses recorded in this period</span>
                  )}
                </div>
              </div>
              <div className="pnl-hero-side">
                <div>
                  <span className="k">Income from bills (excl. GST)</span>
                  <strong>{formatRupees(totalIncome)}</strong>
                </div>
                <div>
                  <span className="k">Expenses</span>
                  <strong>{formatRupees(data.expenses.totalPaise)}</strong>
                </div>
              </div>
            </div>
          </div>

          <div className="grid-main-side">
            <div className="stack">
              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Profit &amp; loss statement</h2>
                    <div className="sub">
                      Income is the taxable value of issued bills; GST is a liability and stays out of profit. Expenses are grouped by category.
                    </div>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="data pnl-table">
                    <thead>
                      <tr>
                        <th>Particulars</th>
                        <th className="num">% of income</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="pnl-section">
                        <td colSpan={3}>Income</td>
                      </tr>
                      <tr>
                        <td>
                          Income from bills (taxable value)
                          <div className="cell-sub">{pluralize(data.income.billsCount, 'issued bill')}</div>
                        </td>
                        <td className="num">{sharePct(data.income.subtotalPaise)}</td>
                        <td className="num">{formatRupees(data.income.subtotalPaise)}</td>
                      </tr>
                      <tr>
                        <td>
                          Round-off
                          <div className="cell-sub">Paise rounding on issued bills</div>
                        </td>
                        <td className="num">{sharePct(data.income.roundOffPaise)}</td>
                        <td className="num">{formatRupees(data.income.roundOffPaise)}</td>
                      </tr>
                      <tr className="pnl-subtotal">
                        <td>Total income (excl. GST)</td>
                        <td className="num">{totalIncome > 0 ? '100.0%' : '—'}</td>
                        <td className="num">{formatRupees(totalIncome)}</td>
                      </tr>

                      <tr className="pnl-section">
                        <td colSpan={3}>Expenses</td>
                      </tr>
                      {data.expenses.rows.map((r) => (
                        <tr key={r.categoryId} className={r.amountPaise === 0 ? 'muted-row' : undefined}>
                          <td>{r.categoryName}</td>
                          <td className="num">{r.amountPaise === 0 ? '—' : sharePct(r.amountPaise)}</td>
                          <td className="num">{formatRupees(r.amountPaise)}</td>
                        </tr>
                      ))}
                      <tr className="pnl-subtotal">
                        <td>Total expenses</td>
                        <td className="num">{data.expenses.totalPaise === 0 ? '—' : sharePct(data.expenses.totalPaise)}</td>
                        <td className="num">{formatRupees(data.expenses.totalPaise)}</td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr className={`pnl-net-row ${isLoss ? 'loss' : 'profit'}`}>
                        <td>{isLoss ? 'Net loss' : 'Net profit'}</td>
                        <td className="num">{margin ?? '—'}</td>
                        <td className="num">{formatRupees(net)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Month by month</h2>
                    <div className="sub">Income (including round-off), expenses and net result for each month in the period</div>
                  </div>
                  <div className="pnl-legend">
                    <span>
                      <i className="dot income" /> Income
                    </span>
                    <span>
                      <i className="dot expense" /> Expenses
                    </span>
                  </div>
                </div>
                <div className="card-body">
                  <div className="pnl-bars" role="img" aria-label="Income and expenses by month">
                    {data.months.map((m) => (
                      <div className="pnl-bar-col" key={m.month}>
                        <div className="pnl-bar-pair">
                          <div
                            className="pnl-bar income"
                            style={{ height: `${Math.max(2, Math.round((m.totalIncomePaise / maxBar) * 100))}%` }}
                            title={`Income ${formatRupees(m.totalIncomePaise)}`}
                          />
                          <div
                            className="pnl-bar expense"
                            style={{ height: `${Math.max(2, Math.round((m.expensesPaise / maxBar) * 100))}%` }}
                            title={`Expenses ${formatRupees(m.expensesPaise)}`}
                          />
                        </div>
                        <div className="pnl-bar-label">{monthLabel(m.month)}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th className="num">Income (excl. GST)</th>
                        <th className="num">Expenses</th>
                        <th className="num">Net profit / loss</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.months.map((m) => (
                        <tr key={m.month}>
                          <td className="semibold">{monthLabel(m.month)}</td>
                          <td className="num">{formatRupees(m.totalIncomePaise)}</td>
                          <td className="num">{formatRupees(m.expensesPaise)}</td>
                          <td className={`num semibold ${m.netProfitPaise < 0 ? 'danger-text' : m.netProfitPaise > 0 ? 'accent-text' : 'muted'}`}>
                            {formatRupees(m.netProfitPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td className="num">{formatRupees(data.income.totalIncomePaise)}</td>
                        <td className="num">{formatRupees(data.expenses.totalPaise)}</td>
                        <td className={`num ${isLoss ? 'danger-text' : 'accent-text'}`}>{formatRupees(net)}</td>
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
                    <h2>Not in net profit</h2>
                    <div className="sub">Useful context kept out of the profit figure</div>
                  </div>
                </div>
                <div className="card-body memo-list">
                  <div className="memo-row">
                    <div>
                      <strong>GST collected</strong>
                      <div className="cell-sub">CGST + SGST on issued bills — a liability, not income</div>
                    </div>
                    <div className="semibold nowrap">{formatRupees(data.memo.gstPaise)}</div>
                  </div>
                  <div className="memo-row">
                    <div>
                      <strong>Unpaid expenses</strong>
                      <div className="cell-sub">
                        Already counted in expenses above · {pluralize(data.expenses.unpaidCount, 'entry', 'entries')} not yet paid
                      </div>
                    </div>
                    <div className="semibold nowrap">{formatRupees(data.memo.unpaidExpensesPaise)}</div>
                  </div>
                  <div className="memo-row">
                    <div>
                      <strong>Driver advances outstanding</strong>
                      <div className="cell-sub">Money with drivers as of today — an expense only once it is recorded</div>
                    </div>
                    <div className="right">
                      <div className="semibold nowrap">{formatRupees(data.memo.driverAdvancesOutstandingPaise)}</div>
                      <Link to="/expenses?tab=advances" className="small">
                        View advances
                      </Link>
                    </div>
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>How this is worked out</h2>
                  </div>
                </div>
                <div className="card-body">
                  <div className="snapshot-note" style={{ lineHeight: 1.7 }}>
                    <strong className="ink">Income</strong> is the taxable value of bills issued in the period plus their paise round-off — GST
                    is excluded. Cancelled bills are left out.
                    <br />
                    <strong className="ink">Expenses</strong> are all recorded expenses dated in the period, whether paid or unpaid. Recurring
                    templates add nothing until you record them.
                    <br />
                    <strong className="ink">Net profit / loss</strong> = total income − total expenses.
                  </div>
                  <div className="row wrap mt-12">
                    <Link to="/income" className="btn btn-sm">
                      Income details
                    </Link>
                    <Link to="/expenses" className="btn btn-sm">
                      Expenses
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
