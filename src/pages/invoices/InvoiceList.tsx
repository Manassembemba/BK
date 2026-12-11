import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { Eye, FileText } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Invoice, InvoiceStatus } from '../../lib/types'
import { PaymentCurrencySummary, summarizePaymentsByCurrency, formatUsdWithCdf } from '../../lib/currency'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'
import StatusBadge from '../../components/ui/StatusBadge'

interface InvoiceRow extends Invoice {
  paid_amount: number
  paid_summary: PaymentCurrencySummary
  balance: number
}

const STATUS_FILTERS: { value: 'all' | InvoiceStatus; label: string }[] = [
  { value: 'all', label: 'Toutes' },
  { value: 'draft', label: 'Brouillon' },
  { value: 'issued', label: 'Émise' },
  { value: 'partially_paid', label: 'Partiellement payée' },
  { value: 'paid', label: 'Payée' },
  { value: 'cancelled', label: 'Annulée' },
]

export default function InvoiceList() {
  const navigate = useNavigate()
  const [invoices, setInvoices] = useState<InvoiceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all')

  const fetchInvoices = async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('invoices')
        .select('*, client:clients(full_name), reservation:reservations(reservation_number, currency), payments(amount, currency_paid, amount_original, exchange_rate, is_cancelled, is_refund)')
        .order('created_at', { ascending: false })

      if (error) throw error

      const enriched: InvoiceRow[] = (data || []).map((inv: any) => {
        const paid_summary = summarizePaymentsByCurrency(inv.payments)
        const paid = paid_summary.equivUsd
        const total = Number(inv.total_amount || 0)
        return {
          ...inv,
          paid_amount: paid,
          paid_summary,
          balance: Math.max(0, Number((total - paid).toFixed(2))),
        }
      })

      setInvoices(enriched)
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors du chargement des factures')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchInvoices()
  }, [])

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'all') return invoices
    return invoices.filter((inv) => inv.status === statusFilter)
  }, [invoices, statusFilter])

  const formatMoney = (amount: number, currency = 'USD') =>
    `${amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`

  const columns: Column<InvoiceRow>[] = [
    {
      header: 'N° Facture',
      accessor: 'invoice_number',
      sortable: true,
      render: (row) => (
        <span className="font-medium text-gray-900 flex items-center gap-1.5">
          <FileText className="w-4 h-4 text-blue-500" />
          {row.invoice_number}
        </span>
      ),
    },
    {
      header: 'Client',
      accessor: 'client.full_name',
      sortable: true,
      render: (row) => row.client?.full_name || '-',
    },
    {
      header: 'Réservation',
      accessor: 'reservation.reservation_number',
      sortable: true,
      render: (row) => row.reservation?.reservation_number || '-',
    },
    {
      header: 'Période',
      accessor: 'period_start',
      sortable: true,
      render: (row) =>
        `${format(new Date(row.period_start), 'dd/MM/yyyy', { locale: fr })} → ${format(
          new Date(row.period_end),
          'dd/MM/yyyy',
          { locale: fr }
        )}`,
    },
    {
      header: 'Total',
      accessor: 'total_amount',
      sortable: true,
      render: (row) => formatMoney(Number(row.total_amount), row.reservation?.currency || 'USD'),
    },
    {
      header: 'Payé',
      accessor: 'paid_amount',
      sortable: true,
      render: (row) => (
        <div className="text-green-700 font-medium">
          <div>{row.paid_summary.primaryLabel}</div>
          {row.paid_summary.equivLabel && (
            <div className="text-[11px] text-gray-500 font-normal">
              ({row.paid_summary.equivLabel})
            </div>
          )}
        </div>
      ),
    },
    {
      header: 'Solde',
      accessor: 'balance',
      sortable: true,
      render: (row) => (
        <span className={row.balance > 0 ? 'text-red-600 font-medium' : 'text-gray-500'}>
          {row.balance > 0
            ? formatUsdWithCdf(row.balance)
            : formatMoney(0, row.reservation?.currency || 'USD')}
        </span>
      ),
    },
    {
      header: 'Statut',
      accessor: 'status',
      sortable: true,
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      header: 'Actions',
      render: (row) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            navigate(`/invoices/${row.id}`)
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
        >
          <Eye className="w-3.5 h-3.5" />
          Voir
        </button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Factures"
        subtitle="Consultez et gérez les factures générées pour les réservations"
      />

      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setStatusFilter(item.value)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
              statusFilter === item.value
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <DataTable
        data={filteredInvoices}
        columns={columns}
        loading={loading}
        searchPlaceholder="Rechercher par n° facture, client ou réservation..."
        emptyMessage="Aucune facture trouvée"
        onRowClick={(row) => navigate(`/invoices/${row.id}`)}
      />
    </div>
  )
}
