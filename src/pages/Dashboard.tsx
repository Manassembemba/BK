import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, startOfDay, endOfDay } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import {
  Building2,
  CalendarCheck,
  CalendarClock,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../lib/supabase'
import { Alert, Reservation } from '../lib/types'
import { useAuth } from '../contexts/AuthContext'
import { checkOverduePayments, expireStalePendingReservations } from '../services/reservations'
import PageHeader from '../components/ui/PageHeader'
import StatsCard from '../components/ui/StatsCard'
import StatusBadge from '../components/ui/StatusBadge'

const alertTypeLabels: Record<string, { label: string; color: string }> = {
  overdue_payment: { label: 'Impayé', color: 'bg-red-100 text-red-800 border-red-200' },
  conflict: { label: 'Conflit', color: 'bg-orange-100 text-orange-800 border-orange-200' },
  late_checkout: { label: 'Départ tardif', color: 'bg-yellow-100 text-yellow-800 border-yellow-200' },
}

export const Dashboard: React.FC = () => {
  const { profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [availableApartments, setAvailableApartments] = useState(0)
  const [inProgressCount, setInProgressCount] = useState(0)
  const [arrivalsTodayCount, setArrivalsTodayCount] = useState(0)
  const [unresolvedAlertsCount, setUnresolvedAlertsCount] = useState(0)
  const [upcomingReservations, setUpcomingReservations] = useState<Reservation[]>([])
  const [pendingReservations, setPendingReservations] = useState<Reservation[]>([])
  const [recentAlerts, setRecentAlerts] = useState<Alert[]>([])

  const fetchDashboardData = async () => {
    try {
      setLoading(true)
      await expireStalePendingReservations()
      await checkOverduePayments()
      const now = new Date()
      const todayStart = startOfDay(now).toISOString()
      const todayEnd = endOfDay(now).toISOString()

      const [
        apartmentsRes,
        activeTodayRes,
        inProgressRes,
        arrivalsTodayRes,
        alertsCountRes,
        upcomingRes,
        pendingRes,
        recentAlertsRes,
      ] = await Promise.all([
        supabase.from('apartments').select('id').eq('status', 'available'),
        supabase
          .from('reservations')
          .select('apartment_id')
          .in('status', ['pending', 'confirmed', 'in_progress'])
          .lte('check_in_planned', todayEnd)
          .gte('check_out_planned', todayStart),
        supabase
          .from('reservations')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'in_progress'),
        supabase
          .from('reservations')
          .select('*', { count: 'exact', head: true })
          .in('status', ['confirmed', 'pending'])
          .gte('check_in_planned', todayStart)
          .lte('check_in_planned', todayEnd),
        supabase
          .from('alerts')
          .select('*', { count: 'exact', head: true })
          .eq('is_resolved', false),
        supabase
          .from('reservations')
          .select('*, apartment:apartments(name), client:clients(full_name)')
          .in('status', ['confirmed', 'in_progress'])
          .order('check_in_planned', { ascending: true })
          .limit(10),
        supabase
          .from('reservations')
          .select('*, apartment:apartments(name), client:clients(full_name)')
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(10),
        supabase
          .from('alerts')
          .select('*, reservation:reservations(id, reservation_number)')
          .eq('is_resolved', false)
          .order('created_at', { ascending: false })
          .limit(5),
      ])

      const totalAvailableApts = apartmentsRes.data?.length ?? 0
      const occupiedIds = new Set((activeTodayRes.data ?? []).map((r) => r.apartment_id))
      setAvailableApartments(Math.max(0, totalAvailableApts - occupiedIds.size))
      setInProgressCount(inProgressRes.count ?? 0)
      setArrivalsTodayCount(arrivalsTodayRes.count ?? 0)
      setUnresolvedAlertsCount(alertsCountRes.count ?? 0)
      setUpcomingReservations((upcomingRes.data as Reservation[]) ?? [])
      setPendingReservations((pendingRes.data as Reservation[]) ?? [])
      setRecentAlerts((recentAlertsRes.data as Alert[]) ?? [])
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors du chargement du tableau de bord')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchDashboardData()

    const channel = supabase
      .channel('dashboard-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'gestappart', table: 'reservations' },
        () => {
          fetchDashboardData()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'gestappart', table: 'alerts' },
        () => {
          fetchDashboardData()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const handleResolveAlert = async (alertId: number) => {
    try {
      const { error } = await supabase
        .from('alerts')
        .update({
          is_resolved: true,
          resolved_by: profile?.id ?? null,
          resolved_at: new Date().toISOString(),
        })
        .eq('id', alertId)

      if (error) throw error
      toast.success('Alerte résolue')
      fetchDashboardData()
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors de la résolution')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tableau de bord"
        subtitle={`Vue d'ensemble au ${format(new Date(), 'EEEE d MMMM yyyy', { locale: fr })}`}
        actions={
          <Link
            to="/reservations/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors"
          >
            Nouvelle réservation
          </Link>
        }
      />

      {/* Top Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          icon={Building2}
          label="Appartements disponibles"
          value={loading ? '...' : availableApartments}
          color="green"
          to="/apartments"
        />
        <StatsCard
          icon={CalendarCheck}
          label="Réservations en cours"
          value={loading ? '...' : inProgressCount}
          color="purple"
          to="/reservations"
        />
        <StatsCard
          icon={CalendarClock}
          label="Arrivées aujourd'hui"
          value={loading ? '...' : arrivalsTodayCount}
          color="blue"
          to="/calendar"
        />
        <StatsCard
          icon={AlertTriangle}
          label="Alertes impayés"
          value={loading ? '...' : unresolvedAlertsCount}
          color="red"
          to="/reports/unpaid"
        />
      </div>

      {/* Middle 2 columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Arrivées / Départs à venir */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
            <h2 className="text-base font-semibold text-gray-900">Arrivées / Départs à venir</h2>
            <Link
              to="/reservations"
              className="text-sm text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
            >
              Tout voir <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Appartement</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-gray-400">
                      Chargement...
                    </td>
                  </tr>
                ) : upcomingReservations.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-gray-400">
                      Aucune réservation à venir
                    </td>
                  </tr>
                ) : (
                  upcomingReservations.map((res) => (
                    <tr key={res.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-900">
                        <Link to={`/reservations/${res.id}`} className="hover:text-blue-600">
                          {res.client?.full_name || 'Client inconnu'}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{res.apartment?.name || '-'}</td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                        {format(new Date(res.check_in_planned), 'dd/MM/yy', { locale: fr })} →{' '}
                        {format(new Date(res.check_out_planned), 'dd/MM/yy', { locale: fr })}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={res.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Réservations en attente */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
            <h2 className="text-base font-semibold text-gray-900">Réservations en attente</h2>
            <Link
              to="/reservations"
              className="text-sm text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
            >
              Tout voir <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Appartement</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Créée le</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-gray-400">
                      Chargement...
                    </td>
                  </tr>
                ) : pendingReservations.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-gray-400">
                      Aucune réservation en attente
                    </td>
                  </tr>
                ) : (
                  pendingReservations.map((res) => (
                    <tr key={res.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-900">
                        <Link to={`/reservations/${res.id}`} className="hover:text-blue-600">
                          {res.client?.full_name || 'Client inconnu'}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{res.apartment?.name || '-'}</td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                        {format(new Date(res.check_in_planned), 'dd/MM/yy', { locale: fr })} →{' '}
                        {format(new Date(res.check_out_planned), 'dd/MM/yy', { locale: fr })}
                      </td>
                      <td className="px-4 py-3 text-gray-500 whitespace-nowrap">
                        {format(new Date(res.created_at), 'dd/MM/yy HH:mm', { locale: fr })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Bottom: Alertes récentes */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200">
          <h2 className="text-base font-semibold text-gray-900">Alertes récentes</h2>
        </div>
        <div className="divide-y divide-gray-200">
          {loading ? (
            <div className="px-5 py-6 text-center text-sm text-gray-400">Chargement...</div>
          ) : recentAlerts.length === 0 ? (
            <div className="px-5 py-6 text-center text-sm text-gray-400">
              Aucune alerte non résolue
            </div>
          ) : (
            recentAlerts.map((alert) => {
              const typeCfg = alertTypeLabels[alert.alert_type] || {
                label: alert.alert_type,
                color: 'bg-gray-100 text-gray-800 border-gray-200',
              }
              return (
                <div
                  key={alert.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50"
                >
                  <div className="flex items-start sm:items-center gap-3 flex-wrap">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${typeCfg.color}`}
                    >
                      {typeCfg.label}
                    </span>
                    <span className="text-sm text-gray-800">{alert.message}</span>
                    {alert.reservation?.reservation_number && (
                      <Link
                        to={`/reservations/${alert.reservation_id}`}
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        {alert.reservation.reservation_number}
                      </Link>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResolveAlert(alert.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-green-700 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 transition-colors self-start sm:self-auto"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Résoudre
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

export default Dashboard
