import type { AppSettings } from './types'

/** Pre-filled from the operator's existing bill book. Everything is editable in Settings. */
export const DEFAULT_SETTINGS: AppSettings = {
  business: {
    name: 'VIDYA CABS',
    tagline: '(Govt. Authorised Tourist Car Operators)',
    addressLine1: '"Ceebros Lakshmi", Flat - A, 3rd Floor,',
    addressLine2: 'New No. 19, Thirumurthy Street, T. Nagar, Chennai - 600 017.',
    phone: '94440 80810, 962565 77557, 98849 77557',
    email: 'seetharaman1311@yahoo.com',
    pan: 'ABCPS0144 G',
    gstin: '33ABCPS0144G1Z3',
    state: 'Tamil Nadu',
    stateCode: '33',
    bankName: 'ICICI Bank Ltd.',
    bankBranch: 'T. Nagar Bazullah Road Branch',
    accountNo: '602605002001',
    ifsc: 'ICIC0006026',
    accountType: 'Current Account',
    propLabel: 'Prop.',
    logoDataUrl: null
  },
  cgstRateBps: 250,
  sgstRateBps: 250,
  defaultCreditDays: 0,
  autoBackup: true
}

export const DEFAULT_CAB_TYPES = ['Etios', 'Innova Crysta']

export const DEFAULT_TRIP_TYPES = [
  'Local Package (8h / 80km)',
  'Outstation One-Way',
  'Outstation Round Trip',
  'Airport Transfer',
  'Hourly'
]

/** Choices for the extra-charge drop-down on a trip (kept as free text in the DB, so older entries stay valid). */
export const EXTRA_CHARGE_TYPES = ['Permit', 'Parking', 'Toll charges', 'Night halt', 'Driver batta'] as const

/** Seeded expense categories. Parking/tolls and permit/taxes are client-billed trip extras, not business costs. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Fuel',
  'Driver charges',
  'Driver accommodation',
  'Vehicle maintenance',
  'Challans & fines',
  'Insurance',
  'Other'
]

/** Last bill in the existing book is 0060/2026-2027, so the app continues from 0061. */
export const DEFAULT_STARTING_BILL_NUMBER = 61

export const APP_VERSION = '1.0.0'
