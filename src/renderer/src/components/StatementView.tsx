import { formatDateTime, formatDMY, formatDateShort } from '@shared/date'
import { formatINR } from '@shared/money'
import type { AppSettings, Statement, StatementLine } from '@shared/types'

const PRINT_LINES_PER_PAGE = 24

function chunk<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [[]]
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function balanceCaption(paise: number): string {
  if (paise > 0) return 'Payable by client'
  if (paise < 0) return 'Advance held with us'
  return 'Nil'
}

function StatementHeader({
  statement,
  business,
  compact
}: {
  statement: Statement
  business: AppSettings['business']
  compact?: boolean
}) {
  const c = statement.client
  const address = [c.addressLine1, c.addressLine2, [c.city, c.pincode].filter(Boolean).join(' ')]
    .map((l) => l.trim())
    .filter(Boolean)
  return (
    <>
      <div className="statement-head">
        <div>
          <h1>{business.name}</h1>
          <div className="biz-line">
            {[business.tagline, business.addressLine1, business.addressLine2].filter(Boolean).map((line, i) => (
              <div key={i}>{line}</div>
            ))}
            {(business.phone || business.email) && (
              <div>{[business.phone && `Phone: ${business.phone}`, business.email && `E-mail: ${business.email}`].filter(Boolean).join(' · ')}</div>
            )}
            <div>
              {[
                business.pan && `PAN: ${business.pan}`,
                business.gstin && `GSTIN: ${business.gstin}`,
                c.state && `State: ${c.state}${c.stateCode ? ` (${c.stateCode})` : ''}`
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
        </div>
        <div className="statement-title">
          <div className="t">ACCOUNT STATEMENT</div>
          <div className="p">
            {formatDateShort(statement.from)} to {formatDateShort(statement.to)}
          </div>
          {!compact && <div className="p">Generated {formatDateTime(statement.generatedAt)}</div>}
        </div>
      </div>

      {!compact && (
        <div className="statement-parties">
          <div className="box">
            <h3>Statement for</h3>
            <div className="name">{c.name}</div>
            <div className="biz-line" style={{ color: '#555', fontSize: '9pt', lineHeight: 1.5 }}>
              {[c.contactPerson && `${c.salutation ? c.salutation + ' ' : ''}${c.contactPerson}`, ...address].filter(Boolean).map((line, i) => (
                <div key={i}>{line}</div>
              ))}
              {(c.gstin || c.phone) && <div>{[c.gstin && `GSTIN: ${c.gstin}`, c.phone].filter(Boolean).join(' · ')}</div>}
            </div>
          </div>
          <div className="box" style={{ textAlign: 'right', flex: '0 0 auto' }}>
            <h3>Account position</h3>
            <div className="name">{formatINR(statement.closingBalancePaise, { symbol: true })}</div>
            <div style={{ fontSize: '8.8pt', color: '#666', marginTop: 2 }}>{balanceCaption(statement.closingBalancePaise)}</div>
          </div>
        </div>
      )}
    </>
  )
}

function StatementTable({
  statement,
  lines,
  first,
  last
}: {
  statement: Statement
  lines: StatementLine[]
  first: boolean
  last: boolean
}) {
  return (
    <table className="statement-table">
      <thead>
        <tr>
          <th style={{ width: '13%' }}>Date</th>
          <th style={{ width: '40%' }}>Particulars</th>
          <th style={{ width: '15%' }}>Reference</th>
          <th className="num">Debit (₹)</th>
          <th className="num">Credit (₹)</th>
          <th className="num">Balance (₹)</th>
        </tr>
      </thead>
      <tbody>
        {first && (
          <tr className="opening">
            <td>{formatDMY(statement.from)}</td>
            <td>Opening balance</td>
            <td>—</td>
            <td className="num">—</td>
            <td className="num">—</td>
            <td className="num">{formatINR(statement.openingBalancePaise)}</td>
          </tr>
        )}
        {lines.map((line, i) => (
          <tr key={`${line.type}-${line.refNo}-${i}`}>
            <td style={{ whiteSpace: 'nowrap' }}>{formatDMY(line.date)}</td>
            <td>{line.description}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{line.refNo}</td>
            <td className="num">{line.debitPaise ? formatINR(line.debitPaise) : '—'}</td>
            <td className="num">{line.creditPaise ? formatINR(line.creditPaise) : '—'}</td>
            <td className="num">{formatINR(line.balancePaise)}</td>
          </tr>
        ))}
        {!first && lines.length === 0 && !last && (
          <tr>
            <td colSpan={6} style={{ textAlign: 'center', color: '#777' }}>
              —
            </td>
          </tr>
        )}
        {last && (
          <tr className="total">
            <td />
            <td>Closing balance as on {formatDMY(statement.to)}</td>
            <td />
            <td className="num">{formatINR(statement.totalBillsPaise)}</td>
            <td className="num">{formatINR(statement.totalPaymentsPaise)}</td>
            <td className="num">{formatINR(statement.closingBalancePaise)}</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

function StatementSummary({ statement, business }: { statement: Statement; business: AppSettings['business'] }) {
  return (
    <>
      <div className="statement-summary">
        <div className="box">
          <div className="row-between">
            <span>Opening balance</span>
            <strong>{formatINR(statement.openingBalancePaise, { symbol: true })}</strong>
          </div>
          <div className="row-between">
            <span>Add: Bills raised</span>
            <strong>{formatINR(statement.totalBillsPaise, { symbol: true })}</strong>
          </div>
          <div className="row-between">
            <span>Less: Payments received</span>
            <strong>{formatINR(statement.totalPaymentsPaise, { symbol: true })}</strong>
          </div>
          <div className="row-between big">
            <span>Closing balance</span>
            <strong>{formatINR(statement.closingBalancePaise, { symbol: true })}</strong>
          </div>
          <div style={{ textAlign: 'right', fontSize: '8.2pt', color: '#666', marginTop: 3 }}>{balanceCaption(statement.closingBalancePaise)}</div>
        </div>
      </div>
      <div className="statement-note">
        This is a statement of account, not a tax invoice. Bills listed above are issued GST invoices; cancelled bills and voided receipts are
        excluded. Payments are credited on the date received and are adjusted against the oldest unpaid bills first. Please report any difference
        within 7 days of receiving this statement.
      </div>
      <div className="statement-foot">
        <div>
          Generated by CabLedger on {formatDateTime(statement.generatedAt)}
          <br />
          For any queries, contact {business.phone || business.email || business.name}.
        </div>
        <div className="sign">For {business.name}</div>
      </div>
    </>
  )
}

export function StatementView({
  statement,
  business,
  variant
}: {
  statement: Statement
  business: AppSettings['business']
  variant: 'screen' | 'print'
}) {
  if (variant === 'screen') {
    return (
      <div className="statement-page statement-screen">
        <StatementHeader statement={statement} business={business} />
        <StatementTable statement={statement} lines={statement.lines} first last />
        <StatementSummary statement={statement} business={business} />
      </div>
    )
  }

  const chunks = chunk(statement.lines, PRINT_LINES_PER_PAGE)
  return (
    <>
      {chunks.map((lines, i) => {
        const first = i === 0
        const last = i === chunks.length - 1
        return (
          <div className="statement-page statement-print-page" key={i}>
            <StatementHeader statement={statement} business={business} compact={!first} />
            {!first && (
              <div style={{ fontSize: '8.5pt', color: '#666', marginBottom: 8 }}>
                {statement.client.name} · statement continued · page {i + 1} of {chunks.length}
              </div>
            )}
            <StatementTable statement={statement} lines={lines} first={first} last={last} />
            {last ? (
              <StatementSummary statement={statement} business={business} />
            ) : (
              <div className="statement-note">Continued on the next page…</div>
            )}
          </div>
        )
      })}
    </>
  )
}
