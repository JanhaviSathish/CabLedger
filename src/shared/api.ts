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
  DocumentPrintRequest,
  OpenBill,
  Payment,
  PaymentInput,
  PrinterProfile,
  PrinterProfileInput,
  PrintJobResult,
  PrintRequest,
  Rate,
  RateInput,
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
