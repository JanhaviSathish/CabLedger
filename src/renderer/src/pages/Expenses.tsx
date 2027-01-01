import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  CalendarClock,
  CheckCircle2,
  FileDown,
  HandCoins,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat2,
  Search,
  SkipForward,
  Tags,
  Trash2
} from 'lucide-react'
import { addDays, diffDays, formatDateShort, formatDMY, fyRange } from '@shared/date'
import { formatAmount, formatRupees } from '@shared/money'
import type {
  Driver,
  DriverAdvance,
  Expense,
  ExpenseCategory,
  ExpenseDueState,
  ExpenseFilter,
  ExpenseListStatus,
  ExpenseSummary,
  RecurringTemplate
} from '@shared/types'
import { api, downloadCsv, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { PageHeader, ErrorBlock, LoadingBlock, EmptyState, FormError } from '../components/ui'
import { ExpenseModal, type ExpensePrefill } from '../components/ExpenseModal'
import { MarkPaidModal } from '../components/MarkPaidModal'
import { CategoriesModal } from '../components/CategoriesModal'
import { RecurringModal } from '../components/RecurringModal'
import { DriverModal, AdvanceModal } from '../components/DriversAdvanceModals'
import { methodLabel, pluralize } from '../lib/format'

type Tab = 'expenses' | 'recurring' | 'advances'

const STATUS_FILTERS: { value: ExpenseListStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'due_soon', label: 'Due in 7 days' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'paid', label: 'Paid' }
]

function expenseBadge(dueState: ExpenseDueState): { label: string; cls: string } {
  switch (dueState) {
    case 'paid':
      return { label: 'Paid', cls: 'badge-green' }
    case 'overdue':
      return { label: 'Overdue', cls: 'badge-red' }
    case 'due_soon':
      return { label: 'Due soon', cls: 'badge-amber' }
    case 'upcoming':
      return { label: 'Unpaid', cls: 'badge-blue' }
    case 'paused':
      return { label: 'Paused', cls: 'badge-gray' }
    default:
      return { label: 'Unpaid', cls: 'badge-blue' }
  }
}

function prefillFromTemplate(t: RecurringTemplate, today: string): ExpensePrefill {
  return {
    templateId: t.id,
    templateName: t.name,
    categoryId: t.categoryId,
    amountPaise: t.amountPaise > 0 ? t.amountPaise : undefined,
    carNo: t.carNo,
    driverId: t.driverId,
    payee: t.payee,
    description: t.name,
    notes: t.notes,
    expenseDate: today,
    paidDate: today,
    status: 'paid',
    method: 'cash'
  }
}

export default function Expenses() {
  const { boot, toast, markChanged, dataRevision } = useApp()
  const today = boot.today
  const fy = fyRange(boot.currentFy)
  const initialTo = today <= fy.to ? today : fy.to

  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const tab: Tab = rawTab === 'recurring' || rawTab === 'advances' ? rawTab : 'expenses'

  // Filters for the main expenses list (applied immediately).
  const [from, setFrom] = useState(fy.from)
  const [to, setTo] = useState(initialTo)
  const [categoryFilter, setCategoryFilter] = useState(0)
  const [carFilter, setCarFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<ExpenseListStatus>('all')
  const [search, setSearch] = useState('')
  const [advanceDriverFilter, setAdvanceDriverFilter] = useState(0)

  // Modals
  const [expenseModal, setExpenseModal] = useState<{ expense: Expense | null; prefill: ExpensePrefill | null } | null>(null)
  const [markPaid, setMarkPaid] = useState<Expense | null>(null)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [recurringModal, setRecurringModal] = useState<{ template: RecurringTemplate | null } | null>(null)
  const [driverModal, setDriverModal] = useState<{ driver: Driver | null } | null>(null)
  const [advanceModal, setAdvanceModal] = useState<{ driverId?: number | null } | null>(null)
  const [rowBusy, setRowBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const categoriesState = useAsync<ExpenseCategory[]>(() => unwrap(api.expenses.categories()), [dataRevision])
  const driversState = useAsync<Driver[]>(() => unwrap(api.drivers.list()), [dataRevision])
  const recurringState = useAsync<RecurringTemplate[]>(() => unwrap(api.recurring.list()), [dataRevision])
  const advancesState = useAsync<DriverAdvance[]>(
    () => unwrap(api.advances.list({ driverId: advanceDriverFilter || null })),
    [advanceDriverFilter, dataRevision]
  )
  const vehiclesState = useAsync<string[]>(() => unwrap(api.expenses.vehicles()), [dataRevision])

  const filter: ExpenseFilter = useMemo(
    () => ({
      from: from || undefined,
      to: to || undefined,
      categoryId: categoryFilter || null,
      carNo: carFilter || undefined,
      status: statusFilter,
      search: search.trim() || undefined
    }),
    [from, to, categoryFilter, carFilter, statusFilter, search]
  )
  const expensesState = useAsync<Expense[]>(() => unwrap(api.expenses.list(filter)), [filter, dataRevision])
  const summaryState = useAsync<ExpenseSummary>(
    () => unwrap(api.expenses.summary({ from: from || fy.from, to: to || initialTo, categoryId: categoryFilter || null, carNo: carFilter || undefined })),
    [from, to, categoryFilter, carFilter, dataRevision, fy.from, initialTo]
  )

  const categories = categoriesState.data ?? []
  const drivers = driversState.data ?? []
  const expenses = expensesState.data ?? []
  const templates = recurringState.data ?? []
  const advances = advancesState.data ?? []
  const summary = summaryState.data
  const rangeValid = Boolean(from && to && from <= to)
  const filtersActive = Boolean(categoryFilter || carFilter || statusFilter !== 'all' || search.trim())

  const driverById = useMemo(() => new Map(drivers.map((d) => [d.id, d])), [drivers])
  const carSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const v of vehiclesState.data ?? []) if (v) set.add(v)
    for (const v of summary?.byVehicle ?? []) if (v.carNo) set.add(v.carNo)
    for (const t of templates) if (t.carNo) set.add(t.carNo)
    for (const e of expenses) if (e.carNo) set.add(e.carNo)
    return Array.from(set).sort()
  }, [vehiclesState.data, summary, templates, expenses])

  // Open the prefilled expense form when arriving from a due reminder (?tab=recurring&record=ID).
  useEffect(() => {
    if (tab !== 'recurring') return
    const record = searchParams.get('record')
    if (!record) return
    const template = (recurringState.data ?? []).find((t) => t.id === Number(record))
    if (!template) return
    setExpenseModal({ expense: null, prefill: prefillFromTemplate(template, today) })
    const next = new URLSearchParams(searchParams)
    next.delete('record')
    setSearchParams(next, { replace: true })
  }, [tab, searchParams, recurringState.data, setSearchParams, today])

  useEffect(() => {
    setActionError(null)
  }, [tab])

  function selectTab(next: Tab) {
    const p = new URLSearchParams(searchParams)
    if (next === 'expenses') p.delete('tab')
    else p.set('tab', next)
    p.delete('record')
    setSearchParams(p, { replace: true })
  }

  function resetFilters() {
    setCategoryFilter(0)
    setCarFilter('')
    setStatusFilter('all')
    setSearch('')
  }

  function openAddExpense() {
    setExpenseModal({ expense: null, prefill: null })
  }

  function openRecordTemplate(t: RecurringTemplate) {
    setExpenseModal({ expense: null, prefill: prefillFromTemplate(t, today) })
  }

  function handleExpenseSaved() {
    setExpenseModal(null)
    markChanged()
  }

  function handleMarkPaidSaved() {
    setMarkPaid(null)
    markChanged()
  }

  async function handleDeleteExpense(e: Expense) {
    const advanceNote = e.advancePaise > 0 ? ` ${formatRupees(e.advancePaise)} of driver advance will be released back to ${e.driverName ?? 'the driver'}.` : ''
    if (
      !window.confirm(
        `Delete this ${e.categoryName} expense of ${formatRupees(e.amountPaise)} dated ${formatDMY(e.expenseDate)}?${advanceNote} This cannot be undone.`
      )
    )
      return
    setActionError(null)
    setRowBusy(`expense-delete-${e.id}`)
    try {
      await unwrap(api.expenses.delete(e.id))
      toast.success('Expense deleted')
      markChanged()
    } catch (err) {
      setActionError(errMessage(err))
    } finally {
      setRowBusy(null)
    }
  }

  async function handleApplyAdvance(e: Expense) {
    const driver = e.driverId ? driverById.get(e.driverId) : undefined
    if (!driver) return
    const cover = Math.min(e.amountPaise - e.advancePaise, driver.outstandingPaise)
    if (
      !window.confirm(
        `Apply ${formatRupees(cover)} from ${driver.name}’s outstanding advance to this expense? It draws from the oldest advances first.`
      )
    )
      return
    setActionError(null)
    setRowBusy(`expense-advance-${e.id}`)
    try {
      const saved = await unwrap(api.expenses.applyAdvance(e.id))
      const applied = saved.advancePaise - e.advancePaise
      toast.success(
        saved.status === 'paid'
          ? `Advance of ${formatRupees(applied)} applied — expense is now fully paid`
          : `Advance of ${formatRupees(applied)} applied`
      )
      markChanged()
    } catch (err) {
      setActionError(errMessage(err))
    } finally {
      setRowBusy(null)
    }
  }

  async function handleTemplateAction(t: RecurringTemplate, action: 'skip' | 'pause' | 'resume' | 'delete') {
    setActionError(null)
    if (action === 'delete') {
      if (!window.confirm(`Delete the recurring template “${t.name}”? Expenses already recorded from it are kept.`)) return
    }
    setRowBusy(`template-${action}-${t.id}`)
    try {
      if (action === 'skip') {
        const saved = await unwrap(api.recurring.skip(t.id))
        toast.success(`${t.name} skipped — next due ${formatDMY(saved.nextDueDate)}`)
      } else if (action === 'pause') {
        await unwrap(api.recurring.setActive(t.id, false))
        toast.success(`${t.name} paused`)
      } else if (action === 'resume') {
        await unwrap(api.recurring.setActive(t.id, true))
        toast.success(`${t.name} resumed`)
      } else {
        await unwrap(api.recurring.delete(t.id))
        toast.success(`Template ${t.name} deleted`)
      }
      markChanged()
    } catch (err) {
      setActionError(errMessage(err))
    } finally {
      setRowBusy(null)
    }
  }

  async function handleDeleteAdvance(a: DriverAdvance) {
    if (!window.confirm(`Delete the advance of ${formatRupees(a.amountPaise)} given to ${a.driverName} on ${formatDMY(a.advanceDate)}?`)) return
    setActionError(null)
    setRowBusy(`advance-delete-${a.id}`)
    try {
      await unwrap(api.advances.delete(a.id))
      toast.success('Advance deleted')
      markChanged()
    } catch (err) {
      setActionError(errMessage(err))
    } finally {
      setRowBusy(null)
    }
  }

  function exportExpensesCsv() {
    const rows: (string | number)[][] = [
      ['Date', 'Category', 'Description', 'Paid to', 'Car No.', 'Driver', 'Amount', 'Paid from advance', 'Paid by cash / bank', 'Method', 'Status', 'Paid on', 'Due date', 'Notes'],
      ...expenses.map((e) => [
        formatDMY(e.expenseDate),
        e.categoryName,
        e.description,
        e.payee,
        e.carNo,
        e.driverName ?? '',
        formatAmount(e.amountPaise),
        formatAmount(e.advancePaise),
        formatAmount(e.cashPaise),
        e.cashPaise > 0 ? methodLabel(e.method) : 'Driver advance',
        e.status === 'paid' ? 'Paid' : 'Unpaid',
        e.paidDate ? formatDMY(e.paidDate) : '',
        e.dueDate ? formatDMY(e.dueDate) : '',
        e.notes
      ])
    ]
    downloadCsv(`CabLedger-expenses-${from || 'start'}-to-${to || 'today'}.csv`, rows)
  }

  const vehicleTotal = summary?.byVehicle.reduce((s, v) => s + v.amountPaise, 0) ?? 0
  const activeDriverCount = drivers.filter((d) => d.active).length
  const outstandingAdvanceTotal = drivers.reduce((s, d) => s + d.outstandingPaise, 0)

  return (
    <div className="page">
      <PageHeader
        title="Expenses"
        sub="Fuel, driver charges, maintenance, insurance and every other cost of running the cabs — plus recurring reminders and driver advances that are recovered against expenses."
        actions={
          tab === 'advances' ? (
            <>
              <button type="button" className="btn" onClick={() => setDriverModal({ driver: null })}>
                <Plus /> Add driver
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setAdvanceModal({ driverId: advanceDriverFilter || null })}
                disabled={activeDriverCount === 0}
                title={activeDriverCount === 0 ? 'Add a driver first' : undefined}
              >
                <HandCoins /> Record advance
              </button>
            </>
          ) : tab === 'recurring' ? (
            <>
              <button type="button" className="btn" onClick={openAddExpense}>
                <Plus /> Add expense
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setRecurringModal({ template: null })}>
                <Repeat2 /> New recurring template
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => setCategoriesOpen(true)}>
                <Tags /> Categories
              </button>
              <button type="button" className="btn btn-primary" onClick={openAddExpense}>
                <Plus /> Add expense
              </button>
            </>
          )
        }
      />

      <div className="tabs">
        <button type="button" className={`tab${tab === 'expenses' ? ' active' : ''}`} onClick={() => selectTab('expenses')}>
          Expenses
          {expensesState.data && <span className="count">{expensesState.data.length}</span>}
        </button>
        <button type="button" className={`tab${tab === 'recurring' ? ' active' : ''}`} onClick={() => selectTab('recurring')}>
          <Repeat2 size={14} /> Recurring
          {recurringState.data && <span className="count">{recurringState.data.length}</span>}
        </button>
        <button type="button" className={`tab${tab === 'advances' ? ' active' : ''}`} onClick={() => selectTab('advances')}>
          <HandCoins size={14} /> Driver advances
          {advancesState.data && <span className="count">{advancesState.data.length}</span>}
        </button>
      </div>

      {actionError && (
        <div className="mb-16">
          <FormError>{actionError}</FormError>
        </div>
      )}

      {/* ------------------------------------------------------------ Expenses */}
      {tab === 'expenses' && (
        <>
          <div className="report-summary">
            <div className="report-tile">
              <div className="k">Total expenses</div>
              <div className="v">{summary ? formatRupees(summary.totalPaise) : '—'}</div>
              <div className="s">{summary ? pluralize(summary.count, 'entry', 'entries') : ''}</div>
            </div>
            <div className="report-tile">
              <div className="k">Paid</div>
              <div className="v">{summary ? formatRupees(summary.paidPaise) : '—'}</div>
              <div className="s">Settled in the period</div>
            </div>
            <div className="report-tile">
              <div className="k">Unpaid</div>
              <div className="v">{summary ? formatRupees(summary.unpaidPaise) : '—'}</div>
              <div className="s">Still to be paid</div>
            </div>
            <div className="report-tile">
              <div className="k">Overdue</div>
              <div className={`v${summary && summary.overduePaise > 0 ? ' danger-text' : ''}`}>
                {summary ? formatRupees(summary.overduePaise) : '—'}
              </div>
              <div className="s">Past the due date</div>
            </div>
            <div className="report-tile">
              <div className="k">Due in 7 days</div>
              <div className={`v${summary && summary.dueSoonPaise > 0 ? ' amber-text' : ''}`}>
                {summary ? formatRupees(summary.dueSoonPaise) : '—'}
              </div>
              <div className="s">Upcoming reminders</div>
            </div>
            <div className="report-tile">
              <div className="k">Advances with drivers</div>
              <div className="v">{formatRupees(outstandingAdvanceTotal)}</div>
              <div className="s">Not an expense until used</div>
            </div>
          </div>

          <div className="card mb-20">
            <div className="card-body">
              {!rangeValid && <FormError>The start date must be on or before the end date.</FormError>}
              <div className="filter-bar" style={{ marginBottom: 0 }}>
                <div className="field">
                  <label>From date</label>
                  <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <div className="field">
                  <label>To date</label>
                  <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </div>
                <div className="field">
                  <label>Category</label>
                  <select value={categoryFilter} onChange={(e) => setCategoryFilter(Number(e.target.value))}>
                    <option value={0}>All categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.active ? '' : ' (hidden)'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Vehicle</label>
                  <select value={carFilter} onChange={(e) => setCarFilter(e.target.value)}>
                    <option value="">All vehicles</option>
                    {carSuggestions.map((carNo) => (
                      <option key={carNo} value={carNo}>
                        {carNo}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grow" />
                {filtersActive && (
                  <button type="button" className="btn btn-ghost" onClick={resetFilters}>
                    Clear filters
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="card mb-20">
            <div className="card-head">
              <div>
                <h2>
                  Expenses · {formatDateShort(from)} – {formatDateShort(to)}
                </h2>
                <div className="sub">
                  Every recorded expense dated in the period, paid or unpaid. Use the tabs above for recurring templates and driver advances.
                </div>
              </div>
              <button type="button" className="btn" onClick={exportExpensesCsv} disabled={expenses.length === 0}>
                <FileDown /> Export CSV
              </button>
            </div>
            <div className="toolbar">
              <div className="seg">
                {STATUS_FILTERS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className={statusFilter === s.value ? 'active' : ''}
                    onClick={() => setStatusFilter(s.value)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="grow" />
              <div className="search">
                <Search />
                <input
                  type="search"
                  value={search}
                  placeholder="Search description, payee, car, notes…"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            {expensesState.error && (
              <ErrorBlock message={expensesState.error} onRetry={expensesState.reload} />
            )}
            {!expensesState.error && expensesState.loading && !expensesState.data && <LoadingBlock label="Loading expenses…" />}
            {!expensesState.error && expensesState.data && expenses.length === 0 && (
              <div className="table-empty">
                <CalendarClock size={22} style={{ opacity: 0.6, marginBottom: 6 }} />
                <div>
                  {filtersActive
                    ? 'No expenses match these filters.'
                    : 'No expenses recorded in this period yet. Add your first fuel bill or driver charge to start tracking profit.'}
                </div>
                {!filtersActive && (
                  <button type="button" className="btn btn-primary mt-12" onClick={openAddExpense}>
                    <Plus /> Add expense
                  </button>
                )}
              </div>
            )}
            {!expensesState.error && expenses.length > 0 && (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Details</th>
                      <th>Car / Driver</th>
                      <th className="num">Amount</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => {
                      const badge = expenseBadge(e.dueState)
                      const driver = e.driverId ? driverById.get(e.driverId) : undefined
                      const canApplyAdvance = e.status === 'unpaid' && Boolean(driver && driver.outstandingPaise > 0)
                      return (
                        <tr key={e.id}>
                          <td className="nowrap">{formatDMY(e.expenseDate)}</td>
                          <td className="semibold">{e.categoryName}</td>
                          <td>
                            <div className="cell-main">{e.description || e.payee || '—'}</div>
                            <div className="cell-sub">
                              {[e.description ? e.payee : '', e.templateId ? 'Recurring' : '', e.notes].filter(Boolean).join(' · ') || '—'}
                            </div>
                          </td>
                          <td>
                            <div>{e.carNo || '—'}</div>
                            {e.driverName && <div className="cell-sub">{e.driverName}</div>}
                          </td>
                          <td className="num">
                            <div className="semibold">{formatRupees(e.amountPaise)}</div>
                            {e.advancePaise > 0 && (
                              <div className="cell-sub">
                                {e.cashPaise > 0
                                  ? `${formatRupees(e.advancePaise)} advance + ${formatRupees(e.cashPaise)} ${methodLabel(e.method).toLowerCase()}`
                                  : 'Paid from driver advance'}
                              </div>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${badge.cls}`}>{badge.label}</span>
                            <div className="cell-sub">
                              {e.status === 'paid'
                                ? e.paidDate
                                  ? `Paid ${formatDMY(e.paidDate)}`
                                  : ''
                                : e.dueDate
                                  ? e.dueDate < today
                                    ? `Due ${formatDMY(e.dueDate)} · ${pluralize(diffDays(e.dueDate, today), 'day')} late`
                                    : `Due ${formatDMY(e.dueDate)}`
                                  : 'No due date'}
                            </div>
                          </td>
                          <td className="actions">
                            <div className="row-actions">
                              {e.status === 'unpaid' && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => setMarkPaid(e)}
                                  title="Mark this expense as paid"
                                >
                                  <CheckCircle2 /> Mark paid
                                </button>
                              )}
                              {canApplyAdvance && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => void handleApplyAdvance(e)}
                                  disabled={rowBusy === `expense-advance-${e.id}`}
                                  title={`Use ${driver!.name}'s outstanding advance`}
                                >
                                  <HandCoins /> Use advance
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost btn-icon"
                                onClick={() => setExpenseModal({ expense: e, prefill: null })}
                                title="Edit expense"
                                aria-label={`Edit ${e.categoryName} expense`}
                              >
                                <Pencil />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost btn-icon"
                                onClick={() => void handleDeleteExpense(e)}
                                disabled={rowBusy === `expense-delete-${e.id}`}
                                title="Delete expense"
                                aria-label={`Delete ${e.categoryName} expense`}
                              >
                                <Trash2 />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="card-foot">
              <div className="snapshot-note">
                Paid and unpaid expenses both reduce profit in the period they are dated. Unpaid expenses with a due date show up in Upcoming
                dues on the Dashboard; tick “Paid from advance” while recording a driver expense to recover money already given to the driver.
              </div>
            </div>
          </div>

          {summary && summary.byVehicle.length > 0 && (
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Expenses by vehicle</h2>
                  <div className="sub">
                    Across all categories for {formatDateShort(from)} – {formatDateShort(to)}. For overall profit, use Profit &amp; loss.
                  </div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th className="num">Entries</th>
                      <th className="num">Expenses</th>
                      <th className="num">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byVehicle.map((v) => (
                      <tr key={v.carNo || '__none'}>
                        <td className="semibold">{v.carNo || 'No car number'}</td>
                        <td className="num">{v.count}</td>
                        <td className="num">{formatRupees(v.amountPaise)}</td>
                        <td className="num">{vehicleTotal > 0 ? `${((v.amountPaise / vehicleTotal) * 100).toFixed(1)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td className="num">{summary.byVehicle.reduce((s, v) => s + v.count, 0)}</td>
                      <td className="num">{formatRupees(vehicleTotal)}</td>
                      <td className="num">100.0%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ----------------------------------------------------------- Recurring */}
      {tab === 'recurring' && (
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Recurring templates</h2>
              <div className="sub">
                Repeatable expenses such as insurance, driver salary and rent. Due templates appear in Upcoming dues on the Dashboard; click
                Record to prefill the expense form — saving moves the next due date forward.
              </div>
            </div>
          </div>
          {recurringState.error && <ErrorBlock message={recurringState.error} onRetry={recurringState.reload} />}
          {!recurringState.error && recurringState.loading && !recurringState.data && <LoadingBlock label="Loading templates…" />}
          {!recurringState.error && recurringState.data && templates.length === 0 && (
            <EmptyState
              icon={<Repeat2 />}
              title="No recurring expenses yet"
              text="Add a template for anything that repeats — insurance renewals, monthly driver salary, vehicle rent or permit renewals. You'll get a reminder ahead of each due date."
              action={
                <button type="button" className="btn btn-primary" onClick={() => setRecurringModal({ template: null })}>
                  <Repeat2 /> New recurring template
                </button>
              }
            />
          )}
          {!recurringState.error && templates.length > 0 && (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Template</th>
                    <th>Category</th>
                    <th className="num">Amount</th>
                    <th>Car / Driver</th>
                    <th>Next due</th>
                    <th>Last recorded</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {templates.map((t) => {
                    const badge = expenseBadge(t.dueState)
                    const days = diffDays(today, t.nextDueDate)
                    return (
                      <tr key={t.id} className={!t.active ? 'muted-row' : undefined}>
                        <td>
                          <div className="cell-main">{t.name}</div>
                          <div className="cell-sub">
                            {[t.payee, t.notes].filter(Boolean).join(' · ') || ' '}
                          </div>
                        </td>
                        <td>{t.categoryName}</td>
                        <td className="num">{t.amountPaise > 0 ? formatRupees(t.amountPaise) : '—'}</td>
                        <td>
                          <div>{t.carNo || '—'}</div>
                          {t.driverName && <div className="cell-sub">{t.driverName}</div>}
                        </td>
                        <td>
                          <span className={`badge ${badge.cls}`}>{badge.label}</span>
                          <div className="cell-sub">
                            {t.active
                              ? `${formatDMY(t.nextDueDate)} · ${
                                  days === 0 ? 'today' : days > 0 ? `in ${pluralize(days, 'day')}` : `${pluralize(-days, 'day')} ago`
                                }`
                              : `Paused · was due ${formatDMY(t.nextDueDate)}`}
                          </div>
                        </td>
                        <td className="nowrap">{t.lastRecordedDate ? formatDMY(t.lastRecordedDate) : '—'}</td>
                        <td className="actions">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => openRecordTemplate(t)}
                              title="Record this expense now"
                            >
                              <CheckCircle2 /> Record
                            </button>
                            {t.active && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => void handleTemplateAction(t, 'skip')}
                                disabled={rowBusy === `template-skip-${t.id}`}
                                title="Skip this cycle and move to the next due date"
                              >
                                <SkipForward /> Skip
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost btn-icon"
                              onClick={() => void handleTemplateAction(t, t.active ? 'pause' : 'resume')}
                              disabled={rowBusy === `template-${t.active ? 'pause' : 'resume'}-${t.id}`}
                              title={t.active ? 'Pause reminders' : 'Resume reminders'}
                              aria-label={t.active ? `Pause ${t.name}` : `Resume ${t.name}`}
                            >
                              {t.active ? <Pause /> : <Play />}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost btn-icon"
                              onClick={() => setRecurringModal({ template: t })}
                              title="Edit template"
                              aria-label={`Edit ${t.name}`}
                            >
                              <Pencil />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost btn-icon"
                              onClick={() => void handleTemplateAction(t, 'delete')}
                              disabled={rowBusy === `template-delete-${t.id}`}
                              title="Delete template"
                              aria-label={`Delete ${t.name}`}
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="card-foot">
            <div className="snapshot-note">
              Templates never add an expense on their own — you record each one when it happens, so nothing is counted twice. Use Pause to stop
              reminders for a template without deleting it, or Skip to move past one cycle.
            </div>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------- Advances */}
      {tab === 'advances' && (
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <div>
                <h2>Drivers</h2>
                <div className="sub">
                  {pluralize(drivers.length, 'driver')} · {formatRupees(outstandingAdvanceTotal)} outstanding in advances. Advances are not an
                  expense until a driver expense uses them.
                </div>
              </div>
            </div>
            {driversState.error && <ErrorBlock message={driversState.error} onRetry={driversState.reload} />}
            {!driversState.error && driversState.loading && !driversState.data && <LoadingBlock label="Loading drivers…" />}
            {!driversState.error && driversState.data && drivers.length === 0 && (
              <EmptyState
                icon={<HandCoins />}
                title="No drivers yet"
                text="Add your drivers so you can give them advances for fuel and batta, then recover the money against their expenses."
                action={
                  <button type="button" className="btn btn-primary" onClick={() => setDriverModal({ driver: null })}>
                    <Plus /> Add driver
                  </button>
                }
              />
            )}
            {!driversState.error && drivers.length > 0 && (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Driver</th>
                      <th>Phone</th>
                      <th className="num">Advanced</th>
                      <th className="num">Adjusted against expenses</th>
                      <th className="num">Outstanding</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {drivers.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <span className="cell-main">{d.name}</span>
                          {!d.active && <span className="badge badge-gray" style={{ marginLeft: 7 }}>Archived</span>}
                        </td>
                        <td>{d.phone || '—'}</td>
                        <td className="num">{d.advancedPaise ? formatRupees(d.advancedPaise) : '—'}</td>
                        <td className="num">{d.adjustedPaise ? formatRupees(d.adjustedPaise) : '—'}</td>
                        <td className={`num semibold${d.outstandingPaise > 0 ? ' accent-text' : ''}`}>
                          {d.outstandingPaise ? formatRupees(d.outstandingPaise) : '—'}
                        </td>
                        <td className="actions">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setAdvanceModal({ driverId: d.id })}
                              disabled={!d.active}
                              title={d.active ? 'Record an advance for this driver' : 'Archived driver'}
                            >
                              <HandCoins /> Advance
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost btn-icon"
                              onClick={() => setDriverModal({ driver: d })}
                              title="Edit driver"
                              aria-label={`Edit ${d.name}`}
                            >
                              <Pencil />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>Advances given</h2>
                <div className="sub">Each advance is used oldest-first when a driver expense is marked “Paid from advance”.</div>
              </div>
              <div className="field" style={{ minWidth: 190 }}>
                <select value={advanceDriverFilter} onChange={(e) => setAdvanceDriverFilter(Number(e.target.value))} aria-label="Filter advances by driver">
                  <option value={0}>All drivers</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {advancesState.error && <ErrorBlock message={advancesState.error} onRetry={advancesState.reload} />}
            {!advancesState.error && advancesState.loading && !advancesState.data && <LoadingBlock label="Loading advances…" />}
            {!advancesState.error && advancesState.data && advances.length === 0 && (
              <div className="table-empty">
                <HandCoins size={22} style={{ opacity: 0.6, marginBottom: 6 }} />
                <div>No advances recorded{advanceDriverFilter ? ' for this driver' : ''} yet.</div>
              </div>
            )}
            {!advancesState.error && advances.length > 0 && (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Driver</th>
                      <th>Given by</th>
                      <th>Note</th>
                      <th className="num">Advance</th>
                      <th className="num">Used</th>
                      <th className="num">Outstanding</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {advances.map((a) => (
                      <tr key={a.id}>
                        <td className="nowrap">{formatDMY(a.advanceDate)}</td>
                        <td className="semibold">{a.driverName}</td>
                        <td>{methodLabel(a.method)}</td>
                        <td>{a.note || '—'}</td>
                        <td className="num">{formatRupees(a.amountPaise)}</td>
                        <td className="num">{a.adjustedPaise ? formatRupees(a.adjustedPaise) : '—'}</td>
                        <td className={`num semibold${a.outstandingPaise > 0 ? ' accent-text' : ''}`}>
                          {a.outstandingPaise ? formatRupees(a.outstandingPaise) : '—'}
                        </td>
                        <td className="actions">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost btn-icon"
                              onClick={() => void handleDeleteAdvance(a)}
                              disabled={a.adjustedPaise > 0 || rowBusy === `advance-delete-${a.id}`}
                              title={
                                a.adjustedPaise > 0
                                  ? 'This advance has been used against an expense. Release it from that expense first.'
                                  : 'Delete advance'
                              }
                              aria-label={`Delete advance to ${a.driverName}`}
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="card-foot">
              <div className="snapshot-note">
                <strong className="ink">How advances work:</strong> record the cash you hand to a driver here. When you later record a driver
                expense — driver charges, accommodation, fuel — select the driver and tick “Paid from advance”, or click “Use advance” on an
                unpaid driver expense. The advance is drawn down oldest-first and only the expense amount counts in Profit &amp; loss. Use the
                edit form (“Release advance”) if you applied one by mistake.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- Modals */}
      {expenseModal && (
        <ExpenseModal
          expense={expenseModal.expense}
          prefill={expenseModal.prefill}
          categories={categories}
          drivers={drivers}
          carSuggestions={carSuggestions}
          today={today}
          onClose={() => setExpenseModal(null)}
          onSaved={handleExpenseSaved}
        />
      )}
      {markPaid && <MarkPaidModal expense={markPaid} today={today} onClose={() => setMarkPaid(null)} onSaved={handleMarkPaidSaved} />}
      {categoriesOpen && (
        <CategoriesModal
          onClose={() => setCategoriesOpen(false)}
          onChanged={() => {
            markChanged()
          }}
        />
      )}
      {recurringModal && (
        <RecurringModal
          template={recurringModal.template}
          categories={categories}
          drivers={drivers}
          carSuggestions={carSuggestions}
          today={today}
          onClose={() => setRecurringModal(null)}
          onSaved={() => {
            setRecurringModal(null)
            markChanged()
          }}
        />
      )}
      {driverModal && (
        <DriverModal
          driver={driverModal.driver}
          onClose={() => setDriverModal(null)}
          onSaved={() => {
            setDriverModal(null)
            markChanged()
          }}
        />
      )}
      {advanceModal && (
        <AdvanceModal
          drivers={drivers}
          defaultDriverId={advanceModal.driverId ?? null}
          today={today}
          onClose={() => setAdvanceModal(null)}
          onSaved={() => {
            setAdvanceModal(null)
            markChanged()
          }}
        />
      )}
    </div>
  )
}
