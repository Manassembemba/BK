import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { differenceInDays, format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  HandCoins,
  History,
  Loader2,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import {
  DebtFollowup,
  DebtFollowupAction,
  DebtRecoveryStatus,
} from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { convertToUsd, formatUsd, formatUsdWithCdf } from '../../lib/currency'
import {
  calculateStayBilling,
  checkOverduePayments,
  getSettings,
  PartialDayRule,
  recalculateSchedulesAfterPayment,
} from '../../services/reservations'
import PageHeader from '../../components/ui/PageHeader'
import StatsCard from '../../components/ui/StatsCard'
import Modal from '../../components/ui/Modal'
import {
  buildPaymentPayloads,
  SmartPaymentFields,
  SmartPaymentValues,
} from '../../components/SmartPaymentFields'

interface DebtItem {
  key: string
  kind: 'invoice' | 'schedule' | 'stay'
  label: string
  link: string
  amountDue: number
  dueDate: string
  invoiceId: number | null
  reservationId: number | null
}

interface DebtorSummary {
  clientId: number
  clientName: string
  phone: string
  totalDueUsd: number
  oldestDueDate: string
  daysOverdue: number
  agingBucket: '0_7' | '8_30' | '30_plus'
  items: DebtItem[]
  followups: DebtFollowup[]
  latestFollowup: DebtFollowup | null
  recoveryStatus: DebtRecoveryStatus
}

const ACTION_LABELS: Record<DebtFollowupAction, string> = {
  call: 'Appel téléphonique',
  whatsapp: 'Message WhatsApp',
  sms: 'SMS',
  email: 'E-mail',
  visit: 'Visite / Comptoir',
  promise: 'Promesse de paiement',
  dispute: 'Litige signalé',
  note: 'Note interne',
}

const STATUS_META: Record<DebtRecoveryStatus, { label: string; badge: string }> = {
  to_follow_up: {
    label: 'À relancer',
    badge: 'bg-red-100 text-red-800 border-red-200',
  },
  promised: {
    label: 'Promesse en cours',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  disputed: {
    label: 'Litige',
    badge: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  recovered: {
    label: 'Recouvré',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  uncollectible: {
    label: 'Irrécupérable',
    badge: 'bg-slate-200 text-slate-700 border-slate-300',
  },
}

function getAgingBucket(days: number): '0_7' | '8_30' | '30_plus' {
  if (days <= 7) return '0_7'
  if (days <= 30) return '8_30'
  return '30_plus'
}

function sanitizePhoneForWa(phone: string): string | null {
  const digits = phone.replace(/[^0-9]/g, '')
  return digits.length >= 8 ? digits : null
}

export default function DebtRecoveryPage() {
  const { profile } = useAuth()
  const [debtors, setDebtors] = useState<DebtorSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [exchangeRate, setExchangeRate] = useState(2850)
  const [followupsTableMissing, setFollowupsTableMissing] = useState(false)

  // Filters
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | DebtRecoveryStatus>('all')
  const [agingFilter, setAgingFilter] = useState<'all' | '0_7' | '8_30' | '30_plus'>('all')

  // Follow-up modal
  const [followupTarget, setFollowupTarget] = useState<DebtorSummary | null>(null)
  const [actionType, setActionType] = useState<DebtFollowupAction>('call')
  const [recoveryStatus, setRecoveryStatus] = useState<DebtRecoveryStatus>('to_follow_up')
  const [promisedAmount, setPromisedAmount] = useState('')
  const [promisedDate, setPromisedDate] = useState('')
  const [nextFollowupDate, setNextFollowupDate] = useState('')
  const [followupNotes, setFollowupNotes] = useState('')
  const [savingFollowup, setSavingFollowup] = useState(false)

  // Quick payment modal
  const [payTarget, setPayTarget] = useState<DebtorSummary | null>(null)
  const [selectedItemKey, setSelectedItemKey] = useState<string>('')
  const [smartPayment, setSmartPayment] = useState<SmartPaymentValues>({
    usdAmount: '',
    cdfAmount: '',
    exchangeRate: 2850,
  })
  const [payMethod, setPayMethod] = useState('Espèces')
  const [payRef, setPayRef] = useState('')
  const [paying, setPaying] = useState(false)

  const loadData = async () => {
    setLoading(true)
    try {
      await checkOverduePayments().catch(() => {})
      const nowIso = new Date().toISOString()
      const [settings, invRes, schRes, activeStaysRes, fuRes] = await Promise.all([
        getSettings().catch(() => ({} as Record<string, string>)),
        supabase
          .from('invoices')
          .select(
            'id, invoice_number, client_id, reservation_id, total_amount, period_end, created_at, status, client:clients(id, full_name, phone), reservation:reservations(id, reservation_number), payments(amount, is_cancelled, is_refund)'
          )
          .in('status', ['issued', 'partially_paid']),
        supabase
          .from('payment_schedules')
          .select(
            'id, reservation_id, due_date, amount_due, amount_paid, status, reservation:reservations(id, reservation_number, client_id, client:clients(id, full_name, phone))'
          )
          .in('status', ['overdue', 'pending', 'partially_paid'])
          .lt('due_date', nowIso),
        supabase
          .from('reservations')
          .select(
            'id, reservation_number, client_id, check_in_actual, check_in_planned, check_out_planned, daily_rate, billing_mode, long_stay_tracking, stay_type:stay_types(*), client:clients(id, full_name, phone), payments(amount, is_cancelled, is_refund)'
          )
          .eq('status', 'in_progress'),
        supabase
          .from('debt_followups')
          .select('*, recorder:profiles(full_name)')
          .order('created_at', { ascending: false }),
      ])

      if (invRes.error) throw invRes.error
      if (schRes.error) throw schRes.error

      const fxRate = Math.max(1, Number(settings.exchange_rate_usd_cdf || 2850))
      setExchangeRate(fxRate)

      let allFollowups: DebtFollowup[] = []
      if (fuRes.error) {
        setFollowupsTableMissing(true)
      } else {
        setFollowupsTableMissing(false)
        allFollowups = (fuRes.data ?? []) as DebtFollowup[]
      }

      const byClient = new Map<
        number,
        {
          clientId: number
          clientName: string
          phone: string
          items: DebtItem[]
        }
      >()

      const ensureClient = (cid: number, name: string, phone: string) => {
        if (!byClient.has(cid)) {
          byClient.set(cid, {
            clientId: cid,
            clientName: name || 'Client inconnu',
            phone: phone || '',
            items: [],
          })
        }
        return byClient.get(cid)!
      }

      for (const inv of (invRes.data ?? []) as any[]) {
        const paid = (inv.payments || [])
          .filter((p: any) => !p.is_cancelled)
          .reduce((s: number, p: any) => {
            const amt = Math.abs(Number(p.amount || 0))
            return p.is_refund ? s - amt : s + amt
          }, 0)
        const due = Number(Math.max(0, Number(inv.total_amount || 0) - paid).toFixed(2))
        if (due <= 0.01) continue

        const cid = Number(inv.client_id || inv.client?.id || 0)
        const entry = ensureClient(cid, inv.client?.full_name || '-', inv.client?.phone || '')
        entry.items.push({
          key: `inv-${inv.id}`,
          kind: 'invoice',
          label: `${inv.invoice_number}${inv.reservation?.reservation_number ? ` (${inv.reservation.reservation_number})` : ''}`,
          link: `/invoices/${inv.id}`,
          amountDue: due,
          dueDate: inv.period_end || inv.created_at,
          invoiceId: inv.id,
          reservationId: inv.reservation_id ?? inv.reservation?.id ?? null,
        })
      }

      const scheduleByRes = new Map<number, any[]>()
      for (const sch of (schRes.data ?? []) as any[]) {
        const remaining = Number(
          Math.max(0, Number(sch.amount_due || 0) - Number(sch.amount_paid || 0)).toFixed(2)
        )
        if (remaining <= 0.01) continue
        const list = scheduleByRes.get(sch.reservation_id) ?? []
        list.push({ ...sch, remaining })
        scheduleByRes.set(sch.reservation_id, list)
      }

      for (const [resId, entries] of scheduleByRes.entries()) {
        const first = entries[0]
        const client = first.reservation?.client
        const cid = Number(client?.id || first.reservation?.client_id || 0)
        const totalDue = Number(
          entries.reduce((s: number, e: any) => s + e.remaining, 0).toFixed(2)
        )
        const sortedDates = entries.map((e: any) => e.due_date).sort()
        const entry = ensureClient(cid, client?.full_name || '-', client?.phone || '')
        entry.items.push({
          key: `sch-${resId}`,
          kind: 'schedule',
          label: `Échéancier ${first.reservation?.reservation_number || `#${resId}`} (${entries.length} éch.)`,
          link: `/reservations/${resId}`,
          amountDue: totalDue,
          dueDate: sortedDates[0],
          invoiceId: null,
          reservationId: resId,
        })
      }

      // 3. Séjours en cours dont les jours payés ou la sortie prévue sont dépassés (sans doublon avec facture/échéancier)
      const coveredResIds = new Set<number>()
      for (const c of byClient.values()) {
        for (const it of c.items) {
          if (it.reservationId) coveredResIds.add(it.reservationId)
        }
      }

      const rule = (settings.partial_day_rule as PartialDayRule) || 'full'
      for (const stay of (activeStaysRes.data ?? []) as any[]) {
        if (coveredResIds.has(stay.id)) continue
        const isPastPlanned = new Date(stay.check_out_planned).getTime() < Date.now()
        if (!isPastPlanned && stay.long_stay_tracking) continue

        const startIso = stay.check_in_actual || stay.check_in_planned
        const st = Array.isArray(stay.stay_type) ? stay.stay_type[0] : stay.stay_type
        const effectiveSt = st
          ? {
              billing_mode: st.billing_mode,
              duration_hours: st.duration_hours,
              overtime_hourly_rate: convertToUsd(
                Number(st.overtime_hourly_rate || 0),
                st.currency,
                fxRate
              ),
            }
          : stay.billing_mode
          ? { billing_mode: stay.billing_mode, duration_hours: 24, overtime_hourly_rate: 0 }
          : null

        const billing = calculateStayBilling(
          startIso,
          nowIso,
          Number(stay.daily_rate),
          effectiveSt,
          rule
        )
        const netPaid = (stay.payments || [])
          .filter((p: any) => !p.is_cancelled)
          .reduce(
            (s: number, p: any) =>
              p.is_refund ? s - Math.abs(Number(p.amount)) : s + Number(p.amount),
            0
          )

        const balanceDue = Number((billing.totalAmount - netPaid).toFixed(2))
        if (balanceDue <= 0.01) continue

        const rate = Number(stay.daily_rate)
        const coveredDays = rate > 0 ? Math.floor((netPaid / rate) * 10) / 10 : 0
        const dueDate =
          rate > 0
            ? new Date(
                new Date(startIso).getTime() + (netPaid / rate) * 24 * 60 * 60 * 1000
              ).toISOString()
            : startIso

        const cid = Number(stay.client_id || stay.client?.id || 0)
        const entry = ensureClient(cid, stay.client?.full_name || '-', stay.client?.phone || '')
        entry.items.push({
          key: `stay-${stay.id}`,
          kind: 'stay',
          label: isPastPlanned
            ? `Séjour ${stay.reservation_number} (sortie dépassée)`
            : `Séjour ${stay.reservation_number} (${coveredDays} j payés dépassés)`,
          link: `/reservations/${stay.id}`,
          amountDue: balanceDue,
          dueDate,
          invoiceId: null,
          reservationId: stay.id,
        })
      }

      const followupsByClient = new Map<number, DebtFollowup[]>()
      for (const f of allFollowups) {
        const arr = followupsByClient.get(f.client_id) ?? []
        arr.push(f)
        followupsByClient.set(f.client_id, arr)
      }

      const now = new Date()
      const summaries: DebtorSummary[] = []
      for (const c of byClient.values()) {
        const totalDueUsd = Number(
          c.items.reduce((s, it) => s + it.amountDue, 0).toFixed(2)
        )
        const sortedDates = c.items.map((it) => it.dueDate).sort()
        const oldestDueDate = sortedDates[0] || nowIso
        const daysOverdue = Math.max(0, differenceInDays(now, new Date(oldestDueDate)))
        const clientFollowups = followupsByClient.get(c.clientId) ?? []
        const latestFollowup = clientFollowups[0] ?? null
        const recoveryStatus: DebtRecoveryStatus = latestFollowup?.recovery_status || 'to_follow_up'

        summaries.push({
          clientId: c.clientId,
          clientName: c.clientName,
          phone: c.phone,
          totalDueUsd,
          oldestDueDate,
          daysOverdue,
          agingBucket: getAgingBucket(daysOverdue),
          items: c.items,
          followups: clientFollowups,
          latestFollowup,
          recoveryStatus,
        })
      }

      summaries.sort((a, b) => b.totalDueUsd - a.totalDueUsd)
      setDebtors(summaries)
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors du chargement du recouvrement')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return debtors.filter((d) => {
      if (statusFilter !== 'all' && d.recoveryStatus !== statusFilter) return false
      if (agingFilter !== 'all' && d.agingBucket !== agingFilter) return false
      if (q) {
        const matchesClient = d.clientName.toLowerCase().includes(q)
        const matchesPhone = d.phone.toLowerCase().includes(q)
        const matchesRef = d.items.some((it) => it.label.toLowerCase().includes(q))
        if (!matchesClient && !matchesPhone && !matchesRef) return false
      }
      return true
    })
  }, [debtors, search, statusFilter, agingFilter])

  const kpis = useMemo(() => {
    const totalDue = debtors.reduce((s, d) => s + d.totalDueUsd, 0)
    const promisedCount = debtors.filter((d) => d.recoveryStatus === 'promised').length
    const todayStr = format(new Date(), 'yyyy-MM-dd')
    const dueTodayCount = debtors.filter((d) => {
      const next = d.latestFollowup?.next_followup_date
      const prom = d.latestFollowup?.promised_date
      return (next && next <= todayStr) || (prom && prom <= todayStr)
    }).length

    const bucket0_7 = debtors
      .filter((d) => d.agingBucket === '0_7')
      .reduce((s, d) => s + d.totalDueUsd, 0)
    const bucket8_30 = debtors
      .filter((d) => d.agingBucket === '8_30')
      .reduce((s, d) => s + d.totalDueUsd, 0)
    const bucket30Plus = debtors
      .filter((d) => d.agingBucket === '30_plus')
      .reduce((s, d) => s + d.totalDueUsd, 0)

    return {
      totalDue,
      debtorsCount: debtors.length,
      promisedCount,
      dueTodayCount,
      bucket0_7,
      bucket8_30,
      bucket30Plus,
    }
  }, [debtors])

  const openFollowupModal = (d: DebtorSummary) => {
    setFollowupTarget(d)
    setActionType('call')
    setRecoveryStatus(d.recoveryStatus)
    setPromisedAmount(d.latestFollowup?.promised_amount ? String(d.latestFollowup.promised_amount) : '')
    setPromisedDate(d.latestFollowup?.promised_date || '')
    setNextFollowupDate('')
    setFollowupNotes('')
  }

  const handleSaveFollowup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!followupTarget) return
    if (!followupNotes.trim()) {
      toast.error('Veuillez saisir une note de suivi.')
      return
    }
    if (followupsTableMissing) {
      toast.error('Exécutez d’abord la migration SQL 20261214_debt_recovery.sql dans Supabase.')
      return
    }

    setSavingFollowup(true)
    try {
      const firstItem = followupTarget.items[0]
      const payload = {
        client_id: followupTarget.clientId,
        reservation_id: firstItem?.reservationId ?? null,
        invoice_id: firstItem?.invoiceId ?? null,
        action_type: actionType,
        recovery_status: recoveryStatus,
        promised_amount: promisedAmount ? Number(promisedAmount) : null,
        promised_date: promisedDate || null,
        next_followup_date: nextFollowupDate || null,
        notes: followupNotes.trim(),
        recorded_by: profile?.id ?? null,
      }

      const { data, error } = await supabase
        .from('debt_followups')
        .insert(payload)
        .select('id')
        .single()
      if (error) throw error

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'CREATE_DEBT_FOLLOWUP',
        entity_type: 'debt_followups',
        entity_id: data?.id ?? null,
        details: {
          client_id: followupTarget.clientId,
          action_type: actionType,
          recovery_status: recoveryStatus,
        },
      })

      toast.success('Relance enregistrée.')
      setFollowupTarget(null)
      await loadData()
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de l’enregistrement de la relance')
    } finally {
      setSavingFollowup(false)
    }
  }

  const openPayModal = (d: DebtorSummary) => {
    setPayTarget(d)
    setSelectedItemKey(d.items[0]?.key || '')
    setSmartPayment({
      usdAmount: '',
      cdfAmount: '',
      exchangeRate,
    })
    setPayMethod('Espèces')
    setPayRef('')
  }

  const selectedPayItem = useMemo(() => {
    if (!payTarget) return null
    return payTarget.items.find((it) => it.key === selectedItemKey) ?? payTarget.items[0] ?? null
  }, [payTarget, selectedItemKey])

  const handleQuickPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payTarget || !selectedPayItem) return
    const entries = buildPaymentPayloads(smartPayment)
    if (entries.length === 0) {
      toast.error('Veuillez saisir un montant en USD ou en CDF.')
      return
    }

    setPaying(true)
    try {
      const { error } = await supabase.from('payments').insert(
        entries.map((entry) => ({
          reservation_id: selectedPayItem.reservationId,
          invoice_id: selectedPayItem.invoiceId,
          amount: entry.amount,
          currency_paid: entry.currency_paid,
          amount_original: entry.amount_original,
          exchange_rate: entry.exchange_rate,
          payment_date: new Date().toISOString(),
          payment_method: payMethod,
          reference: payRef.trim() || null,
          recorded_by: profile?.id ?? null,
          notes: `Recouvrement — ${selectedPayItem.label}`,
        }))
      )
      if (error) throw error

      // Mettre à jour le statut de la facture si applicable
      if (selectedPayItem.invoiceId) {
        const { data: invData } = await supabase
          .from('invoices')
          .select('id, total_amount, payments(amount, is_cancelled, is_refund)')
          .eq('id', selectedPayItem.invoiceId)
          .single()

        if (invData) {
          const paidSum = ((invData as any).payments || [])
            .filter((p: any) => !p.is_cancelled)
            .reduce((s: number, p: any) => {
              const amt = Math.abs(Number(p.amount || 0))
              return p.is_refund ? s - amt : s + amt
            }, 0)
          const totalInv = Number((invData as any).total_amount || 0)
          const nextStatus = paidSum >= totalInv - 0.01 ? 'paid' : 'partially_paid'
          await supabase
            .from('invoices')
            .update({ status: nextStatus })
            .eq('id', selectedPayItem.invoiceId)
        }
      }

      if (selectedPayItem.reservationId) {
        await recalculateSchedulesAfterPayment(selectedPayItem.reservationId)
      }

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'DEBT_RECOVERY_PAYMENT',
        entity_type: selectedPayItem.invoiceId ? 'invoice' : 'reservation',
        entity_id: selectedPayItem.invoiceId ?? selectedPayItem.reservationId,
        details: {
          client_id: payTarget.clientId,
          entries,
          method: payMethod,
        },
      })

      toast.success('Paiement enregistré avec succès.')
      setPayTarget(null)
      await loadData()
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de l’encaissement')
    } finally {
      setPaying(false)
    }
  }

  const exportCsv = () => {
    const header =
      'Client,Téléphone,Montant dû (USD),Plus ancienne échéance,Jours retard,Statut recouvrement,Prochaine relance,Pièces'
    const lines = filtered.map((d) => {
      const refs = d.items.map((i) => i.label).join(' | ')
      return `"${d.clientName}","${d.phone}",${d.totalDueUsd.toFixed(2)},${d.oldestDueDate.substring(0, 10)},${d.daysOverdue},"${STATUS_META[d.recoveryStatus].label}","${d.latestFollowup?.next_followup_date || ''}","${refs}"`
    })
    const csv = [header, ...lines].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `recouvrement_${new Date().toISOString().substring(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recouvrement des dettes"
        subtitle="Suivi consolidé des clients débiteurs, relances, promesses de paiement et encaissement rapide USD/CDF."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
            >
              <RefreshCw className="w-4 h-4" />
              Actualiser
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          </div>
        }
      />

      {followupsTableMissing && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">
          <strong>Note :</strong> La table <code>gestappart.debt_followups</code> n’est pas encore créée dans Supabase. Les dettes et l’encaissement fonctionnent déjà ; exécutez la migration{' '}
          <code>supabase/migrations/20261214_debt_recovery.sql</code> pour activer l’historique des relances et promesses de paiement.
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          label="Total créances à recouvrer"
          value={formatUsd(kpis.totalDue)}
          trend={`≈ ${Math.round(kpis.totalDue * exchangeRate).toLocaleString('fr-FR')} CDF`}
          icon={HandCoins}
          color="red"
        />
        <StatsCard
          label="Clients débiteurs"
          value={kpis.debtorsCount}
          trend={`${kpis.dueTodayCount} dossier(s) à relancer aujourd’hui`}
          icon={Users}
          color="orange"
        />
        <StatsCard
          label="Promesses en cours"
          value={kpis.promisedCount}
          trend="Engagements de paiement enregistrés"
          icon={CalendarClock}
          color="blue"
        />
        <StatsCard
          label="Retard > 30 jours"
          value={formatUsd(kpis.bucket30Plus)}
          trend={`0–7j : ${formatUsd(kpis.bucket0_7)} · 8–30j : ${formatUsd(kpis.bucket8_30)}`}
          icon={AlertTriangle}
          color="purple"
        />
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un client, téléphone, facture, réservation..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Tous les statuts</option>
            <option value="to_follow_up">À relancer</option>
            <option value="promised">Promesse en cours</option>
            <option value="disputed">Litige</option>
            <option value="uncollectible">Irrécupérable</option>
          </select>

          <select
            value={agingFilter}
            onChange={(e) => setAgingFilter(e.target.value as any)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Toutes anciennetés</option>
            <option value="0_7">0 à 7 jours</option>
            <option value="8_30">8 à 30 jours</option>
            <option value="30_plus">Plus de 30 jours</option>
          </select>
        </div>
      </div>

      {/* Debtors List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            Chargement des dossiers de recouvrement...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <p className="text-sm font-medium text-slate-700">Aucun dossier débiteur trouvé.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((d) => {
              const meta = STATUS_META[d.recoveryStatus]
              const waPhone = sanitizePhoneForWa(d.phone)
              return (
                <div
                  key={d.clientId}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/clients/${d.clientId}`}
                        className="text-base font-bold text-slate-900 hover:text-blue-600 inline-flex items-center gap-1"
                      >
                        {d.clientName}
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                      </Link>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${meta.badge}`}
                      >
                        {meta.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                          d.daysOverdue > 30
                            ? 'bg-red-100 text-red-800'
                            : d.daysOverdue > 7
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {d.daysOverdue} j de retard
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      {d.phone && (
                        <div className="inline-flex items-center gap-2">
                          <a
                            href={`tel:${d.phone}`}
                            className="inline-flex items-center gap-1 text-slate-700 hover:text-blue-600 font-medium"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            {d.phone}
                          </a>
                          {waPhone && (
                            <a
                              href={`https://wa.me/${waPhone}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-emerald-700 hover:underline font-medium"
                            >
                              WhatsApp
                            </a>
                          )}
                        </div>
                      )}
                      <span>
                        Plus ancienne échéance :{' '}
                        <strong>
                          {format(new Date(d.oldestDueDate), 'dd/MM/yyyy', { locale: fr })}
                        </strong>
                      </span>
                    </div>

                    {/* Items */}
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {d.items.map((it) => (
                        <Link
                          key={it.key}
                          to={it.link}
                          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                        >
                          <span>{it.label}</span>
                          <span className="font-semibold text-red-600">
                            {formatUsd(it.amountDue)}
                          </span>
                        </Link>
                      ))}
                    </div>

                    {d.latestFollowup && (
                      <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-1.5">
                        <span className="font-semibold text-slate-700">
                          Dernière relance ({ACTION_LABELS[d.latestFollowup.action_type]}) :
                        </span>{' '}
                        {d.latestFollowup.notes}
                        {d.latestFollowup.promised_date && (
                          <span className="ml-2 text-amber-700 font-medium">
                            • Promesse :{' '}
                            {d.latestFollowup.promised_amount
                              ? `${formatUsd(Number(d.latestFollowup.promised_amount))} le `
                              : ''}
                            {format(new Date(d.latestFollowup.promised_date), 'dd/MM/yyyy', {
                              locale: fr,
                            })}
                          </span>
                        )}
                        {d.latestFollowup.next_followup_date && (
                          <span className="ml-2 text-blue-700 font-medium">
                            • Prochaine relance :{' '}
                            {format(new Date(d.latestFollowup.next_followup_date), 'dd/MM/yyyy', {
                              locale: fr,
                            })}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Amount & Actions */}
                  <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-3 shrink-0">
                    <div className="text-left lg:text-right">
                      <div className="text-xl font-extrabold text-red-600 tabular-nums">
                        {formatUsd(d.totalDueUsd)}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        ≈ {Math.round(d.totalDueUsd * exchangeRate).toLocaleString('fr-FR')} CDF
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openFollowupModal(d)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Relancer ({d.followups.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => openPayModal(d)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Encaisser
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Follow-up Modal */}
      <Modal
        isOpen={!!followupTarget}
        onClose={() => setFollowupTarget(null)}
        title={followupTarget ? `Suivi recouvrement — ${followupTarget.clientName}` : 'Suivi'}
      >
        {followupTarget && (
          <div className="space-y-5">
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-center justify-between">
              <span className="text-xs font-medium text-red-800">Dette totale actuelle</span>
              <span className="text-sm font-bold text-red-700">
                {formatUsdWithCdf(followupTarget.totalDueUsd, exchangeRate)}
              </span>
            </div>

            <form onSubmit={handleSaveFollowup} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Type d&apos;action
                  </label>
                  <select
                    value={actionType}
                    onChange={(e) => setActionType(e.target.value as DebtFollowupAction)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {Object.entries(ACTION_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nouveau statut
                  </label>
                  <select
                    value={recoveryStatus}
                    onChange={(e) => setRecoveryStatus(e.target.value as DebtRecoveryStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {Object.entries(STATUS_META).map(([k, meta]) => (
                      <option key={k} value={k}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Montant promis (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Optionnel"
                    value={promisedAmount}
                    onChange={(e) => setPromisedAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date promesse
                  </label>
                  <input
                    type="date"
                    value={promisedDate}
                    onChange={(e) => setPromisedDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prochaine relance
                  </label>
                  <input
                    type="date"
                    value={nextFollowupDate}
                    onChange={(e) => setNextFollowupDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Compte-rendu / Note <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Ex: Client joint par téléphone, promet de régler 50% vendredi..."
                  value={followupNotes}
                  onChange={(e) => setFollowupNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFollowupTarget(null)}
                  className="px-4 py-2 text-sm text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  Fermer
                </button>
                <button
                  type="submit"
                  disabled={savingFollowup}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-50"
                >
                  {savingFollowup && <Loader2 className="w-4 h-4 animate-spin" />}
                  Enregistrer la relance
                </button>
              </div>
            </form>

            {/* History */}
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                Historique des relances ({followupTarget.followups.length})
              </h4>
              {followupTarget.followups.length === 0 ? (
                <p className="text-xs text-slate-400">Aucune relance enregistrée pour ce client.</p>
              ) : (
                <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                  {followupTarget.followups.map((f) => (
                    <div
                      key={f.id}
                      className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          {ACTION_LABELS[f.action_type]} · {STATUS_META[f.recovery_status].label}
                        </span>
                        <span className="text-slate-400">
                          {format(new Date(f.created_at), 'dd/MM/yyyy HH:mm', { locale: fr })}
                        </span>
                      </div>
                      <p className="text-slate-700">{f.notes}</p>
                      {f.recorder?.full_name && (
                        <p className="text-[11px] text-slate-400">Par {f.recorder.full_name}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Quick Payment Modal */}
      <Modal
        isOpen={!!payTarget}
        onClose={() => setPayTarget(null)}
        title={payTarget ? `Encaisser — ${payTarget.clientName}` : 'Encaisser'}
      >
        {payTarget && (
          <form onSubmit={handleQuickPayment} className="space-y-4">
            {payTarget.items.length > 1 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Dossier à régler
                </label>
                <select
                  value={selectedItemKey}
                  onChange={(e) => setSelectedItemKey(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {payTarget.items.map((it) => (
                    <option key={it.key} value={it.key}>
                      {it.label} — Dû : {formatUsd(it.amountDue)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <SmartPaymentFields
              remainingBalanceUsd={selectedPayItem?.amountDue ?? payTarget.totalDueUsd}
              values={smartPayment}
              onChange={setSmartPayment}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mode de paiement
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="Espèces">Espèces</option>
                  <option value="Mobile Money">Mobile Money</option>
                  <option value="Virement bancaire">Virement bancaire</option>
                  <option value="Carte bancaire">Carte bancaire</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Référence (optionnel)
                </label>
                <input
                  type="text"
                  placeholder="N° reçu, transaction..."
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="px-4 py-2 text-sm text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={paying}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-50"
              >
                {paying && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirmer l&apos;encaissement
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}
