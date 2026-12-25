import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Calendar, Car, Info, Receipt, RotateCcw } from 'lucide-react'
import { addDays, financialYear, formatDMY, formatDateShort, todayISO } from '@shared/date'
import { calculateBillTotals } from '@shared/gst'
import { formatPercentFromBps, formatRupees } from '@shared/money'
import { amountInWords } from '@shared/words'
import type { BillDetail, Client, Trip } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { previewClientLines } from '../lib/clientLines'
import { useApp } from '../context/AppContext'
import { EmptyState, ErrorBlock, FormError, LoadingBlock, PageHeader } from '../components/ui'

interface ClientTrips {
  clientId: number
  trips: Trip[]
}

export default function NewBill() {
  const { boot, settings, toast, refresh } = useApp()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const initialClient = Number(searchParams.get('clientId')) || 0

  const [clientId, setClientId] = useState(initialClient)
  const [billDate, setBillDate] = useState(todayISO())
  const [selected, setSelected] = useState<number[]>([])
  const [clientLines, setClientLines] = useState<string[]>(['', '', ''])
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const linesFor = useRef(0)

  const clientsState = useAsync<Client[]>(() => unwrap(api.clients.list(true)), [])
  const clients = (clientsState.data ?? []).filter((c) => c.active || c.id === clientId)

  const clientState = useAsync<Client>(() => unwrap(api.clients.get(clientId)), [clientId], { enabled: clientId > 0 })
  const client = clientState.data && clientState.data.id === clientId ? clientState.data : null

  const tripsState = useAsync<ClientTrips>(async () => {
    const trips = await unwrap(api.trips.list({ clientId, unbilledOnly: true }))
    return { clientId, trips }
  }, [clientId], { enabled: clientId > 0 })
  const trips = tripsState.data && tripsState.data.clientId === clientId ? tripsState.data.trips : null

  // Refresh the client's "To" lines whenever a different client is chosen.
  useEffect(() => {
    if (client && linesFor.current !== client.id) {
      linesFor.current = client.id
      setClientLines(previewClientLines(client))
    }
  }, [client])

  // Select all unbilled trips by default when the list loads.
  useEffect(() => {
    if (trips) setSelected(trips.map((t) => t.id))
  }, [trips])

  useEffect(() => {
    if (!clientId) setSelected([])
  }, [clientId])

  const selectedTrips = useMemo(() => (trips ?? []).filter((t) => selected.includes(t.id)), [trips, selected])
  const subtotalPaise = selectedTrips.reduce((sum, t) => sum + t.farePaise, 0)
  const totals = useMemo(
    () => calculateBillTotals(subtotalPaise, settings.cgstRateBps, settings.sgstRateBps),
    [subtotalPaise, settings.cgstRateBps, settings.sgstRateBps]
  )
  const words = useMemo(() => (subtotalPaise > 0 ? amountInWords(totals.netTotalPaise) : '—'), [subtotalPaise, totals.netTotalPaise])

  const fy = billDate ? financialYear(billDate) : boot.currentFy
  const sameFy = fy === boot.currentSequence.fy
  const nextBillPreview = sameFy
    ? `${String(boot.currentSequence.nextSeq).padStart(4, '0')}/${fy}`
    : `Next number in ${fy}`
  const dueDate = billDate ? addDays(billDate, client?.creditDays ?? 0) : ''
  const allSelected = Boolean(trips && trips.length > 0 && selectedTrips.length === trips.length)

  function toggleTrip(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function toggleAll() {
    if (!trips) return
    setSelected(allSelected ? [] : trips.map((t) => t.id))
  }

  function resetLines() {
    if (!client) return
    setClientLines(previewClientLines(client))
  }

  function handleClientChange(nextId: number) {
    setClientId(nextId)
    setError(null)
    if (!nextId) {
      linesFor.current = 0
      setClientLines(['', '', ''])
    }
  }

  async function issueBill() {
    setError(null)
    if (!clientId || !client) {
      setError('Choose a client for this bill')
      return
    }
    if (!billDate) {
      setError('Bill date is required')
      return
    }
    if (selectedTrips.length === 0) {
      setError('Select at least one unbilled trip to include on this bill')
      return
    }
    setBusy(true)
    try {
      const bill = await unwrap(
        api.bills.create({
          clientId,
          billDate,
          tripIds: selectedTrips.map((t) => t.id),
          clientLines: clientLines.map((l) => l.trim()),
          notes: notes.trim()
        })
      ) as BillDetail
      toast.success(`Bill ${bill.billNo} issued — ${formatRupees(bill.netTotalPaise)}`)
      await refresh()
      navigate(`/bills/${bill.id}`)
    } catch (err) {
      setError(errMessage(err))
      setBusy(false)
      tripsState.reload()
      clientState.reload()
    }
  }

  return (
    <div className="page">
      <PageHeader
        back={{ to: '/bills', label: 'All bills' }}
        title="New bill"
        sub="Pick a client and the unbilled trips to include. GST, rounding and the amount in words are calculated automatically."
      />

      {clientsState.loading && !clientsState.data && (
        <div className="card">
          <LoadingBlock />
        </div>
      )}
      {clientsState.error && !clientsState.data && (
        <div className="card">
          <ErrorBlock message={clientsState.error} onRetry={clientsState.reload} />
        </div>
      )}

      {clientsState.data && clients.length === 0 && (
        <div className="card">
          <EmptyState
            icon={<Receipt />}
            title="Add a client first"
            text="Every bill is addressed to a client and uses their contact lines in the “To” block of the pre-printed sheet."
            action={
              <Link to="/clients?new=1" className="btn btn-primary">
                Add a client
              </Link>
            }
          />
        </div>
      )}

      {clientsState.data && clients.length > 0 && (
        <div className="detail-grid">
          <div className="stack">
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Bill details</h2>
                  <div className="sub">The bill date decides the financial year and due date.</div>
                </div>
              </div>
              <div className="card-body">
                <FormError>{error}</FormError>
                <div className="form-grid">
                  <div className="field span-2">
                    <label>
                      Client<span className="req">*</span>
                    </label>
                    <select value={clientId} onChange={(e) => handleClientChange(Number(e.target.value))}>
                      <option value={0}>Choose a client…</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id} disabled={!c.active && c.id !== clientId}>
                          {c.name}
                          {!c.active ? ' (archived)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>
                      Bill date<span className="req">*</span>
                    </label>
                    <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Due date</label>
                    <input type="text" value={dueDate ? formatDMY(dueDate) : ''} readOnly disabled />
                    <div className="hint">
                      {client ? `${client.creditDays} credit ${client.creditDays === 1 ? 'day' : 'days'} for this client.` : 'Based on the client’s credit days.'}
                    </div>
                  </div>
                  <div className="field span-2">
                    <div className="trip-total-box" style={{ padding: '11px 14px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <Info size={16} style={{ marginTop: 2, flex: '0 0 16px', color: 'var(--accent)' }} />
                      <div className="small">
                        {sameFy ? (
                          <>
                            Next bill number for <strong>{fy}</strong> will be{' '}
                            <strong className="mono" style={{ fontSize: 14 }}>{nextBillPreview}</strong>. Numbers are never reused, even
                            after a cancellation.
                          </>
                        ) : (
                          <>
                            This date falls in the <strong>{fy}</strong> financial year. A separate number series is kept per year —
                            its next number is applied when you issue the bill (set it in Settings → Numbering).
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="field span-2">
                    <label>Internal notes (optional)</label>
                    <input
                      type="text"
                      value={notes}
                      placeholder="Not printed on the bill"
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Unbilled trips</h2>
                  <div className="sub">
                    {!clientId
                      ? 'Choose a client to see their unbilled trips.'
                      : trips
                        ? `${trips.length} unbilled ${trips.length === 1 ? 'trip' : 'trips'} for ${client?.name ?? 'this client'} · ${selectedTrips.length} selected`
                        : 'Loading unbilled trips…'}
                  </div>
                </div>
                {trips && trips.length > 0 && (
                  <label className="check-row">
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                    <span className="semibold">Select all</span>
                  </label>
                )}
              </div>

              {!clientId && (
                <div className="table-empty">
                  <Calendar size={22} style={{ opacity: 0.6, marginBottom: 6 }} />
                  <div>Select a client above to list their unbilled trips.</div>
                </div>
              )}
              {clientId > 0 && (tripsState.loading || clientState.loading) && !trips && <LoadingBlock label="Loading trips…" />}
              {clientId > 0 && tripsState.error && !trips && <ErrorBlock message={tripsState.error} onRetry={tripsState.reload} />}
              {clientId > 0 && trips && trips.length === 0 && (
                <EmptyState
                  icon={<Car />}
                  title="No unbilled trips"
                  text={`${client?.name ?? 'This client'} has no trips waiting to be billed. Record a trip first, then come back to issue the bill.`}
                  action={
                    <Link to={`/trips?new=1&clientId=${clientId}`} className="btn btn-primary">
                      Add a trip
                    </Link>
                  }
                />
              )}
              {trips && trips.length > 0 && (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th style={{ width: 42 }} />
                        <th>Date</th>
                        <th>Order form no.</th>
                        <th>Car no.</th>
                        <th>Trip</th>
                        <th className="num">Amount (pre-GST)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trips.map((t) => {
                        const checked = selected.includes(t.id)
                        return (
                          <tr key={t.id} className="row-click" onClick={() => toggleTrip(t.id)}>
                            <td onClick={(e) => e.stopPropagation()}>
                              <input type="checkbox" checked={checked} onChange={() => toggleTrip(t.id)} aria-label={`Include trip ${t.orderFormNo}`} />
                            </td>
                            <td className="nowrap">{formatDMY(t.tripDate)}</td>
                            <td className="mono semibold">{t.orderFormNo}</td>
                            <td className="mono">{t.carNo}</td>
                            <td>
                              <div>{t.tripTypeName}</div>
                              <div className="cell-sub">
                                {t.cabTypeName}
                                {t.overrideFarePaise !== null ? ' · overridden fare' : ''}
                              </div>
                            </td>
                            <td className="num semibold">{formatRupees(t.farePaise)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Printed “To” lines</h2>
                  <div className="sub">Exactly three lines are printed in the client block of the pre-printed bill. Edit them for this bill if needed.</div>
                </div>
                <button type="button" className="btn btn-sm btn-ghost" onClick={resetLines} disabled={!client}>
                  <RotateCcw /> Reset from client
                </button>
              </div>
              <div className="card-body">
                <div className="form-grid">
                  {[0, 1, 2].map((i) => (
                    <div className="field" key={i}>
                      <label>Line {i + 1}</label>
                      <input
                        type="text"
                        className="mono"
                        value={clientLines[i] ?? ''}
                        placeholder={i === 0 ? 'MR. CONTACT NAME' : i === 1 ? 'M/S. COMPANY NAME' : 'CITY PINCODE'}
                        onChange={(e) =>
                          setClientLines((prev) => {
                            const next = [prev[0] ?? '', prev[1] ?? '', prev[2] ?? '']
                            next[i] = e.target.value
                            return next
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div style={{ position: 'sticky', top: 0 }}>
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Bill summary</h2>
                  <div className="sub">
                    {nextBillPreview} {client ? `· ${client.name}` : ''}
                  </div>
                </div>
              </div>
              <div className="card-body">
                <div className="breakdown-line">
                  <span className="lbl">Selected trips</span>
                  <span>{selectedTrips.length}</span>
                </div>
                <div className="breakdown-line">
                  <span className="lbl">Subtotal (pre-GST)</span>
                  <span className="nowrap">{formatRupees(totals.subtotalPaise)}</span>
                </div>
                <div className="breakdown-line">
                  <span className="lbl">CGST @ {formatPercentFromBps(totals.cgstRateBps)}%</span>
                  <span className="nowrap">{formatRupees(totals.cgstPaise)}</span>
                </div>
                <div className="breakdown-line">
                  <span className="lbl">SGST @ {formatPercentFromBps(totals.sgstRateBps)}%</span>
                  <span className="nowrap">{formatRupees(totals.sgstPaise)}</span>
                </div>
                <div className="breakdown-line">
                  <span className="lbl">Gross total</span>
                  <span className="nowrap">{formatRupees(totals.grossPaise)}</span>
                </div>
                <div className="breakdown-line">
                  <span className="lbl">Rounded off</span>
                  <span className="nowrap">
                    {totals.roundOffPaise === 0 ? '—' : `${totals.roundOffPaise > 0 ? '+' : '−'}${formatRupees(Math.abs(totals.roundOffPaise))}`}
                  </span>
                </div>
                <div className="breakdown-line total" style={{ alignItems: 'baseline' }}>
                  <span>Net amount payable</span>
                  <span className="nowrap" style={{ fontSize: 19, color: 'var(--accent-dark)' }}>
                    {formatRupees(totals.netTotalPaise)}
                  </span>
                </div>
                <div className="snapshot-note mt-8" style={{ fontStyle: 'italic' }}>
                  {words === '—' ? words : `${words}`}
                </div>
                {client && dueDate && (
                  <div className="payment-summary mt-16">
                    <div className="row-between">
                      <span className="muted">Bill date</span>
                      <strong>{formatDateShort(billDate)}</strong>
                    </div>
                    <div className="row-between">
                      <span className="muted">Due date</span>
                      <strong>{formatDateShort(dueDate)}</strong>
                    </div>
                  </div>
                )}
              </div>
              <div className="card-foot">
                <button type="button" className="btn btn-primary btn-lg btn-block" onClick={issueBill} disabled={busy || !clientId || !client || selectedTrips.length === 0}>
                  <Receipt /> {busy ? 'Issuing bill…' : 'Issue bill'}
                </button>
                <div className="snapshot-note mt-12">
                  Once issued, a bill is locked — its amounts, trips and number cannot be edited. It can only be cancelled (when no
                  payment is applied), and the number is never reused.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
