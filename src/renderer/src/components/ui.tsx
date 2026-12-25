import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, X } from 'lucide-react'
import {
  hhmmToMinutes,
  kmX100ToInput,
  minutesToHhmm,
  parseKmToX100,
  parseRupeesToPaise,
  amountInputValue
} from '@shared/money'
import type { BillDerivedStatus } from '@shared/types'
import { STATUS_LABEL, STATUS_TONE } from '../lib/format'

/* ------------------------------------------------------------------ Modal */

export interface ModalProps {
  title: string
  sub?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  closeDisabled?: boolean
}

export function Modal({ title, sub, size = 'md', onClose, children, footer, closeDisabled }: ModalProps) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !closeDisabled) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeDisabled])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !closeDisabled) onClose()
      }}
    >
      <div
        className={`modal ${size === 'sm' ? 'modal-sm' : size === 'lg' ? 'modal-lg' : size === 'xl' ? 'modal-xl' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-header">
          <div>
            <h2>{title}</h2>
            {sub && <div className="sub">{sub}</div>}
          </div>
          <button type="button" className="modal-close" onClick={onClose} disabled={closeDisabled} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------- Page bits */

export interface Crumb {
  label: string
  to?: string
}

export function PageHeader({
  title,
  sub,
  crumbs,
  back,
  actions
}: {
  title: ReactNode
  sub?: ReactNode
  crumbs?: Crumb[]
  back?: { to: string; label: string }
  actions?: ReactNode
}) {
  return (
    <div>
      {crumbs && crumbs.length > 0 && (
        <div className="crumbs">
          {crumbs.map((c, i) => (
            <span key={i} className="row" style={{ gap: 7 }}>
              {i > 0 && <span className="sep">/</span>}
              {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
            </span>
          ))}
        </div>
      )}
      {back && (
        <Link to={back.to} className="back-link">
          <ArrowLeft size={14} /> {back.label}
        </Link>
      )}
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
    </div>
  )
}

export function StatusBadge({ status }: { status: BillDerivedStatus }) {
  return <span className={`badge badge-${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading-block">
      <span className="spinner" /> <span style={{ marginLeft: 8 }}>{label}</span>
    </div>
  )
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="empty-state">
      <div className="empty-icon" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}>
        <AlertTriangle />
      </div>
      <h3>Something went wrong</h3>
      <p>{message}</p>
      {onRetry && (
        <button className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  text,
  action
}: {
  icon: ReactNode
  title: string
  text?: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  )
}

export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null
  return <div className="form-error">{children}</div>
}

/* ------------------------------------------------------------ Reason modal */

export function ReasonModal({
  title,
  sub,
  label = 'Reason',
  placeholder = 'Explain why…',
  confirmLabel = 'Confirm',
  danger = true,
  busy = false,
  error,
  onClose,
  onConfirm
}: {
  title: string
  sub?: string
  label?: string
  placeholder?: string
  confirmLabel?: string
  danger?: boolean
  busy?: boolean
  error?: string | null
  onClose: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <Modal
      title={title}
      sub={sub}
      size="sm"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`}
            disabled={busy || !reason.trim()}
            onClick={() => onConfirm(reason.trim())}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <FormError>{error}</FormError>
      <div className="field">
        <label>{label}</label>
        <textarea
          autoFocus
          rows={3}
          value={reason}
          placeholder={placeholder}
          onChange={(e) => setReason(e.target.value)}
        />
        <div className="hint">This is stored in the audit trail.</div>
      </div>
    </Modal>
  )
}

/* --------------------------------------------------------------- Money/inputs */

export function MoneyField({
  label,
  valuePaise,
  onChange,
  required,
  hint,
  allowNegative = false,
  placeholder = '0.00',
  disabled = false,
  suffix
}: {
  label?: string
  valuePaise: number | null
  onChange: (paise: number | null) => void
  required?: boolean
  hint?: ReactNode
  allowNegative?: boolean
  placeholder?: string
  disabled?: boolean
  suffix?: string
}) {
  const [text, setText] = useState(() => amountInputValue(valuePaise))
  const lastEmitted = useRef<number | null>(valuePaise)

  useEffect(() => {
    if (valuePaise !== lastEmitted.current) {
      lastEmitted.current = valuePaise
      setText(amountInputValue(valuePaise))
    }
  }, [valuePaise])

  const parsed = parseRupeesToPaise(text)
  const invalid = text.trim() !== '' && (parsed === null || (!allowNegative && parsed < 0))

  return (
    <div className="field">
      {label && (
        <label>
          {label}
          {required && <span className="req">*</span>}
        </label>
      )}
      <div className="input-suffix">
        <input
          type="text"
          inputMode="decimal"
          value={text}
          placeholder={placeholder}
          disabled={disabled}
          className={invalid ? 'invalid' : undefined}
          onChange={(e) => {
            const next = e.target.value
            setText(next)
            const p = parseRupeesToPaise(next)
            lastEmitted.current = p
            onChange(p)
          }}
        />
        <span className="suffix">{suffix ?? '₹'}</span>
      </div>
      {hint && <div className="hint">{hint}</div>}
      {invalid && <div className="hint danger-text">Enter rupees and paise, e.g. 1800 or 1800.50</div>}
    </div>
  )
}

export function KmField({
  label,
  valueX100,
  onChange,
  required,
  hint,
  placeholder = '0',
  disabled = false
}: {
  label?: string
  valueX100: number | null
  onChange: (kmX100: number | null) => void
  required?: boolean
  hint?: ReactNode
  placeholder?: string
  disabled?: boolean
}) {
  const [text, setText] = useState(() => kmX100ToInput(valueX100))
  const lastEmitted = useRef<number | null>(valueX100)

  useEffect(() => {
    if (valueX100 !== lastEmitted.current) {
      lastEmitted.current = valueX100
      setText(kmX100ToInput(valueX100))
    }
  }, [valueX100])

  const parsed = parseKmToX100(text)
  const invalid = text.trim() !== '' && parsed === null
  return (
    <div className="field">
      {label && (
        <label>
          {label}
          {required && <span className="req">*</span>}
        </label>
      )}
      <div className="input-suffix">
        <input
          type="text"
          inputMode="decimal"
          value={text}
          placeholder={placeholder}
          disabled={disabled}
          className={invalid ? 'invalid' : undefined}
          onChange={(e) => {
            const next = e.target.value
            setText(next)
            const v = next.trim() === '' ? null : parseKmToX100(next)
            lastEmitted.current = v
            onChange(v)
          }}
        />
        <span className="suffix">km</span>
      </div>
      {invalid && <div className="hint danger-text">Enter kilometres, e.g. 80 or 82.5</div>}
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

export function TimeField({
  label,
  valueMinutes,
  onChange,
  hint
}: {
  label?: string
  valueMinutes: number
  onChange: (minutes: number | null) => void
  hint?: ReactNode
}) {
  const [text, setText] = useState(() => (valueMinutes > 0 ? minutesToHhmm(valueMinutes) : ''))
  const lastEmitted = useRef<number>(valueMinutes)

  useEffect(() => {
    if (valueMinutes !== lastEmitted.current) {
      lastEmitted.current = valueMinutes
      setText(valueMinutes > 0 ? minutesToHhmm(valueMinutes) : '')
    }
  }, [valueMinutes])

  const invalid = text.trim() !== '' && hhmmToMinutes(text) === null
  return (
    <div className="field">
      {label && <label>{label}</label>}
      <div className="input-suffix">
        <input
          type="text"
          value={text}
          placeholder="HH:MM"
          className={invalid ? 'invalid' : undefined}
          onChange={(e) => {
            const next = e.target.value
            setText(next)
            const mins = next.trim() === '' ? null : hhmmToMinutes(next)
            lastEmitted.current = mins ?? 0
            onChange(mins)
          }}
        />
        <span className="suffix">hh:mm</span>
      </div>
      {invalid && <div className="hint danger-text">Use HH:MM (e.g. 08:30) or decimal hours (e.g. 2.5)</div>}
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}
