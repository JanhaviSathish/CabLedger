import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, FileText, Plus, Receipt, Search, Wallet } from 'lucide-react'
import { formatDMY } from '@shared/date'
import { formatRupees } from '@shared/money'
import type { Bill, Client } from '@shared/types'
import { api, unwrap, useAsync } from '../lib/api'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader, StatusBadge } from '../components/ui'
import { pluralize } from '../lib/format'

type Filter = 'all' | 'open' | 'paid' | 'cancelled'

export default function Bills() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [clientFilter, setClientFilter] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')

  const billsState = useAsync<Bill[]>(() => unwrap(api.bills.list({})), [])
  const clientsState = useAsync<Client[]>(() => unwrap(api.clients.list(true)), [])
  const bills = billsState.data ?? []
  const clients = clientsState.data ?? []

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return bills.filter((b) => {
      if (clientFilter && b.clientId !== clientFilter) return false
      if (filter === 'open' && !(b.status === 'issued' && (b.derivedStatus === 'unpaid' || b.derivedStatus === 'partial' || b.derivedStatus === 'overdue'))) return false
      if (filter === 'paid' && b.derivedStatus !== 'paid') return false
      if (filter === 'cancelled' && b.status !== 'cancelled') return false
      if (q && !(b.billNo.toLowerCase().includes(q) || b.clientName.toLowerCase().includes(q))) return false
      return true
    })
  }, [bills, search, clientFilter, filter])

  const totals = useMemo(() => {
    let outstanding = 0
    let overdue = 0
    let paidCount = 0
    let openCount = 0
    for (const b of bills) {
      if (b.status !== 'issued') continue
      outstanding += b.duePaise
      if (b.derivedStatus === 'overdue') overdue += b.duePaise
      if (b.derivedStatus === 'paid') paidCount += 1
      if (b.duePaise > 0) openCount += 1
    }
    return { outstanding, overdue, paidCount, openCount }
  }, [bills])

  return (
    <div className="page">
      <PageHeader
        title="Bills"
        sub="Every bill gets the next number in its financial year series and is locked once issued. Cancelled bills stay on record with their number retired."
        actions={
          <Link to="/bills/new" className="btn btn-primary">
            <Plus /> New bill
          </Link>
        }
      />

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <div className="stat-card">
          <div className="stat-top">
            <span>Outstanding on bills</span>
            <span className="stat-icon">
              <Wallet />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.outstanding)}</div>
          <div className="stat-foot">{pluralize(totals.openCount, 'open bill')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Overdue</span>
            <span className="stat-icon red">
              <AlertTriangle />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.overdue)}</div>
          <div className="stat-foot">Past the due date and still unpaid</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Paid in full</span>
            <span className="stat-icon amber">
              <FileText />
            </span>
          </div>
          <div className="stat-value">{totals.paidCount}</div>
          <div className="stat-foot">of {pluralize(bills.filter((b) => b.status === 'issued').length, 'issued bill')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Cancelled</span>
            <span className="stat-icon blue">
              <Receipt />
            </span>
          </div>
          <div className="stat-value">{bills.filter((b) => b.status === 'cancelled').length}</div>
          <div className="stat-foot">Numbers are retired, never reused</div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search">
            <Search />
            <input
              type="search"
              value={search}
              placeholder="Search bill number or client"
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select value={clientFilter} onChange={(e) => setClientFilter(Number(e.target.value))} aria-label="Filter by client">
            <option value={0}>All clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {!c.active ? ' (archived)' : ''}
              </option>
            ))}
          </select>
          <div className="seg">
            {(
              [
                ['all', 'All'],
                ['open', 'Open'],
                ['paid', 'Paid'],
                ['cancelled', 'Cancelled']
              ] as [Filter, string][]
            ).map(([key, label]) => (
              <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="grow" />
          <span className="small muted">
            Showing <strong className="ink">{filtered.length}</strong> of {bills.length}
          </span>
        </div>

        {billsState.loading && !billsState.data && <LoadingBlock />}
        {billsState.error && !billsState.data && <ErrorBlock message={billsState.error} onRetry={billsState.reload} />}
        {billsState.data && filtered.length === 0 && (
          <EmptyState
            icon={<Receipt />}
            title={bills.length === 0 ? 'No bills yet' : 'No bills match these filters'}
            text={
              bills.length === 0
                ? 'Select unbilled trips for a client and issue a GST bill in the pre-printed Vidya Cabs format.'
                : 'Try a different search, client or status.'
            }
            action={
              bills.length === 0 ? (
                <Link to="/bills/new" className="btn btn-primary">
                  <Plus /> New bill
                </Link>
              ) : (
                <button
                  className="btn"
                  onClick={() => {
                    setSearch('')
                    setClientFilter(0)
                    setFilter('all')
                  }}
                >
                  Clear filters
                </button>
              )
            }
          />
        )}
        {billsState.data && filtered.length > 0 && (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Bill No.</th>
                  <th>Date</th>
                  <th>Client</th>
                  <th>Trips</th>
                  <th className="num">Net</th>
                  <th className="num">Paid</th>
                  <th className="num">Balance</th>
                  <th>Status</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((b) => (
                  <tr
                    key={b.id}
                    className={`row-click${b.status === 'cancelled' ? ' cancelled-row' : ''}`}
                    onClick={() => navigate(`/bills/${b.id}`)}
                  >
                    <td>
                      <span className="bill-no">{b.billNo}</span>
                    </td>
                    <td className="nowrap">{formatDMY(b.billDate)}</td>
                    <td>
                      <div className="cell-main">{b.clientName}</div>
                      <div className="cell-sub">{b.fy}</div>
                    </td>
                    <td>{b.itemCount}</td>
                    <td className="num">{formatRupees(b.netTotalPaise)}</td>
                    <td className="num">{b.status === 'issued' ? formatRupees(b.paidPaise) : '—'}</td>
                    <td className="num">
                      {b.status === 'issued' ? (
                        <span className={b.duePaise > 0 ? 'semibold' : 'muted'}>{formatRupees(b.duePaise)}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <StatusBadge status={b.derivedStatus} />
                    </td>
                    <td className="actions">
                      <Link to={`/bills/${b.id}`} className="btn btn-sm btn-ghost" onClick={(e) => e.stopPropagation()}>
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
    </div>
  )
}
