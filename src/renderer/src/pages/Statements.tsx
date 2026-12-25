import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarRange, FileDown, Printer, Receipt, RefreshCw } from 'lucide-react'
import { addDays, currentMonth, formatDateShort, fyRange, monthRange, startOfMonth } from '@shared/date'
import { formatRupees } from '@shared/money'
import type { Client, PrintJobResult, Statement } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { StatementView } from '../components/StatementView'
import { EmptyState, ErrorBlock, FormError, LoadingBlock, PageHeader } from '../components/ui'
import { pluralize } from '../lib/format'

interface StatementQuery {
  clientId: number
  from: string
  to: string
}

export default function Statements() {
  const { boot, settings, toast } = useApp()
  const [searchParams] = useSearchParams()
  const today = boot.today
  const [clientId, setClientId] = useState<number>(Number(searchParams.get('clientId')) || 0)
  const [from, setFrom] = useState(startOfMonth(today))
  const [to, setTo] = useState(today)
  const [query, setQuery] = useState<StatementQuery | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null)

  const clientsState = useAsync<Client[]>(() => unwrap(api.clients.list(true)), [])
  const clients = clientsState.data ?? []

  const statementState = useAsync<Statement>(
    () => unwrap(api.statements.get(query as StatementQuery)),
    [query],
    { enabled: Boolean(query) }
  )
  const statement = statementState.data && query && statementState.data.client.id === query.clientId ? statementState.data : null

  // If the page is opened with ?clientId= (even from another page via a link), load the current month straight away.
  useEffect(() => {
    const initial = Number(searchParams.get('clientId')) || 0
    if (!initial) return
    setClientId(initial)
    setFrom(startOfMonth(today))
    setTo(today)
    setQuery({ clientId: initial, from: startOfMonth(today), to: today })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const stale = !query || query.clientId !== clientId || query.from !== from || query.to !== to

  const presets = useMemo(() => {
    const prevMonth = (() => {
      const [y, m] = currentMonth().split('-').map(Number)
      const py = m === 1 ? y - 1 : y
      const pm = m === 1 ? 12 : m - 1
      return monthRange(`${py}-${String(pm).padStart(2, '0')}`)
    })()
    const currentFy = fyRange(boot.currentFy)
    const lastFyYear = Number(boot.currentFy.slice(0, 4)) - 1
    const lastFy = fyRange(`${lastFyYear}-${lastFyYear + 1}`)
    return [
      { label: 'This month', from: startOfMonth(today), to: today },
      { label: 'Last month', from: prevMonth.from, to: prevMonth.to },
      { label: 'This financial year', from: currentFy.from, to: today <= currentFy.to ? today : currentFy.to },
      { label: 'Last 30 days', from: addDays(today, -29), to: today },
      { label: 'Last financial year', from: lastFy.from, to: lastFy.to }
    ]
  }, [boot.currentFy, today])

  function viewStatement() {
    setFormError(null)
    if (!clientId) {
      setFormError('Choose a client to prepare their statement')
      return
    }
    if (!from || !to) {
      setFormError('Both the start and end dates are required')
      return
    }
    if (from > to) {
      setFormError('The start date must be on or before the end date')
      return
    }
    if (query && query.clientId === clientId && query.from === from && query.to === to) {
      statementState.reload()
      return
    }
    setQuery({ clientId, from, to })
  }

  async function handlePrint(action: 'print' | 'pdf') {
    if (!statement) return
    setBusy(action)
    try {
      const res: PrintJobResult = await unwrap(
        api.print.statement({
          action,
          clientId: statement.client.id,
          from: statement.from,
          to: statement.to
        })
      )
      if (res.canceled) {
        toast.info(action === 'pdf' ? 'PDF save was cancelled' : 'Printing was cancelled')
        return
      }
      if (action === 'pdf') {
        toast.success(res.path ? `Statement saved as PDF at ${res.path}` : 'Statement saved as PDF')
      } else {
        toast.success(`Sent ${statement.client.name}’s statement to the printer`)
      }
    } catch (err) {
      toast.error(errMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const activeClient = clients.find((c) => c.id === clientId)

  return (
    <div className="page">
      <PageHeader
        title="Statements"
        sub="An account statement for any client and period — opening balance, bills raised, payments received and the closing balance, ready to print or save as PDF."
      />

      <div className="card mb-20">
        <div className="card-body">
          <FormError>{formError}</FormError>
          <div className="filter-bar" style={{ marginBottom: 12 }}>
            <div className="field" style={{ minWidth: 260, flex: '1 1 260px', maxWidth: 420 }}>
              <label>Client</label>
              <select value={clientId} onChange={(e) => setClientId(Number(e.target.value))}>
                <option value={0}>Choose a client…</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {!c.active ? ' (archived)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>From date</label>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="field">
              <label>To date</label>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <button type="button" className="btn btn-primary" onClick={viewStatement} disabled={clients.length === 0}>
              <RefreshCw /> {statement && !stale ? 'Refresh' : 'View statement'}
            </button>
          </div>
          <div className="row wrap" style={{ gap: 7 }}>
            <span className="xsmall bold muted" style={{ letterSpacing: '0.07em', textTransform: 'uppercase', marginRight: 3 }}>
              Quick periods
            </span>
            {presets.map((p) => {
              const active = from === p.from && to === p.to
              return (
                <button
                  key={p.label}
                  type="button"
                  className={`btn btn-sm${active ? ' btn-dark' : ''}`}
                  onClick={() => {
                    setFrom(p.from)
                    setTo(p.to)
                  }}
                >
                  {p.label}
                </button>
              )
            })}
            {activeClient && (activeClient.balancePaise ?? 0) !== 0 && (
              <span className="small muted" style={{ marginLeft: 'auto' }}>
                Current balance:{' '}
                <strong className={(activeClient.balancePaise ?? 0) > 0 ? 'danger-text' : 'accent-text'}>
                  {formatRupees(Math.abs(activeClient.balancePaise ?? 0))}
                </strong>{' '}
                {(activeClient.balancePaise ?? 0) > 0 ? 'outstanding' : 'advance held'}
              </span>
            )}
          </div>
        </div>
      </div>

      {clientsState.loading && !clientsState.data && (
        <div className="card">
          <LoadingBlock label="Loading clients…" />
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
            text="Statements are prepared per client from their issued bills and received payments."
            action={
              <Link to="/clients?new=1" className="btn btn-primary">
                Add a client
              </Link>
            }
          />
        </div>
      )}

      {clientsState.data && clients.length > 0 && !query && (
        <div className="card">
          <EmptyState
            icon={<CalendarRange />}
            title="Choose a client and period"
            text="Pick who the statement is for and the date range it should cover. A month-to-date range is filled in for you."
          />
        </div>
      )}

      {query && statementState.loading && !statement && (
        <div className="card">
          <LoadingBlock label="Preparing the statement…" />
        </div>
      )}
      {query && statementState.error && !statementState.loading && (
        <div className="card">
          <ErrorBlock message={statementState.error} onRetry={statementState.reload} />
        </div>
      )}

      {statement && (
        <>
          {stale && (
            <div className="calibration-note mb-16">
              The filters above have changed. Click <strong>View statement</strong> to refresh the preview before printing.
            </div>
          )}
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-top">
                <span>Opening balance</span>
              </div>
              <div className="stat-value medium">{formatRupees(statement.openingBalancePaise)}</div>
              <div className="stat-foot">As on {formatDateShort(statement.from)}</div>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Bills raised</span>
              </div>
              <div className="stat-value medium">{formatRupees(statement.totalBillsPaise)}</div>
              <div className="stat-foot">{pluralize(statement.lines.filter((l) => l.type === 'bill').length, 'bill')} in this period</div>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Payments received</span>
              </div>
              <div className="stat-value medium">{formatRupees(statement.totalPaymentsPaise)}</div>
              <div className="stat-foot">{pluralize(statement.lines.filter((l) => l.type === 'payment').length, 'receipt')} in this period</div>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Closing balance</span>
              </div>
              <div className={`stat-value medium${statement.closingBalancePaise > 0 ? ' danger-text' : statement.closingBalancePaise < 0 ? ' accent-text' : ''}`}>
                {formatRupees(Math.abs(statement.closingBalancePaise))}
              </div>
              <div className="stat-foot">
                {statement.closingBalancePaise > 0
                  ? 'Outstanding — payable by client'
                  : statement.closingBalancePaise < 0
                    ? 'Advance held on client account'
                    : 'Account is settled'}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>
                  {statement.client.name} · {formatDateShort(statement.from)} – {formatDateShort(statement.to)}
                </h2>
                <div className="sub">
                  {statement.lines.length === 0
                    ? 'No bills or payments fall in this period — only the opening balance carries forward.'
                    : `${pluralize(statement.lines.length, 'ledger entry', 'ledger entries')} · generated ${formatDateShort(statement.generatedAt.slice(0, 10))}`}
                </div>
              </div>
              <div className="row wrap">
                <button type="button" className="btn" onClick={() => handlePrint('pdf')} disabled={Boolean(busy) || stale}>
                  <FileDown /> {busy === 'pdf' ? 'Preparing PDF…' : 'Save as PDF'}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => handlePrint('print')} disabled={Boolean(busy) || stale}>
                  <Printer /> {busy === 'print' ? 'Opening printer…' : 'Print statement'}
                </button>
              </div>
            </div>
            <div className="card-body" style={{ background: '#eeece6', borderRadius: '0 0 14px 14px' }}>
              <StatementView statement={statement} business={settings.business} variant="screen" />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
