import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  Car,
  ChartNoAxesCombined,
  CheckCircle2,
  FileText,
  HandCoins,
  Plus,
  Receipt,
  Repeat2,
  Tag,
  TrendingUp,
  Users,
  Wallet
} from 'lucide-react'
import { formatDateShort, formatDateTime, formatDMY } from '@shared/date'
import { formatRupees } from '@shared/money'
import type { DashboardData } from '@shared/types'
import { api, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader, StatusBadge } from '../components/ui'
import { initials, methodLabel, pluralize } from '../lib/format'

function activityDotClass(action: string): string {
  if (action.startsWith('payment')) return 'payment'
  if (action.includes('cancel') || action.includes('void') || action.includes('deleted')) return 'cancel'
  if (action.startsWith('rate') || action.startsWith('template') || action.startsWith('printer')) return 'rate'
  return ''
}

export default function Dashboard() {
  const { boot } = useApp()
  const { data, loading, error, reload } = useAsync<DashboardData>(() => unwrap(api.app.dashboard()), [])

  const today = boot.today
  const greeting = (() => {
    const h = new Date().getHours()
    if (h < 12) return 'Good morning'
    if (h < 17) return 'Good afternoon'
    return 'Good evening'
  })()

  return (
    <div className="page">
      <PageHeader
        title="Dashboard"
        sub={`${greeting} — here is where ${boot.settings.business.name || 'your cab business'} stands today, ${formatDateShort(today)}.`}
        actions={
          <>
            <Link to="/trips?new=1" className="btn">
              <Plus /> Record trip
            </Link>
            <Link to="/bills/new" className="btn btn-primary">
              <Receipt /> New bill
            </Link>
          </>
        }
      />

      {loading && !data && <LoadingBlock label="Loading your dashboard…" />}
      {error && !data && (
        <div className="card">
          <ErrorBlock message={error} onRetry={reload} />
        </div>
      )}
      {data && (
        <>
          <div className="hero-strip">
            <div>
              <h2>Billing snapshot</h2>
              <p>
                {formatRupees(data.totalReceivablePaise)} outstanding across {pluralize(data.clientsCount, 'active client')}
                {data.totalAdvancePaise > 0 ? ` · ${formatRupees(data.totalAdvancePaise)} advance held` : ''}
              </p>
            </div>
            <div className="hero-actions">
              <Link to="/bills/new" className="btn hero-primary">
                <Receipt /> Create a bill
              </Link>
              <Link to="/payments?new=1" className="btn">
                <Wallet /> Record payment
              </Link>
              <Link to="/trips?new=1" className="btn">
                <Car /> Add trip
              </Link>
            </div>
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-top">
                <span>Outstanding receivables</span>
                <span className="stat-icon">
                  <Wallet />
                </span>
              </div>
              <div className="stat-value">{formatRupees(data.totalReceivablePaise)}</div>
              <div className="stat-foot">
                {data.totalOverduePaise > 0 ? (
                  <span className="danger-text row" style={{ gap: 4 }}>
                    <AlertTriangle size={13} /> {formatRupees(data.totalOverduePaise)} overdue
                  </span>
                ) : (
                  <span>Nothing overdue</span>
                )}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Unbilled trips</span>
                <span className="stat-icon blue">
                  <Car />
                </span>
              </div>
              <div className="stat-value">{data.unbilledTripsCount}</div>
              <div className="stat-foot">
                {formatRupees(data.unbilledValuePaise)} waiting to be billed
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Billed this month</span>
                <span className="stat-icon amber">
                  <FileText />
                </span>
              </div>
              <div className="stat-value medium">{formatRupees(data.monthBilledPaise)}</div>
              <div className="stat-foot">Issued bills in the current month</div>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Collected this month</span>
                <span className="stat-icon">
                  <CheckCircle2 />
                </span>
              </div>
              <div className="stat-value medium">{formatRupees(data.monthCollectedPaise)}</div>
              <div className="stat-foot">
                Active receipts dated this month{data.todayTripsCount > 0 ? ` · ${pluralize(data.todayTripsCount, 'trip')} dated today` : ''}
              </div>
            </div>
          </div>

          <div className="card money-card mb-20">
            <div className="card-head">
              <div>
                <h2>This month</h2>
                <div className="sub">Income from issued bills (excluding GST) minus expenses recorded this month</div>
              </div>
              <Link to="/pnl" className="btn btn-sm">
                <ChartNoAxesCombined size={14} /> Profit &amp; loss <ArrowRight size={13} />
              </Link>
            </div>
            <div className="money-grid">
              <Link to="/income" className="money-tile money-link">
                <span className="k">
                  <TrendingUp size={14} /> Income excl. GST
                </span>
                <strong>{formatRupees(data.monthIncomePaise)}</strong>
                <span className="s">Taxable value + round-off of bills issued</span>
              </Link>
              <Link to="/expenses" className="money-tile money-link">
                <span className="k">
                  <Receipt size={14} /> Expenses
                </span>
                <strong>{formatRupees(data.monthExpensesPaise)}</strong>
                <span className="s">All expenses dated this month, paid or unpaid</span>
              </Link>
              <Link to="/pnl" className={`money-tile money-link ${data.monthNetProfitPaise < 0 ? 'loss' : 'profit'}`}>
                <span className="k">
                  <ChartNoAxesCombined size={14} /> {data.monthNetProfitPaise < 0 ? 'Net loss' : 'Net profit'}
                </span>
                <strong>{formatRupees(data.monthNetProfitPaise)}</strong>
                <span className="s">
                  {data.monthIncomePaise > 0
                    ? `Margin ${((data.monthNetProfitPaise / data.monthIncomePaise) * 100).toFixed(1)}% of income`
                    : 'No income recorded yet this month'}
                </span>
              </Link>
            </div>
          </div>

          <div className="grid-main-side">
            <div className="stack">
              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Recent bills</h2>
                    <div className="sub">Latest issued and cancelled bills</div>
                  </div>
                  <Link to="/bills" className="btn btn-sm btn-ghost">
                    View all <ArrowRight size={13} />
                  </Link>
                </div>
                {data.recentBills.length === 0 ? (
                  <EmptyState
                    icon={<Receipt />}
                    title="No bills yet"
                    text="Record a trip, then turn it into a GST bill. The first bill number continues from your existing book."
                    action={
                      <Link to="/bills/new" className="btn btn-primary">
                        <Plus /> Create your first bill
                      </Link>
                    }
                  />
                ) : (
                  <div className="table-wrap">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>Bill No.</th>
                          <th>Client</th>
                          <th>Date</th>
                          <th className="num">Net amount</th>
                          <th>Status</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentBills.map((bill) => (
                          <tr key={bill.id}>
                            <td>
                              <Link to={`/bills/${bill.id}`} className="bill-no ink">
                                {bill.billNo}
                              </Link>
                            </td>
                            <td>
                              <div className="cell-main">{bill.clientName}</div>
                              <div className="cell-sub">{pluralize(bill.itemCount, 'trip')}</div>
                            </td>
                            <td className="nowrap">{formatDMY(bill.billDate)}</td>
                            <td className="num">{formatRupees(bill.netTotalPaise)}</td>
                            <td>
                              <StatusBadge status={bill.derivedStatus} />
                            </td>
                            <td className="actions">
                              <Link to={`/bills/${bill.id}`} className="btn btn-sm btn-ghost">
                                Open
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {data.recentBills.length === 0 && data.clientsCount === 0 && (
                <div className="card card-pad">
                  <h2 style={{ fontSize: 16, marginBottom: 4 }}>Getting started</h2>
                  <p className="muted small" style={{ marginBottom: 14 }}>
                    CabLedger is ready with your Vidya Cabs bill book details. Set it up in four short steps:
                  </p>
                  <div className="quick-actions">
                    <Link to="/clients" className="quick-action">
                      <Users /> 1. Add your clients
                    </Link>
                    <Link to="/rates" className="quick-action">
                      <Tag /> 2. Enter your rate card
                    </Link>
                    <Link to="/trips" className="quick-action">
                      <Car /> 3. Record trips
                    </Link>
                    <Link to="/bills/new" className="quick-action">
                      <Receipt /> 4. Issue a bill
                    </Link>
                  </div>
                </div>
              )}

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Recent payments</h2>
                    <div className="sub">Receipts recorded against client accounts</div>
                  </div>
                  <Link to="/payments" className="btn btn-sm btn-ghost">
                    View all <ArrowRight size={13} />
                  </Link>
                </div>
                {data.recentPayments.length === 0 ? (
                  <div className="table-empty">No payments recorded yet.</div>
                ) : (
                  <div className="table-wrap">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>Receipt</th>
                          <th>Client</th>
                          <th>Date</th>
                          <th>Method</th>
                          <th className="num">Received</th>
                          <th className="num">Unallocated</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentPayments.map((p) => (
                          <tr key={p.id} className={p.status === 'void' ? 'cancelled-row' : undefined}>
                            <td className="mono semibold">{p.receiptNo}</td>
                            <td>{p.clientName}</td>
                            <td className="nowrap">{formatDMY(p.paymentDate)}</td>
                            <td>
                              {methodLabel(p.method)}
                              {p.status === 'void' && <span className="badge badge-gray" style={{ marginLeft: 6 }}>Void</span>}
                            </td>
                            <td className="num">{formatRupees(p.amountPaise)}</td>
                            <td className="num">{p.status === 'active' ? formatRupees(p.unallocatedPaise) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="stack">
              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Upcoming dues</h2>
                    <div className="sub">
                      Unpaid expenses and recurring reminders
                      {data.overdueDuesCount > 0
                        ? ` · ${pluralize(data.overdueDuesCount, 'overdue')}`
                        : data.dueSoonDuesCount > 0
                          ? ` · ${data.dueSoonDuesCount} due in 7 days`
                          : ''}
                    </div>
                  </div>
                  <Link to="/expenses" className="btn btn-sm btn-ghost">
                    View all <ArrowRight size={13} />
                  </Link>
                </div>
                <div className="card-body" style={{ paddingTop: 6, paddingBottom: 10 }}>
                  {data.dueItems.length === 0 ? (
                    <div className="muted small" style={{ padding: '12px 0' }}>
                      Nothing due. Unpaid expenses with due dates and active recurring templates will show up here.
                    </div>
                  ) : (
                    data.dueItems.map((d) => {
                      const overdue = d.dueState === 'overdue'
                      const dueSoon = d.dueState === 'due_soon'
                      const to =
                        d.kind === 'recurring'
                          ? `/expenses?tab=recurring&record=${d.id}`
                          : `/expenses?tab=expenses`
                      return (
                        <div className="debtor-row" key={`${d.kind}-${d.id}`}>
                          <div className="row grow" style={{ minWidth: 0 }}>
                            <span className={`due-icon ${overdue ? 'red' : dueSoon ? 'amber' : ''}`}>
                              {d.kind === 'recurring' ? <Repeat2 size={14} /> : <CalendarClock size={14} />}
                            </span>
                            <div className="grow">
                              <Link to={to} className="semibold ink" style={{ textDecoration: 'none' }}>
                                {d.title}
                              </Link>
                              <div className={`cell-sub${overdue ? ' danger-text' : ''}`}>
                                {d.date
                                  ? `${overdue ? 'Overdue' : dueSoon ? 'Due soon' : 'Due'} · ${formatDMY(d.date)}`
                                  : 'No due date'}
                                {d.sub ? ` · ${d.sub}` : ''}
                                {d.carNo ? ` · ${d.carNo}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="right">
                            <div className="semibold nowrap">{d.amountPaise > 0 ? formatRupees(d.amountPaise) : '—'}</div>
                            {d.kind === 'recurring' && (
                              <Link to={to} className="small">
                                Record
                              </Link>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Advances with drivers</h2>
                    <div className="sub">Not an expense until recovered against one</div>
                  </div>
                  <Link to="/expenses?tab=advances" className="btn btn-sm btn-ghost">
                    View <ArrowRight size={13} />
                  </Link>
                </div>
                <div className="card-body">
                  {data.driverAdvancesOutstandingPaise > 0 ? (
                    <div className="row-between">
                      <div className="row" style={{ gap: 10 }}>
                        <span className="due-icon accent">
                          <HandCoins size={15} />
                        </span>
                        <div>
                          <div className="small muted">Outstanding with drivers</div>
                          <strong style={{ fontSize: 19 }}>{formatRupees(data.driverAdvancesOutstandingPaise)}</strong>
                        </div>
                      </div>
                      <Link to="/expenses?tab=advances" className="btn btn-sm">
                        Open
                      </Link>
                    </div>
                  ) : (
                    <div className="muted small">
                      No advances outstanding. Give a driver money up front from Expenses → Driver advances and recover it against their
                      expenses.
                    </div>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Top outstanding clients</h2>
                    <div className="sub">Highest balances first</div>
                  </div>
                </div>
                <div className="card-body" style={{ paddingTop: 6, paddingBottom: 10 }}>
                  {data.topDebtors.length === 0 ? (
                    <div className="muted small" style={{ padding: '12px 0' }}>
                      No pending client balances. Every account is settled.
                    </div>
                  ) : (
                    data.topDebtors.map((d) => (
                      <div className="debtor-row" key={d.clientId}>
                        <div className="row grow" style={{ minWidth: 0 }}>
                          <div className="avatar">{initials(d.clientName)}</div>
                          <div className="grow">
                            <Link to={`/clients/${d.clientId}`} className="semibold ink" style={{ textDecoration: 'none' }}>
                              {d.clientName}
                            </Link>
                            {d.overduePaise > 0 && (
                              <div className="cell-sub danger-text">{formatRupees(d.overduePaise)} overdue</div>
                            )}
                          </div>
                        </div>
                        <div className="right">
                          <div className="semibold nowrap">{formatRupees(d.balancePaise)}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Quick actions</h2>
                  </div>
                </div>
                <div className="card-body">
                  <div className="quick-actions">
                    <Link to="/bills/new" className="quick-action">
                      <Receipt /> New bill
                    </Link>
                    <Link to="/trips?new=1" className="quick-action">
                      <Car /> Add trip
                    </Link>
                    <Link to="/payments?new=1" className="quick-action">
                      <Wallet /> Record payment
                    </Link>
                    <Link to="/clients?new=1" className="quick-action">
                      <Users /> Add client
                    </Link>
                    <Link to="/rates" className="quick-action">
                      <Tag /> Rate cards
                    </Link>
                    <Link to="/statements" className="quick-action">
                      <Calendar /> Client statement
                    </Link>
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2>Recent activity</h2>
                    <div className="sub">Audit trail of changes</div>
                  </div>
                </div>
                <div className="card-body" style={{ paddingTop: 6, paddingBottom: 10 }}>
                  {data.recentActivity.length === 0 ? (
                    <div className="muted small" style={{ padding: '12px 0' }}>
                      Activity will appear here as you add clients, trips, bills and payments.
                    </div>
                  ) : (
                    data.recentActivity.slice(0, 8).map((a) => (
                      <div className="activity-row" key={a.id}>
                        <span className={`activity-dot ${activityDotClass(a.action)}`} />
                        <div className="grow">
                          <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>{a.summary}</div>
                          <div className="cell-sub">{formatDateTime(a.at)}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
