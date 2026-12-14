import React, { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  Building2,
  LayoutDashboard,
  CalendarDays,
  DoorOpen,
  BookOpen,
  Users,
  FileText,
  Banknote,
  Wallet,
  HandCoins,
  BarChart3,
  Bell,
  History,
  UserCog,
  Settings,
  Tag,
  Plus,
  LogOut,
  Menu,
  X,
  User as UserIcon,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'

export const Layout: React.FC = () => {
  const { profile, user, signOut } = useAuth()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [alertsCount, setAlertsCount] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    const fetchAlertsCount = async () => {
      const { count } = await supabase
        .from('alerts')
        .select('*', { count: 'exact', head: true })
        .eq('is_resolved', false)
      setAlertsCount(count ?? 0)
    }

    fetchAlertsCount()
    const channel = supabase
      .channel('layout-alerts-count')
      .on(
        'postgres_changes',
        { event: '*', schema: 'gestappart', table: 'alerts' },
        () => {
          fetchAlertsCount()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const navLinks = [
    { name: 'Tableau de bord', to: '/', icon: LayoutDashboard },
    { name: 'Calendrier', to: '/calendar', icon: CalendarDays },
    { name: 'Appartements', to: '/apartments', icon: DoorOpen },
    { name: 'Réservations', to: '/reservations', icon: BookOpen },
    { name: 'Clients', to: '/clients', icon: Users },
    { name: 'Factures', to: '/invoices', icon: FileText },
    { name: 'Paiements', to: '/payments', icon: Banknote },
    { name: 'Caisses USD/CDF', to: '/cash', icon: Wallet },
    { name: 'Recouvrement', to: '/recovery', icon: HandCoins },
    { name: 'Alertes', to: '/alerts', icon: Bell },
    { name: 'Rapports', to: '/reports', icon: BarChart3 },
  ]

  const isManagerOrAdmin = profile?.role === 'admin' || profile?.role === 'responsable'

  const adminLinks = [
    { name: "Journal d'audit", to: '/audit-logs', icon: History, roles: ['admin', 'responsable'] },
    { name: 'Tarification', to: '/pricing', icon: Tag, roles: ['admin'] },
    { name: 'Utilisateurs', to: '/users', icon: UserCog, roles: ['admin'] },
    { name: 'Paramètres', to: '/settings', icon: Settings, roles: ['admin'] },
  ]

  const visibleAdminLinks = adminLinks.filter((item) =>
    profile?.role ? item.roles.includes(profile.role) : false
  )

  const navItemClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 px-4 py-3 rounded-md text-sm font-medium transition-colors ${
      isActive
        ? 'bg-slate-700 text-white border-l-4 border-blue-500 font-semibold'
        : 'text-slate-300 hover:bg-slate-700 hover:text-white'
    }`

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-900 text-white">
      {/* Brand header */}
      <div className="flex items-center gap-3 px-6 py-5 border-b border-slate-800">
        <div className="p-2 bg-blue-600 rounded-xl text-white shadow-sm shadow-blue-500/30">
          <Building2 className="w-6 h-6" />
        </div>
        <div>
          <span className="text-xl font-bold tracking-tight text-white">BK HOUSE</span>
          <span className="block text-xs text-amber-400/90 font-medium">Résidence &amp; Séjours</span>
        </div>
      </div>

      {/* Nav Links */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
        <Link
          to="/reservations/new"
          onClick={() => setMobileMenuOpen(false)}
          className="mb-4 flex items-center justify-center gap-2 w-full px-3 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl shadow-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Nouvelle réservation</span>
        </Link>

        <div className="text-xs font-semibold text-slate-400 px-3 uppercase tracking-wider mb-2">
          Navigation
        </div>
        {navLinks.map((item) => {
          const Icon = item.icon
          const showAlertBadge = item.to === '/alerts' && alertsCount > 0
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileMenuOpen(false)}
              className={navItemClass}
            >
              <Icon className="w-5 h-5 flex-shrink-0" />
              <span className="flex-1">{item.name}</span>
              {showAlertBadge && (
                <span className="ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[11px] font-bold rounded-full bg-rose-500 text-white">
                  {alertsCount}
                </span>
              )}
            </NavLink>
          )
        })}

        {isManagerOrAdmin && visibleAdminLinks.length > 0 && (
          <>
            <div className="pt-4 mt-4 border-t border-slate-700">
              <div className="text-xs font-semibold text-slate-400 px-3 uppercase tracking-wider mb-2">
                Contrôle &amp; Admin
              </div>
              {visibleAdminLinks.map((item) => {
                const Icon = item.icon
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={navItemClass}
                  >
                    <Icon className="w-5 h-5 flex-shrink-0" />
                    <span>{item.name}</span>
                  </NavLink>
                )
              })}
            </div>
          </>
        )}
      </div>

      {/* User profile and logout */}
      <div className="p-4 border-t border-slate-700 bg-slate-900/50">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-blue-400 font-semibold">
            {profile?.full_name ? profile.full_name[0].toUpperCase() : <UserIcon className="w-5 h-5" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">
              {profile?.full_name || user?.email || 'Utilisateur'}
            </p>
            <p className="text-xs text-slate-400 truncate">
              {profile?.role === 'admin'
                ? 'Administrateur'
                : profile?.role === 'responsable'
                ? 'Responsable'
                : profile?.role === 'receptionniste'
                ? 'Réceptionniste'
                : 'Connecté'}
            </p>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm text-red-400 hover:text-red-300 hover:bg-red-950/30 rounded-md transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col md:flex-row">
      {/* Mobile top bar */}
      <div className="md:hidden print:hidden sticky top-0 z-40 flex items-center justify-between bg-slate-900 text-white px-4 py-3 border-b border-slate-800 shadow-sm">
        <div className="flex items-center gap-2">
          <Building2 className="w-6 h-6 text-blue-500" />
          <span className="font-bold text-lg">BK HOUSE</span>
        </div>
        <button
          type="button"
          aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile sidebar overlay */}
      {mobileMenuOpen && (
        <div className="md:hidden print:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85%] h-full z-10">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Desktop fixed sidebar */}
      <div className="hidden md:block print:hidden fixed inset-y-0 left-0 w-64 z-30">
        {sidebarContent}
      </div>

      {/* Main content area */}
      <main className="flex-1 md:ml-64 print:ml-0 min-h-screen bg-gray-50 print:bg-white p-4 pb-24 md:p-6 md:pb-6 print:p-0 overflow-y-auto">
        <Outlet />
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigation rapide mobile"
        className="md:hidden print:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-gray-200 shadow-lg grid grid-cols-5"
      >
        {[
          { name: 'Accueil', to: '/', icon: LayoutDashboard, end: true },
          { name: 'Calendrier', to: '/calendar', icon: CalendarDays },
          { name: 'Séjours', to: '/reservations', icon: BookOpen },
          { name: 'Paiements', to: '/payments', icon: Banknote },
        ].map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-2 min-h-[56px] text-[11px] font-medium transition-colors ${
                  isActive ? 'text-blue-600' : 'text-gray-500 hover:text-gray-900'
                }`
              }
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span className="truncate max-w-full px-1">{item.name}</span>
            </NavLink>
          )
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center py-2 min-h-[56px] text-[11px] font-medium text-gray-500 hover:text-gray-900"
        >
          <Menu className="w-5 h-5 mb-0.5" />
          <span>Plus</span>
        </button>
      </nav>
    </div>
  )
}

export default Layout
