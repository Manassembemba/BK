import React, { Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { AuthProvider } from './contexts/AuthContext'
import Layout from './components/Layout'
import ProtectedRoute from './components/ProtectedRoute'

const Placeholder = ({ name }: { name: string }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
    <h2 className="text-xl font-semibold text-gray-900">{name}</h2>
    <p className="mt-2 text-sm text-gray-500">Page en cours de développement.</p>
  </div>
)

function lazyWithFallback<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
  fallbackName: string
) {
  return React.lazy(() =>
    loader().catch(() => ({
      default: (() => <Placeholder name={fallbackName} />) as unknown as T,
    }))
  )
}

const LoginPage = lazyWithFallback(() => import('./pages/Login'), 'Connexion')
const Dashboard = lazyWithFallback(() => import('./pages/Dashboard'), 'Tableau de bord')
const CalendarPage = lazyWithFallback(() => import('./pages/calendar/CalendarPage'), 'Calendrier')

const ApartmentList = lazyWithFallback(() => import('./pages/apartments/ApartmentList'), 'Appartements')
const ApartmentForm = lazyWithFallback(() => import('./pages/apartments/ApartmentForm'), 'Formulaire Appartement')
const ApartmentDetail = lazyWithFallback(() => import('./pages/apartments/ApartmentDetail'), 'Détail Appartement')

const ReservationList = lazyWithFallback(() => import('./pages/reservations/ReservationList'), 'Réservations')
const ReservationForm = lazyWithFallback(() => import('./pages/reservations/ReservationForm'), 'Formulaire Réservation')
const ReservationDetail = lazyWithFallback(() => import('./pages/reservations/ReservationDetail'), 'Détail Réservation')

const ClientList = lazyWithFallback(() => import('./pages/clients/ClientList'), 'Clients')
const ClientForm = lazyWithFallback(() => import('./pages/clients/ClientForm'), 'Formulaire Client')
const ClientDetail = lazyWithFallback(() => import('./pages/clients/ClientDetail'), 'Détail Client')

const InvoiceList = lazyWithFallback(() => import('./pages/invoices/InvoiceList'), 'Factures')
const InvoiceDetail = lazyWithFallback(() => import('./pages/invoices/InvoiceDetail'), 'Détail Facture')

const PaymentList = lazyWithFallback(() => import('./pages/payments/PaymentList'), 'Paiements')
const CashRegistersPage = lazyWithFallback(() => import('./pages/cash/CashRegistersPage'), 'Caisses USD & CDF')
const DebtRecoveryPage = lazyWithFallback(() => import('./pages/recovery/DebtRecoveryPage'), 'Recouvrement des dettes')

const ReportsPage = lazyWithFallback(() => import('./pages/reports/ReportsPage'), 'Rapports')
const OccupationReport = lazyWithFallback(() => import('./pages/reports/OccupationReport'), "Rapport d'occupation")
const ReservationReport = lazyWithFallback(() => import('./pages/reports/ReservationReport'), 'Rapport des réservations')
const RevenueReport = lazyWithFallback(() => import('./pages/reports/RevenueReport'), 'Rapport de revenus')
const UnpaidReport = lazyWithFallback(() => import('./pages/reports/UnpaidReport'), 'Rapport des impayés')

const UserList = lazyWithFallback(() => import('./pages/users/UserList'), 'Utilisateurs')
const UserForm = lazyWithFallback(() => import('./pages/users/UserForm'), 'Formulaire Utilisateur')
const SettingsPage = lazyWithFallback(() => import('./pages/settings/SettingsPage'), 'Paramètres')
const PricingPage = lazyWithFallback(() => import('./pages/settings/PricingPage'), 'Tarification')
const AlertsPage = lazyWithFallback(() => import('./pages/alerts/AlertsPage'), 'Alertes')
const AuditLogsPage = lazyWithFallback(() => import('./pages/audit/AuditLogsPage'), "Journal d'audit")

const PageLoader = () => (
  <div className="flex items-center justify-center py-12">
    <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
  </div>
)

export function App() {
  return (
    <AuthProvider>
      <Toaster position="top-right" />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/calendar" element={<CalendarPage />} />

              <Route path="/apartments" element={<ApartmentList />} />
              <Route path="/apartments/:id" element={<ApartmentDetail />} />
              <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
                <Route path="/apartments/new" element={<ApartmentForm />} />
                <Route path="/apartments/:id/edit" element={<ApartmentForm />} />
              </Route>

              <Route path="/reservations" element={<ReservationList />} />
              <Route path="/reservations/new" element={<ReservationForm />} />
              <Route path="/reservations/:id" element={<ReservationDetail />} />
              <Route path="/reservations/:id/edit" element={<ReservationForm />} />

              <Route path="/clients" element={<ClientList />} />
              <Route path="/clients/new" element={<ClientForm />} />
              <Route path="/clients/:id" element={<ClientDetail />} />
              <Route path="/clients/:id/edit" element={<ClientForm />} />

              <Route path="/invoices" element={<InvoiceList />} />
              <Route path="/invoices/:id" element={<InvoiceDetail />} />

              <Route path="/payments" element={<PaymentList />} />
              <Route path="/cash" element={<CashRegistersPage />} />
              <Route path="/recovery" element={<DebtRecoveryPage />} />
              <Route path="/alerts" element={<AlertsPage />} />

              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/reports/occupation" element={<OccupationReport />} />
              <Route path="/reports/reservations" element={<ReservationReport />} />
              <Route path="/reports/revenue" element={<RevenueReport />} />
              <Route path="/reports/unpaid" element={<UnpaidReport />} />

              <Route element={<ProtectedRoute allowedRoles={['admin', 'responsable']} />}>
                <Route path="/audit-logs" element={<AuditLogsPage />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
                <Route path="/users" element={<UserList />} />
                <Route path="/users/new" element={<UserForm />} />
                <Route path="/pricing" element={<PricingPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  )
}

export default App
