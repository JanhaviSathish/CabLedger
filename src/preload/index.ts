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
  print: {
    bill: (req) => invoke('print:bill', req),
    statement: (req) => invoke('print:statement', req),
    calibration: (req) => invoke('print:calibration', req),
    ready: (token) => ipcRenderer.send('print:ready', token)
  }
}

contextBridge.exposeInMainWorld('cabledger', api)
