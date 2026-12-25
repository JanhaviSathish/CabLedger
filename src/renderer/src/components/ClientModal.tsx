import { useState, type FormEvent } from 'react'
import type { Client, ClientInput } from '@shared/types'
import { api, errMessage, unwrap } from '../lib/api'
import { previewClientLines } from '../lib/clientLines'
import { useApp } from '../context/AppContext'
import { FormError, Modal, MoneyField } from './ui'

const SALUTATIONS = ['Mr.', 'Mrs.', 'Ms.', 'Dr.']

export function ClientModal({
  client,
  onClose,
  onSaved
}: {
  client: Client | null
  onClose: () => void
  onSaved: (client: Client) => void
}) {
  const { settings, toast } = useApp()
  const [name, setName] = useState(client?.name ?? '')
  const [contactPerson, setContactPerson] = useState(client?.contactPerson ?? '')
  const [salutation, setSalutation] = useState(client?.salutation ?? 'Mr.')
  const [phone, setPhone] = useState(client?.phone ?? '')
  const [email, setEmail] = useState(client?.email ?? '')
  const [addressLine1, setAddressLine1] = useState(client?.addressLine1 ?? '')
  const [addressLine2, setAddressLine2] = useState(client?.addressLine2 ?? '')
  const [city, setCity] = useState(client?.city ?? '')
  const [stateName, setStateName] = useState(client?.state ?? settings.business.state ?? 'Tamil Nadu')
  const [stateCode, setStateCode] = useState(client?.stateCode ?? settings.business.stateCode ?? '33')
  const [pincode, setPincode] = useState(client?.pincode ?? '')
  const [gstin, setGstin] = useState(client?.gstin ?? '')
  const [openingBalancePaise, setOpeningBalancePaise] = useState<number | null>(
    client ? client.openingBalancePaise : 0
  )
  const [creditDays, setCreditDays] = useState(String(client?.creditDays ?? settings.defaultCreditDays))
  const [notes, setNotes] = useState(client?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const preview = previewClientLines({
    name,
    contactPerson,
    salutation,
    addressLine1,
    addressLine2,
    city,
    pincode
  })

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) {
      setError('Client name is required')
      return
    }
    const credit = Number(creditDays)
    if (!Number.isInteger(credit) || credit < 0 || credit > 365) {
      setError('Credit days must be a whole number between 0 and 365')
      return
    }
    const opening = openingBalancePaise ?? 0
    const input: ClientInput = {
      id: client?.id,
      name,
      contactPerson,
      salutation,
      phone,
      email,
      addressLine1,
      addressLine2,
      city,
      state: stateName,
      stateCode,
      pincode,
      gstin,
      openingBalancePaise: opening,
      creditDays: credit,
      notes,
      active: client ? client.active : true
    }
    setBusy(true)
    try {
      const saved = await unwrap(api.clients.save(input))
      toast.success(client ? `Client “${saved.name}” updated` : `Client “${saved.name}” added`)
      onSaved(saved)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={client ? 'Edit client' : 'Add client'}
      sub="The contact, company and city lines are printed on the bill’s “To” block."
      size="lg"
      onClose={busy ? () => undefined : onClose}
      closeDisabled={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="client-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : client ? 'Save changes' : 'Add client'}
          </button>
        </>
      }
    >
      <form id="client-form" onSubmit={handleSubmit}>
        <FormError>{error}</FormError>

        <div className="form-grid">
          <div className="field span-2">
            <label>
              Client / company name<span className="req">*</span>
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              placeholder="e.g. Ernst & Young LLP"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Salutation</label>
            <select value={salutation} onChange={(e) => setSalutation(e.target.value)}>
              {SALUTATIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Contact person</label>
            <input
              type="text"
              value={contactPerson}
              placeholder="e.g. D. Parthasarathy"
              onChange={(e) => setContactPerson(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Phone</label>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="field">
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>

        <div className="form-section-title">Billing address</div>
        <div className="form-grid">
          <div className="field span-2">
            <label>Address line 1</label>
            <input type="text" value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} />
          </div>
          <div className="field span-2">
            <label>Address line 2</label>
            <input type="text" value={addressLine2} onChange={(e) => setAddressLine2(e.target.value)} />
          </div>
          <div className="field">
            <label>City</label>
            <input type="text" value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div className="field">
            <label>PIN code</label>
            <input type="text" value={pincode} onChange={(e) => setPincode(e.target.value)} />
          </div>
          <div className="field">
            <label>State</label>
            <input type="text" value={stateName} onChange={(e) => setStateName(e.target.value)} />
          </div>
          <div className="field">
            <label>State code</label>
            <input type="text" value={stateCode} onChange={(e) => setStateCode(e.target.value)} />
          </div>
          <div className="field span-2">
            <label>GSTIN (optional)</label>
            <input
              type="text"
              value={gstin}
              maxLength={15}
              placeholder="15-character GSTIN"
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
            />
          </div>
        </div>

        <div className="form-section-title">Account &amp; billing terms</div>
        <div className="form-grid cols-3">
          <MoneyField
            label="Opening balance"
            valuePaise={openingBalancePaise}
            onChange={setOpeningBalancePaise}
            allowNegative
            hint="Owed by client = positive. Advance held = negative."
          />
          <div className="field">
            <label>Credit days</label>
            <input type="number" min={0} max={365} value={creditDays} onChange={(e) => setCreditDays(e.target.value)} />
            <div className="hint">Used to calculate the bill due date.</div>
          </div>
          <div className="field">
            <label>Notes</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>

        <div className="form-section-title">Printed “To” lines preview</div>
        <div className="trip-total-box" style={{ background: 'var(--panel-2)', borderColor: 'var(--line)' }}>
          {preview.map((line, i) => (
            <div key={i} className="mono" style={{ fontSize: 13.5, fontWeight: 700, letterSpacing: '0.01em', lineHeight: 1.7 }}>
              {line || <span className="muted" style={{ fontWeight: 400 }}>—</span>}
            </div>
          ))}
          <div className="snapshot-note mt-8">
            You can still fine-tune these three lines on each bill before issuing it.
          </div>
        </div>
      </form>
    </Modal>
  )
}
