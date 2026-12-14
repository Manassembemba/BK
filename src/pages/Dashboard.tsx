import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, startOfDay, endOfDay, isSameDay } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import {
  Building2,
  CalendarCheck,
  CalendarClock,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Clock,
  CreditCard,
  PlusCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../lib/supabase'
import { Alert, Reservation } from '../lib/types'
import { useAuth } from '../contexts/AuthContext'
import {
  calculateStayBilling,
  checkAvailability,
  checkOverduePayments,
  expireStalePendingReservations,
  getSettings,
  PartialDayRule,
  recalculateSchedulesAfterPayment,
  syncDraftInvoiceWithStay,
} from '../services/reservations'
import PageHeader from '../components/ui/PageHeader'
import StatsCard from '../components/ui/StatsCard'
import StatusBadge from '../components/ui/StatusBadge'
import Modal from '../components/ui/Modal'
import {
  buildPaymentPayloads,
  SmartPaymentFields,
  SmartPaymentValues,
} from '../components/SmartPaymentFields'
import {
  convertToUsd,
  formatUsdWithCdf,
  summarizePaymentsByCurrency,
} from '../lib/currency'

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
  const [activeStays, setActiveStays] = useState<Reservation[]>([])
  const [recentAlerts, setRecentAlerts] = useState<Alert[]>([])
  const [partialRule, setPartialRule] = useState<PartialDayRule>('full')
  const [exchangeRate, setExchangeRate] = useState<number>(2850)

  // Quick extend modal (+24H / N jours)
  const [extendTarget, setExtendTarget] = useState<Reservation | null>(null)
  const [extendDays, setExtendDays] = useState(1)
  const [extending, setExtending] = useState(false)

  // Quick payment modal (USD / CDF)
  const [payTarget, setPayTarget] = useState<{ res: Reservation; dueNow: number } | null>(null)
  const [smartPayment, setSmartPayment] = useState<SmartPaymentValues>({
    usdAmount: '',
    cdfAmount: '',
    exchangeRate: 2850,
  })
  const [payMethod, setPayMethod] = useState('Espèces')
  const [payRef, setPayRef] = useState('')
  const [paying, setPaying] = useState(false)

  const fetchDashboardData = async () => {
    try {
      setLoading(true)
      await expireStalePendingReservations()
      await checkOverduePayments()
      const settings = await getSettings()
      setPartialRule((settings.partial_day_rule as PartialDayRule) || 'full')
      setExchangeRate(Math.max(1, Number(settings.exchange_rate_usd_cdf || 2850)))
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
        activeStaysRes,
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
          .from('reservations')
          .select(
            '*, apartment:apartments(name), client:clients(full_name, phone), stay_type:stay_types(*), payments(amount, currency_paid, amount_original, exchange_rate, is_cancelled, is_refund)'
          )
          .eq('status', 'in_progress')
          .order('check_out_planned', { ascending: true }),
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
      setActiveStays((activeStaysRes.data as Reservation[]) ?? [])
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

  const activeStayRows = useMemo(() => {
    const now = new Date()
    const nowIso = now.toISOString()

    return activeStays
      .map((res) => {
        const startIso = res.check_in_actual || res.check_in_planned
        const plannedOut = new Date(res.check_out_planned)
        const isOverdue = plannedOut < now
        const isDueToday = !isOverdue && isSameDay(plannedOut, now)
        const effectiveEndIso = isOverdue ? nowIso : res.check_out_planned

        const st = res.stay_type
          ? {
              billing_mode: res.stay_type.billing_mode,
              duration_hours: res.stay_type.duration_hours,
              overtime_hourly_rate: convertToUsd(
                Number(res.stay_type.overtime_hourly_rate || 0),
                res.stay_type.currency,
                exchangeRate
              ),
            }
          : res.billing_mode
          ? {
              billing_mode: res.billing_mode,
              duration_hours:
                res.billing_mode === 'fixed_hours' ? 2 : res.billing_mode === 'day_use' ? 10 : 24,
              overtime_hourly_rate: 0,
            }
          : null

        const billingNow = calculateStayBilling(
          startIso,
          effectiveEndIso,
          Number(res.daily_rate),
          st,
          partialRule
        )

        const paySummary = summarizePaymentsByCurrency(res.payments)
        const netPaid = paySummary.equivUsd

        const totalDueNow = Math.max(Number(res.total_planned_amount || 0), billingNow.totalAmount)
        const balanceDueNow = Math.max(0, Number((totalDueNow - netPaid).toFixed(2)))
        const overdueHours = isOverdue
          ? Math.max(1, Math.round((now.getTime() - plannedOut.getTime()) / (1000 * 60 * 60)))
          : 0

        return {
          res,
          isOverdue,
          isDueToday,
          overdueHours,
          unitsToDate: billingNow.units,
          unitLabel: billingNow.unitLabel,
          totalDueNow,
          netPaid,
          paySummary,
          balanceDueNow,
        }
      })
      .sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1
        if (a.balanceDueNow > 0 !== b.balanceDueNow > 0) return a.balanceDueNow > 0 ? -1 : 1
        return (
          new Date(a.res.check_out_planned).getTime() -
          new Date(b.res.check_out_planned).getTime()
        )
      })
  }, [activeStays, partialRule])

  const handleConfirmExtend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!extendTarget) return
    const daysToAdd = Math.max(1, Number(extendDays) || 1)

    setExtending(true)
    try {
      const now = new Date()
      const currentOut = new Date(extendTarget.check_out_planned)
      const baseTime = currentOut > now ? currentOut : now
      const nextOutIso = new Date(baseTime.getTime() + daysToAdd * 24 * 60 * 60 * 1000).toISOString()

      const isAvail = await checkAvailability(
        extendTarget.apartment_id,
        extendTarget.check_in_planned,
        nextOutIso,
        extendTarget.id
      )
      if (!isAvail) {
        toast.error("Conflit détecté : l'appartement est déjà réservé sur cette prolongation.")
        return
      }

      const startIso = extendTarget.check_in_actual || extendTarget.check_in_planned
      const st = extendTarget.stay_type
        ? {
            billing_mode: extendTarget.stay_type.billing_mode,
            duration_hours: extendTarget.stay_type.duration_hours,
            overtime_hourly_rate: convertToUsd(
              Number(extendTarget.stay_type.overtime_hourly_rate || 0),
              extendTarget.stay_type.currency,
              exchangeRate
            ),
          }
        : null
      const billing = calculateStayBilling(
        startIso,
        nextOutIso,
        Number(extendTarget.daily_rate),
        st,
        partialRule
      )

      const { error } = await supabase
        .from('reservations')
        .update({
          check_out_planned: nextOutIso,
          billable_days: billing.units,
          total_planned_amount: billing.totalAmount,
        })
        .eq('id', extendTarget.id)

      if (error) throw error

      await syncDraftInvoiceWithStay(
        extendTarget.id,
        startIso,
        nextOutIso,
        Number(extendTarget.daily_rate),
        partialRule
      )
      await recalculateSchedulesAfterPayment(extendTarget.id)

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'extend_stay_from_dashboard',
        entity_type: 'reservation',
        entity_id: extendTarget.id,
        details: { added_days: daysToAdd, new_check_out: nextOutIso, total: billing.totalAmount },
      })

      toast.success(`Séjour prolongé de +${daysToAdd} jour(s) (24H)`)
      setExtendTarget(null)
      setExtendDays(1)
      await fetchDashboardData()
    } catch (err: any) {
      toast.error(err.message || 'Erreur lors de la prolongation')
    } finally {
      setExtending(false)
    }
  }

  const handleQuickPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payTarget) return
    const entries = buildPaymentPayloads(smartPayment)
    if (entries.length === 0) {
      toast.error('Veuillez saisir un montant en USD ou en CDF.')
      return
    }

    setPaying(true)
    try {
      const { error } = await supabase.from('payments').insert(
        entries.map((entry) => ({
          reservation_id: payTarget.res.id,
          invoice_id: null,
          amount: entry.amount,
          currency_paid: entry.currency_paid,
          amount_original: entry.amount_original,
          exchange_rate: entry.exchange_rate,
          payment_date: new Date().toISOString(),
          payment_method: payMethod,
          reference: payRef.trim() || null,
          recorded_by: profile?.id ?? null,
          notes: 'Suivi journalier depuis Tableau de bord',
        }))
      )
      if (error) throw error

      await recalculateSchedulesAfterPayment(payTarget.res.id)

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'quick_payment_dashboard',
        entity_type: 'reservation',
        entity_id: payTarget.res.id,
        details: {
          breakdown: entries.map((en) => `${en.amount_original} ${en.currency_paid}`).join(' + '),
        },
      })

      toast.success('Paiement enregistré')
      setPayTarget(null)
      setSmartPayment((prev) => ({ ...prev, usdAmount: '', cdfAmount: '' }))
      setPayRef('')
      await fetchDashboardData()
    } catch (err: any) {
      toast.error(err.message || "Erreur lors de l'encaissement")
    } finally {
      setPaying(false)
    }
  }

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

      {/* Suivi des séjours en cours & 24H non libérés */}
      {activeStayRows.length > 0 && (
        <div className="bg-white rounded-xl border border-amber-200 shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 bg-amber-50/70 border-b border-amber-200">
            <div className="flex items-center gap-2.5">
              <Clock className="w-5 h-5 text-amber-600" />
              <div>
                <h2 className="text-base font-semibold text-gray-900">
                  Suivi des séjours en cours (24H &amp; non libérés)
                </h2>
                <p className="text-xs text-gray-600">
                  Confirmez la continuation du client (+24H) et vérifiez le paiement journalier de chaque appartement occupé.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-white border border-amber-300 text-amber-800">
              {activeStayRows.filter((r) => r.isOverdue).length} dépassé(s) • {activeStayRows.length} occupé(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3">Appartement / Client</th>
                  <th className="px-4 py-3">Sortie prévue</th>
                  <th className="px-4 py-3">État</th>
                  <th className="px-4 py-3 text-right">Dû à ce jour</th>
                  <th className="px-4 py-3 text-right">Payé</th>
                  <th className="px-4 py-3 text-right">Reste à payer</th>
                  <th className="px-4 py-3 text-right">Actions rapides</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {activeStayRows.map(({ res, isOverdue, isDueToday, overdueHours, totalDueNow, paySummary, balanceDueNow }) => (
                  <tr
                    key={res.id}
                    className={isOverdue ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-gray-50'}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">
                        {res.apartment?.name || '-'}
                        {res.stay_type_name && (
                          <span className="ml-2 text-[11px] font-medium px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                            {res.stay_type_name}
                          </span>
                        )}
                      </div>
                      <Link
                        to={`/reservations/${res.id}`}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        {res.client?.full_name || 'Client'} {res.client?.phone ? `(${res.client.phone})` : ''}
                      </Link>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-gray-700">
                      {format(new Date(res.check_out_planned), 'dd/MM/yyyy HH:mm', { locale: fr })}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {isOverdue ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">
                          Non libéré (+{overdueHours}h)
                        </span>
                      ) : isDueToday ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                          Fin aujourd&apos;hui
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                          En cours
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-gray-800">
                      {totalDueNow.toFixed(2)} USD
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700 font-medium">
                      <div>{paySummary.primaryLabel}</div>
                      {paySummary.equivLabel && (
                        <div className="text-[11px] text-gray-500 font-normal">
                          ({paySummary.equivLabel})
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold">
                      {balanceDueNow > 0 ? (
                        <span className="text-rose-600">
                          {formatUsdWithCdf(balanceDueNow, exchangeRate)}
                        </span>
                      ) : (
                        <span className="text-emerald-600">Soldé</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setExtendTarget(res)
                            setExtendDays(1)
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg"
                          title="Confirmer que le client continue (+24H)"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          +24H
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayTarget({ res, dueNow: balanceDueNow })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg"
                          title="Encaisser en USD / CDF"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          Encaisser
                        </button>
                        <Link
                          to={`/reservations/${res.id}`}
                          className="px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg"
                        >
                          Détails
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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

      {/* Modal Prolongation (+24H) */}
      <Modal
        isOpen={Boolean(extendTarget)}
        onClose={() => setExtendTarget(null)}
        title={`Confirmer la suite du séjour — ${extendTarget?.apartment?.name || ''}`}
      >
        {extendTarget && (
          <form onSubmit={handleConfirmExtend} className="space-y-4">
            <p className="text-sm text-gray-600">
              Client : <strong>{extendTarget.client?.full_name}</strong> ({extendTarget.reservation_number})
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nombre de jours supplémentaires (tranches de 24H)
              </label>
              <input
                type="number"
                min="1"
                max="60"
                required
                value={extendDays}
                onChange={(e) => setExtendDays(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm tabular-nums"
              />
              <p className="text-xs text-gray-500 mt-1">
                Tarif : {Number(extendTarget.daily_rate).toFixed(2)} USD / jour (+{(extendDays * Number(extendTarget.daily_rate)).toFixed(2)} USD)
              </p>
            </div>
            <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-xl"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={extending}
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-50"
              >
                {extending ? 'Enregistrement...' : `Confirmer +${extendDays * 24}H`}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Encaissement rapide (USD / CDF) */}
      <Modal
        isOpen={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Encaisser — ${payTarget?.res.apartment?.name || ''}`}
      >
        {payTarget && (
          <form onSubmit={handleQuickPayment} className="space-y-4">
            <SmartPaymentFields
              remainingBalanceUsd={payTarget.dueNow}
              values={smartPayment}
              onChange={setSmartPayment}
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Canal</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white"
                >
                  <option value="Espèces">Espèces</option>
                  <option value="Mobile Money">Mobile Money</option>
                  <option value="Virement bancaire">Virement bancaire</option>
                  <option value="Carte bancaire">Carte bancaire</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Référence</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Optionnel"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-xl"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={paying}
                className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
              >
                {paying ? 'Enregistrement...' : 'Valider le paiement'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}

export default Dashboard
