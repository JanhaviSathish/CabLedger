import { useParams, useSearchParams } from 'react-router-dom'
import type { BillDetail, BillPrintMode, PrinterProfile, TemplateLayout } from '@shared/types'
import { api, unwrap } from '../lib/api'
import { BillPages } from '../components/BillSheet'
import { PrintError, usePrintData, usePrintReady } from './usePrintReady'

interface PrintBillData {
  bill: BillDetail
  layout: TemplateLayout
  profile: PrinterProfile | null
}

export default function PrintBill() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const mode: BillPrintMode = params.get('mode') === 'replica' ? 'replica' : 'overlay'
  const profileId = Number(params.get('profileId')) || 0

  const { data, error } = usePrintData<PrintBillData>(async () => {
    const [bill, layout] = await Promise.all([unwrap(api.bills.get(Number(id))), unwrap(api.template.get())])
    let profile: PrinterProfile | null = null
    if (profileId) {
      const boot = await unwrap(api.app.bootstrap())
      profile = boot.profiles.find((p) => p.id === profileId) ?? null
    }
    return { bill, layout, profile }
  }, [id, profileId])

  usePrintReady(token, Boolean(data))

  if (error) return <PrintError message={error} />
  if (!data) return <div className="print-root" />

  const { bill, layout, profile } = data
  return (
    <div className={`print-root print-bill-${mode}`}>
      <style>{`@page { size: ${layout.pageWidthMm}mm ${layout.pageHeightMm}mm; margin: 0; }`}</style>
      <BillPages bill={bill} layout={layout} mode={mode} profile={profile} />
    </div>
  )
}
