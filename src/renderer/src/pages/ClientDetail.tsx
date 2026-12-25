import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Archive,
  ArchiveRestore,
  Building2,
  Car,
  FileText,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Tag,
  Users,
  Wallet
} from 'lucide-react'
import { formatDMY } from '@shared/date'
import { describeBasis } from '@shared/fare'
import { formatRupees } from '@shared/money'
import type { Bill, Client, Payment, Rate, Trip } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { ClientModal } from '../components/ClientModal'
import { PaymentModal } from '../components/PaymentModal'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader, StatusBadge } from '../components/ui'
import { initials, methodLabel, pluralize } from '../lib/format'

interface DetailData {
  client: Client
  bills: Bill[]
  trips: Trip[]
  payments: Payment[]
  customRates: Rate[]
}

type Tab = 'bills' | 'trips' | 'payments' | 'rates'

export default function ClientDetail() {
  const { id } = useParams()
  const clientId = Number(id)
  const navigate = useNavigate()
  const { toast, refresh } = useApp()
  const [tab, setTab] = useState<Tab>('bills')
  const [editOpen, setEditOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [toggleBusy, setToggleBusy] = useState(false)

  const { data, loading, error, reload } = useAsync<DetailData>(async () => {
    const [client, bills, trips, payments, rates] = await Promise.all([
      unwrap(api.clients.get(clientId)),
      unwrap(api.bills.list({ clientId })),
      unwrap(api.trips.list({ clientId })),
      unwrap(api.payments.list({ clientId })),
      unwrap(api.rates.list({ clientId }))
    ])
    return { client, bills, trips, payments, customRates: rates.filter((r) => r.clientId === clientId) }
  }, [clientId])

  async function toggleActive() {
    if (!data) return
    const c = data.client
    const verb = c.active ? 'Archive' : 'Restore'
    if (c.active && !window.confirm(`${verb} “${c.name}”? Archived clients stay on old bills and statements but cannot receive new trips or payments until restored.`)) return
    setToggleBusy(true)
    try {
      await unwrap(api.clients.setActive(c.id, !c.active))
      toast.success(`Client “${c.name}” ${c.active ? 'archived' : 'restored'}`)
      reload()
      void refresh()
    } catch (err) {
      toast.error(errMessage(err))
    } finally {
      setToggleBusy(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="page">
        <PageHeader title="Client" back={{ to: '/clients', label: 'All clients' }} />
        <div className="card">
          <LoadingBlock />
        </div>
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="page">
        <PageHeader title="Client" back={{ to: '/clients', label: 'All clients' }} />
        <div className="card">
          <ErrorBlock message={error} onRetry={reload} />
          <div className="center" style={{ paddingBottom: 20 }}>
            <Link to="/clients" className="btn">
              Back to clients
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (!data) return null
  const { client, bills, trips, payments, customRates } = data
  const balance = client.balancePaise ?? 0
  const issuedBills = bills.filter((b) => b.status === 'issued')
  const lifetimeBilled = issuedBills.reduce((s, b) => s + b.netTotalPaise, 0)
  const lifetimeReceived = payments.filter((p) => p.status === 'active').reduce((s, p) => s + p.amountPaise, 0)
  const unbilledTrips = trips.filter((t) => !t.billId)
  const unbilledValue = unbilledTrips.reduce((s, t) => s + t.farePaise, 0)
  const activeBills = bills.filter((b) => b.status === 'issued' && b.duePaise > 0)

  return (
    <div className="page">
      <PageHeader
        back={{ to: '/clients', label: 'All clients' }}
        title={
          <span className="row" style={{ gap: 12 }}>
            <span className="avatar" style={{ width: 42, height: 42, flexBasis: 42, fontSize: 14 }}>
              {initials(client.name)}
            </span>
            {client.name}
            {!client.active && <span className="badge badge-gray">Archived</span>}
          </span>
        }
        sub={[client.contactPerson, client.city, client.phone].filter(Boolean).join(' · ') || 'No contact details yet'}
        actions={
          <>
            <button className="btn" onClick={() => setEditOpen(true)}>
              <Pencil /> Edit
            </button>
            <button className="btn" onClick={toggleActive} disabled={toggleBusy}>
              {client.active ? <Archive /> : <ArchiveRestore />} {client.active ? 'Archive' : 'Restore'}
            </button>
            <Link to={`/statements?clientId=${client.id}`} className="btn">
              <Receipt /> Statement
            </Link>
            <Link to={`/bills/new?clientId=${client.id}`} className="btn btn-primary">
              <Plus /> New bill
            </Link>
          </>
        }
      />

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-top">
            <span>{balance >= 0 ? 'Outstanding balance' : 'Advance held'}</span>
            <span className={`stat-icon${balance > 0 ? ' red' : ''}`}>
              <Wallet />
            </span>
          </div>
          <div className={`stat-value medium${balance > 0 ? '' : ' accent-text'}`}>{formatRupees(Math.abs(balance))}</div>
          <div className="stat-foot">
            {balance > 0
              ? `${pluralize(activeBills.length, 'open bill')} to collect`
              : balance < 0
                ? 'Will be adjusted against future bills'
                : 'Account is settled'}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Unbilled trips</span>
            <span className="stat-icon blue">
              <Car />
            </span>
          </div>
          <div className="stat-value">{unbilledTrips.length}</div>
          <div className="stat-foot">{formatRupees(unbilledValue)} ready to bill</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Lifetime billed</span>
            <span className="stat-icon amber">
              <FileText />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(lifetimeBilled)}</div>
          <div className="stat-foot">{pluralize(issuedBills.length, 'issued bill')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Payments received</span>
            <span className="stat-icon">
              <Receipt />
            </span>
          </div>
          <div className="stat-value medium">{formatRupees(lifetimeReceived)}</div>
          <div className="stat-foot">Excludes voided receipts</div>
        </div>
      </div>

      <div className="detail-grid">
        <div className="card">
          <div className="tabs" style={{ padding: '0 16px', marginBottom: 0 }}>
            {(
              [
                ['bills', `Bills (${bills.length})`],
                ['trips', `Trips (${trips.length})`],
                ['payments', `Payments (${payments.length})`],
                ['rates', `Custom rates (${customRates.length})`]
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button key={key} className={`tab${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'bills' && (
            <div>
              {bills.length === 0 ? (
                <EmptyState
                  icon={<FileText />}
                  title="No bills for this client yet"
                  text="Select unbilled trips and issue a GST bill in the pre-printed format."
                  action={
                    <Link to={`/bills/new?clientId=${client.id}`} className="btn btn-primary">
                      <Plus /> New bill
                    </Link>
                  }
                />
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Bill No.</th>
                        <th>Date</th>
                        <th>Due</th>
                        <th className="num">Net</th>
                        <th className="num">Balance</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bills.map((b) => (
                        <tr
                          key={b.id}
                          className={`row-click${b.status === 'cancelled' ? ' cancelled-row' : ''}`}
                          onClick={() => navigate(`/bills/${b.id}`)}
                        >
                          <td>
                            <span className="bill-no">{b.billNo}</span>
                          </td>
                          <td className="nowrap">{formatDMY(b.billDate)}</td>
                          <td className="nowrap">{formatDMY(b.dueDate)}</td>
                          <td className="num">{formatRupees(b.netTotalPaise)}</td>
                          <td className="num">{b.status === 'issued' ? formatRupees(b.duePaise) : '—'}</td>
                          <td>
                            <StatusBadge status={b.derivedStatus} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'trips' && (
            <div>
              {trips.length === 0 ? (
                <EmptyState
                  icon={<Car />}
                  title="No trips recorded"
                  text="Add a trip with its cab type, trip type and usage. The fare is calculated from the effective rate card."
                  action={
                    <Link to={`/trips?new=1&clientId=${client.id}`} className="btn btn-primary">
                      <Plus /> Add trip
                    </Link>
                  }
                />
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Order form / car</th>
                        <th>Cab &amp; trip type</th>
                        <th className="num">Fare</th>
                        <th>Billing</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trips.map((t) => (
                        <tr key={t.id}>
                          <td className="nowrap">{formatDMY(t.tripDate)}</td>
                          <td>
                            <div className="cell-main mono">{t.orderFormNo}</div>
                            <div className="cell-sub mono">{t.carNo}</div>
                          </td>
                          <td>
                            <div>{t.tripTypeName}</div>
                            <div className="cell-sub">{t.cabTypeName}</div>
                          </td>
                          <td className="num">{formatRupees(t.farePaise)}</td>
                          <td>
                            {t.billId ? (
                              <Link to={`/bills/${t.billId}`} className="bill-no small">
                                {t.billNo}
                              </Link>
                            ) : (
                              <span className="badge badge-amber">Unbilled</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'payments' && (
            <div>
              {payments.length === 0 ? (
                <EmptyState
                  icon={<Wallet />}
                  title="No payments recorded"
                  text="Record full or partial payments. They are applied to the oldest unpaid bills first, and any excess is kept as an advance."
                  action={
                    <button className="btn btn-primary" onClick={() => setPaymentOpen(true)} disabled={!client.active}>
                      <Plus /> Record payment
                    </button>
                  }
                />
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Receipt</th>
                        <th>Date</th>
                        <th>Method</th>
                        <th className="num">Amount</th>
                        <th className="num">Unallocated</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((p) => (
                        <tr key={p.id} className={p.status === 'void' ? 'cancelled-row' : undefined}>
                          <td className="mono semibold">{p.receiptNo}</td>
                          <td className="nowrap">{formatDMY(p.paymentDate)}</td>
                          <td>
                            {methodLabel(p.method)}
                            {p.reference && <div className="cell-sub">{p.reference}</div>}
                          </td>
                          <td className="num">{formatRupees(p.amountPaise)}</td>
                          <td className="num">{p.status === 'active' ? formatRupees(p.unallocatedPaise) : '—'}</td>
                          <td>
                            {p.status === 'active' ? (
                              <span className="badge badge-green">Active</span>
                            ) : (
                              <span className="badge badge-gray" title={p.voidReason}>
                                Void
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'rates' && (
            <div>
              {customRates.length === 0 ? (
                <EmptyState
                  icon={<Tag />}
                  title="No client-specific rates"
                  text="This client uses your standard rate card for every cab and trip type. Add an override when you have agreed special rates."
                  action={
                    <Link to={`/rates?clientId=${client.id}`} className="btn btn-primary">
                      <Plus /> Add custom rate
                    </Link>
                  }
                />
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Cab type</th>
                        <th>Trip type</th>
                        <th>Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customRates.map((r) => (
                        <tr key={r.id}>
                          <td className="semibold">{r.cabTypeName}</td>
                          <td>{r.tripTypeName}</td>
                          <td>
                            <div>{describeBasis(r)}</div>
                            <div className="cell-sub">
                              {[r.driverBataPaise > 0 ? `Bata ₹${(r.driverBataPaise / 100).toFixed(0)}/day` : '', r.nightChargePaise > 0 ? `Night ₹${(r.nightChargePaise / 100).toFixed(0)}` : '']
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head">
              <h2>Client details</h2>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditOpen(true)}>
                <Pencil /> Edit
              </button>
            </div>
            <div className="card-body">
              <div className="info-list">
                <div className="info-row">
                  <span className="k row" style={{ gap: 6 }}>
                    <Users size={14} /> Contact
                  </span>
                  <span className="v">{[client.salutation, client.contactPerson].filter(Boolean).join(' ') || '—'}</span>
                </div>
                <div className="info-row">
                  <span className="k row" style={{ gap: 6 }}>
                    <Phone size={14} /> Phone
                  </span>
                  <span className="v">{client.phone || '—'}</span>
                </div>
                <div className="info-row">
                  <span className="k row" style={{ gap: 6 }}>
                    <Mail size={14} /> Email
                  </span>
                  <span className="v">{client.email || '—'}</span>
                </div>
                <div className="info-row">
                  <span className="k row" style={{ gap: 6 }}>
                    <MapPin size={14} /> Address
                  </span>
                  <span className="v">
                    {[client.addressLine1, client.addressLine2, [client.city, client.pincode].filter(Boolean).join(' ')]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </span>
                </div>
                <div className="info-row">
                  <span className="k row" style={{ gap: 6 }}>
                    <Building2 size={14} /> GSTIN
                  </span>
                  <span className="v mono">{client.gstin || '—'}</span>
                </div>
                <div className="info-row">
                  <span className="k">State / code</span>
                  <span className="v">{[client.state, client.stateCode].filter(Boolean).join(' · ') || '—'}</span>
                </div>
                <div className="info-row">
                  <span className="k">Credit period</span>
                  <span className="v">{pluralize(client.creditDays, 'day')}</span>
                </div>
                <div className="info-row">
                  <span className="k">Opening balance</span>
                  <span className="v">{formatRupees(client.openingBalancePaise)}</span>
                </div>
                {client.notes && (
                  <div className="info-row">
                    <span className="k">Notes</span>
                    <span className="v">{client.notes}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h2>Account actions</h2>
            </div>
            <div className="card-body stack" style={{ gap: 9 }}>
              <button
                className="btn btn-primary btn-block"
                onClick={() => setPaymentOpen(true)}
                disabled={!client.active}
                title={!client.active ? 'Restore the client before recording payments' : undefined}
              >
                <Wallet /> Record payment
              </button>
              <Link to={`/bills/new?clientId=${client.id}`} className="btn btn-block">
                <Receipt /> Bill unbilled trips ({unbilledTrips.length})
              </Link>
              <Link to={`/trips?new=1&clientId=${client.id}`} className="btn btn-block">
                <Car /> Add a trip
              </Link>
              <Link to={`/statements?clientId=${client.id}`} className="btn btn-block">
                <FileText /> View statement
              </Link>
              {!client.active && (
                <div className="calibration-note">
                  This client is archived. Restore the client to add trips, issue bills or record payments.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {editOpen && (
        <ClientModal
          client={client}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false)
            reload()
            void refresh()
          }}
        />
      )}
      {paymentOpen && (
        <PaymentModal
          defaultClientId={client.id}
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
