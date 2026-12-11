import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import {
  ArrowLeft,
  Ban,
  CreditCard,
  Printer,
  Send,
  AlertCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Invoice, InvoiceStatus, Payment } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { recalculateSchedulesAfterPayment } from '../../services/reservations'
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

interface InvoiceDetailData extends Invoice {
  client?: any
  reservation?: any
  payments?: Payment[]
}

const PAYMENT_METHODS = [
  { value: 'Espèces', label: 'Espèces' },
  { value: 'Virement bancaire', label: 'Virement bancaire' },
  { value: 'Mobile Money', label: 'Mobile Money' },
  { value: 'Carte bancaire', label: 'Carte bancaire' },
  { value: 'Chèque', label: 'Chèque' },
]

export default function InvoiceDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user, profile } = useAuth()
  const canRecordPayment =
    profile?.role === 'admin' ||
    profile?.role === 'responsable' ||
    profile?.role === 'receptionniste'
  const canManageSensitive =
    profile?.role === 'admin' || profile?.role === 'responsable'

  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // Cancel invoice dialog
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [cancellationReason, setCancellationReason] = useState('')

  // Record payment modal
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [smartPayment, setSmartPayment] = useState<SmartPaymentValues>({
    usdAmount: '',
    cdfAmount: '',
    exchangeRate: 2850,
  })
  const [paymentMethod, setPaymentMethod] = useState('Espèces')
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')

  // Correct / Cancel payment modal
  const [correctModalOpen, setCorrectModalOpen] = useState(false)
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null)
  const [correctAction, setCorrectAction] = useState<'cancel' | 'correct'>('cancel')
  const [correctAmount, setCorrectAmount] = useState('')
  const [correctReason, setCorrectReason] = useState('')

  const fetchInvoice = async () => {
    if (!id) return
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('invoices')
        .select(
          '*, client:clients(*), reservation:reservations(*, apartment:apartments(*)), payments(*, recorder:profiles(full_name))'
        )
        .eq('id', Number(id))
        .single()

      if (error) throw error
      setInvoice(data as InvoiceDetailData)
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors du chargement de la facture')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchInvoice()
  }, [id])

  const createAuditLog = async (
    action: string,
    entityType: string,
    entityId: number | null,
    details: Record<string, any>
  ) => {
    await supabase.from('audit_logs').insert({
      user_id: user?.id || null,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details,
    })
  }

  const paymentSummary = useMemo(
    () => summarizePaymentsByCurrency(invoice?.payments),
    [invoice]
  )
  const paidAmount = paymentSummary.equivUsd

  const remainingBalance = useMemo(() => {
    if (!invoice) return 0
    return Math.max(0, Number(invoice.total_amount) - paidAmount)
  }, [invoice, paidAmount])

  const currency = invoice?.reservation?.currency || 'USD'

  const formatMoney = (amount: number) =>
    `${amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`

  const handleIssueInvoice = async () => {
    if (!invoice) return
    setSubmitting(true)
    try {
      const { error } = await supabase
        .from('invoices')
        .update({ status: 'issued' })
        .eq('id', invoice.id)

      if (error) throw error

      await createAuditLog('issue_invoice', 'invoice', invoice.id, {
        invoice_number: invoice.invoice_number,
        previous_status: invoice.status,
        new_status: 'issued',
      })

      toast.success('Facture émise avec succès')
      await fetchInvoice()
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'émission de la facture")
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancelInvoice = async () => {
    if (!invoice) return
    if (paidAmount > 0) {
      toast.error(
        'Impossible d’annuler une facture ayant des paiements actifs. Annulez d’abord les paiements liés.'
      )
      return
    }
    if (!cancellationReason.trim()) {
      toast.error("Veuillez saisir un motif d'annulation")
      return
    }
    setSubmitting(true)
    try {
      const { error } = await supabase
        .from('invoices')
        .update({
          status: 'cancelled',
          cancellation_reason: cancellationReason.trim(),
        })
        .eq('id', invoice.id)

      if (error) throw error

      await createAuditLog('cancel_invoice', 'invoice', invoice.id, {
        invoice_number: invoice.invoice_number,
        reason: cancellationReason.trim(),
      })

      toast.success('Facture annulée')
      setCancelDialogOpen(false)
      setCancellationReason('')
      await fetchInvoice()
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'annulation")
    } finally {
      setSubmitting(false)
    }
  }

  const updateInvoiceStatusFromPayments = async (
    invoiceId: number,
    totalAmount: number,
    newPaidTotal: number,
    currentStatus: InvoiceStatus
  ) => {
    if (currentStatus === 'cancelled') return
    let nextStatus: InvoiceStatus = currentStatus
    if (newPaidTotal >= totalAmount && totalAmount > 0) {
      nextStatus = 'paid'
    } else if (newPaidTotal > 0) {
      nextStatus = 'partially_paid'
    } else if (currentStatus === 'paid' || currentStatus === 'partially_paid') {
      nextStatus = 'issued'
    }

    if (nextStatus !== currentStatus) {
      await supabase.from('invoices').update({ status: nextStatus }).eq('id', invoiceId)
    }
  }

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!invoice || !user) return
    const entries = buildPaymentPayloads(smartPayment)
    if (entries.length === 0) {
      toast.error('Veuillez saisir un montant en USD ou en CDF')
      return
    }
    const totalUsd = entries.reduce((s, entry) => s + entry.amount, 0)
    setSubmitting(true)
    try {
      const { data: inserted, error } = await supabase
        .from('payments')
        .insert(
          entries.map((entry) => ({
            invoice_id: invoice.id,
            reservation_id: invoice.reservation_id,
            amount: entry.amount,
            currency_paid: entry.currency_paid,
            amount_original: entry.amount_original,
            exchange_rate: entry.exchange_rate,
            payment_method: paymentMethod,
            reference: paymentReference.trim() || null,
            recorded_by: user.id,
            notes: paymentNotes.trim() || null,
            is_correction: false,
            is_cancelled: false,
          }))
        )
        .select()

      if (error) throw error

      const newPaid = paidAmount + totalUsd
      await updateInvoiceStatusFromPayments(
        invoice.id,
        Number(invoice.total_amount),
        newPaid,
        invoice.status
      )
      await recalculateSchedulesAfterPayment(invoice.reservation_id)

      await createAuditLog('record_payment', 'payment', inserted?.[0]?.id || null, {
        invoice_id: invoice.id,
        invoice_number: invoice.invoice_number,
        amount_usd: totalUsd,
        breakdown: entries.map((en) => `${en.amount_original} ${en.currency_paid}`).join(' + '),
        payment_method: paymentMethod,
      })

      toast.success('Paiement enregistré')
      setPaymentModalOpen(false)
      setSmartPayment((prev) => ({ ...prev, usdAmount: '', cdfAmount: '' }))
      setPaymentReference('')
      setPaymentNotes('')
      await fetchInvoice()
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'enregistrement du paiement")
    } finally {
      setSubmitting(false)
    }
  }

  const openCorrectModal = (payment: Payment) => {
    setSelectedPayment(payment)
    setCorrectAction('cancel')
    setCorrectAmount(String(payment.amount))
    setCorrectReason('')
    setCorrectModalOpen(true)
  }

  const handleCorrectOrCancelPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!invoice || !selectedPayment || !user) return
    if (!correctReason.trim()) {
      toast.error('Veuillez saisir un motif')
      return
    }
    setSubmitting(true)
    try {
      // Mark original payment as cancelled
      const { error: cancelErr } = await supabase
        .from('payments')
        .update({
          is_cancelled: true,
          correction_reason: correctReason.trim(),
        })
        .eq('id', selectedPayment.id)

      if (cancelErr) throw cancelErr

      let newPaid = paidAmount - Number(selectedPayment.amount)

      if (correctAction === 'correct') {
        const correctedAmt = Number(correctAmount)
        if (!correctedAmt || correctedAmt <= 0) {
          toast.error('Montant de correction invalide')
          setSubmitting(false)
          return
        }
        const { error: insertErr } = await supabase.from('payments').insert({
          invoice_id: invoice.id,
          reservation_id: invoice.reservation_id,
          amount: correctedAmt,
          payment_method: selectedPayment.payment_method,
          reference: selectedPayment.reference,
          recorded_by: user.id,
          notes: `Correction du paiement #${selectedPayment.id}`,
          is_correction: true,
          is_cancelled: false,
          original_payment_id: selectedPayment.id,
          correction_reason: correctReason.trim(),
        })
        if (insertErr) throw insertErr
        newPaid += correctedAmt
      }

      await updateInvoiceStatusFromPayments(
        invoice.id,
        Number(invoice.total_amount),
        Math.max(0, newPaid),
        invoice.status
      )
      await recalculateSchedulesAfterPayment(invoice.reservation_id)

      await createAuditLog(
        correctAction === 'cancel' ? 'cancel_payment' : 'correct_payment',
        'payment',
        selectedPayment.id,
        {
          invoice_id: invoice.id,
          original_amount: selectedPayment.amount,
          new_amount: correctAction === 'correct' ? Number(correctAmount) : 0,
          reason: correctReason.trim(),
        }
      )

      toast.success(
        correctAction === 'cancel' ? 'Paiement annulé' : 'Paiement corrigé avec succès'
      )
      setCorrectModalOpen(false)
      setSelectedPayment(null)
      await fetchInvoice()
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la modification du paiement')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 bg-gray-200 rounded animate-pulse" />
        <div className="h-96 bg-white rounded-xl border border-gray-200 animate-pulse" />
      </div>
    )
  }

  if (!invoice) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
        <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
        <p className="text-gray-700 font-medium">Facture introuvable</p>
        <button
          type="button"
          onClick={() => navigate('/invoices')}
          className="mt-4 px-4 py-2 text-sm font-medium text-blue-600 hover:underline"
        >
          Retour aux factures
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar (hidden when printing) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/invoices')}
            className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900">{invoice.invoice_number}</h1>
              <StatusBadge status={invoice.status} />
            </div>
            <p className="text-sm text-gray-500">
              Créée le {format(new Date(invoice.created_at), 'dd MMMM yyyy', { locale: fr })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canRecordPayment && invoice.status === 'draft' && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleIssueInvoice}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Émettre la facture
            </button>
          )}

          {canRecordPayment && invoice.status !== 'paid' && invoice.status !== 'cancelled' && (
            <button
              type="button"
              onClick={() => {
                setSmartPayment((prev) => ({
                  ...prev,
                  usdAmount: remainingBalance > 0 ? remainingBalance.toFixed(2) : '',
                  cdfAmount: '',
                }))
                setPaymentModalOpen(true)
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg"
            >
              <CreditCard className="w-4 h-4" />
              Enregistrer un paiement
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-lg"
          >
            <Printer className="w-4 h-4" />
            Imprimer / PDF
          </button>

          {canManageSensitive && invoice.status !== 'cancelled' && (
            <button
              type="button"
              onClick={() => setCancelDialogOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg"
            >
              <Ban className="w-4 h-4" />
              Annuler la facture
            </button>
          )}
        </div>
      </div>

      {/* Printable Invoice Card */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 sm:p-8 print:border-none print:shadow-none print:p-0">
        {/* Print Header */}
        <div className="flex justify-between items-start border-b border-gray-200 pb-6 mb-6">
          <div>
            <h2 className="text-xl font-bold text-gray-900">BK HOUSE</h2>
            <p className="text-sm text-gray-500">Gestion d'appartements &amp; Séjours</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold text-gray-900">FACTURE {invoice.invoice_number}</p>
            <p className="text-sm text-gray-500">
              Date : {format(new Date(invoice.created_at), 'dd/MM/yyyy', { locale: fr })}
            </p>
            <div className="mt-1">
              <StatusBadge status={invoice.status} />
            </div>
          </div>
        </div>

        {/* Client & Apartment Info */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <div className="bg-gray-50 rounded-lg p-4">
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
              Client
            </h3>
            <p className="font-semibold text-gray-900">{invoice.client?.full_name || '-'}</p>
            {invoice.client?.phone && (
              <p className="text-sm text-gray-600">Tél : {invoice.client.phone}</p>
            )}
            {invoice.client?.email && (
              <p className="text-sm text-gray-600">Email : {invoice.client.email}</p>
            )}
          </div>

          <div className="bg-gray-50 rounded-lg p-4">
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
              Appartement &amp; Réservation
            </h3>
            <p className="font-semibold text-gray-900">
              {invoice.reservation?.apartment?.name || '-'}
            </p>
            <p className="text-sm text-gray-600">
              Réservation : {invoice.reservation?.reservation_number || '-'}
            </p>
            <p className="text-sm text-gray-600">
              Période : {format(new Date(invoice.period_start), 'dd/MM/yyyy', { locale: fr })} →{' '}
              {format(new Date(invoice.period_end), 'dd/MM/yyyy', { locale: fr })}
            </p>
          </div>
        </div>

        {/* Billing Summary Table */}
        <div className="overflow-x-auto mb-8">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase">
                <th className="py-3">Description</th>
                <th className="py-3 text-right">Tarif journalier</th>
                <th className="py-3 text-right">Jours facturés</th>
                <th className="py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-sm">
              <tr>
                <td className="py-4 font-medium text-gray-900">
                  Séjour — {invoice.reservation?.apartment?.name || 'Appartement'} (
                  {format(new Date(invoice.period_start), 'dd/MM/yyyy', { locale: fr })} au{' '}
                  {format(new Date(invoice.period_end), 'dd/MM/yyyy', { locale: fr })})
                </td>
                <td className="py-4 text-right text-gray-700">
                  {formatMoney(Number(invoice.daily_rate))}
                </td>
                <td className="py-4 text-right text-gray-700">{invoice.days_billed}</td>
                <td className="py-4 text-right font-semibold text-gray-900">
                  {formatMoney(Number(invoice.total_amount))}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Totals */}
        <div className="flex justify-end">
          <div className="w-full sm:w-72 space-y-2 text-sm">
            <div className="flex justify-between text-gray-600">
              <span>Total facturé :</span>
              <span className="font-semibold text-gray-900">
                {formatMoney(Number(invoice.total_amount))}
              </span>
            </div>
            <div className="flex justify-between text-green-700 gap-3">
              <span>Total payé :</span>
              <span className="font-semibold text-right">
                {paymentSummary.primaryLabel}
                {paymentSummary.equivLabel && (
                  <span className="block text-xs text-gray-500 font-normal">
                    ({paymentSummary.equivLabel})
                  </span>
                )}
              </span>
            </div>
            <div className="flex justify-between border-t border-gray-200 pt-2 text-base font-bold gap-3">
              <span>Solde restant :</span>
              <span className={remainingBalance > 0 ? 'text-red-600 text-right' : 'text-gray-900'}>
                {remainingBalance > 0 ? formatUsdWithCdf(remainingBalance) : formatMoney(0)}
              </span>
            </div>
          </div>
        </div>

        {invoice.status === 'cancelled' && invoice.cancellation_reason && (
          <div className="mt-6 p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
            <strong>Motif d'annulation :</strong> {invoice.cancellation_reason}
          </div>
        )}
      </div>

      {/* Payments History */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 print:hidden">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Historique des paiements</h2>
        {!invoice.payments || invoice.payments.length === 0 ? (
          <p className="text-sm text-gray-500">Aucun paiement enregistré pour cette facture.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase">
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Montant</th>
                  <th className="py-3 px-3">Méthode</th>
                  <th className="py-3 px-3">Référence</th>
                  <th className="py-3 px-3">Statut</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {invoice.payments.map((p) => {
                  const disp = formatSinglePaymentDisplay(p)
                  return (
                    <tr key={p.id} className={p.is_cancelled ? 'bg-gray-50 opacity-60' : ''}>
                      <td className="py-3 px-3">
                        {format(new Date(p.payment_date), 'dd/MM/yyyy HH:mm', { locale: fr })}
                      </td>
                      <td className="py-3 px-3 font-medium">
                        <div>{disp.primary}</div>
                        {disp.secondary && (
                          <div className="text-xs text-gray-500 font-normal">{disp.secondary}</div>
                        )}
                      </td>
                    <td className="py-3 px-3">{p.payment_method || '-'}</td>
                    <td className="py-3 px-3">{p.reference || '-'}</td>
                    <td className="py-3 px-3">
                      {p.is_cancelled ? (
                        <StatusBadge status="cancelled" label="Annulé" />
                      ) : p.is_correction ? (
                        <StatusBadge status="partially_paid" label="Correction" />
                      ) : (
                        <StatusBadge status="paid" label="Normal" />
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {!p.is_cancelled && invoice.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => openCorrectModal(p)}
                          className="text-xs font-medium text-orange-600 hover:text-orange-800"
                        >
                          Corriger / Annuler
                        </button>
                      )}
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Cancel Invoice Dialog */}
      <ConfirmDialog
        isOpen={cancelDialogOpen}
        onClose={() => setCancelDialogOpen(false)}
        onConfirm={handleCancelInvoice}
        title="Annuler la facture"
        message="Êtes-vous sûr de vouloir annuler cette facture ? Cette action est irréversible."
        confirmLabel="Annuler la facture"
        loading={submitting}
      >
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Motif d'annulation *
        </label>
        <textarea
          rows={3}
          value={cancellationReason}
          onChange={(e) => setCancellationReason(e.target.value)}
          placeholder="Saisissez le motif..."
          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
        />
      </ConfirmDialog>

      {/* Record Payment Modal */}
      <Modal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title="Enregistrer un paiement"
        size="md"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <SmartPaymentFields
            remainingBalanceUsd={remainingBalance > 0 ? remainingBalance : 0}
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
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Référence</label>
            <input
              type="text"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="N° reçu, transaction..."
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={paymentNotes}
              onChange={(e) => setPaymentNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setPaymentModalOpen(false)}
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

      {/* Correct / Cancel Payment Modal */}
      <Modal
        isOpen={correctModalOpen}
        onClose={() => setCorrectModalOpen(false)}
        title="Corriger ou annuler le paiement"
        size="md"
      >
        <form onSubmit={handleCorrectOrCancelPayment} className="space-y-4">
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
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nouveau montant ({currency}) *
              </label>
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
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Motif (audit) *
            </label>
            <textarea
              rows={3}
              required
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder="Expliquez la raison de cette modification..."
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCorrectModalOpen(false)}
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
