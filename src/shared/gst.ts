import { roundDiv, roundToRupee } from './money'

export interface BillTotals {
  subtotalPaise: number
  cgstRateBps: number
  sgstRateBps: number
  cgstPaise: number
  sgstPaise: number
  grossPaise: number
  roundOffPaise: number
  netTotalPaise: number
}

/**
 * Matches the Vidya Cabs bill format:
 *   taxable trip subtotal + CGST (2.5%) + SGST (2.5%) = gross, then net rounded to the nearest rupee.
 * CGST and SGST are each rounded to the nearest paisa independently.
 */
export function calculateBillTotals(subtotalPaise: number, cgstRateBps: number, sgstRateBps: number): BillTotals {
  if (!Number.isInteger(subtotalPaise) || subtotalPaise < 0) throw new Error('Subtotal must be a non-negative integer')
  const cgstPaise = roundDiv(subtotalPaise * cgstRateBps, 10000)
  const sgstPaise = roundDiv(subtotalPaise * sgstRateBps, 10000)
  const grossPaise = subtotalPaise + cgstPaise + sgstPaise
  const netTotalPaise = roundToRupee(grossPaise)
  return {
    subtotalPaise,
    cgstRateBps,
    sgstRateBps,
    cgstPaise,
    sgstPaise,
    grossPaise,
    roundOffPaise: netTotalPaise - grossPaise,
    netTotalPaise
  }
}
