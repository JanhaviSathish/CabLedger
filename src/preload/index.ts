import { contextBridge, ipcRenderer } from 'electron'
import type { CabApi } from '@shared/api'

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

const api: CabApi = {
  app: {
    bootstrap: () => invoke('app:bootstrap'),
    dashboard: () => invoke('app:dashboard'),
    info: () => invoke('app:info')
  },
  clients: {
    list: (includeInactive) => invoke('clients:list', Boolean(includeInactive)),
    get: (id) => invoke('clients:get', id),
    save: (input) => invoke('clients:save', input),
    setActive: (id, active) => invoke('clients:setActive', id, active)
  },
  rates: {
    list: (filter) => invoke('rates:list', filter ?? {}),
    save: (input) => invoke('rates:save', input),
    delete: (id) => invoke('rates:delete', id)
  },
  cabTypes: {
    save: (input) => invoke('cabTypes:save', input)
  },
  tripTypes: {
    save: (input) => invoke('tripTypes:save', input)
  },
  trips: {
    list: (filter) => invoke('trips:list', filter ?? {}),
    get: (id) => invoke('trips:get', id),
    save: (input) => invoke('trips:save', input),
    delete: (id) => invoke('trips:delete', id)
  },
  bills: {
    list: (filter) => invoke('bills:list', filter ?? {}),
    get: (id) => invoke('bills:get', id),
    create: (input) => invoke('bills:create', input),
    cancel: (id, reason) => invoke('bills:cancel', id, reason)
  },
  payments: {
    list: (filter) => invoke('payments:list', filter ?? {}),
    openBills: (clientId) => invoke('payments:openBills', clientId),
    record: (input) => invoke('payments:record', input),
    void: (id, reason) => invoke('payments:void', id, reason)
  },
  statements: {
    get: (input) => invoke('statements:get', input)
  },
  reports: {
    get: (input) => invoke('reports:get', input)
  },
  expenses: {
    list: (filter) => invoke('expenses:list', filter ?? {}),
    get: (id) => invoke('expenses:get', id),
    save: (input) => invoke('expenses:save', input),
    delete: (id) => invoke('expenses:delete', id),
    markPaid: (input) => invoke('expenses:markPaid', input),
    applyAdvance: (id) => invoke('expenses:applyAdvance', id),
    releaseAdvance: (id) => invoke('expenses:releaseAdvance', id),
    summary: (filter) => invoke('expenses:summary', filter),
    categories: () => invoke('expenseCategories:list'),
    saveCategory: (input) => invoke('expenseCategories:save', input),
    vehicles: () => invoke('expenses:vehicles')
  },
  recurring: {
    list: () => invoke('recurring:list'),
    save: (input) => invoke('recurring:save', input),
    skip: (id) => invoke('recurring:skip', id),
    setActive: (id, active) => invoke('recurring:setActive', id, active),
    delete: (id) => invoke('recurring:delete', id)
  },
  drivers: {
    list: () => invoke('drivers:list'),
    save: (input) => invoke('drivers:save', input)
  },
  advances: {
    list: (filter) => invoke('advances:list', filter ?? {}),
    record: (input) => invoke('advances:record', input),
    delete: (id) => invoke('advances:delete', id)
  },
  finance: {
    income: (input) => invoke('finance:income', input),
    pnl: (input) => invoke('finance:pnl', input),
    dueBadge: () => invoke('finance:dueBadge')
  },
  settings: {
    save: (input) => invoke('settings:save', input),
    sequences: () => invoke('settings:sequences'),
    setSequence: (fy, nextSeq) => invoke('settings:setSequence', fy, nextSeq)
  },
  template: {
    get: () => invoke('template:get'),
    save: (layout) => invoke('template:save', layout),
    reset: () => invoke('template:reset')
  },
  profiles: {
    save: (input) => invoke('profiles:save', input),
    delete: (id) => invoke('profiles:delete', id),
    setDefault: (id) => invoke('profiles:setDefault', id)
  },
  backup: {
    now: () => invoke('backup:now'),
    restore: () => invoke('backup:restore'),
    openFolder: () => invoke('backup:openFolder')
  },
  data: {
    info: () => invoke('data:info'),
    chooseFolder: () => invoke('data:chooseFolder'),
    applyFolder: (folder, mode) => invoke('data:applyFolder', folder, mode),
    useDefault: () => invoke('data:useDefault')
  },
  print: {
    bill: (req) => invoke('print:bill', req),
    statement: (req) => invoke('print:statement', req),
    calibration: (req) => invoke('print:calibration', req),
    ready: (token) => ipcRenderer.send('print:ready', token)
  }
}

contextBridge.exposeInMainWorld('cabledger', api)
