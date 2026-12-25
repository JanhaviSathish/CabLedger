import type { BillDetail, BillRenderData, BillRenderRow } from './types'

export function billDetailToRenderData(bill: BillDetail): BillRenderData {
  const rows: BillRenderRow[] = bill.items.map((item) => ({
    date: item.tripDate,
    carNo: item.carNo,
    orderFormNo: item.orderFormNo,
    amountPaise: item.baseAmountPaise,
    particulars: item.particulars
  }))
  return {
    billNo: bill.billNo,
    billDate: bill.billDate,
    clientLines: bill.clientLines,
    rows,
    subtotalPaise: bill.subtotalPaise,
    cgstRateBps: bill.cgstRateBps,
    sgstRateBps: bill.sgstRateBps,
    cgstPaise: bill.cgstPaise,
    sgstPaise: bill.sgstPaise,
    netTotalPaise: bill.netTotalPaise,
    amountWords: bill.amountWords
  }
}
