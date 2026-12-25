import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { BillDetail } from '@shared/types'

/** Sample bill used only for the live preview in the print template editor. */
export function sampleBillDetail(): BillDetail {
  return {
    id: 0,
    billNo: '0060/2026-2027',
    billDate: '2026-11-05',
    fy: '2026-2027',
    seq: 60,
    clientId: 0,
    clientName: 'Ernst & Young LLP',
    status: 'issued',
    subtotalPaise: 371500,
    cgstRateBps: 250,
    sgstRateBps: 250,
    cgstPaise: 9288,
    sgstPaise: 9288,
    grossPaise: 390076,
    roundOffPaise: 24,
    netTotalPaise: 390100,
    amountWords: 'Rupees Three Thousand Nine Hundred One Only',
    dueDate: '2026-11-05',
    clientLines: ['MR. D. PARTHASARATHY', 'M/S. ERNST & YOUNG LLP', 'CHENNAI 600113'],
    notes: '',
    createdAt: '2026-11-05T10:00:00.000Z',
    cancelledAt: null,
    cancelReason: '',
    printCount: 0,
    paidPaise: 0,
    duePaise: 390100,
    derivedStatus: 'unpaid',
    itemCount: 2,
    items: [
      {
        id: 1,
        billId: 0,
        tripId: 1,
        lineNo: 1,
        tripDate: '2026-11-05',
        carNo: 'TN09CJ7557',
        orderFormNo: 'AD03169',
        particulars: '',
        baseAmountPaise: 180000
      },
      {
        id: 2,
        billId: 0,
        tripId: 2,
        lineNo: 2,
        tripDate: '2026-11-05',
        carNo: 'TN09CJ7557',
        orderFormNo: 'AD03173',
        particulars: '',
        baseAmountPaise: 191500
      }
    ],
    payments: [],
    clientSnapshot: {},
    businessSnapshot: { ...DEFAULT_SETTINGS.business }
  }
}
