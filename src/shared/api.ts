import type {
  AppInfo,
  AppSettings,
  BackupResult,
  Bill,
  BillCreateInput,
  BillDetail,
  BootstrapData,
  CabType,
  CalibrationPrintRequest,
  Client,
  ClientInput,
  DashboardData,
  DataFolderApplyMode,
  DataFolderApplyResult,
  DataFolderPick,
  DataLocationInfo,
  DocumentPrintRequest,
  Driver,
  DriverAdvance,
  DriverAdvanceInput,
  DriverInput,
  DueBadge,
  Expense,
  ExpenseCategory,
  ExpenseCategoryInput,
  ExpenseFilter,
  ExpenseInput,
  ExpenseSummary,
  IncomeSummary,
  MarkExpensePaidInput,
  OpenBill,
  Payment,
  PaymentInput,
  PnLData,
  PrinterProfile,
  PrinterProfileInput,
  PrintJobResult,
  PrintRequest,
  Rate,
  RateInput,
  RecurringTemplate,
  RecurringTemplateInput,
  ReportsData,
  Result,
  Statement,
  TemplateLayout,
  Trip,
  TripInput,
  TripType,
  BillSequence
} from './types'

type R<T> = Promise<Result<T>>

export interface CabApi {
  app: {
    bootstrap(): R<BootstrapData>
    dashboard(): R<DashboardData>
    info(): R<AppInfo>
  }
  clients: {
    list(includeInactive?: boolean): R<Client[]>
    get(id: number): R<Client>
    save(input: ClientInput): R<Client>
    setActive(id: number, active: boolean): R<Client>
  }
  rates: {
    list(filter?: { clientId?: number | null }): R<Rate[]>
    save(input: RateInput): R<Rate>
    delete(id: number): R<null>
  }
  cabTypes: {
    save(input: { id?: number; name: string; notes?: string; active?: boolean }): R<CabType[]>
  }
  tripTypes: {
    save(input: { id?: number; name: string; active?: boolean }): R<TripType[]>
  }
  trips: {
    list(filter?: { clientId?: number | null; unbilledOnly?: boolean; search?: string; from?: string; to?: string; limit?: number }): R<Trip[]>
    get(id: number): R<Trip>
    save(input: TripInput): R<Trip>
    delete(id: number): R<null>
  }
  bills: {
    list(filter?: { clientId?: number | null; search?: string; limit?: number; excludeCancelled?: boolean }): R<Bill[]>
    get(id: number): R<BillDetail>
    create(input: BillCreateInput): R<BillDetail>
    cancel(id: number, reason: string): R<BillDetail>
  }
  payments: {
    list(filter?: { clientId?: number | null; limit?: number }): R<Payment[]>
    openBills(clientId: number): R<OpenBill[]>
    record(input: PaymentInput): R<Payment>
    void(id: number, reason: string): R<Payment>
  }
  statements: {
    get(input: { clientId: number; from: string; to: string }): R<Statement>
  }
  reports: {
    get(input: { from: string; to: string }): R<ReportsData>
  }
  expenses: {
    list(filter?: ExpenseFilter): R<Expense[]>
    get(id: number): R<Expense>
    save(input: ExpenseInput): R<Expense>
    delete(id: number): R<null>
    markPaid(input: MarkExpensePaidInput): R<Expense>
    applyAdvance(id: number): R<Expense>
    releaseAdvance(id: number): R<Expense>
    summary(filter: { from: string; to: string; categoryId?: number | null; carNo?: string }): R<ExpenseSummary>
    categories(): R<ExpenseCategory[]>
    saveCategory(input: ExpenseCategoryInput): R<ExpenseCategory>
    vehicles(): R<string[]>
  }
  recurring: {
    list(): R<RecurringTemplate[]>
    save(input: RecurringTemplateInput): R<RecurringTemplate>
    skip(id: number): R<RecurringTemplate>
    setActive(id: number, active: boolean): R<RecurringTemplate>
    delete(id: number): R<null>
  }
  drivers: {
    list(): R<Driver[]>
    save(input: DriverInput): R<Driver>
  }
  advances: {
    list(filter?: { driverId?: number | null }): R<DriverAdvance[]>
    record(input: DriverAdvanceInput): R<DriverAdvance>
    delete(id: number): R<null>
  }
  finance: {
    income(input: { from: string; to: string }): R<IncomeSummary>
    pnl(input: { from: string; to: string }): R<PnLData>
    dueBadge(): R<DueBadge>
  }
  settings: {
    save(input: AppSettings): R<AppSettings>
    sequences(): R<BillSequence[]>
    setSequence(fy: string, nextSeq: number): R<BillSequence[]>
  }
  template: {
    get(): R<TemplateLayout>
    save(layout: TemplateLayout): R<TemplateLayout>
    reset(): R<TemplateLayout>
  }
  profiles: {
    save(input: PrinterProfileInput): R<PrinterProfile>
    delete(id: number): R<null>
    setDefault(id: number): R<null>
  }
  backup: {
    now(): R<BackupResult>
    restore(): R<{ restored: boolean; path?: string }>
    openFolder(): R<null>
  }
  data: {
    info(): R<DataLocationInfo>
    chooseFolder(): R<DataFolderPick>
    applyFolder(folder: string, mode: DataFolderApplyMode): R<DataFolderApplyResult>
    useDefault(): R<DataFolderApplyResult>
  }
  print: {
    bill(req: PrintRequest): R<PrintJobResult>
    statement(req: DocumentPrintRequest): R<PrintJobResult>
    calibration(req: CalibrationPrintRequest): R<PrintJobResult>
    ready(token: string): void
  }
}

declare global {
  interface Window {
    cabledger: CabApi
  }
}
