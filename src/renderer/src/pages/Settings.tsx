import { useSearchParams } from 'react-router-dom'
import { Building, DatabaseBackup, Hash, LayoutTemplate, Printer } from 'lucide-react'
import { PageHeader } from '../components/ui'
import { BusinessSettings } from '../components/BusinessSettings'
import { NumberingSettings } from '../components/NumberingSettings'
import { TemplateEditor } from '../components/TemplateEditor'
import { PrinterSettings } from '../components/PrinterSettings'
import { BackupSettings } from '../components/BackupSettings'

type SettingsTab = 'business' | 'numbering' | 'template' | 'printers' | 'backup'

const TABS: { key: SettingsTab; label: string; icon: typeof Building }[] = [
  { key: 'business', label: 'Business & tax', icon: Building },
  { key: 'numbering', label: 'Numbering & lists', icon: Hash },
  { key: 'template', label: 'Print template & alignment', icon: LayoutTemplate },
  { key: 'printers', label: 'Printers & alignment', icon: Printer },
  { key: 'backup', label: 'Backup & data', icon: DatabaseBackup }
]

function isTab(value: string | null): value is SettingsTab {
  return value !== null && TABS.some((t) => t.key === value)
}

export default function Settings() {
  const [searchParams, setSearchParams] = useSearchParams()
  const raw = searchParams.get('tab')
  const tab: SettingsTab = isTab(raw) ? raw : 'business'

  function select(next: SettingsTab) {
    if (next === tab) return
    setSearchParams({ tab: next }, { replace: true })
  }

  return (
    <div className="page">
      <PageHeader
        title="Settings"
        sub="Your business details, tax rates, numbering, the bill print template, printer alignment and backups — all stored locally on this computer."
      />

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {TABS.map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.key}
                type="button"
                className={tab === t.key ? 'active' : ''}
                aria-current={tab === t.key ? 'page' : undefined}
                onClick={() => select(t.key)}
              >
                <Icon /> {t.label}
              </button>
            )
          })}
        </nav>

        <div>
          {tab === 'business' && <BusinessSettings />}
          {tab === 'numbering' && <NumberingSettings />}
          {tab === 'template' && <TemplateEditor />}
          {tab === 'printers' && <PrinterSettings />}
          {tab === 'backup' && <BackupSettings />}
        </div>
      </div>
    </div>
  )
}
