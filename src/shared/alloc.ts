import type { OpenBill } from './types'

/** Allocate an amount across a client's open bills, oldest bill first. Shared by main and renderer. */
export function planAutoAllocation(openBills: OpenBill[], amountPaise: number): { billId: number; amountPaise: number }[] {
  let remaining = Math.max(0, Math.trunc(amountPaise))
  const out: { billId: number; amountPaise: number }[] = []
  const ordered = [...openBills].sort((a, b) => (a.billDate === b.billDate ? a.id - b.id : a.billDate.localeCompare(b.billDate)))
  for (const bill of ordered) {
    if (remaining <= 0) break
    const apply = Math.min(remaining, bill.duePaise)
    if (apply > 0) {
      out.push({ billId: bill.id, amountPaise: apply })
      remaining -= apply
    }
  }
  return out
}
