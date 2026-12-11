import React, { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { Plus, XCircle, Edit3, FileText } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Payment } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { recalculateSchedulesAfterPayment } from '../../services/reservations'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'
import StatusBadge from '../../components/ui/StatusBadge'
import Modal from '../../components/ui/Modal'
import DateQuickFilters from '../../components/ui/DateQuickFilters'
import {
  buildPaymentPayloads,
  SmartPaymentFields,
  SmartPaymentValues,
} from '../../components/SmartPaymentFields'
import { formatSinglePaymentDisplay } from '../../lib/currency'

interface PaymentRow extends Payment {
  client_name?: string
  reservation_number?: string
  invoice_number?: string
  recorder_name?: string
}

interface ReservationOption {
  id: number
  reservation_number: string
  client_name: string
  apartment_name: string
  total_due: number
  total_paid: number
  invoices: { id: number; invoice_number: string; status: string; total_amount: number }[]
}

const PAYMENT_METHODS = ['Espèces', 'Virement bancaire', 'Mobile Money', 'Carte bancaire', 'Chèque']
const STATUS_FILTERS = [
  { value: 'all', label: 'Tous' },
  { value: 'active', label: 'Actif' },
  { value: 'cancelled', label: 'Annulé' },
  { value: 'correction', label: 'Correction' },
]

function formatMoney(amount: number, currency = 'USD') {
  return `${amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
}

export default function PaymentList() {
  const { user, profile } = useAuth()
  const canRecordPayment =
    profile?.role === 'admin' ||
    profile?.role === 'responsable' ||
    profile?.role === 'receptionniste'
  const canManageSensitive =
    profile?.role === 'admin' || profile?.role === 'responsable'
  const [payments, setPayments] = useState<PaymentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('all')
  const [methodFilter, setMethodFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  // New payment modal
  const [newPaymentOpen, setNewPaymentOpen] = useState(false)
  const [smartPayment, setSmartPayment] = useState<SmartPaymentValues>({
    usdAmount: '',
    cdfAmount: '',
    exchangeRate: 2850,
  })
  const [newMethod, setNewMethod] = useState('Espèces')
  const [newReference, setNewReference] = useState('')
  const [newNotes, setNewNotes] = useState('')
  const [newReservationId, setNewReservationId] = useState('')
  const [newInvoiceId, setNewInvoiceId] = useState('')
  const [reservationOptions, setReservationOptions] = useState<ReservationOption[]>([])
  const [submitting, setSubmitting] = useState(false)

  // Correct / Cancel modal
  const [correctOpen, setCorrectOpen] = useState(false)
  const [selectedPayment, setSelectedPayment] = useState<PaymentRow | null>(null)
  const [correctAction, setCorrectAction] = useState<'cancel' | 'correct'>('cancel')
  const [correctAmount, setCorrectAmount] = useState('')
  const [correctReason, setCorrectReason] = useState('')

  const fetchPayments = async () => {
    setLoading(true)
    try {
      const [{ data, error }, { data: resvData }] = await Promise.all([
        supabase
          .from('payments')
          .select(
            '*, reservation:reservations(reservation_number, currency, client:clients(full_name)), invoice:invoices(invoice_number), recorder:profiles(full_name)'
          )
          .order('payment_date', { ascending: false }),
        supabase
          .from('reservations')
          .select(
            'id, reservation_number, total_planned_amount, status, client:clients(full_name), apartment:apartments(name), invoices(id, invoice_number, status, total_amount), payments(amount, is_cancelled, is_refund)'
          )
          .neq('status', 'cancelled')
          .order('created_at', { ascending: false })
          .limit(100),
      ])

      if (error) throw error

      const rows: PaymentRow[] = (data || []).map((p: any) => ({
        ...p,
        client_name: p.reservation?.client?.full_name || '-',
        reservation_number: p.reservation?.reservation_number || '-',
        invoice_number: p.invoice?.invoice_number || '-',
        recorder_name: p.recorder?.full_name || '-',
      }))

      const options: ReservationOption[] = (resvData || []).map((r: any) => {
        const activeInvs = (r.invoices || []).filter((i: any) => i.status !== 'cancelled')
        const totalDue =
          activeInvs.length > 0
            ? activeInvs.reduce((s: number, i: any) => s + Number(i.total_amount), 0)
            : Number(r.total_planned_amount || 0)
        const totalPaid = (r.payments || [])
          .filter((p: any) => !p.is_cancelled)
          .reduce((s: number, p: any) => (p.is_refund ? s - Math.abs(Number(p.amount)) : s + Number(p.amount)), 0)
        return {
          id: r.id,
          reservation_number: r.reservation_number,
          client_name: r.client?.full_name || 'Client',
          apartment_name: r.apartment?.name || '-',
          total_due: totalDue,
          total_paid: totalPaid,
          invoices: activeInvs,
        }
      })

      setPayments(rows)
      setReservationOptions(options)
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors du chargement des paiements')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchPayments()
  }, [])

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (statusFilter === 'active' && (p.is_cancelled || p.is_correction)) return false
      if (statusFilter === 'cancelled' && !p.is_cancelled) return false
      if (statusFilter === 'correction' && !p.is_correction) return false
      if (methodFilter !== 'all' && p.payment_method !== methodFilter) return false
      if (dateFrom) {
        const pd = p.payment_date.substring(0, 10)
        if (pd < dateFrom) return false
      }
      if (dateTo) {
        const pd = p.payment_date.substring(0, 10)
        if (pd > dateTo) return false
      }
      return true
    })
  }, [payments, statusFilter, methodFilter, dateFrom, dateTo])

  const createAuditLog = async (action: string, entityId: number | null, details: Record<string, any>) => {
    await supabase.from('audit_logs').insert({
      user_id: user?.id || null,
      action,
      entity_type: 'payment',
      entity_id: entityId,
      details,
    })
  }

  const updateInvoiceStatusAfterPayment = async (invoiceId: number) => {
    const { data: inv } = await supabase
      .from('invoices')
      .select('*, payments(amount, is_cancelled)')
      .eq('id', invoiceId)
      .single()

    if (!inv || inv.status === 'cancelled') return

    const paid = (inv.payments || [])
      .filter((p: any) => !p.is_cancelled)
      .reduce((s: number, p: any) => s + Number(p.amount), 0)
    const total = Number(inv.total_amount)

    let status = inv.status
    if (paid >= total && total > 0) status = 'paid'
    else if (paid > 0) status = 'partially_paid'
    else status = 'issued'

    if (status !== inv.status) {
      await supabase.from('invoices').update({ status }).eq('id', invoiceId)
    }
  }

  const handleNewPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    const entries = buildPaymentPayloads(smartPayment)
    if (entries.length === 0 || !newReservationId.trim()) {
      toast.error('Réservation et montant (USD ou CDF) requis')
      return
    }
    const totalUsd = entries.reduce((s, en) => s + en.amount, 0)
    setSubmitting(true)
    try {
      const { data: inserted, error } = await supabase
        .from('payments')
        .insert(
          entries.map((entry) => ({
            reservation_id: Number(newReservationId),
            invoice_id: newInvoiceId.trim() ? Number(newInvoiceId) : null,
            amount: entry.amount,
            currency_paid: entry.currency_paid,
            amount_original: entry.amount_original,
            exchange_rate: entry.exchange_rate,
            payment_method: newMethod,
            reference: newReference.trim() || null,
            recorded_by: user.id,
            notes: newNotes.trim() || null,
            is_correction: false,
            is_cancelled: false,
          }))
        )
        .select()

      if (error) throw error

      if (newInvoiceId.trim()) {
        await updateInvoiceStatusAfterPayment(Number(newInvoiceId))
      }
      await recalculateSchedulesAfterPayment(Number(newReservationId))

      await createAuditLog('record_payment', inserted?.[0]?.id || null, {
        amount_usd: totalUsd,
        breakdown: entries.map((en) => `${en.amount_original} ${en.currency_paid}`).join(' + '),
        reservation_id: newReservationId,
        invoice_id: newInvoiceId,
      })

      toast.success('Paiement enregistré')
      setNewPaymentOpen(false)
      setSmartPayment((prev) => ({ ...prev, usdAmount: '', cdfAmount: '' }))
      setNewReservationId('')
      setNewInvoiceId('')
      setNewReference('')
      setNewNotes('')
      await fetchPayments()
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'enregistrement")
    } finally {
      setSubmitting(false)
    }
  }

  const openCorrect = (p: PaymentRow) => {
    setSelectedPayment(p)
    setCorrectAction('cancel')
    setCorrectAmount(String(p.amount))
    setCorrectReason('')
    setCorrectOpen(true)
  }

  const handleCorrectOrCancel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedPayment || !user) return
    if (!correctReason.trim()) {
      toast.error('Motif requis')
      return
    }
    setSubmitting(true)
    try {
      await supabase
        .from('payments')
        .update({ is_cancelled: true, correction_reason: correctReason.trim() })
        .eq('id', selectedPayment.id)

      if (correctAction === 'correct') {
        const amt = Number(correctAmount)
        if (!amt || amt <= 0) {
          toast.error('Montant invalide')
          setSubmitting(false)
          return
        }
        await supabase.from('payments').insert({
          reservation_id: selectedPayment.reservation_id,
          invoice_id: selectedPayment.invoice_id,
          amount: amt,
          payment_method: selectedPayment.payment_method,
          reference: selectedPayment.reference,
          recorded_by: user.id,
          notes: `Correction du paiement #${selectedPayment.id}`,
          is_correction: true,
          is_cancelled: false,
          original_payment_id: selectedPayment.id,
          correction_reason: correctReason.trim(),
        })
      }

      if (selectedPayment.invoice_id) {
        await updateInvoiceStatusAfterPayment(selectedPayment.invoice_id)
      }
      await recalculateSchedulesAfterPayment(selectedPayment.reservation_id)

      await createAuditLog(
        correctAction === 'cancel' ? 'cancel_payment' : 'correct_payment',
        selectedPayment.id,
        {
          original_amount: selectedPayment.amount,
          new_amount: correctAction === 'correct' ? Number(correctAmount) : 0,
          reason: correctReason.trim(),
        }
      )

      toast.success(correctAction === 'cancel' ? 'Paiement annulé' : 'Paiement corrigé')
      setCorrectOpen(false)
      setSelectedPayment(null)
      await fetchPayments()
    } catch (err: any) {
      toast.error(err?.message || 'Erreur')
    } finally {
      setSubmitting(false)
    }
  }

  const getPaymentStatus = (p: PaymentRow) => {
    if (p.is_cancelled) return { status: 'cancelled', label: 'Annulé' }
    if (p.is_correction) return { status: 'partially_paid', label: 'Correction' }
    return { status: 'paid', label: 'Actif' }
  }

  const columns: Column<PaymentRow>[] = [
    {
      header: 'Date',
      accessor: 'payment_date',
      sortable: true,
      render: (row) => format(new Date(row.payment_date), 'dd/MM/yyyy HH:mm', { locale: fr }),
    },
    {
      header: 'Réservation',
      accessor: 'reservation_number',
      sortable: true,
      render: (row) => row.reservation_number,
    },
    {
      header: 'Facture',
      accessor: 'invoice_number',
      sortable: true,
      render: (row) => (
        <span className="flex items-center gap-1 text-blue-700">
          <FileText className="w-3.5 h-3.5" />
          {row.invoice_number}
        </span>
      ),
    },
    {
      header: 'Client',
      accessor: 'client_name',
      sortable: true,
      render: (row) => row.client_name,
    },
    {
      header: 'Montant',
      accessor: 'amount',
      sortable: true,
      render: (row) => {
        const disp = formatSinglePaymentDisplay(row)
        return (
          <div>
            <span className={`font-semibold ${row.is_cancelled ? 'line-through text-gray-400' : 'text-gray-900'}`}>
              {disp.primary}
            </span>
            {disp.secondary && (
              <span className="block text-xs text-emerald-700">{disp.secondary}</span>
            )}
          </div>
        )
      },
    },
    { header: 'Méthode', accessor: 'payment_method', sortable: true, render: (row) => row.payment_method || '-' },
    { header: 'Référence', accessor: 'reference', render: (row) => row.reference || '-' },
    { header: 'Enregistré par', accessor: 'recorder_name', render: (row) => row.recorder_name },
    {
      header: 'Statut',
      accessor: 'is_cancelled',
      render: (row) => {
        const { status, label } = getPaymentStatus(row)
        return <StatusBadge status={status} label={label} />
      },
    },
    {
      header: 'Actions',
      render: (row) =>
        canManageSensitive && !row.is_cancelled ? (
          <button
            type="button"
            onClick={() => openCorrect(row)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-orange-700 bg-orange-50 hover:bg-orange-100 rounded-lg"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Corriger / Annuler
          </button>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Paiements"
        subtitle="Suivi de tous les paiements encaissés"
        actions={
          canRecordPayment ? (
            <button
              type="button"
              onClick={() => setNewPaymentOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Nouveau paiement
            </button>
          ) : undefined
        }
      />

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 space-y-3">
        <DateQuickFilters
          dateFrom={dateFrom}
          dateTo={dateTo}
          onChange={(from, to) => {
            setDateFrom(from)
            setDateTo(to)
          }}
          allowAll
        />
        <div className="flex flex-wrap gap-4 items-end">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Du</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Au</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Méthode</label>
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Toutes</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          {STATUS_FILTERS.map((sf) => (
            <button
              key={sf.value}
              type="button"
              onClick={() => setStatusFilter(sf.value)}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors ${
                statusFilter === sf.value
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              {sf.label}
            </button>
          ))}
        </div>
        {(dateFrom || dateTo || methodFilter !== 'all' || statusFilter !== 'all') && (
          <button
            type="button"
            onClick={() => { setDateFrom(''); setDateTo(''); setMethodFilter('all'); setStatusFilter('all') }}
            className="inline-flex items-center gap-1.5 text-sm text-red-600 hover:text-red-800"
          >
            <XCircle className="w-4 h-4" />
            Réinitialiser
          </button>
        )}
        </div>
      </div>

      <DataTable
        data={filteredPayments}
        columns={columns}
        loading={loading}
        searchPlaceholder="Rechercher par client, réservation, référence..."
        emptyMessage="Aucun paiement trouvé"
      />

      {/* New Payment Modal */}
      <Modal
        isOpen={newPaymentOpen}
        onClose={() => setNewPaymentOpen(false)}
        title="Enregistrer un paiement"
        size="md"
      >
        <form onSubmit={handleNewPayment} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Réservation *</label>
            <select
              required
              value={newReservationId}
              onChange={(e) => {
                const resId = e.target.value
                setNewReservationId(resId)
                const found = reservationOptions.find((r) => String(r.id) === resId)
                const openInv = found?.invoices.find((i) => i.status !== 'paid') || found?.invoices[0]
                setNewInvoiceId(openInv ? String(openInv.id) : '')
              }}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Sélectionner une réservation...</option>
              {reservationOptions.map((r) => {
                const rem = Math.max(0, r.total_due - r.total_paid)
                return (
                  <option key={r.id} value={String(r.id)}>
                    {r.reservation_number} — {r.client_name} ({r.apartment_name}) · Reste : {rem.toFixed(2)} USD
                  </option>
                )
              })}
            </select>
          </div>
          {(() => {
            const selectedRes = reservationOptions.find((r) => String(r.id) === newReservationId)
            const invs = selectedRes?.invoices ?? []
            const remBalance = selectedRes
              ? Math.max(0, Number((selectedRes.total_due - selectedRes.total_paid).toFixed(2)))
              : null
            return (
              <>
                {invs.length > 0 && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Facture associée</label>
                    <select
                      value={newInvoiceId}
                      onChange={(e) => setNewInvoiceId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Aucune facture spécifique</option>
                      {invs.map((inv) => (
                        <option key={inv.id} value={String(inv.id)}>
                          {inv.invoice_number} ({Number(inv.total_amount).toFixed(2)} USD)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <SmartPaymentFields
                  remainingBalanceUsd={remBalance}
                  values={smartPayment}
                  onChange={setSmartPayment}
                />
              </>
            )
          })()}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Méthode</label>
            <select
              value={newMethod}
              onChange={(e) => setNewMethod(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Référence</label>
            <input
              type="text"
              value={newReference}
              onChange={(e) => setNewReference(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setNewPaymentOpen(false)}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-50"
            >
              {submitting ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Correct / Cancel Modal */}
      <Modal
        isOpen={correctOpen}
        onClose={() => setCorrectOpen(false)}
        title="Modifier le paiement"
        size="md"
      >
        <form onSubmit={handleCorrectOrCancel} className="space-y-4">
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setCorrectAction('cancel')}
              className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border ${
                correctAction === 'cancel'
                  ? 'bg-red-50 border-red-500 text-red-700'
                  : 'bg-white border-gray-300 text-gray-700'
              }`}
            >
              Annuler le paiement
            </button>
            <button
              type="button"
              onClick={() => setCorrectAction('correct')}
              className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border ${
                correctAction === 'correct'
                  ? 'bg-orange-50 border-orange-500 text-orange-700'
                  : 'bg-white border-gray-300 text-gray-700'
              }`}
            >
              Corriger le montant
            </button>
          </div>
          {correctAction === 'correct' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nouveau montant *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={correctAmount}
                onChange={(e) => setCorrectAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Motif (audit) *</label>
            <textarea
              rows={3}
              required
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder="Raison de la modification..."
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCorrectOpen(false)}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              Fermer
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50"
            >
              {submitting ? 'Traitement...' : 'Valider'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
