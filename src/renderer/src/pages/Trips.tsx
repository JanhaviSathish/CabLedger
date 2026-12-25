import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Car, Pencil, Plus, Receipt, Search, Trash2 } from 'lucide-react'
import { formatDMY } from '@shared/date'
import { formatRupees } from '@shared/money'
import type { Client, Trip } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { TripModal } from '../components/TripModal'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader } from '../components/ui'
import { rateSourceLabel } from '../lib/format'

type StatusFilter = 'all' | 'unbilled' | 'billed'

export default function Trips() {
  const { toast } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [clientFilter, setClientFilter] = useState<number>(Number(searchParams.get('clientId')) || 0)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1')
  const [editing, setEditing] = useState<Trip | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)

  const clientsState = useAsync<Client[]>(() => unwrap(api.clients.list(true)), [])
  const { data, loading, error, reload } = useAsync<Trip[]>(
    () => unwrap(api.trips.list({ search: search.trim() || undefined, clientId: clientFilter || null })),
    [search, clientFilter]
  )

  const trips = useMemo(() => {
    const list = data ?? []
    if (statusFilter === 'unbilled') return list.filter((t) => !t.billId)
    if (statusFilter === 'billed') return list.filter((t) => Boolean(t.billId))
    return list
  }, [data, statusFilter])

  const unbilled = useMemo(() => (data ?? []).filter((t) => !t.billId), [data])
  const unbilledValue = unbilled.reduce((s, t) => s + t.farePaise, 0)
  const clients = clientsState.data ?? []
  const defaultClientId = Number(searchParams.get('clientId')) || undefined

  // Open the form whenever the page is reached with ?new=1 (including from a link on this same page).
  useEffect(() => {
    if (searchParams.get('new') !== '1') return
    setEditing(null)
    setModalOpen(true)
    const next = new URLSearchParams(searchParams)
    next.delete('new')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  function openAdd() {
    setEditing(null)
    setModalOpen(true)
    if (searchParams.get('new') || searchParams.get('clientId')) {
      const next: Record<string, string> = {}
      if (clientFilter) next.clientId = String(clientFilter)
      setSearchParams(next, { replace: true })
    }
  }

  function openEdit(trip: Trip) {
    setEditing(trip)
    setModalOpen(true)
  }

  function closeModal() {
    setModalOpen(false)
    setEditing(null)
  }

  async function handleDelete(trip: Trip) {
    if (
      !window.confirm(
        `Delete unbilled trip ${trip.orderFormNo} (${formatDMY(trip.tripDate)}, ${formatRupees(trip.farePaise)})? This cannot be undone.`
      )
    )
      return
    setDeletingId(trip.id)
    try {
      await unwrap(api.trips.delete(trip.id))
      toast.success(`Trip ${trip.orderFormNo} deleted`)
      reload()
    } catch (err) {
      toast.error(errMessage(err))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Trips"
        sub="Each trip stores its own fare breakdown and rate snapshot. Billed trips stay linked to their bill and cannot be edited or deleted."
        actions={
          <>
            <Link to={clientFilter ? `/bills/new?clientId=${clientFilter}` : '/bills/new'} className="btn">
              <Receipt /> Create bill
            </Link>
            <button className="btn btn-primary" onClick={openAdd}>
              <Plus /> Add trip
            </button>
          </>
        }
      />

      <div className="card">
        <div className="toolbar">
          <div className="search">
            <Search />
            <input
              type="search"
              value={search}
              placeholder="Search order form, car no., client, trip type"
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
            {(['all', 'unbilled', 'billed'] as StatusFilter[]).map((s) => (
              <button key={s} className={statusFilter === s ? 'active' : ''} onClick={() => setStatusFilter(s)}>
                {s === 'all' ? 'All' : s === 'unbilled' ? 'Unbilled' : 'Billed'}
              </button>
            ))}
          </div>
          <div className="grow" />
          {data && unbilled.length > 0 && (
            <span className="small muted">
              {unbilled.length} unbilled · <strong className="ink">{formatRupees(unbilledValue)}</strong>
            </span>
          )}
        </div>

        {loading && !data && <LoadingBlock />}
        {error && !data && <ErrorBlock message={error} onRetry={reload} />}
        {data && trips.length === 0 && (
          <EmptyState
            icon={<Car />}
            title={search || clientFilter || statusFilter !== 'all' ? 'No trips match these filters' : 'No trips recorded yet'}
            text={
              search || clientFilter || statusFilter !== 'all'
                ? 'Try clearing the search or switching the filter.'
                : 'Record a trip with its cab type, trip type and usage. CabLedger calculates the fare from the effective rate card.'
            }
            action={
              !search && !clientFilter && statusFilter === 'all' ? (
                <button className="btn btn-primary" onClick={openAdd}>
                  <Plus /> Add your first trip
                </button>
              ) : undefined
            }
          />
        )}
        {data && trips.length > 0 && (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Client</th>
                  <th>Order form / car</th>
                  <th>Trip</th>
                  <th>Rate used</th>
                  <th className="num">Fare (pre-GST)</th>
                  <th>Billing</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {trips.map((t) => (
                  <tr key={t.id}>
                    <td className="nowrap">{formatDMY(t.tripDate)}</td>
                    <td>
                      <Link to={`/clients/${t.clientId}`} className="semibold ink" style={{ textDecoration: 'none' }}>
                        {t.clientName}
                      </Link>
                    </td>
                    <td>
                      <div className="cell-main mono">{t.orderFormNo}</div>
                      <div className="cell-sub mono">{t.carNo}</div>
                    </td>
                    <td>
                      <div>{t.tripTypeName}</div>
                      <div className="cell-sub">
                        {t.cabTypeName} · {t.days} {t.days === 1 ? 'day' : 'days'}
                        {t.overrideFarePaise !== null ? ' · manual override' : ''}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          t.rateSource === 'client'
                            ? 'badge-green'
                            : t.rateSource === 'standard'
                              ? 'badge-blue'
                              : t.rateSource === 'manual'
                                ? 'badge-amber'
                                : 'badge-gray'
                        }`}
                      >
                        {rateSourceLabel(t.rateSource)}
                      </span>
                    </td>
                    <td className="num semibold">{formatRupees(t.farePaise)}</td>
                    <td>
                      {t.billId ? (
                        <Link to={`/bills/${t.billId}`} className="bill-no small">
                          {t.billNo}
                        </Link>
                      ) : (
                        <span className="badge badge-amber">Unbilled</span>
                      )}
                    </td>
                    <td className="actions">
                      <button className="btn btn-sm btn-ghost" onClick={() => openEdit(t)}>
                        <Pencil /> Edit
                      </button>
                      {!t.billId && (
                        <button
                          className="btn btn-sm btn-ghost"
                          onClick={() => handleDelete(t)}
                          disabled={deletingId === t.id}
                          title="Delete this unbilled trip"
                        >
                          <Trash2 />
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
        <TripModal
          trip={editing}
          defaultClientId={editing ? undefined : defaultClientId ?? (clientFilter || undefined)}
          onClose={closeModal}
          onSaved={() => {
            closeModal()
            reload()
            clientsState.reload()
          }}
        />
      )}
    </div>
  )
}
