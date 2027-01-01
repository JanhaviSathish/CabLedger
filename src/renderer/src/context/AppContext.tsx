import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import type {
  AppSettings,
  BootstrapData,
  CabType,
  PrinterProfile,
  TemplateLayout,
  TripType
} from '@shared/types'
import { api, errMessage, unwrap } from '../lib/api'

type ToastTone = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  tone: ToastTone
  message: string
}

interface ToastApi {
  success: (message: string) => void
  error: (message: string) => void
  info: (message: string) => void
}

interface AppContextValue {
  boot: BootstrapData
  settings: AppSettings
  template: TemplateLayout
  profiles: PrinterProfile[]
  cabTypes: CabType[]
  tripTypes: TripType[]
  dataRevision: number
  refresh: () => Promise<void>
  markChanged: () => void
  reloadTemplate: () => Promise<void>
  reloadProfiles: () => Promise<void>
  toast: ToastApi
}

const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [boot, setBoot] = useState<BootstrapData | null>(null)
  const [bootError, setBootError] = useState<string | null>(null)
  const [dataRevision, setDataRevision] = useState(0)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextToastId = useRef(1)
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const pushToast = useCallback(
    (tone: ToastTone, message: string) => {
      const id = nextToastId.current++
      setToasts((list) => [...list.slice(-3), { id, tone, message }])
      const timer = setTimeout(() => dismissToast(id), tone === 'error' ? 8000 : 4500)
      timers.current.set(id, timer)
    },
    [dismissToast]
  )

  const toast = useMemo<ToastApi>(
    () => ({
      success: (message) => pushToast('success', message),
      error: (message) => pushToast('error', message),
      info: (message) => pushToast('info', message)
    }),
    [pushToast]
  )

  const refresh = useCallback(async () => {
    try {
      const data = await unwrap(api.app.bootstrap())
      setBoot(data)
      setBootError(null)
    } catch (err) {
      setBootError(errMessage(err))
    }
  }, [])

  useEffect(() => {
    void refresh()
    return () => {
      for (const timer of timers.current.values()) clearTimeout(timer)
    }
  }, [refresh])

  const markChanged = useCallback(() => {
    setDataRevision((n) => n + 1)
  }, [])

  const reloadTemplate = useCallback(async () => {
    const layout = await unwrap(api.template.get())
    setBoot((prev) => (prev ? { ...prev, template: layout } : prev))
  }, [])

  const reloadProfiles = useCallback(async () => {
    const data = await unwrap(api.app.bootstrap())
    setBoot((prev) => (prev ? { ...prev, profiles: data.profiles } : prev))
  }, [])

  if (!boot) {
    if (bootError) {
      return (
        <div className="boot-screen error">
          <div className="boot-mark" style={{ background: '#b1342c' }}>
            !
          </div>
          <div>
            <strong>CabLedger could not open its local database.</strong>
            <div style={{ marginTop: 6, fontSize: 13 }}>{bootError}</div>
          </div>
          <button className="btn btn-primary" onClick={() => void refresh()}>
            Try again
          </button>
        </div>
      )
    }
    return (
      <div className="boot-screen">
        <div className="boot-mark">CL</div>
        <div className="row" style={{ gap: 8 }}>
          <span className="spinner" /> Opening your ledger…
        </div>
      </div>
    )
  }

  const value: AppContextValue = {
    boot,
    settings: boot.settings,
    template: boot.template,
    profiles: boot.profiles,
    cabTypes: boot.cabTypes,
    tripTypes: boot.tripTypes,
    dataRevision,
    refresh,
    markChanged,
    reloadTemplate,
    reloadProfiles,
    toast
  }

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.tone === 'success' ? (
              <CheckCircle2 />
            ) : t.tone === 'error' ? (
              <AlertTriangle />
            ) : (
              <Info />
            )}
            <span>{t.message}</span>
            <button aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  )
}
