import { nowStamp } from '@shared/date'
import type { Client, ClientInput } from '@shared/types'
import type { DB } from '../db'
import { logAudit } from './audit'

interface ClientRow {
  id: number
  name: string
  contact_person: string
  salutation: string
  phone: string
  email: string
  address_line1: string
  address_line2: string
  city: string
  state: string
  state_code: string
  pincode: string
  gstin: string
  opening_balance_paise: number
  credit_days: number
  notes: string
  active: number
  created_at: string
  updated_at: string
  balance_paise?: number
  unbilled_count?: number
  unbilled_value_paise?: number
  last_bill_date?: string | null
}

function mapClient(r: ClientRow): Client {
  return {
    id: r.id,
    name: r.name,
    contactPerson: r.contact_person,
    salutation: r.salutation,
    phone: r.phone,
    email: r.email,
    addressLine1: r.address_line1,
    addressLine2: r.address_line2,
    city: r.city,
    state: r.state,
    stateCode: r.state_code,
    pincode: r.pincode,
    gstin: r.gstin,
    openingBalancePaise: r.opening_balance_paise,
    creditDays: r.credit_days,
    notes: r.notes,
    active: Boolean(r.active),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    balancePaise: r.balance_paise ?? 0,
    unbilledCount: r.unbilled_count ?? 0,
    unbilledValuePaise: r.unbilled_value_paise ?? 0,
    lastBillDate: r.last_bill_date ?? null
  }
}

const CLIENT_SELECT = `
  SELECT c.*,
    c.opening_balance_paise
      + COALESCE((SELECT SUM(b.net_total_paise) FROM bills b WHERE b.client_id = c.id AND b.status = 'issued'), 0)
      - COALESCE((SELECT SUM(p.amount_paise) FROM payments p WHERE p.client_id = c.id AND p.status = 'active'), 0)
      AS balance_paise,
    COALESCE((SELECT COUNT(*) FROM trips t WHERE t.client_id = c.id AND t.bill_id IS NULL), 0) AS unbilled_count,
    COALESCE((SELECT SUM(t.fare_paise) FROM trips t WHERE t.client_id = c.id AND t.bill_id IS NULL), 0) AS unbilled_value_paise,
    (SELECT MAX(b.bill_date) FROM bills b WHERE b.client_id = c.id AND b.status = 'issued') AS last_bill_date
  FROM clients c
`

export function listClients(db: DB, includeInactive = false): Client[] {
  const rows = db
    .prepare(`${CLIENT_SELECT} ${includeInactive ? '' : 'WHERE c.active = 1'} ORDER BY c.active DESC, c.name COLLATE NOCASE`)
    .all() as ClientRow[]
  return rows.map(mapClient)
}

export function getClient(db: DB, id: number): Client {
  const row = db.prepare(`${CLIENT_SELECT} WHERE c.id = ?`).get(id) as ClientRow | undefined
  if (!row) throw new Error('Client not found')
  return mapClient(row)
}

export function saveClient(db: DB, input: ClientInput): Client {
  const name = String(input.name ?? '').trim()
  if (!name) throw new Error('Client name is required')
  const gstin = String(input.gstin ?? '').trim().toUpperCase()
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) throw new Error('GSTIN should be 15 characters (letters and digits)')
  if (!Number.isInteger(input.openingBalancePaise)) throw new Error('Opening balance is invalid')
  if (Math.abs(input.openingBalancePaise) > 9_999_999_900) throw new Error('Opening balance is too large')
  if (!Number.isInteger(input.creditDays) || input.creditDays < 0 || input.creditDays > 365) {
    throw new Error('Credit days must be between 0 and 365')
  }
  const now = nowStamp()
  const data = {
    name,
    contact_person: String(input.contactPerson ?? '').trim(),
    salutation: String(input.salutation ?? '').trim(),
    phone: String(input.phone ?? '').trim(),
    email: String(input.email ?? '').trim(),
    address_line1: String(input.addressLine1 ?? '').trim(),
    address_line2: String(input.addressLine2 ?? '').trim(),
    city: String(input.city ?? '').trim(),
    state: String(input.state ?? '').trim(),
    state_code: String(input.stateCode ?? '').trim(),
    pincode: String(input.pincode ?? '').trim(),
    gstin,
    opening_balance_paise: input.openingBalancePaise,
    credit_days: input.creditDays,
    notes: String(input.notes ?? '').trim()
  }
  let id = input.id
  if (id) {
    const existing = db.prepare('SELECT id FROM clients WHERE id = ?').get(id)
    if (!existing) throw new Error('Client not found')
    db.prepare(
      `UPDATE clients SET name = @name, contact_person = @contact_person, salutation = @salutation, phone = @phone,
        email = @email, address_line1 = @address_line1, address_line2 = @address_line2, city = @city, state = @state,
        state_code = @state_code, pincode = @pincode, gstin = @gstin, opening_balance_paise = @opening_balance_paise,
        credit_days = @credit_days, notes = @notes, active = @active, updated_at = @updated_at WHERE id = @id`
    ).run({ ...data, active: input.active === false ? 0 : 1, updated_at: now, id })
    logAudit(db, 'client.updated', 'client', id, `Client “${name}” updated`)
  } else {
    const res = db
      .prepare(
        `INSERT INTO clients (name, contact_person, salutation, phone, email, address_line1, address_line2, city, state,
          state_code, pincode, gstin, opening_balance_paise, credit_days, notes, active, created_at, updated_at)
         VALUES (@name, @contact_person, @salutation, @phone, @email, @address_line1, @address_line2, @city, @state,
          @state_code, @pincode, @gstin, @opening_balance_paise, @credit_days, @notes, 1, @created_at, @updated_at)`
      )
      .run({ ...data, created_at: now, updated_at: now })
    id = Number(res.lastInsertRowid)
    logAudit(db, 'client.created', 'client', id, `Client “${name}” added`)
  }
  return getClient(db, id)
}

export function setClientActive(db: DB, id: number, active: boolean): Client {
  const client = getClient(db, id)
  db.prepare('UPDATE clients SET active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, nowStamp(), id)
  logAudit(db, active ? 'client.restored' : 'client.archived', 'client', id, `Client “${client.name}” ${active ? 'restored' : 'archived'}`)
  return getClient(db, id)
}

/**
 * Build the three pre-printed "To" lines from client details, matching the sample:
 *   MR. D. PARTHASARATHY
 *   M/S. ERNST & YOUNG LLP
 *   CHENNAI 600113
 * The lines are stored on the bill and can be edited before it is issued.
 */
export function buildClientLines(client: Pick<Client, 'name' | 'contactPerson' | 'salutation' | 'addressLine1' | 'addressLine2' | 'city' | 'pincode'>): string[] {
  const up = (s: string) => s.trim().toUpperCase()
  const cityLine = up([client.city, client.pincode].filter(Boolean).join(' ')) || up(client.addressLine1) || up(client.addressLine2)
  const lines: string[] = []
  const contact = up(client.contactPerson)
  const name = up(client.name)
  if (contact) {
    lines.push(up(`${client.salutation || 'Mr.'} ${contact}`))
    if (name && name !== contact) {
      lines.push(/^(M\/S\.?|MS\.?|MESSRS\.?)\s/i.test(name) ? name : `M/S. ${name}`)
      lines.push(cityLine)
    } else {
      lines.push(up(client.addressLine1))
      lines.push(cityLine || up(client.addressLine2))
    }
  } else {
    lines.push(/^(M\/S\.?|MS\.?|MESSRS\.?)\s/i.test(name) ? name : `M/S. ${name}`)
    lines.push(up(client.addressLine1))
    lines.push(cityLine)
  }
  return [lines[0] ?? '', lines[1] ?? '', lines[2] ?? '']
}
