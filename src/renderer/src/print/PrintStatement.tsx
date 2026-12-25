import { useSearchParams } from 'react-router-dom'
import type { AppSettings, Statement } from '@shared/types'
import { api, unwrap } from '../lib/api'
import { StatementView } from '../components/StatementView'
import { PrintError, usePrintData, usePrintReady } from './usePrintReady'

interface PrintStatementData {
  statement: Statement
  business: AppSettings['business']
}

export default function PrintStatement() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const clientId = Number(params.get('clientId')) || 0
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''

  const { data, error } = usePrintData<PrintStatementData>(async () => {
    const [statement, boot] = await Promise.all([
      unwrap(api.statements.get({ clientId, from, to })),
      unwrap(api.app.bootstrap())
    ])
    return { statement, business: boot.settings.business }
  }, [clientId, from, to])

  usePrintReady(token, Boolean(data))

  if (error) return <PrintError message={error} />
  if (!data) return <div className="print-root" />

  return (
    <div className="print-root print-statement">
      <style>{`@page { size: A4; margin: 0; }`}</style>
      <StatementView statement={data.statement} business={data.business} variant="print" />
    </div>
  )
}
