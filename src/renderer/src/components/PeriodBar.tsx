import { useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { addDays, currentMonth, formatDateShort, fyRange, monthRange, startOfMonth } from '@shared/date'
import { FormError } from './ui'

export interface Period {
  from: string
  to: string
}

/** Shared period filter used by Income and Profit & loss: date inputs plus quick presets. */
export function PeriodBar({
  applied,
  today,
  currentFy,
  onApply
}: {
  applied: Period
  today: string
  currentFy: string
  onApply: (period: Period) => void
}) {
  const [from, setFrom] = useState(applied.from)
  const [to, setTo] = useState(applied.to)
  const [formError, setFormError] = useState<string | null>(null)
  const fy = fyRange(currentFy)
  const initialTo = today <= fy.to ? today : fy.to
  const dirty = from !== applied.from || to !== applied.to

  const presets = useMemo(() => {
    const [y, m] = currentMonth().split('-').map(Number)
    const prevMonthNumber = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
    const prevMonth = monthRange(prevMonthNumber)
    const lastFyYear = Number(currentFy.slice(0, 4)) - 1
    const lastFy = fyRange(`${lastFyYear}-${lastFyYear + 1}`)
    return [
      { label: 'This financial year', from: fy.from, to: initialTo },
      { label: 'This month', from: startOfMonth(today), to: today },
      { label: 'Last month', from: prevMonth.from, to: prevMonth.to },
      { label: 'Last 30 days', from: addDays(today, -29), to: today },
      { label: 'Last financial year', from: lastFy.from, to: lastFy.to }
    ]
  }, [currentFy, fy.from, initialTo, today])

  function applyPreset(p: Period) {
    setFrom(p.from)
    setTo(p.to)
    setFormError(null)
    onApply(p)
  }

  function run() {
    setFormError(null)
    if (!from || !to) {
      setFormError('Both the start and end dates are required')
      return
    }
    if (from > to) {
      setFormError('The start date must be on or before the end date')
      return
    }
    onApply({ from, to })
  }

  return (
    <div className="card mb-20">
      <div className="card-body">
        <FormError>{formError}</FormError>
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>From date</label>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value)
                setFormError(null)
              }}
            />
          </div>
          <div className="field">
            <label>To date</label>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value)
                setFormError(null)
              }}
            />
          </div>
          <button type="button" className="btn btn-primary" onClick={run}>
            <RefreshCw /> {dirty ? 'Update' : 'Refresh'}
          </button>
          <div className="grow" />
          <span className="small muted">
            Period <strong className="ink">{formatDateShort(applied.from)}</strong> to{' '}
            <strong className="ink">{formatDateShort(applied.to)}</strong>
          </span>
        </div>
        <div className="row wrap" style={{ gap: 7 }}>
          <span className="xsmall bold muted" style={{ letterSpacing: '0.07em', textTransform: 'uppercase', marginRight: 3 }}>
            Quick periods
          </span>
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              className={`btn btn-sm${applied.from === p.from && applied.to === p.to ? ' btn-dark' : ''}`}
              onClick={() => applyPreset(p)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
