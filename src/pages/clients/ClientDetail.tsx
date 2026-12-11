import React, { useEffect, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { ArrowLeft, Edit2, User, Phone, Mail, FileText, Calendar, CreditCard, Loader2 } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Client, Reservation, Invoice, Payment } from '../../lib/types'
import { summarizePaymentsByCurrency, formatUsdWithCdf } from '../../lib/currency'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'

const idTypeLabels: Record<string, string> = {
  passport: 'Passeport',
  carte_identite: "Carte d'identité",
  carte_etudiant: "Carte d'étudiant",
  permis_conduire: 'Permis de conduire',
  autre: 'Autre',
}

type ReservationWithApt = Reservation & { apartment?: { name: string } }
type InvoiceWithPayments = Invoice & { payments?: Pick<Payment, 'amount' | 'is_cancelled'>[] }

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [client, setClient] = useState<Client | null>(null)
  const [reservations, setReservations] = useState<ReservationWithApt[]>([])
  const [invoices, setInvoices] = useState<InvoiceWithPayments[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!id) return

    const fetchData = async () => {
      try {
        setLoading(true)
        const [clientRes, resRes, invRes] = await Promise.all([
          supabase.from('clients').select('*').eq('id', id).single(),
          supabase
            .from('reservations')
            .select('*, apartment:apartments(name)')
            .eq('client_id', id)
            .order('check_in_planned', { ascending: false }),
          supabase
            .from('invoices')
            .select('*, payments(amount, currency_paid, amount_original, exchange_rate, is_cancelled, is_refund)')
            .eq('client_id', id)
            .order('created_at', { ascending: false }),
        ])

        if (clientRes.error) throw clientRes.error
        setClient(clientRes.data as Client)
        setReservations((resRes.data || []) as ReservationWithApt[])
        setInvoices((invRes.data || []) as InvoiceWithPayments[])
      } catch (err: any) {
        toast.error('Erreur lors du chargement: ' + (err.message || ''))
        navigate('/clients')
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [id, navigate])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    )
  }

  if (!client) return null

  const getPaidAmount = (inv: InvoiceWithPayments) =>
    summarizePaymentsByCurrency(inv.payments).equivUsd

  const totalUnpaid = invoices
    .filter((inv) => !['paid', 'cancelled'].includes(inv.status))
    .reduce((sum, inv) => sum + (Number(inv.total_amount) - getPaidAmount(inv)), 0)

  return (
    <div className="space-y-6">
      <PageHeader
        title={client.full_name}
        subtitle="Fiche client complète"
        actions={
          <div className="flex items-center gap-3">
            <Link
              to="/clients"
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour
            </Link>
            <Link
              to={`/clients/${client.id}/edit`}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg shadow-sm transition-colors"
            >
              <Edit2 className="w-4 h-4" />
              Modifier
            </Link>
          </div>
        }
      />

      {/* Client info + Solde dû */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Info Card */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-4 col-span-2">
          <div className="flex items-center gap-2 text-gray-700 font-semibold mb-2">
            <User className="w-5 h-5 text-blue-500" />
            <span>Informations personnelles</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            <InfoRow icon={<User className="w-4 h-4" />} label="Nom complet" value={client.full_name} />
            <InfoRow
              icon={<Phone className="w-4 h-4" />}
              label="Téléphone"
              value={client.phone ? (
                <a href={`tel:${client.phone}`} className="text-blue-600 hover:underline">{client.phone}</a>
              ) : '—'}
            />
            <InfoRow
              icon={<Mail className="w-4 h-4" />}
              label="Email"
              value={client.email ? (
                <a href={`mailto:${client.email}`} className="text-blue-600 hover:underline">{client.email}</a>
              ) : '—'}
            />
            <InfoRow
              icon={<FileText className="w-4 h-4" />}
              label="Pièce d'identité"
              value={client.id_type
                ? `${idTypeLabels[client.id_type] || client.id_type}${client.id_number ? ' — ' + client.id_number : ''}`
                : '—'}
            />
            {client.notes && (
              <div className="sm:col-span-2">
                <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Notes</span>
                <p className="mt-1 text-sm text-gray-700 whitespace-pre-line">{client.notes}</p>
              </div>
            )}
            <InfoRow
              icon={<Calendar className="w-4 h-4" />}
              label="Client depuis"
              value={format(parseISO(client.created_at), 'dd MMMM yyyy', { locale: fr })}
            />
          </div>
        </div>

        {/* Solde dû */}
        <div className={`rounded-xl border shadow-sm p-6 flex flex-col items-center justify-center ${totalUnpaid > 0 ? 'bg-red-50 border-red-200' : 'bg-green-50 border-green-200'}`}>
          <CreditCard className={`w-10 h-10 mb-2 ${totalUnpaid > 0 ? 'text-red-500' : 'text-green-500'}`} />
          <span className="text-sm font-medium text-gray-600 mb-1">Solde dû total</span>
          <span className={`text-3xl font-bold ${totalUnpaid > 0 ? 'text-red-700' : 'text-green-700'}`}>
            {totalUnpaid.toFixed(2)} USD
          </span>
          {totalUnpaid > 0 && (
            <span className="mt-2 text-xs text-red-500 text-center">
              Montant impayé sur {invoices.filter((i) => !['paid', 'cancelled'].includes(i.status)).length} facture(s) active(s)
            </span>
          )}
          {totalUnpaid === 0 && (
            <span className="mt-2 text-xs text-green-600">Toutes les factures sont à jour</span>
          )}
        </div>
      </div>

      {/* Reservations History */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h2 className="text-base font-semibold text-gray-900 mb-4 flex items-center gap-2">
          <Calendar className="w-5 h-5 text-purple-500" />
          Historique des séjours
        </h2>
        {reservations.length === 0 ? (
          <p className="text-sm text-gray-400 italic">Aucun séjour enregistré pour ce client.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  <th className="pb-2 pr-4">N° Réservation</th>
                  <th className="pb-2 pr-4">Appartement</th>
                  <th className="pb-2 pr-4">Arrivée prévue</th>
                  <th className="pb-2 pr-4">Départ prévu</th>
                  <th className="pb-2 pr-4">Montant</th>
                  <th className="pb-2">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {reservations.map((r) => (
                  <tr
                    key={r.id}
                    className="hover:bg-gray-50 cursor-pointer"
                    onClick={() => navigate(`/reservations/${r.id}`)}
                  >
                    <td className="py-2 pr-4 font-mono text-xs text-gray-600">{r.reservation_number}</td>
                    <td className="py-2 pr-4 text-gray-700">{r.apartment?.name || '—'}</td>
                    <td className="py-2 pr-4 text-gray-700">
                      {format(parseISO(r.check_in_planned), 'dd MMM yyyy', { locale: fr })}
                    </td>
                    <td className="py-2 pr-4 text-gray-700">
                      {format(parseISO(r.check_out_planned), 'dd MMM yyyy', { locale: fr })}
                    </td>
                    <td className="py-2 pr-4 text-gray-700">
                      {r.total_planned_amount != null ? `${Number(r.total_planned_amount).toFixed(2)} USD` : '—'}
                    </td>
                    <td className="py-2">
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invoices & Payments */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h2 className="text-base font-semibold text-gray-900 mb-4 flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-green-500" />
          Factures et paiements
        </h2>
        {invoices.length === 0 ? (
          <p className="text-sm text-gray-400 italic">Aucune facture pour ce client.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  <th className="pb-2 pr-4">N° Facture</th>
                  <th className="pb-2 pr-4">Période</th>
                  <th className="pb-2 pr-4">Total</th>
                  <th className="pb-2 pr-4">Payé</th>
                  <th className="pb-2 pr-4">Solde</th>
                  <th className="pb-2">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {invoices.map((inv) => {
                  const paySum = summarizePaymentsByCurrency(inv.payments)
                  const balance = Math.max(0, Number(inv.total_amount) - paySum.equivUsd)
                  return (
                    <tr
                      key={inv.id}
                      className="hover:bg-gray-50 cursor-pointer"
                      onClick={() => navigate(`/invoices/${inv.id}`)}
                    >
                      <td className="py-2 pr-4 font-mono text-xs text-gray-600">{inv.invoice_number}</td>
                      <td className="py-2 pr-4 text-gray-700">
                        {format(parseISO(inv.period_start), 'dd MMM', { locale: fr })} →{' '}
                        {format(parseISO(inv.period_end), 'dd MMM yyyy', { locale: fr })}
                      </td>
                      <td className="py-2 pr-4 text-gray-700">{Number(inv.total_amount).toFixed(2)} USD</td>
                      <td className="py-2 pr-4 text-green-700 font-medium">
                        <div>{paySum.primaryLabel}</div>
                        {paySum.equivLabel && (
                          <div className="text-[11px] text-gray-500 font-normal">({paySum.equivLabel})</div>
                        )}
                      </td>
                      <td className={`py-2 pr-4 font-semibold ${balance > 0 ? 'text-red-600' : 'text-gray-500'}`}>
                        {balance > 0 ? formatUsdWithCdf(balance) : '0.00 USD'}
                      </td>
                      <td className="py-2">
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
  )
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
}) {
  return (
    <div>
      <span className="flex items-center gap-1 text-xs font-medium text-gray-500 uppercase tracking-wide mb-0.5">
        {icon}
        {label}
      </span>
      <span className="text-sm text-gray-800">{value}</span>
    </div>
  )
}
