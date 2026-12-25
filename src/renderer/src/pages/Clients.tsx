import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Pencil, Plus, Search, Users } from 'lucide-react'
import { formatRupees } from '@shared/money'
import type { Client } from '@shared/types'
import { api, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { ClientModal } from '../components/ClientModal'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader } from '../components/ui'
import { initials } from '../lib/format'

export default function Clients() {
  const { toast, refresh } = useApp()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [showArchived, setShowArchived] = useState(false)
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1')
  const [editing, setEditing] = useState<Client | null>(null)

  const { data, loading, error, reload } = useAsync<Client[]>(
    () => unwrap(api.clients.list(showArchived)),
    [showArchived]
  )

  const clients = useMemo(() => {
    const list = data ?? []
    const q = search.trim().toLowerCase()
    if (!q) return list
    return list.filter((c) =>
      [c.name, c.contactPerson, c.city, c.phone, c.gstin, c.email].some((v) => v.toLowerCase().includes(q))
    )
  }, [data, search])

  const totals = useMemo(() => {
    let outstanding = 0
    let advance = 0
    let unbilled = 0
    for (const c of data ?? []) {
      const bal = c.balancePaise ?? 0
      if (bal > 0) outstanding += bal
      else advance += -bal
      unbilled += c.unbilledValuePaise ?? 0
    }
    return { outstanding, advance, unbilled }
  }, [data])

  useEffect(() => {
    if (searchParams.get('new') !== '1') return
    setEditing(null)
    setModalOpen(true)
    setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  function openAdd() {
    setEditing(null)
    setModalOpen(true)
    if (searchParams.get('new')) setSearchParams({}, { replace: true })
  }

  function openEdit(client: Client) {
    setEditing(client)
    setModalOpen(true)
  }

  function closeModal() {
    setModalOpen(false)
    setEditing(null)
  }

  return (
    <div className="page">
      <PageHeader
        title="Clients"
        sub="Companies and individuals you bill. Client-specific rates override your standard rate card."
        actions={
          <button className="btn btn-primary" onClick={openAdd}>
            <Plus /> Add client
          </button>
        }
      />

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <div className="stat-card">
          <div className="stat-top">
            <span>Outstanding from clients</span>
            <span className="stat-icon">
              <Users />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.outstanding)}</div>
          <div className="stat-foot">Active and archived clients combined</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Advances held</span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.advance)}</div>
          <div className="stat-foot">Unallocated payments kept on account</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Unbilled trips</span>
          </div>
          <div className="stat-value medium">{formatRupees(totals.unbilled)}</div>
          <div className="stat-foot">Ready to be added to the next bill</div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search">
            <Search />
            <input
              type="search"
              value={search}
              placeholder="Search by name, contact, city, phone or GSTIN"
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <label className="check-row" style={{ marginLeft: 'auto' }}>
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            <span>Show archived clients</span>
          </label>
        </div>

        {loading && !data && <LoadingBlock />}
        {error && !data && <ErrorBlock message={error} onRetry={reload} />}
        {data && clients.length === 0 && (
          <EmptyState
            icon={<Users />}
            title={search ? 'No clients match your search' : 'No clients yet'}
            text={
              search
                ? 'Try a different name, city or phone number.'
                : 'Add your first client to start recording trips and issuing bills.'
            }
            action={
              !search ? (
                <button className="btn btn-primary" onClick={openAdd}>
                  <Plus /> Add client
                </button>
              ) : undefined
            }
          />
        )}
        {data && clients.length > 0 && (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>City</th>
                  <th>Phone</th>
                  <th>GSTIN</th>
                  <th className="num">Unbilled</th>
                  <th className="num">Balance</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => {
                  const bal = c.balancePaise ?? 0
                  return (
                    <tr
                      key={c.id}
                      className={`row-click${c.active ? '' : ' muted-row'}`}
                      onClick={() => navigate(`/clients/${c.id}`)}
                    >
                      <td>
                        <div className="row">
                          <div className="avatar">{initials(c.name)}</div>
                          <div>
                            <div className="cell-main">
                              {c.name}{' '}
                              {!c.active && (
                                <span className="badge badge-gray" style={{ marginLeft: 4 }}>
                                  Archived
                                </span>
                              )}
                            </div>
                            <div className="cell-sub">
                              {[c.contactPerson, c.email].filter(Boolean).join(' · ') || 'No contact person'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>{c.city || <span className="muted">—</span>}</td>
                      <td className="nowrap">{c.phone || <span className="muted">—</span>}</td>
                      <td className="mono small">{c.gstin || <span className="muted">—</span>}</td>
                      <td className="num">
                        {(c.unbilledCount ?? 0) > 0 ? (
                          <>
                            <div className="semibold">{formatRupees(c.unbilledValuePaise ?? 0)}</div>
                            <div className="cell-sub">{c.unbilledCount} trips</div>
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="num">
                        {bal > 0 ? (
                          <span className="semibold danger-text">{formatRupees(bal)}</span>
                        ) : bal < 0 ? (
                          <span className="semibold accent-text" title="Advance held">
                            {formatRupees(-bal)} adv
                          </span>
                        ) : (
                          <span className="muted">Settled</span>
                        )}
                      </td>
                      <td className="actions" onClick={(e) => e.stopPropagation()}>
                        <Link to={`/clients/${c.id}`} className="btn btn-sm btn-ghost">
                          Open
                        </Link>
                        <button className="btn btn-sm btn-ghost" onClick={() => openEdit(c)}>
                          <Pencil /> Edit
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <ClientModal
          client={editing}
          onClose={closeModal}
          onSaved={() => {
            closeModal()
            reload()
            void refresh()
          }}
        />
      )}
    </div>
  )
}
