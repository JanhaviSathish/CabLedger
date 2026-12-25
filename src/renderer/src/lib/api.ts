import { useCallback, useEffect, useRef, useState } from 'react'
import type { Result } from '@shared/types'

export const api = window.cabledger

/** Unwrap the main process Result envelope, turning failures into thrown Errors. */
export async function unwrap<T>(promise: Promise<Result<T>>): Promise<T> {
  const res = await promise
  if (!res.ok) throw new Error(res.error)
  return res.data
}

export function errMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  return 'Something went wrong. Please try again.'
}

export interface AsyncState<T> {
  data: T | null
  loading: boolean
  error: string | null
  reload: () => void
  setData: (value: T | null) => void
}

/** Small data-loading hook with race protection and a manual reload. */
export function useAsync<T>(
  loader: () => Promise<T>,
  deps: unknown[],
  options: { enabled?: boolean; keepPrevious?: boolean } = {}
): AsyncState<T> {
  const enabled = options.enabled !== false
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState<boolean>(enabled)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const loaderRef = useRef(loader)
  loaderRef.current = loader

  const load = useCallback(() => {
    if (!enabled) {
      setLoading(false)
      return
    }
    const my = ++seq.current
    setLoading(true)
    setError(null)
    loaderRef
      .current()
      .then((value) => {
        if (my !== seq.current) return
        setData(value)
        setLoading(false)
      })
      .catch((err) => {
        if (my !== seq.current) return
        setError(errMessage(err))
        setLoading(false)
      })
  }, [enabled])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, ...deps])

  return { data, loading, error, reload: load, setData }
}

export function downloadCsv(filename: string, rows: (string | number)[][]): void {
  const escape = (value: string | number) => {
    const text = String(value ?? '')
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const csv = '\ufeff' + rows.map((r) => r.map(escape).join(',')).join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function openBillPdfPreviewPath(path: string): void {
  // Reserved for future "open PDF" actions; currently paths are shown in a toast.
  void path
}
