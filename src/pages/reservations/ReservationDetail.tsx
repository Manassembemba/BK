import React, { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import {
  ArrowLeft,
  CheckCircle,
  LogIn,
  LogOut,
  Calendar,
  Edit,
  XCircle,
  Plus,
  FileText,
  AlertTriangle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Reservation, Invoice, Payment, PaymentSchedule, AuditLog } from '../../lib/types'
import { convertToUsd } from '../../lib/currency'
import { useAuth } from '../../contexts/AuthContext'
import {
  calculateStayBilling,
  checkAvailability,
  checkLateCheckoutConflict,
  checkOverduePayments,
  generateInvoiceNumber,
  generatePaymentSchedule,
  getSettings,
  PartialDayRule,
  recalculateSchedulesAfterPayment,
  syncDraftInvoiceWithStay,
} from '../../services/reservations'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'
import Modal from '../../components/ui/Modal'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import {
  buildPaymentPayloads,
  SmartPaymentFields,
  SmartPaymentValues,
} from '../../components/SmartPaymentFields'
import {
  formatSinglePaymentDisplay,
  formatUsdWithCdf,
  summarizePaymentsByCurrency,
} from '../../lib/currency'

export const ReservationDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [reservation, setReservation] = useState<Reservation | null>(null)
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [schedules, setSchedules] = useState<PaymentSchedule[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)

  // Action states
  const [actionLoading, setActionLoading] = useState(false)

  // Cancel dialog
  const [showCancelDialog, setShowCancelDialog] = useState(false)
  const [cancelReason, setCancelReason] = useState('')

  // Extend dialog
  const [showExtendModal, setShowExtendModal] = useState(false)
  const [newCheckOut, setNewCheckOut] = useState('')
  const [extendLoading, setExtendLoading] = useState(false)

  // Payment modal
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [smartPayment, setSmartPayment] = useState<SmartPaymentValues>({
    usdAmount: '',
    cdfAmount: '',
    exchangeRate: 2850,
  })
  const [paymentMethod, setPaymentMethod] = useState('espèces')
  const [paymentRef, setPaymentRef] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [paymentLoading, setPaymentLoading] = useState(false)

  const fetchAll = async () => {
    if (!id) return
    try {
      setLoading(true)
      await checkOverduePayments(Number(id))
      const [resRes, invRes, payRes, schedRes, logRes] = await Promise.all([
        supabase
          .from('reservations')
          .select('*, apartment:apartments(*), client:clients(*), creator:profiles(full_name), stay_type:stay_types(*)')
          .eq('id', Number(id))
          .single(),
        supabase
          .from('invoices')
          .select('*, payments(amount, is_cancelled)')
          .eq('reservation_id', Number(id)),
        supabase
          .from('payments')
          .select('*, recorder:profiles(full_name)')
          .eq('reservation_id', Number(id))
          .order('payment_date', { ascending: false }),
        supabase
          .from('payment_schedules')
          .select('*')
          .eq('reservation_id', Number(id))
          .order('due_date', { ascending: true }),
        supabase
          .from('audit_logs')
          .select('*, user:profiles(full_name)')
          .eq('entity_type', 'reservation')
          .eq('entity_id', Number(id))
          .order('created_at', { ascending: false })
          .limit(20),
      ])

      if (resRes.error) throw resRes.error
      setReservation(resRes.data as Reservation)
      setInvoices((invRes.data as Invoice[]) ?? [])
      setPayments((payRes.data as Payment[]) ?? [])
      setSchedules((schedRes.data as PaymentSchedule[]) ?? [])
      setAuditLogs((logRes.data as AuditLog[]) ?? [])
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors du chargement')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAll()
  }, [id])

  const handleStatusChange = async (
    newStatus: string,
    extra: Record<string, any> = {},
    skipRefresh = false
  ): Promise<boolean> => {
    if (!reservation) return false
    try {
      setActionLoading(true)
      const { error } = await supabase
        .from('reservations')
        .update({ status: newStatus, ...extra })
        .eq('id', reservation.id)
      if (error) throw error

      await recalculateSchedulesAfterPayment(reservation.id)

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: `status_change_${newStatus}`,
        entity_type: 'reservation',
        entity_id: reservation.id,
        details: { previous_status: reservation.status, new_status: newStatus, ...extra },
      })

      toast.success('Statut mis à jour')
      if (!skipRefresh) {
        await fetchAll()
      }
      return true
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors de la mise à jour du statut')
      return false
    } finally {
      setActionLoading(false)
    }
  }

  const handleConfirm = async () => {
    if (!reservation) return
    const ok = await handleStatusChange('confirmed', {}, true)
    if (!ok) return
    if (reservation.is_long_stay) {
      const settings = await getSettings()
      const rule = (settings.partial_day_rule as PartialDayRule) || 'full'
      await generatePaymentSchedule(
        reservation.id,
        reservation.check_in_planned,
        reservation.check_out_planned,
        Number(reservation.daily_rate),
        rule
      )
      await recalculateSchedulesAfterPayment(reservation.id)
    }
    await fetchAll()
  }

  const handleCheckIn = async () => {
    if (!reservation) return
    if (reservation.apartment && reservation.apartment.status !== 'available') {
      toast.error(
        `Impossible d'enregistrer l'arrivée : l'appartement est actuellement en "${reservation.apartment.status}".`
      )
      return
    }
    const { data: activeInApt } = await supabase
      .from('reservations')
      .select('id, reservation_number')
      .eq('apartment_id', reservation.apartment_id)
      .eq('status', 'in_progress')
      .neq('id', reservation.id)
      .limit(1)

    if (activeInApt && activeInApt.length > 0) {
      toast.error(
        `L'appartement est encore occupé par la réservation ${activeInApt[0].reservation_number}. Enregistrez d'abord son départ.`
      )
      return
    }

    await handleStatusChange('in_progress', { check_in_actual: new Date().toISOString() })
  }

  const handleCheckOut = async () => {
    if (!reservation) return
    const checkOutActual = new Date().toISOString()
    const ok = await handleStatusChange(
      'completed',
      {
        check_out_actual: checkOutActual,
        long_stay_tracking: false,
      },
      true
    )
    if (!ok) return

    const hasConflict = await checkLateCheckoutConflict(
      reservation.id,
      reservation.apartment_id,
      reservation.check_out_planned,
      checkOutActual
    )
    const settings = await getSettings()
    const rule = (settings.partial_day_rule as PartialDayRule) || 'full'
    const fxRate = Number(settings.exchange_rate_usd_cdf || 2850)
    const actualStart = reservation.check_in_actual || reservation.check_in_planned
    const stayBillingMeta = reservation.stay_type
      ? {
          stayTypeName: reservation.stay_type_name ?? reservation.stay_type.name,
          billingMode: reservation.stay_type.billing_mode,
          durationHours: reservation.stay_type.duration_hours,
          overtimeHourlyRate: convertToUsd(
            Number(reservation.stay_type.overtime_hourly_rate || 0),
            reservation.stay_type.currency,
            fxRate
          ),
        }
      : reservation.billing_mode
      ? {
          stayTypeName: reservation.stay_type_name ?? null,
          billingMode: reservation.billing_mode,
          durationHours: reservation.billing_mode === 'fixed_hours' ? 2 : reservation.billing_mode === 'day_use' ? 10 : 24,
          overtimeHourlyRate: 0,
        }
      : undefined

    await syncDraftInvoiceWithStay(
      reservation.id,
      actualStart,
      checkOutActual,
      Number(reservation.daily_rate),
      rule,
      stayBillingMeta
    )

    const actualBilling = calculateStayBilling(
      actualStart,
      checkOutActual,
      Number(reservation.daily_rate),
      stayBillingMeta
        ? {
            billing_mode: stayBillingMeta.billingMode,
            duration_hours: stayBillingMeta.durationHours,
            overtime_hourly_rate: stayBillingMeta.overtimeHourlyRate,
          }
        : null,
      rule
    )
    const expectedTotal = actualBilling.totalAmount
    const issuedInvoices = invoices.filter(
      (inv) => inv.status === 'issued' || inv.status === 'partially_paid'
    )
    const issuedTotal = issuedInvoices.reduce((s, inv) => s + Number(inv.total_amount), 0)
    if (issuedInvoices.length > 0 && Math.abs(expectedTotal - issuedTotal) >= 0.01) {
      toast('Durée réelle différente de la facture déjà émise : vérifiez le solde.', {
        icon: '⚠️',
      })
    }

    if (hasConflict) {
      toast.error('Départ tardif en conflit avec la réservation suivante — alerte créée.')
    }
    await fetchAll()
  }

  const handleCancel = async () => {
    if (!reservation) return
    if (!cancelReason.trim()) {
      toast.error("Veuillez indiquer une raison d'annulation")
      return
    }
    const ok = await handleStatusChange(
      'cancelled',
      { cancellation_reason: cancelReason.trim(), long_stay_tracking: false },
      true
    )
    if (!ok) return

    // Annuler automatiquement les factures brouillon ou émises sans paiement actif
    const cancellableInvIds = invoices
      .filter((inv) => {
        if (inv.status !== 'draft' && inv.status !== 'issued') return false
        const invPaid = ((inv as any).payments ?? [])
          .filter((p: any) => !p.is_cancelled)
          .reduce((s: number, p: any) => s + Number(p.amount), 0)
        return invPaid <= 0
      })
      .map((inv) => inv.id)

    if (cancellableInvIds.length > 0) {
      await supabase
        .from('invoices')
        .update({
          status: 'cancelled',
          cancellation_reason: `Réservation annulée : ${cancelReason.trim()}`,
        })
        .in('id', cancellableInvIds)
    }

    // Clôturer les alertes d'impayé ouvertes de cette réservation
    await supabase
      .from('alerts')
      .update({
        is_resolved: true,
        resolved_by: profile?.id ?? null,
        resolved_at: new Date().toISOString(),
      })
      .eq('reservation_id', reservation.id)
      .eq('alert_type', 'overdue_payment')
      .eq('is_resolved', false)

    if (totalPaid > 0) {
      toast(
        `Attention : ${totalPaid.toFixed(2)} USD déjà encaissés sur cette réservation annulée (remboursement ou avoir à traiter).`,
        { icon: '⚠️', duration: 6000 }
      )
    }

    setShowCancelDialog(false)
    setCancelReason('')
    await fetchAll()
  }

  const handleExtend = async () => {
    if (!reservation || !newCheckOut) return
    const newCheckOutIso = new Date(newCheckOut).toISOString()
    if (new Date(newCheckOutIso) <= new Date(reservation.check_out_planned)) {
      toast.error('La nouvelle date doit être après la date de départ actuelle')
      return
    }
    try {
      setExtendLoading(true)
      const available = await checkAvailability(
        reservation.apartment_id,
        reservation.check_out_planned,
        newCheckOutIso,
        reservation.id
      )
      if (!available) {
        toast.error("L'appartement n'est pas disponible pour cette extension")
        return
      }
      const settings = await getSettings()
      const rule = (settings.partial_day_rule as PartialDayRule) || 'full'
      const fxRate = Number(settings.exchange_rate_usd_cdf || 2850)
      const stayBillingMeta = reservation.stay_type
        ? {
            stayTypeName: reservation.stay_type_name ?? reservation.stay_type.name,
            billingMode: reservation.stay_type.billing_mode,
            durationHours: reservation.stay_type.duration_hours,
            overtimeHourlyRate: convertToUsd(
              Number(reservation.stay_type.overtime_hourly_rate || 0),
              reservation.stay_type.currency,
              fxRate
            ),
          }
        : reservation.billing_mode
        ? {
            stayTypeName: reservation.stay_type_name ?? null,
            billingMode: reservation.billing_mode,
            durationHours: reservation.billing_mode === 'fixed_hours' ? 2 : reservation.billing_mode === 'day_use' ? 10 : 24,
            overtimeHourlyRate: 0,
          }
        : undefined
      const billing = calculateStayBilling(
        reservation.check_in_planned,
        newCheckOutIso,
        Number(reservation.daily_rate),
        stayBillingMeta
          ? {
              billing_mode: stayBillingMeta.billingMode,
              duration_hours: stayBillingMeta.durationHours,
              overtime_hourly_rate: stayBillingMeta.overtimeHourlyRate,
            }
          : null,
        rule
      )
      const days = billing.units
      const total = billing.totalAmount
      const { error } = await supabase
        .from('reservations')
        .update({
          check_out_planned: newCheckOutIso,
          billable_days: days,
          total_planned_amount: total,
        })
        .eq('id', reservation.id)
      if (error) throw error

      if (reservation.is_long_stay && reservation.long_stay_tracking) {
        await generatePaymentSchedule(
          reservation.id,
          reservation.check_in_planned,
          newCheckOutIso,
          Number(reservation.daily_rate),
          rule
        )
      }
      await syncDraftInvoiceWithStay(
        reservation.id,
        reservation.check_in_actual || reservation.check_in_planned,
        newCheckOutIso,
        Number(reservation.daily_rate),
        rule,
        stayBillingMeta
      )

      await recalculateSchedulesAfterPayment(reservation.id)

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'extend_reservation',
        entity_type: 'reservation',
        entity_id: reservation.id,
        details: { new_check_out: newCheckOutIso, days, total },
      })

      toast.success('Réservation prolongée')
      setShowExtendModal(false)
      setNewCheckOut('')
      fetchAll()
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors de la prolongation')
    } finally {
      setExtendLoading(false)
    }
  }

  const handleGenerateInvoice = async () => {
    if (!reservation) return
    try {
      setActionLoading(true)
      const settings = await getSettings()
      const rule = (settings.partial_day_rule as PartialDayRule) || 'full'
      const fxRate = Number(settings.exchange_rate_usd_cdf || 2850)
      const invoiceNumber = await generateInvoiceNumber()
      const checkIn = reservation.check_in_actual || reservation.check_in_planned
      const checkOut = reservation.check_out_actual || reservation.check_out_planned
      const stayBillingMeta = reservation.stay_type
        ? {
            billing_mode: reservation.stay_type.billing_mode,
            duration_hours: reservation.stay_type.duration_hours,
            overtime_hourly_rate: convertToUsd(
              Number(reservation.stay_type.overtime_hourly_rate || 0),
              reservation.stay_type.currency,
              fxRate
            ),
          }
        : reservation.billing_mode
        ? {
            billing_mode: reservation.billing_mode,
            duration_hours: reservation.billing_mode === 'fixed_hours' ? 2 : reservation.billing_mode === 'day_use' ? 10 : 24,
            overtime_hourly_rate: 0,
          }
        : null
      const billing = calculateStayBilling(
        checkIn,
        checkOut,
        Number(reservation.daily_rate),
        stayBillingMeta,
        rule
      )
      const days = Math.ceil(billing.units)
      const total = billing.totalAmount

      const { error } = await supabase.from('invoices').insert({
        invoice_number: invoiceNumber,
        reservation_id: reservation.id,
        client_id: reservation.client_id,
        stay_type_name: reservation.stay_type_name ?? reservation.stay_type?.name ?? null,
        billing_mode: reservation.billing_mode ?? reservation.stay_type?.billing_mode ?? 'daily',
        period_start: checkIn,
        period_end: checkOut,
        daily_rate: reservation.daily_rate,
        days_billed: days,
        total_amount: total,
        status: 'draft',
      })
      if (error) throw error

      await recalculateSchedulesAfterPayment(reservation.id)

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'generate_invoice',
        entity_type: 'reservation',
        entity_id: reservation.id,
        details: { invoice_number: invoiceNumber, total },
      })

      toast.success(`Facture ${invoiceNumber} générée`)
      fetchAll()
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors de la génération de la facture')
    } finally {
      setActionLoading(false)
    }
  }

  const handleRecordPayment = async () => {
    if (!reservation) return
    const entries = buildPaymentPayloads(smartPayment)
    if (entries.length === 0) {
      toast.error('Veuillez saisir un montant en USD ou en CDF')
      return
    }
    const totalUsd = entries.reduce((s, e) => s + e.amount, 0)
    try {
      setPaymentLoading(true)
      const linkedInvoice = invoices.find(
        (inv) => inv.status !== 'cancelled' && inv.status !== 'paid'
      )
      const nowIso = new Date().toISOString()
      const { error } = await supabase.from('payments').insert(
        entries.map((entry) => ({
          reservation_id: reservation.id,
          invoice_id: linkedInvoice?.id ?? null,
          amount: entry.amount,
          currency_paid: entry.currency_paid,
          amount_original: entry.amount_original,
          exchange_rate: entry.exchange_rate,
          payment_method: paymentMethod,
          reference: paymentRef.trim() || null,
          notes: paymentNotes.trim() || null,
          recorded_by: profile?.id,
          payment_date: nowIso,
        }))
      )
      if (error) throw error

      // Update invoice status
      if (linkedInvoice) {
        const { data: allPays } = await supabase
          .from('payments')
          .select('amount, is_cancelled')
          .eq('invoice_id', linkedInvoice.id)
        const totalPaid = (allPays ?? [])
          .filter((p) => !p.is_cancelled)
          .reduce((s, p) => s + Number(p.amount), 0)
        const newInvStatus =
          totalPaid >= Number(linkedInvoice.total_amount)
            ? 'paid'
            : totalPaid > 0
            ? 'partially_paid'
            : 'issued'
        await supabase
          .from('invoices')
          .update({ status: newInvStatus })
          .eq('id', linkedInvoice.id)
      }

      await recalculateSchedulesAfterPayment(reservation.id)

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'record_payment',
        entity_type: 'reservation',
        entity_id: reservation.id,
        details: {
          amount_usd: totalUsd,
          breakdown: entries.map((e) => `${e.amount_original} ${e.currency_paid}`).join(' + '),
          payment_method: paymentMethod,
        },
      })

      toast.success('Paiement enregistré')
      setShowPaymentModal(false)
      setSmartPayment((prev) => ({ ...prev, usdAmount: '', cdfAmount: '' }))
      setPaymentMethod('espèces')
      setPaymentRef('')
      setPaymentNotes('')
      fetchAll()
    } catch (error: any) {
      toast.error(error.message || "Erreur lors de l'enregistrement du paiement")
    } finally {
      setPaymentLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-gray-500">Chargement de la réservation...</div>
    )
  }

  if (!reservation) {
    return (
      <div className="p-8 text-center text-gray-500">Réservation introuvable.</div>
    )
  }

  const canRecordPayment =
    profile?.role === 'admin' ||
    profile?.role === 'responsable' ||
    profile?.role === 'receptionniste'
  const canManageSensitive =
    profile?.role === 'admin' || profile?.role === 'responsable'

  const handleToggleLongStayTracking = async () => {
    if (!reservation || !canManageSensitive) return
    const nextTracking = !reservation.long_stay_tracking
    try {
      setActionLoading(true)
      const { error } = await supabase
        .from('reservations')
        .update({
          long_stay_tracking: nextTracking,
          is_long_stay: nextTracking ? true : reservation.is_long_stay,
        })
        .eq('id', reservation.id)
      if (error) throw error

      if (nextTracking) {
        const settings = await getSettings()
        const rule = (settings.partial_day_rule as PartialDayRule) || 'full'
        await generatePaymentSchedule(
          reservation.id,
          reservation.check_in_planned,
          reservation.check_out_planned,
          Number(reservation.daily_rate),
          rule
        )
        await recalculateSchedulesAfterPayment(reservation.id)
      }

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: nextTracking ? 'enable_long_stay_tracking' : 'disable_long_stay_tracking',
        entity_type: 'reservation',
        entity_id: reservation.id,
        details: { long_stay_tracking: nextTracking },
      })

      toast.success(nextTracking ? 'Suivi long séjour activé' : 'Suivi long séjour désactivé')
      fetchAll()
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors de la mise à jour du suivi')
    } finally {
      setActionLoading(false)
    }
  }
  const paymentSummary = summarizePaymentsByCurrency(payments)
  const totalPaid = paymentSummary.equivUsd
  const activeInvoices = invoices.filter((inv) => inv.status !== 'cancelled')
  const totalDue =
    activeInvoices.length > 0
      ? activeInvoices.reduce((s, inv) => s + Number(inv.total_amount), 0)
      : Number(reservation.total_planned_amount ?? 0)
  const balance = Math.max(0, Number((totalDue - totalPaid).toFixed(2)))

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title={reservation.reservation_number}
        subtitle={`Réservation · Créée le ${format(new Date(reservation.created_at), 'dd MMMM yyyy', { locale: fr })}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour
            </button>

            {reservation.status === 'pending' && (
              <button
                type="button"
                onClick={handleConfirm}
                disabled={actionLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                <CheckCircle className="w-4 h-4" />
                Confirmer
              </button>
            )}

            {reservation.status === 'confirmed' && (
              <button
                type="button"
                onClick={handleCheckIn}
                disabled={actionLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-purple-600 rounded-lg hover:bg-purple-700 disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                Enregistrer l'arrivée
              </button>
            )}

            {reservation.status === 'in_progress' && (
              <>
                <button
                  type="button"
                  onClick={handleCheckOut}
                  disabled={actionLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50"
                >
                  <LogOut className="w-4 h-4" />
                  Enregistrer le départ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewCheckOut('')
                    setShowExtendModal(true)
                  }}
                  disabled={actionLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-orange-500 rounded-lg hover:bg-orange-600 disabled:opacity-50"
                >
                  <Calendar className="w-4 h-4" />
                  Prolonger
                </button>
              </>
            )}

            {!['completed', 'cancelled'].includes(reservation.status) && (
              <>
                <Link
                  to={`/reservations/${reservation.id}/edit`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
                >
                  <Edit className="w-4 h-4" />
                  Modifier
                </Link>
                <button
                  type="button"
                  onClick={() => setShowCancelDialog(true)}
                  disabled={actionLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4" />
                  Annuler
                </button>
              </>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={reservation.status} />
        {reservation.is_long_stay && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border bg-purple-100 text-purple-800 border-purple-200">
            Long séjour {reservation.long_stay_tracking ? '(suivi actif)' : '(suivi inactif)'}
          </span>
        )}
        {canManageSensitive && !['completed', 'cancelled'].includes(reservation.status) && (
          <button
            type="button"
            onClick={handleToggleLongStayTracking}
            disabled={actionLoading}
            className="text-xs px-2.5 py-1 rounded-lg border border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 disabled:opacity-50"
          >
            {reservation.long_stay_tracking ? 'Désactiver suivi long séjour' : 'Activer suivi long séjour'}
          </button>
        )}
      </div>

      {/* Info grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-3">
          <h2 className="text-base font-semibold text-gray-900 border-b border-gray-200 pb-2">
            Informations
          </h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <p className="text-gray-500">Appartement</p>
              <p className="font-medium text-gray-900">
                <Link
                  to={`/apartments/${reservation.apartment_id}`}
                  className="text-blue-600 hover:underline"
                >
                  {reservation.apartment?.name || '-'}
                </Link>
              </p>
            </div>
            <div>
              <p className="text-gray-500">Client</p>
              <p className="font-medium text-gray-900">
                <Link
                  to={`/clients/${reservation.client_id}`}
                  className="text-blue-600 hover:underline"
                >
                  {reservation.client?.full_name || '-'}
                </Link>
              </p>
            </div>
            <div>
              <p className="text-gray-500">Arrivée prévue</p>
              <p className="font-medium text-gray-900">
                {format(new Date(reservation.check_in_planned), 'dd/MM/yyyy HH:mm', { locale: fr })}
              </p>
            </div>
            <div>
              <p className="text-gray-500">Départ prévu</p>
              <p className="font-medium text-gray-900">
                {format(new Date(reservation.check_out_planned), 'dd/MM/yyyy HH:mm', { locale: fr })}
              </p>
            </div>
            {reservation.check_in_actual && (
              <div>
                <p className="text-gray-500">Arrivée réelle</p>
                <p className="font-medium text-gray-900">
                  {format(new Date(reservation.check_in_actual), 'dd/MM/yyyy HH:mm', { locale: fr })}
                </p>
              </div>
            )}
            {reservation.check_out_actual && (
              <div>
                <p className="text-gray-500">Départ réel</p>
                <p className="font-medium text-gray-900">
                  {format(new Date(reservation.check_out_actual), 'dd/MM/yyyy HH:mm', { locale: fr })}
                </p>
              </div>
            )}
            <div>
              <p className="text-gray-500">Tarif journalier</p>
              <p className="font-medium text-gray-900">{Number(reservation.daily_rate).toFixed(2)} USD</p>
            </div>
            <div>
              <p className="text-gray-500">Nb. de jours</p>
              <p className="font-medium text-gray-900">{reservation.billable_days ?? '-'} jour(s)</p>
            </div>
            <div>
              <p className="text-gray-500">Montant total</p>
              <p className="font-semibold text-gray-900 text-base">
                {totalDue.toFixed(2)} {reservation.currency}
              </p>
            </div>
            <div>
              <p className="text-gray-500">Total encaissé</p>
              <p className="font-semibold text-emerald-700">
                {paymentSummary.primaryLabel}
                {paymentSummary.equivLabel && (
                  <span className="block text-xs text-gray-500 font-normal">
                    ({paymentSummary.equivLabel})
                  </span>
                )}
              </p>
            </div>
            <div>
              <p className="text-gray-500">Statut paiement</p>
              <p className={`font-semibold ${balance > 0 ? 'text-red-600' : 'text-green-600'}`}>
                {balance > 0 ? `${formatUsdWithCdf(balance)} restant` : 'Soldé'}
              </p>
            </div>
            {reservation.creator && (
              <div>
                <p className="text-gray-500">Créé par</p>
                <p className="font-medium text-gray-900">{(reservation as any).creator?.full_name || '-'}</p>
              </div>
            )}
          </div>
          {reservation.payment_terms && (
            <div>
              <p className="text-xs text-gray-500 uppercase font-medium mt-2">Conditions de paiement</p>
              <p className="text-sm text-gray-800 mt-1">{reservation.payment_terms}</p>
            </div>
          )}
          {reservation.notes && (
            <div>
              <p className="text-xs text-gray-500 uppercase font-medium mt-2">Notes</p>
              <p className="text-sm text-gray-800 mt-1">{reservation.notes}</p>
            </div>
          )}
          {reservation.cancellation_reason && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-xs text-red-600 font-medium">Raison d'annulation</p>
              <p className="text-sm text-red-800 mt-1">{reservation.cancellation_reason}</p>
            </div>
          )}
        </div>

        {/* Facturation */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-gray-200 pb-2">
            <h2 className="text-base font-semibold text-gray-900">Facturation</h2>
            {activeInvoices.length === 0 && reservation.status !== 'cancelled' && (
              <button
                type="button"
                onClick={handleGenerateInvoice}
                disabled={actionLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5" />
                Générer une facture
              </button>
            )}
          </div>
          {invoices.length === 0 ? (
            <p className="text-sm text-gray-500">Aucune facture générée pour cette réservation.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-3 py-2">N° Facture</th>
                    <th className="px-3 py-2">Total</th>
                    <th className="px-3 py-2">Payé</th>
                    <th className="px-3 py-2">Solde</th>
                    <th className="px-3 py-2">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {invoices.map((inv) => {
                    const paid = ((inv as any).payments ?? [])
                      .filter((p: any) => !p.is_cancelled)
                      .reduce((s: number, p: any) => s + Number(p.amount), 0)
                    const bal = Number(inv.total_amount) - paid
                    return (
                      <tr key={inv.id} className="hover:bg-gray-50">
                        <td className="px-3 py-2">
                          <Link
                            to={`/invoices/${inv.id}`}
                            className="text-blue-600 hover:underline font-medium"
                          >
                            {inv.invoice_number}
                          </Link>
                        </td>
                        <td className="px-3 py-2">{Number(inv.total_amount).toFixed(2)}</td>
                        <td className="px-3 py-2">{paid.toFixed(2)}</td>
                        <td className={`px-3 py-2 ${bal > 0 ? 'text-red-600' : 'text-green-600'}`}>
                          {bal.toFixed(2)}
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={inv.status} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Paiements */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-900">Paiements</h2>
          {canRecordPayment && (
            <button
              type="button"
              onClick={() => setShowPaymentModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-green-600 rounded-lg hover:bg-green-700"
            >
              <Plus className="w-3.5 h-3.5" />
              Enregistrer un paiement
            </button>
          )}
        </div>
        {payments.length === 0 ? (
          <p className="text-sm text-gray-500">Aucun paiement enregistré.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Montant</th>
                  <th className="px-3 py-2">Méthode</th>
                  <th className="px-3 py-2">Référence</th>
                  <th className="px-3 py-2">Enregistré par</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {payments.map((pay) => {
                  const disp = formatSinglePaymentDisplay(pay)
                  return (
                    <tr key={pay.id} className={pay.is_cancelled ? 'opacity-50 line-through' : ''}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {format(new Date(pay.payment_date), 'dd/MM/yyyy HH:mm', { locale: fr })}
                      </td>
                      <td className="px-3 py-2 font-medium">
                        <div>{disp.primary}</div>
                        {disp.secondary && (
                          <div className="text-xs text-gray-500 font-normal">{disp.secondary}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 capitalize">{pay.payment_method || '-'}</td>
                      <td className="px-3 py-2">{pay.reference || '-'}</td>
                      <td className="px-3 py-2">{(pay as any).recorder?.full_name || '-'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Long séjour */}
      {reservation.is_long_stay && reservation.long_stay_tracking && schedules.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
          <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-purple-600" />
            Échéancier de paiement (Long séjour)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-3 py-2">Échéance</th>
                  <th className="px-3 py-2">Montant dû</th>
                  <th className="px-3 py-2">Montant payé</th>
                  <th className="px-3 py-2">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {schedules.map((sched) => {
                  const isOverdue = sched.status === 'overdue'
                  return (
                    <tr key={sched.id} className={isOverdue ? 'bg-red-50' : ''}>
                      <td className={`px-3 py-2 whitespace-nowrap ${isOverdue ? 'text-red-700 font-medium' : ''}`}>
                        {format(new Date(sched.due_date), 'dd/MM/yyyy', { locale: fr })}
                      </td>
                      <td className="px-3 py-2">{Number(sched.amount_due).toFixed(2)} USD</td>
                      <td className="px-3 py-2">{Number(sched.amount_paid).toFixed(2)} USD</td>
                      <td className="px-3 py-2">
                        <StatusBadge status={sched.status} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Historique */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-gray-900">Historique des actions</h2>
        {auditLogs.length === 0 ? (
          <p className="text-sm text-gray-500">Aucun historique disponible.</p>
        ) : (
          <ol className="relative border-l border-gray-200 ml-3 space-y-4">
            {auditLogs.map((log) => (
              <li key={log.id} className="ml-4">
                <div className="absolute -left-1.5 mt-1.5 w-3 h-3 rounded-full bg-blue-400 border-2 border-white" />
                <p className="text-sm font-medium text-gray-900">
                  {log.action.replace(/_/g, ' ')}
                </p>
                <p className="text-xs text-gray-500">
                  {(log as any).user?.full_name || 'Système'} ·{' '}
                  {format(new Date(log.created_at), 'dd/MM/yyyy HH:mm', { locale: fr })}
                </p>
                {log.details && Object.keys(log.details).length > 0 && (
                  <p className="text-xs text-gray-400 mt-0.5">
                    {Object.entries(log.details)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(' · ')}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Cancel Dialog */}
      <ConfirmDialog
        isOpen={showCancelDialog}
        onClose={() => setShowCancelDialog(false)}
        onConfirm={handleCancel}
        title="Annuler la réservation"
        message="Cette action est irréversible. Veuillez indiquer la raison d'annulation :"
        confirmLabel="Confirmer l'annulation"
        variant="danger"
        loading={actionLoading}
      >
        <div className="mt-3">
          <textarea
            rows={3}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Raison de l'annulation..."
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
          />
        </div>
      </ConfirmDialog>

      {/* Extend Modal */}
      <Modal
        isOpen={showExtendModal}
        onClose={() => setShowExtendModal(false)}
        title="Prolonger la réservation"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowExtendModal(false)}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleExtend}
              disabled={extendLoading || !newCheckOut}
              className="px-4 py-2 text-sm font-medium text-white bg-orange-600 rounded-lg hover:bg-orange-700 disabled:opacity-50"
            >
              {extendLoading ? 'Vérification...' : 'Prolonger'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Départ actuel :{' '}
            <strong>
              {format(new Date(reservation.check_out_planned), 'dd/MM/yyyy HH:mm', { locale: fr })}
            </strong>
          </p>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nouveau départ prévu
            </label>
            <input
              type="datetime-local"
              value={newCheckOut}
              onChange={(e) => setNewCheckOut(e.target.value)}
              min={reservation.check_out_planned.substring(0, 16)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        </div>
      </Modal>

      {/* Payment Modal */}
      <Modal
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        title="Enregistrer un paiement"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowPaymentModal(false)}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleRecordPayment}
              disabled={paymentLoading}
              className="px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50"
            >
              {paymentLoading ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <SmartPaymentFields
            remainingBalanceUsd={balance > 0 ? balance : 0}
            values={smartPayment}
            onChange={setSmartPayment}
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Méthode de paiement
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
            >
              <option value="espèces">Espèces</option>
              <option value="virement">Virement bancaire</option>
              <option value="mobile_money">Mobile Money</option>
              <option value="carte">Carte bancaire</option>
              <option value="autre">Autre</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Référence
            </label>
            <input
              type="text"
              value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)}
              placeholder="N° de transaction, chèque..."
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={paymentNotes}
              onChange={(e) => setPaymentNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
          <div className="p-3 bg-gray-50 rounded-lg text-xs text-gray-600">
            Solde restant :{' '}
            <strong className={balance > 0 ? 'text-red-600' : 'text-green-600'}>
              {balance.toFixed(2)} USD
            </strong>
          </div>
        </div>
      </Modal>
    </div>
  )
}

export default ReservationDetail
