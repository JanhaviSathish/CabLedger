import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pencil, Plus, Search, Tag, Trash2 } from 'lucide-react'
import { formatDateTime } from '@shared/date'
import { describeBasis } from '@shared/fare'
import type { Client, Rate } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { RateModal } from '../components/RateModal'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader } from '../components/ui'

export default function Rates() {
  const { boot, toast } = useApp()
  const [searchParams] = useSearchParams()
  const initialClient = Number(searchParams.get('clientId')) || 0

  const [search, setSearch] = useState('')
  const [cabFilter, setCabFilter] = useState(0)
  const [scope, setScope] = useState<string>(initialClient ? `client:${initialClient}` : 'all')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Rate | null>(null)

  const ratesState = useAsync<Rate[]>(() => unwrap(api.rates.list({})), [])
  const clientsState = useAsync<Client[]>(() => unwrap(api.clients.list(true)), [])
  const rates = ratesState.data ?? []
  const clients = clientsState.data ?? []
  const cabs = boot.cabTypes

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rates.filter((r) => {
      if (cabFilter && r.cabTypeId !== cabFilter) return false
      if (scope === 'standard' && r.clientId !== null) return false
      if (scope.startsWith('client:') && r.clientId !== Number(scope.slice(7))) return false
      if (q) {
        const hay = [r.cabTypeName, r.tripTypeName, r.clientName ?? 'standard', r.basis].join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [rates, search, cabFilter, scope])

  const standardCount = rates.filter((r) => r.clientId === null).length
  const customCount = rates.filter((r) => r.clientId !== null).length
  const combos = boot.cabTypes.length * boot.tripTypes.length

  function openAdd() {
    setEditing(null)
    setModalOpen(true)
  }

  function openEdit(rate: Rate) {
    setEditing(rate)
    setModalOpen(true)
  }

  function closeModal() {
    setModalOpen(false)
    setEditing(null)
  }

  async function handleDelete(rate: Rate) {
    const label = `${rate.cabTypeName} · ${rate.tripTypeName} (${rate.clientId ? rate.clientName : 'standard'})`
    if (
      !window.confirm(
        `Delete the rate for ${label}? Trips and bills that were already priced with it keep their saved snapshot.`
      )
    )
      return
    try {
      await unwrap(api.rates.delete(rate.id))
      toast.success('Rate deleted')
      ratesState.reload()
    } catch (err) {
      toast.error(errMessage(err))
    }
  }

  const presetClientId = scope.startsWith('client:') ? Number(scope.slice(7)) : null

  return (
    <div className="page">
      <PageHeader
        title="Rate cards"
        sub={`${standardCount} standard ${standardCount === 1 ? 'rate' : 'rates'} and ${customCount} client-specific ${customCount === 1 ? 'override' : 'overrides'} across ${combos} cab/trip combinations.`}
        actions={
          <button className="btn btn-primary" onClick={openAdd} disabled={cabs.length === 0}>
            <Plus /> Add rate
          </button>
        }
      />

      <div className="trip-total-box mb-20" style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}>
        <div className="grid-3" style={{ gap: 16 }}>
          <div>
            <div className="bold" style={{ fontSize: 13, marginBottom: 3 }}>
              1 · Client-specific rate
            </div>
            <div className="small muted">
              Used first whenever a custom rate exists for the client, cab type and trip type.
            </div>
          </div>
          <div>
            <div className="bold" style={{ fontSize: 13, marginBottom: 3 }}>
              2 · Standard rate
            </div>
            <div className="small muted">
              Applies to every other client for that cab type and trip type. Leave standard rates blank until you know your fares.
            </div>
          </div>
          <div>
            <div className="bold" style={{ fontSize: 13, marginBottom: 3 }}>
              3 · Snapshot on every trip
            </div>
            <div className="small muted">
              The rate used is copied onto the trip, so editing a rate never changes saved trips or issued bills.
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search">
            <Search />
            <input
              type="search"
              value={search}
              placeholder="Search cab type, trip type or client"
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select value={cabFilter} onChange={(e) => setCabFilter(Number(e.target.value))} aria-label="Filter by cab type">
            <option value={0}>All cab types</option>
            {cabs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Filter by rate scope">
            <option value="all">All rates</option>
            <option value="standard">Standard rates only</option>
            {clients.map((c) => (
              <option key={c.id} value={`client:${c.id}`}>
                Custom: {c.name}
                {!c.active ? ' (archived)' : ''}
              </option>
            ))}
          </select>
          <div className="grow" />
          <span className="small muted">
            Showing <strong className="ink">{filtered.length}</strong> of {rates.length}
          </span>
        </div>

        {ratesState.loading && !ratesState.data && <LoadingBlock />}
        {ratesState.error && !ratesState.data && <ErrorBlock message={ratesState.error} onRetry={ratesState.reload} />}
        {ratesState.data && filtered.length === 0 && (
          <EmptyState
            icon={<Tag />}
            title={rates.length === 0 ? 'No rates yet' : 'No rates match these filters'}
            text={
              rates.length === 0
                ? 'Add your fixed, package, per-km or hourly fares. Start with a standard rate, then add client-specific overrides where you have agreed special pricing.'
                : 'Try clearing the search or choosing “All rates”.'
            }
            action={
              rates.length === 0 ? (
                <button className="btn btn-primary" onClick={openAdd}>
                  <Plus /> Add your first rate
                </button>
              ) : (
                <button
                  className="btn"
                  onClick={() => {
                    setSearch('')
                    setCabFilter(0)
                    setScope('all')
                  }}
                >
                  Clear filters
                </button>
              )
            }
          />
        )}
        {ratesState.data && filtered.length > 0 && (
          <div className="table-wrap">
            <table className="data rate-matrix">
              <thead>
                <tr>
                  <th>Cab type</th>
                  <th>Trip type</th>
                  <th>Applies to</th>
                  <th>Rate</th>
                  <th>Updated</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className={r.active ? undefined : 'muted-row'}>
                    <td className="semibold">{r.cabTypeName}</td>
                    <td>{r.tripTypeName}</td>
                    <td>
                      {r.clientId === null ? (
                        <span className="badge badge-blue">Standard</span>
                      ) : (
                        <span className="badge badge-green">Custom · {r.clientName}</span>
                      )}
                      {!r.active && (
                        <span className="badge badge-gray" style={{ marginLeft: 6 }}>
                          Inactive
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="rate-price">{describeBasis(r)}</div>
                      <div className="rate-desc">
                        {[
                          r.driverBataPaise > 0 ? `Driver bata ₹${(r.driverBataPaise / 100).toFixed(2)}/day` : '',
                          r.nightChargePaise > 0 ? `Night charge ₹${(r.nightChargePaise / 100).toFixed(2)}` : ''
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'No additional charges'}
                      </div>
                    </td>
                    <td className="small muted nowrap">{formatDateTime(r.updatedAt)}</td>
                    <td className="actions">
                      <button className="btn btn-sm btn-ghost" onClick={() => openEdit(r)}>
                        <Pencil /> Edit
                      </button>
                      <button className="btn btn-sm btn-ghost" onClick={() => handleDelete(r)} title="Delete rate">
                        <Trash2 />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <RateModal
          rate={editing}
          presetCabTypeId={cabFilter || undefined}
          presetClientId={editing ? undefined : presetClientId}
          onClose={closeModal}
          onSaved={() => {
            closeModal()
            ratesState.reload()
          }}
        />
      )}
    </div>
  )
}
