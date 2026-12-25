import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Ban, HandCoins, Plus, Receipt, Search, Wallet } from 'lucide-react'
import { formatDMY } from '@shared/date'
import { formatRupees } from '@shared/money'
import type { Client, Payment } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { PaymentModal } from '../components/PaymentModal'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader, ReasonModal } from '../components/ui'
import { methodLabel, pluralize } from '../lib/format'

type StatusFilter = 'all' | 'active' | 'void'

export default function Payments() {
  const { refresh, toast } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [clientFilter, setClientFilter] = useState(0)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1')
  const [voiding, setVoiding] = useState<Payment | null>(null)
  const [voidBusy, setVoidBusy] = useState(false)
  const [voidError, setVoidError] = useState<string | null>(null)

  const paymentsState = useAsync<Payment[]>(() => unwrap(api.payments.list({})), [])
  const clientsState = useAsync<Client[]>(() => unwrap(api.clients.list(true)), [])
  const payments = paymentsState.data ?? []
  const clients = clientsState.data ?? []

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return payments.filter((p) => {
      if (clientFilter && p.clientId !== clientFilter) return false
      if (statusFilter === 'active' && p.status !== 'active') return false
      if (statusFilter === 'void' && p.status !== 'void') return false
      if (q) {
        const hay = [p.receiptNo, p.clientName, p.reference, p.notes, p.method, ...p.allocations.map((a) => a.billNo)]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [payments, search, clientFilter, statusFilter])

  const totals = useMemo(() => {
    let received = 0
    let applied = 0
    let advance = 0
    let activeCount = 0
    let voidCount = 0
    for (const p of payments) {
      if (p.status === 'void') {
        voidCount += 1
        continue
      }
      activeCount += 1
      received += p.amountPaise
      applied += p.allocatedPaise
      advance += p.unallocatedPaise
    }
    return { received, applied, advance, activeCount, voidCount }
  }, [payments])

  useEffect(() => {
    if (searchParams.get('new') !== '1') return
    setModalOpen(true)
    setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  function openAdd() {
    setModalOpen(true)
    if (searchParams.get('new')) setSearchParams({}, { replace: true })
  }

  function closeAdd() {
    setModalOpen(false)
  }

  function afterChange() {
    paymentsState.reload()
    clientsState.reload()
    void refresh()
  }

  async function handleVoid(reason: string) {
    if (!voiding) return
    setVoidError(null)
    setVoidBusy(true)
    try {
      await unwrap(api.payments.void(voiding.id, reason))
      toast.success(`Receipt ${voiding.receiptNo} voided — its allocations were released and bills show the dues again`)
      setVoiding(null)
      afterChange()
    } catch (err) {
      setVoidError(errMessage(err))
    } finally {
      setVoidBusy(false)
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Payments"
        sub="Record full or partial payments against client accounts. Every receipt is kept on record; a mistake is voided with a reason, never deleted."
        actions={
          <button className="btn btn-primary" onClick={openAdd}>
            <Plus /> Record payment
          </button>
        }
      />

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-top">
            <span>Received (active receipts)</span>
            <span className="stat-icon">
              <Wallet />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.received)}</div>
          <div className="stat-foot">{pluralize(totals.activeCount, 'active receipt')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Applied to bills</span>
            <span className="stat-icon blue">
              <Receipt />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.applied)}</div>
          <div className="stat-foot">Allocated against issued bills</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Held as advance</span>
            <span className="stat-icon amber">
              <HandCoins />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.advance)}</div>
          <div className="stat-foot">Unallocated — adjusted against future bills</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Voided receipts</span>
            <span className="stat-icon red">
              <Ban />
            </span>
          </div>
          <div className="stat-value">{totals.voidCount}</div>
          <div className="stat-foot">Kept on record with their numbers</div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search">
            <Search />
            <input
              type="search"
              value={search}
              placeholder="Search receipt no., client, reference or bill no."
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
                ['active', 'Active'],
                ['void', 'Void']
              ] as [StatusFilter, string][]
            ).map(([key, label]) => (
              <button key={key} className={statusFilter === key ? 'active' : ''} onClick={() => setStatusFilter(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="grow" />
          <span className="small muted">
            Showing <strong className="ink">{filtered.length}</strong> of {payments.length}
          </span>
        </div>

        {paymentsState.loading && !paymentsState.data && <LoadingBlock />}
        {paymentsState.error && !paymentsState.data && <ErrorBlock message={paymentsState.error} onRetry={paymentsState.reload} />}
        {paymentsState.data && filtered.length === 0 && (
          <EmptyState
            icon={<Wallet />}
            title={payments.length === 0 ? 'No payments recorded yet' : 'No payments match these filters'}
            text={
              payments.length === 0
                ? 'When a client pays, record the amount here. CabLedger applies it to their oldest unpaid bills first and keeps any extra as an advance.'
                : 'Try a different search, client or status.'
            }
            action={
              payments.length === 0 ? (
                <button className="btn btn-primary" onClick={openAdd}>
                  <Plus /> Record your first payment
                </button>
              ) : (
                <button
                  className="btn"
                  onClick={() => {
                    setSearch('')
                    setClientFilter(0)
                    setStatusFilter('all')
                  }}
                >
                  Clear filters
                </button>
              )
            }
          />
        )}
        {paymentsState.data && filtered.length > 0 && (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  <th>Client</th>
                  <th>Method</th>
                  <th className="num">Amount</th>
                  <th>Applied to bills</th>
                  <th className="num">Advance</th>
                  <th>Status</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className={p.status === 'void' ? 'cancelled-row' : undefined}>
                    <td>
                      <span className="mono semibold" style={{ fontSize: 12.5 }}>
                        {p.receiptNo}
                      </span>
                      {p.notes && <div className="cell-sub">{p.notes}</div>}
                    </td>
                    <td className="nowrap">{formatDMY(p.paymentDate)}</td>
                    <td>
                      <Link to={`/clients/${p.clientId}`} className="semibold ink" style={{ textDecoration: 'none' }}>
                        {p.clientName}
                      </Link>
                    </td>
                    <td>
                      <div>{methodLabel(p.method)}</div>
                      {p.reference && <div className="cell-sub">{p.reference}</div>}
                    </td>
                    <td className="num semibold">{formatRupees(p.amountPaise)}</td>
                    <td>
                      {p.status === 'void' ? (
                        <span className="muted">—</span>
                      ) : p.allocations.length === 0 ? (
                        <span className="badge badge-amber">Advance only</span>
                      ) : (
                        <div className="stack" style={{ gap: 3 }}>
                          {p.allocations.map((a) => (
                            <div key={a.billId} className="row small" style={{ gap: 6 }}>
                              <Link to={`/bills/${a.billId}`} className="bill-no small">
                                {a.billNo}
                              </Link>
                              <span className="muted">{formatRupees(a.amountPaise)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="num">
                      {p.status === 'void' ? '—' : p.unallocatedPaise > 0 ? <span className="accent-text semibold">{formatRupees(p.unallocatedPaise)}</span> : <span className="muted">—</span>}
                    </td>
                    <td>
                      {p.status === 'active' ? (
                        <span className="badge badge-green">Active</span>
                      ) : (
                        <span className="badge badge-gray" title={p.voidReason}>
                          Void
                        </span>
                      )}
                      {p.status === 'void' && p.voidReason && <div className="cell-sub">Reason: {p.voidReason}</div>}
                    </td>
                    <td className="actions">
                      {p.status === 'active' && (
                        <button
                          className="btn btn-sm btn-ghost"
                          onClick={() => {
                            setVoidError(null)
                            setVoiding(p)
                          }}
                          title="Void this receipt; it stays on record and its bill allocations are released"
                        >
                          <Ban /> Void
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <PaymentModal
          onClose={closeAdd}
          onSaved={() => {
            closeAdd()
            afterChange()
          }}
        />
      )}

      {voiding && (
        <ReasonModal
          title={`Void receipt ${voiding.receiptNo}?`}
          sub={`This releases ${formatRupees(voiding.amountPaise)} from ${voiding.clientName}’s bills. The receipt stays in the ledger marked “Void” with its original number — nothing is deleted.`}
          label="Reason for voiding"
          placeholder="e.g. Cheque returned unpaid / amount entered twice"
          confirmLabel="Void receipt"
          busy={voidBusy}
          error={voidError}
          onClose={() => {
            setVoiding(null)
            setVoidError(null)
          }}
          onConfirm={handleVoid}
        />
      )}
    </div>
  )
}
