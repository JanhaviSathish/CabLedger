import { useEffect, useState } from 'react'

/**
 * Waits for the bundled bill-sheet font (and the browser font set) to be ready,
 * then tells the main process that this hidden print window can be printed.
 */
export function usePrintReady(token: string, ready: boolean): void {
  useEffect(() => {
    if (!ready || !token) return
    let cancelled = false
    ;(async () => {
      try {
        await Promise.all([
          document.fonts.load("400 12px 'Courier Prime'"),
          document.fonts.load("700 12px 'Courier Prime'"),
          document.fonts.load("italic 400 12px 'Courier Prime'")
        ])
        await document.fonts.ready
      } catch {
        // Font loading errors should never block printing; Chromium falls back to a system monospace.
      }
      if (cancelled) return
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!cancelled) window.cabledger.print.ready(token)
        })
      })
    })()
    return () => {
      cancelled = true
    }
  }, [token, ready])
}

export function PrintError({ message }: { message: string }) {
  return (
    <div style={{ padding: 24, fontFamily: 'sans-serif', color: '#8d2922' }}>
      <strong>Could not prepare this print view.</strong>
      <div style={{ marginTop: 6 }}>{message}</div>
    </div>
  )
}

/** Small helper for print routes that load data asynchronously. */
export function usePrintData<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setData(null)
    setError(null)
    load()
      .then((value) => {
        if (alive) setData(value)
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { data, error }
}
