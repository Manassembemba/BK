import React, { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { ArrowLeft, Download, ExternalLink } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'

interface UnpaidRow {
  id: string
  client_id: number
  client_name: string
  phone: string
  reference_label: string
  reference_link: string
  amount_due: number
  currency: string
  oldest_due_date: string
  overdue_periods: number
}

function exportCSV(rows: UnpaidRow[]) {
  const header = 'Client,Téléphone,Réservation/Facture,Montant dû,Plus ancienne échéance,Périodes en retard'
  const lines = rows.map(
    (r) =>
      `"${r.client_name}","${r.phone}","${r.reference_label}",${r.amount_due.toFixed(2)},${r.oldest_due_date.substring(0, 10)},${r.overdue_periods}`
  )
  const csv = [header, ...lines].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `impayes_${new Date().toISOString().substring(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export default function UnpaidReport() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<UnpaidRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchUnpaid = async () => {
      setLoading(true)
      try {
        const [{ data: invoices, error: invErr }, { data: schedules, error: schErr }] = await Promise.all([
          supabase
            .from('invoices')
            .select('*, client:clients(id, full_name, phone), reservation:reservations(id, reservation_number, currency), payments(amount, is_cancelled, is_refund)')
            .in('status', ['issued', 'partially_paid']),
          supabase
            .from('payment_schedules')
            .select('*, reservation:reservations(id, reservation_number, currency, client:clients(id, full_name, phone))')
            .in('status', ['overdue', 'pending', 'partially_paid'])
            .lt('due_date', new Date().toISOString()),
        ])

        if (invErr) throw invErr
        if (schErr) throw schErr

        const unpaidList: UnpaidRow[] = []

        // 1. Unpaid / partially paid invoices
        for (const inv of invoices || []) {
          const paid = (inv.payments || [])
            .filter((p: any) => !p.is_cancelled)
            .reduce((s: number, p: any) => {
              const amt = Math.abs(Number(p.amount || 0))
              return p.is_refund ? s - amt : s + amt
            }, 0)
          const due = Math.max(0, Number(inv.total_amount || 0) - paid)
          if (due <= 0) continue

          unpaidList.push({
            id: `inv-${inv.id}`,
            client_id: inv.client_id,
            client_name: inv.client?.full_name || '-',
            phone: inv.client?.phone || '-',
            reference_label: `${inv.invoice_number} (${inv.reservation?.reservation_number || '-'})`,
            reference_link: `/invoices/${inv.id}`,
            amount_due: due,
            currency: inv.reservation?.currency || 'USD',
            oldest_due_date: inv.period_end || inv.created_at,
            overdue_periods: 1,
          })
        }

        // 2. Overdue long-stay schedules grouped by reservation
        const scheduleByRes = new Map<number, any[]>()
        for (const sch of schedules || []) {
          const remaining = Math.max(0, Number(sch.amount_due || 0) - Number(sch.amount_paid || 0))
          if (remaining <= 0) continue
          const arr = scheduleByRes.get(sch.reservation_id) || []
          arr.push({ ...sch, remaining })
          scheduleByRes.set(sch.reservation_id, arr)
        }

        for (const [resId, entries] of scheduleByRes.entries()) {
          const first = entries[0]
          const sortedDates = entries.map((e) => e.due_date).sort()
          const totalDue = entries.reduce((s, e) => s + e.remaining, 0)
          const client = first.reservation?.client
          unpaidList.push({
            id: `res-${resId}`,
            client_id: client?.id || 0,
            client_name: client?.full_name || '-',
            phone: client?.phone || '-',
            reference_label: `Échéancier ${first.reservation?.reservation_number || `#${resId}`}`,
            reference_link: `/reservations/${resId}`,
            amount_due: totalDue,
            currency: first.reservation?.currency || 'USD',
            oldest_due_date: sortedDates[0],
            overdue_periods: entries.length,
          })
        }

        unpaidList.sort((a, b) => a.oldest_due_date.localeCompare(b.oldest_due_date))
        setRows(unpaidList)
      } catch (err: any) {
        toast.error(err?.message || 'Erreur lors du chargement des impayés')
      } finally {
        setLoading(false)
      }
    }

    fetchUnpaid()
  }, [])

  const totalDueSum = rows.reduce((s, r) => s + r.amount_due, 0)

  const columns: Column<UnpaidRow>[] = [
    {
      header: 'Client',
      accessor: 'client_name',
      sortable: true,
      render: (row) =>
        row.client_id ? (
          <Link
            to={`/clients/${row.client_id}`}
            className="font-medium text-blue-600 hover:underline inline-flex items-center gap-1"
          >
            {row.client_name}
            <ExternalLink className="w-3 h-3" />
          </Link>
        ) : (
          row.client_name
        ),
    },
    {
      header: 'Téléphone',
      accessor: 'phone',
      render: (row) => row.phone,
    },
    {
      header: 'Réservation / Facture',
      accessor: 'reference_label',
      sortable: true,
      render: (row) => (
        <Link to={row.reference_link} className="text-blue-600 hover:underline font-medium">
          {row.reference_label}
        </Link>
      ),
    },
    {
      header: 'Montant dû',
      accessor: 'amount_due',
      sortable: true,
      render: (row) => (
        <span className="font-semibold text-red-600">
          {row.amount_due.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
          {row.currency}
        </span>
      ),
    },
    {
      header: 'Plus ancienne échéance',
      accessor: 'oldest_due_date',
      sortable: true,
      render: (row) => format(new Date(row.oldest_due_date), 'dd/MM/yyyy', { locale: fr }),
    },
    {
      header: 'Périodes en retard',
      accessor: 'overdue_periods',
      sortable: true,
      render: (row) => (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">
          {row.overdue_periods}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rapport des impayés"
        subtitle={`${rows.length} dossier(s) en attente de règlement — Total dû : ${totalDueSum.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`}
        actions={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('/reports')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-lg"
            >
              <ArrowLeft className="w-4 h-4" />
              Rapports
            </button>
            <button
              type="button"
              onClick={() => exportCSV(rows)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-green-700 bg-green-50 border border-green-300 hover:bg-green-100 rounded-lg"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          </div>
        }
      />

      <DataTable
        data={rows}
        columns={columns}
        loading={loading}
        searchPlaceholder="Rechercher par client, téléphone ou référence..."
        emptyMessage="Aucun impayé détecté"
      />
    </div>
  )
}
