// Shared domain types used by the main process, preload bridge and renderer.

export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export type PricingBasis = 'fixed' | 'package' | 'per_km' | 'per_hour'

export interface AppSettings {
  business: {
    name: string
    tagline: string
    addressLine1: string
    addressLine2: string
    phone: string
    email: string
    pan: string
    gstin: string
    state: string
    stateCode: string
    bankName: string
    bankBranch: string
    accountNo: string
    ifsc: string
    accountType: string
    propLabel: string
    logoDataUrl: string | null
  }
  cgstRateBps: number
  sgstRateBps: number
  defaultCreditDays: number
  autoBackup: boolean
}

export interface CabType {
  id: number
  name: string
  notes: string
  active: boolean
  sortOrder: number
  createdAt: string
}

export interface TripType {
  id: number
  name: string
  active: boolean
  sortOrder: number
}

export interface Rate {
  id: number
  cabTypeId: number
  tripTypeId: number
  clientId: number | null
  basis: PricingBasis
  baseFarePaise: number
  includedKmX100: number
  includedMinutes: number
  extraKmRatePaise: number
  extraHourRatePaise: number
  perKmRatePaise: number
  minKmPerDayX100: number
  perHourRatePaise: number
  minMinutes: number
  driverBataPaise: number
  nightChargePaise: number
  active: boolean
  updatedAt: string
  cabTypeName: string
  tripTypeName: string
  clientName: string | null
}

export interface RateInput {
  id?: number
  cabTypeId: number
  tripTypeId: number
  clientId?: number | null
  basis: PricingBasis
  baseFarePaise: number
  includedKmX100: number
  includedMinutes: number
  extraKmRatePaise: number
  extraHourRatePaise: number
  perKmRatePaise: number
  minKmPerDayX100: number
  perHourRatePaise: number
  minMinutes: number
  driverBataPaise: number
  nightChargePaise: number
  active?: boolean
}

export interface Client {
  id: number
  name: string
  contactPerson: string
  salutation: string
  phone: string
  email: string
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  stateCode: string
  pincode: string
  gstin: string
  openingBalancePaise: number
  creditDays: number
  notes: string
  active: boolean
  createdAt: string
  updatedAt: string
  balancePaise?: number
  unbilledCount?: number
  unbilledValuePaise?: number
  lastBillDate?: string | null
}

export interface ClientInput {
  id?: number
  name: string
  contactPerson: string
  salutation: string
  phone: string
  email: string
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  stateCode: string
  pincode: string
  gstin: string
  openingBalancePaise: number
  creditDays: number
  notes: string
  active?: boolean
}

export interface ClientDetail extends Client {
  bills: Bill[]
  trips: Trip[]
  payments: Payment[]
  rates: Rate[]
}

export interface FareLine {
  label: string
  detail?: string
  amountPaise: number
}

export interface FareBreakdown {
  lines: FareLine[]
  computedFarePaise: number
  extrasTotalPaise: number
  farePaise: number
  isOverride: boolean
}

export interface TripExtra {
  description: string
  amountPaise: number
}

export interface TripInput {
  id?: number
  clientId: number
  tripDate: string
  carNo: string
  orderFormNo: string
  cabTypeId: number
  tripTypeId: number
  rateId?: number | null
  days: number
  actualKmX100: number
  actualMinutes: number
  extras: TripExtra[]
  overrideFarePaise: number | null
  overrideReason: string
  notes: string
}

export interface Trip {
  id: number
  clientId: number
  clientName: string
  tripDate: string
  carNo: string
  orderFormNo: string
  cabTypeId: number
  cabTypeName: string
  tripTypeId: number
  tripTypeName: string
  rateId: number | null
  rateSource: 'client' | 'standard' | 'manual' | 'none'
  days: number
  actualKmX100: number
  actualMinutes: number
  extras: TripExtra[]
  rateSnapshot: RateSnapshot | null
  breakdown: FareBreakdown
  computedFarePaise: number
  overrideFarePaise: number | null
  overrideReason: string
  farePaise: number
  notes: string
  billId: number | null
  billNo: string | null
  createdAt: string
  updatedAt: string
}

export interface RateSnapshot {
  id: number | null
  cabTypeId: number
  cabTypeName: string
  tripTypeId: number
  tripTypeName: string
  basis: PricingBasis
  baseFarePaise: number
  includedKmX100: number
  includedMinutes: number
  extraKmRatePaise: number
  extraHourRatePaise: number
  perKmRatePaise: number
  minKmPerDayX100: number
  perHourRatePaise: number
  minMinutes: number
  driverBataPaise: number
  nightChargePaise: number
  source: 'client' | 'standard'
}

export type BillDerivedStatus = 'paid' | 'partial' | 'unpaid' | 'overdue' | 'cancelled'

export interface Bill {
  id: number
  billNo: string
  billDate: string
  fy: string
  seq: number
  clientId: number
  clientName: string
  status: 'issued' | 'cancelled'
  subtotalPaise: number
  cgstRateBps: number
  sgstRateBps: number
  cgstPaise: number
  sgstPaise: number
  grossPaise: number
  roundOffPaise: number
  netTotalPaise: number
  amountWords: string
  dueDate: string
  clientLines: string[]
  notes: string
  createdAt: string
  cancelledAt: string | null
  cancelReason: string
  printCount: number
  paidPaise: number
  duePaise: number
  derivedStatus: BillDerivedStatus
  itemCount: number
}

export interface BillItem {
  id: number
  billId: number
  tripId: number | null
  lineNo: number
  tripDate: string
  carNo: string
  orderFormNo: string
  particulars: string
  baseAmountPaise: number
}

export interface BillPaymentLine {
  paymentId: number
  receiptNo: string
  paymentDate: string
  method: string
  amountPaise: number
  allocatedToBillPaise: number
  status: 'active' | 'void'
}

export interface BillDetail extends Bill {
  items: BillItem[]
  payments: BillPaymentLine[]
  clientSnapshot: Record<string, unknown>
  businessSnapshot: Record<string, unknown>
}

export interface BillCreateInput {
  clientId: number
  billDate: string
  tripIds: number[]
  clientLines: string[]
  notes: string
}

export interface ClientSnapshot {
  id: number
  name: string
  contactPerson: string
  phone: string
  email: string
  gstin: string
  addressLines: string[]
  state: string
  stateCode: string
}

export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'card' | 'other'

export interface PaymentAllocationInput {
  billId: number
  amountPaise: number
}

export interface PaymentInput {
  clientId: number
  paymentDate: string
  amountPaise: number
  method: PaymentMethod
  reference: string
  notes: string
  allocations: PaymentAllocationInput[]
}

export interface PaymentAllocationView {
  billId: number
  billNo: string
  billDate: string
  amountPaise: number
}

export interface Payment {
  id: number
  receiptNo: string
  clientId: number
  clientName: string
  paymentDate: string
  amountPaise: number
  method: PaymentMethod
  reference: string
  notes: string
  status: 'active' | 'void'
  voidReason: string
  createdAt: string
  voidedAt: string | null
  allocatedPaise: number
  unallocatedPaise: number
  allocations: PaymentAllocationView[]
}

export interface OpenBill {
  id: number
  billNo: string
  billDate: string
  dueDate: string
  netTotalPaise: number
  paidPaise: number
  duePaise: number
}

export interface StatementLine {
  date: string
  type: 'bill' | 'payment'
  refNo: string
  description: string
  debitPaise: number
  creditPaise: number
  balancePaise: number
  billId?: number
  paymentId?: number
}

export interface Statement {
  client: Client
  from: string
  to: string
  openingBalancePaise: number
  closingBalancePaise: number
  totalBillsPaise: number
  totalPaymentsPaise: number
  lines: StatementLine[]
  generatedAt: string
}

export interface AgingRow {
  clientId: number
  clientName: string
  currentPaise: number
  d1To30Paise: number
  d31To60Paise: number
  d61To90Paise: number
  d90PlusPaise: number
  totalDuePaise: number
  advancePaise: number
  ledgerBalancePaise: number
}

export interface GstReportRow {
  billId: number
  billNo: string
  billDate: string
  clientName: string
  subtotalPaise: number
  cgstPaise: number
  sgstPaise: number
  roundOffPaise: number
  netTotalPaise: number
  status: 'issued' | 'cancelled'
}

export interface ReportsData {
  asOf: string
  from: string
  to: string
  aging: {
    rows: AgingRow[]
    totals: Omit<AgingRow, 'clientId' | 'clientName'>
  }
  gst: {
    rows: GstReportRow[]
    totals: {
      billsCount: number
      cancelledCount: number
      subtotalPaise: number
      cgstPaise: number
      sgstPaise: number
      roundOffPaise: number
      netTotalPaise: number
    }
  }
}

export interface AuditEntry {
  id: number
  at: string
  action: string
  entityType: string
  entityId: number | null
  summary: string
  details: string
}

export interface DashboardData {
  totalReceivablePaise: number
  totalOverduePaise: number
  totalAdvancePaise: number
  unbilledTripsCount: number
  unbilledValuePaise: number
  clientsCount: number
  activeRatesCount: number
  todayTripsCount: number
  monthBilledPaise: number
  monthCollectedPaise: number
  monthIncomePaise: number
  monthExpensesPaise: number
  monthNetProfitPaise: number
  driverAdvancesOutstandingPaise: number
  dueItems: DueItem[]
  overdueDuesCount: number
  dueSoonDuesCount: number
  recentBills: Bill[]
  recentPayments: Payment[]
  recentActivity: AuditEntry[]
  topDebtors: { clientId: number; clientName: string; balancePaise: number; overduePaise: number }[]
}

/* ------------------------------------------------------------ Income & expenses */

export type ExpenseMethod = PaymentMethod | 'advance'
export type ExpenseStatus = 'paid' | 'unpaid'
export type ExpenseDueState = 'paid' | 'overdue' | 'due_soon' | 'upcoming' | 'no_due' | 'paused'

export interface ExpenseCategory {
  id: number
  name: string
  sortOrder: number
  active: boolean
  createdAt: string
}

export interface ExpenseCategoryInput {
  id?: number
  name: string
  active?: boolean
}

export interface Expense {
  id: number
  expenseDate: string
  categoryId: number
  categoryName: string
  amountPaise: number
  payee: string
  description: string
  method: ExpenseMethod
  carNo: string
  driverId: number | null
  driverName: string | null
  status: ExpenseStatus
  paidDate: string | null
  dueDate: string | null
  notes: string
  templateId: number | null
  advancePaise: number
  cashPaise: number
  dueState: ExpenseDueState
  createdAt: string
  updatedAt: string
}

export interface ExpenseInput {
  id?: number
  expenseDate: string
  categoryId: number
  amountPaise: number
  payee: string
  description: string
  method: ExpenseMethod
  carNo: string
  driverId: number | null
  status: ExpenseStatus
  paidDate: string | null
  dueDate: string | null
  notes: string
  useAdvance?: boolean
  templateId?: number | null
}

export type ExpenseListStatus = 'all' | 'paid' | 'unpaid' | 'overdue' | 'due_soon'

export interface ExpenseFilter {
  from?: string
  to?: string
  categoryId?: number | null
  carNo?: string
  driverId?: number | null
  status?: ExpenseListStatus
  search?: string
}

export interface ExpenseSummary {
  from: string
  to: string
  count: number
  totalPaise: number
  paidPaise: number
  unpaidPaise: number
  overduePaise: number
  dueSoonPaise: number
  byVehicle: { carNo: string; amountPaise: number; count: number }[]
}

export interface MarkExpensePaidInput {
  id: number
  paidDate: string
  method: PaymentMethod
}

export type RecurringFrequency = 'weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'custom_months'

export interface RecurringTemplate {
  id: number
  name: string
  categoryId: number
  categoryName: string
  amountPaise: number
  carNo: string
  driverId: number | null
  driverName: string | null
  payee: string
  notes: string
  frequency: RecurringFrequency
  intervalMonths: number
  nextDueDate: string
  active: boolean
  lastRecordedDate: string | null
  dueState: ExpenseDueState
  createdAt: string
  updatedAt: string
}

export interface RecurringTemplateInput {
  id?: number
  name: string
  categoryId: number
  amountPaise: number
  carNo: string
  driverId: number | null
  payee: string
  notes: string
  frequency: RecurringFrequency
  intervalMonths: number
  nextDueDate: string
  active?: boolean
}

export interface Driver {
  id: number
  name: string
  phone: string
  active: boolean
  advancedPaise: number
  adjustedPaise: number
  outstandingPaise: number
  createdAt: string
}

export interface DriverInput {
  id?: number
  name: string
  phone: string
  active?: boolean
}

export interface DriverAdvance {
  id: number
  driverId: number
  driverName: string
  advanceDate: string
  amountPaise: number
  method: PaymentMethod
  note: string
  adjustedPaise: number
  outstandingPaise: number
  createdAt: string
}

export interface DriverAdvanceInput {
  driverId: number
  advanceDate: string
  amountPaise: number
  method: PaymentMethod
  note: string
}

export type DueKind = 'expense' | 'recurring'

export interface DueItem {
  kind: DueKind
  id: number
  title: string
  sub: string
  categoryName: string
  carNo: string
  amountPaise: number
  date: string | null
  dueState: ExpenseDueState
}

export interface DueBadge {
  overdueCount: number
  dueSoonCount: number
  total: number
}

export interface IncomeBillRow {
  billId: number
  billNo: string
  billDate: string
  clientId: number
  clientName: string
  subtotalPaise: number
  cgstPaise: number
  sgstPaise: number
  roundOffPaise: number
  netTotalPaise: number
  paidPaise: number
  balancePaise: number
  derivedStatus: BillDerivedStatus
}

export interface IncomeSummary {
  from: string
  to: string
  bills: IncomeBillRow[]
  totals: {
    billsCount: number
    cancelledCount: number
    billedExclGstPaise: number
    cgstPaise: number
    sgstPaise: number
    gstPaise: number
    roundOffPaise: number
    totalBilledPaise: number
    receivedInPeriodPaise: number
    outstandingOnBillsPaise: number
    outstandingTotalPaise: number
  }
  unbilledTripsCount: number
  unbilledValuePaise: number
}

export interface PnLCategoryRow {
  categoryId: number
  categoryName: string
  amountPaise: number
}

export interface PnLMonthRow {
  month: string
  incomePaise: number
  roundOffPaise: number
  totalIncomePaise: number
  expensesPaise: number
  netProfitPaise: number
}

export interface PnLData {
  from: string
  to: string
  income: {
    subtotalPaise: number
    roundOffPaise: number
    totalIncomePaise: number
    billsCount: number
  }
  expenses: {
    rows: PnLCategoryRow[]
    totalPaise: number
    unpaidPaise: number
    unpaidCount: number
  }
  netProfitPaise: number
  months: PnLMonthRow[]
  memo: {
    gstPaise: number
    unpaidExpensesPaise: number
    driverAdvancesOutstandingPaise: number
  }
}

export type TemplateAlign = 'left' | 'center' | 'right'

export type FieldBinding =
  | 'client.line1'
  | 'client.line2'
  | 'client.line3'
  | 'bill.no'
  | 'bill.date'
  | 'rule.subtotal'
  | 'totals.subtotal'
  | 'totals.cgstLabel'
  | 'totals.cgst'
  | 'totals.sgstLabel'
  | 'totals.sgst'
  | 'rule.tax'
  | 'totals.netLabel'
  | 'totals.net'
  | 'rule.net'
  | 'totals.words'
  | 'totals.thanks'
  | 'page.info'

export type FieldKind = 'text' | 'rule'

export interface TemplateField {
  id: string
  label: string
  kind: FieldKind
  binding: FieldBinding
  xMm: number
  yMm: number
  widthMm: number
  align: TemplateAlign
  fontSizePt: number
  bold: boolean
  printInOverlay: boolean
  ruleStyle?: 'dashed' | 'solid' | 'double'
}

export interface RowColumn {
  key: 'date' | 'carNo' | 'orderFormNo' | 'amount'
  label: string
  xMm: number
  widthMm: number
  align: TemplateAlign
  fontSizePt: number
  bold: boolean
}

export interface TemplateLayout {
  version: number
  pageWidthMm: number
  pageHeightMm: number
  fields: TemplateField[]
  rows: {
    startBaselineMm: number
    rowHeightMm: number
    maxRows: number
    columns: RowColumn[]
  }
  table: {
    xMm: number
    yMm: number
    widthMm: number
    heightMm: number
    headerHeightMm: number
    colWidthsMm: number[]
  }
  replica: {
    accent: string
  }
  referenceImageDataUrl?: string | null
}

export interface PrinterProfile {
  id: number
  name: string
  offsetXMm: number
  offsetYMm: number
  scaleXPercent: number
  scaleYPercent: number
  isDefault: boolean
  updatedAt: string
}

export interface PrinterProfileInput {
  id?: number
  name: string
  offsetXMm: number
  offsetYMm: number
  scaleXPercent: number
  scaleYPercent: number
  isDefault?: boolean
}

export type BillPrintMode = 'overlay' | 'replica'

export interface BillRenderRow {
  date: string
  carNo: string
  orderFormNo: string
  amountPaise: number
  particulars: string
}

export interface BillRenderData {
  billNo: string
  billDate: string
  clientLines: string[]
  rows: BillRenderRow[]
  subtotalPaise: number
  cgstRateBps: number
  sgstRateBps: number
  cgstPaise: number
  sgstPaise: number
  netTotalPaise: number
  amountWords: string
}

export interface BillSequence {
  fy: string
  nextSeq: number
  lastSeq: number
}

export interface BootstrapData {
  settings: AppSettings
  template: TemplateLayout
  profiles: PrinterProfile[]
  cabTypes: CabType[]
  tripTypes: TripType[]
  currentFy: string
  currentSequence: BillSequence
  today: string
  dataPath: string
  version: string
}

export interface BackupResult {
  path: string
  createdAt: string
}

export interface DataLocationInfo {
  dataDir: string
  defaultDataDir: string
  mode: 'default' | 'custom' | 'portable'
  isCustom: boolean
  isPortable: boolean
}

export interface LedgerFolderCounts {
  clients: number
  bills: number
  payments: number
  trips: number
  expenses: number
}

export interface LedgerFolderInspect {
  folder: string
  hasDatabase: boolean
  valid: boolean
  error: string | null
  counts: LedgerFolderCounts | null
}

export type DataFolderPick = { canceled: true } | ({ canceled: false } & LedgerFolderInspect)

export type DataFolderApplyMode = 'use' | 'copy'

export interface DataFolderApplyResult {
  restarting: boolean
}

export interface PrintJobResult {
  action: 'pdf' | 'print'
  path?: string
  printed?: boolean
  pages?: number
  canceled?: boolean
}

export interface PrintRequest {
  billId: number
  mode: BillPrintMode
  action: 'pdf' | 'print'
  profileId?: number | null
}

export interface DocumentPrintRequest {
  action: 'pdf' | 'print'
  clientId: number
  from: string
  to: string
}

export interface CalibrationPrintRequest {
  action: 'pdf' | 'print'
  profileId?: number | null
}

export interface AppInfo {
  version: string
  dataPath: string
  platform: string
}

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' }
]

export const BASIS_LABELS: Record<PricingBasis, string> = {
  fixed: 'Fixed fare',
  package: 'Package (hours / km)',
  per_km: 'Per km',
  per_hour: 'Per hour'
}
