import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppProvider } from './context/AppContext'
import { Shell } from './components/Shell'
import Dashboard from './pages/Dashboard'
import Clients from './pages/Clients'
import ClientDetail from './pages/ClientDetail'
import Trips from './pages/Trips'
import Rates from './pages/Rates'
import NewBill from './pages/NewBill'
import Bills from './pages/Bills'
import BillDetail from './pages/BillDetail'
import Payments from './pages/Payments'
import Statements from './pages/Statements'
import Reports from './pages/Reports'
import Income from './pages/Income'
import Expenses from './pages/Expenses'
import PnL from './pages/PnL'
import Settings from './pages/Settings'
import PrintBill from './print/PrintBill'
import PrintStatement from './print/PrintStatement'
import PrintCalibration from './print/PrintCalibration'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/print/bill/:id" element={<PrintBill />} />
        <Route path="/print/statement" element={<PrintStatement />} />
        <Route path="/print/calibration" element={<PrintCalibration />} />
        <Route
          path="/*"
          element={
            <AppProvider>
              <Routes>
                <Route element={<Shell />}>
                  <Route index element={<Dashboard />} />
                  <Route path="clients" element={<Clients />} />
                  <Route path="clients/:id" element={<ClientDetail />} />
                  <Route path="trips" element={<Trips />} />
                  <Route path="rates" element={<Rates />} />
                  <Route path="bills/new" element={<NewBill />} />
                  <Route path="bills" element={<Bills />} />
                  <Route path="bills/:id" element={<BillDetail />} />
                  <Route path="payments" element={<Payments />} />
                  <Route path="statements" element={<Statements />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="income" element={<Income />} />
                  <Route path="expenses" element={<Expenses />} />
                  <Route path="pnl" element={<PnL />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </AppProvider>
          }
        />
      </Routes>
    </HashRouter>
  )
}
