import { Link, Outlet, useLocation } from 'react-router-dom'
import {
  BarChart3,
  Car,
  ChartNoAxesCombined,
  FileText,
  LayoutDashboard,
  Plus,
  Receipt,
  ReceiptText,
  Settings,
  Tag,
  TrendingUp,
  Users,
  Wallet
} from 'lucide-react'
import type { DueBadge } from '@shared/types'
import { useApp } from '../context/AppContext'
import { api, unwrap, useAsync } from '../lib/api'

const NAV: { label: string; items: { to: string; label: string; icon: typeof Car }[] }[] = [
  {
    label: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/clients', label: 'Clients', icon: Users },
      { to: '/trips', label: 'Trips', icon: Car }
    ]
  },
  {
    label: 'Billing',
    items: [
      { to: '/bills/new', label: 'New bill', icon: Plus },
      { to: '/bills', label: 'Bills', icon: FileText },
      { to: '/payments', label: 'Payments', icon: Wallet },
      { to: '/statements', label: 'Statements', icon: Receipt }
    ]
  },
  {
    label: 'Money',
    items: [
      { to: '/income', label: 'Income', icon: TrendingUp },
      { to: '/expenses', label: 'Expenses', icon: ReceiptText },
      { to: '/pnl', label: 'Profit & loss', icon: ChartNoAxesCombined }
    ]
  },
  {
    label: 'Setup',
    items: [
      { to: '/rates', label: 'Rate cards', icon: Tag },
      { to: '/reports', label: 'Reports', icon: BarChart3 },
      { to: '/settings', label: 'Settings', icon: Settings }
    ]
  }
]

function isActivePath(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/'
  if (to === '/bills/new') return pathname === '/bills/new'
  if (to === '/bills') return pathname === '/bills' || /^\/bills\/\d+/.test(pathname)
  return pathname === to || pathname.startsWith(to + '/')
}

export function Shell() {
  const { boot, dataRevision } = useApp()
  const { pathname } = useLocation()
  const b = boot.settings.business
  const badge = useAsync<DueBadge>(() => unwrap(api.finance.dueBadge()), [pathname, dataRevision])
  const due = badge.data

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">CL</div>
          <div>
            <div className="brand-name">CabLedger</div>
            <div className="brand-sub">{b.name || 'Billing for cab operators'}</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((section) => (
            <div key={section.label}>
              <div className="nav-label">{section.label}</div>
              {section.items.map((item) => {
                const Icon = item.icon
                const active = isActivePath(pathname, item.to)
                const showBadge = item.to === '/expenses' && due && due.total > 0
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`nav-item${active ? ' active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Icon />
                    <span>{item.label}</span>
                    {showBadge && (
                      <span
                        className={`nav-badge${due.overdueCount > 0 ? ' danger' : ''}`}
                        title={`${due.overdueCount} overdue · ${due.dueSoonCount} due in the next 7 days`}
                      >
                        {due.total}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="local-pill">
            <span className="local-dot" /> Works offline
          </div>
          <div>
            <strong>Next bill:</strong> {String(boot.currentSequence.nextSeq).padStart(4, '0')}/{boot.currentSequence.fy}
          </div>
          <div>Version {boot.version} · single-owner mode</div>
        </div>
      </aside>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  )
}
