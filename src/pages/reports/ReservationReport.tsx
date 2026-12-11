import React, { useEffect, useMemo, useState } from 'react'
import { format, startOfMonth, endOfMonth, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { Download, ArrowLeft } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts'
import { supabase } from '../../lib/supabase'
import { Reservation, ReservationStatus, Apartment, Client } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'
import StatusBadge from '../../components/ui/StatusBadge'
import DateQuickFilters from '../../components/ui/DateQuickFilters'

const STATUS_LABELS: Record<ReservationStatus, string> = {
  pending: 'En attente',
  confirmed: 'Confirmée',
  in_progress: 'En cours',
  completed: 'Terminée',
  cancelled: 'Annulée',
}

const STATUS_COLORS: Record<string, string> = {
  pending: '#f59e0b',
  confirmed: '#3b82f6',
  in_progress: '#8b5cf6',
  completed: '#10b981',
  cancelled: '#ef4444',
}

const ALL_STATUSES: ReservationStatus[] = ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled']

function exportCSV(rows: Reservation[]) {
  const header = 'N° Réservation,Client,Appartement,Statut,Entrée prévue,Sortie prévue,Montant planifié'
  const lines = rows.map(
    (r) =>
      `"${r.reservation_number}","${(r as any).client?.full_name || ''}","${(r as any).apartment?.name || ''}",${r.status},${r.check_in_planned.substring(0, 10)},${r.check_out_planned.substring(0, 10)},${r.total_planned_amount || 0}`
  )
  const csv = [header, ...lines].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `reservations_${new Date().toISOString().substring(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export default function ReservationReport() {
  const navigate = useNavigate()
  const now = new Date()
  const [dateFrom, setDateFrom] = useState(format(startOfMonth(now), 'yyyy-MM-dd'))
  const [dateTo, setDateTo] = useState(format(endOfMonth(now), 'yyyy-MM-dd'))
  const [statusFilter, setStatusFilter] = useState<ReservationStatus | 'all'>('all')
  const [apartmentFilter, setApartmentFilter] = useState<number | 'all'>('all')
  const [clientSearch, setClientSearch] = useState('')
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [apartments, setApartments] = useState<Pick<Apartment, 'id' | 'name'>[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetch = async () => {
      setLoading(true)
      try {
        const [{ data: resv }, { data: apts }] = await Promise.all([
          supabase
            .from('reservations')
            .select('*, client:clients(full_name, phone), apartment:apartments(name)')
            .gte('check_in_planned', dateFrom)
            .lte('check_in_planned', `${dateTo}T23:59:59`)
            .order('check_in_planned', { ascending: false }),
          supabase.from('apartments').select('id, name').order('name'),
        ])
        setReservations(resv || [])
        setApartments(apts || [])
      } catch (err: any) {
        toast.error(err?.message || 'Erreur lors du chargement')
      } finally {
        setLoading(false)
      }
    }
    fetch()
  }, [dateFrom, dateTo])

  const filteredReservations = useMemo(() => {
    return reservations.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (apartmentFilter !== 'all' && r.apartment_id !== apartmentFilter) return false
      if (clientSearch.trim()) {
        const name = (r as any).client?.full_name?.toLowerCase() || ''
        if (!name.includes(clientSearch.trim().toLowerCase())) return false
      }
      return true
    })
  }, [reservations, statusFilter, apartmentFilter, clientSearch])

  const statusCounts = useMemo(() => {
    const counts: Partial<Record<ReservationStatus, number>> = {}
    for (const r of filteredReservations) {
      counts[r.status] = (counts[r.status] || 0) + 1
    }
    return ALL_STATUSES.map((s) => ({ name: STATUS_LABELS[s], value: counts[s] || 0, status: s }))
  }, [filteredReservations])

  const columns: Column<Reservation>[] = [
    {
      header: 'N° Réservation',
      accessor: 'reservation_number',
      sortable: true,
    },
    {
      header: 'Client',
      accessor: 'client.full_name',
      sortable: true,
      render: (row) => (row as any).client?.full_name || '-',
    },
    {
      header: 'Appartement',
      accessor: 'apartment.name',
      sortable: true,
      render: (row) => (row as any).apartment?.name || '-',
    },
    {
      header: 'Statut',
      accessor: 'status',
      sortable: true,
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      header: 'Entrée prévue',
      accessor: 'check_in_planned',
      sortable: true,
      render: (row) => format(parseISO(row.check_in_planned), 'dd/MM/yyyy', { locale: fr }),
    },
    {
      header: 'Sortie prévue',
      accessor: 'check_out_planned',
      sortable: true,
      render: (row) => format(parseISO(row.check_out_planned), 'dd/MM/yyyy', { locale: fr }),
    },
    {
      header: 'Montant planifié',
      accessor: 'total_planned_amount',
      sortable: true,
      render: (row) =>
        row.total_planned_amount
          ? `${Number(row.total_planned_amount).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} ${row.currency}`
          : '-',
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rapport des réservations"
        subtitle={`${filteredReservations.length} réservation(s) trouvée(s)`}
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
              onClick={() => exportCSV(filteredReservations)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-green-700 bg-green-50 border border-green-300 hover:bg-green-100 rounded-lg"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          </div>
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
          <label className="block text-xs font-medium text-gray-500 mb-1">Statut</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReservationStatus | 'all')}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Tous</option>
            {ALL_STATUSES.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Appartement</label>
          <select
            value={apartmentFilter === 'all' ? 'all' : String(apartmentFilter)}
            onChange={(e) => setApartmentFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Tous</option>
            {apartments.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Client</label>
          <input
            type="text"
            value={clientSearch}
            onChange={(e) => setClientSearch(e.target.value)}
            placeholder="Nom du client..."
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <h2 className="text-sm font-semibold text-gray-900 mb-4">Répartition par statut (barres)</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={statusCounts} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                {statusCounts.map((entry, idx) => (
                  <Cell key={idx} fill={STATUS_COLORS[entry.status] || '#94a3b8'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <h2 className="text-sm font-semibold text-gray-900 mb-4">Répartition par statut (camembert)</h2>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie
                data={statusCounts.filter((s) => s.value > 0)}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                outerRadius={80}
                label={({ name, value }) => `${name}: ${value}`}
              >
                {statusCounts.map((entry, idx) => (
                  <Cell key={idx} fill={STATUS_COLORS[entry.status] || '#94a3b8'} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Summary badges */}
      <div className="flex flex-wrap gap-3">
        {statusCounts.map((s) => (
          <div key={s.status} className="bg-white rounded-lg border border-gray-200 px-4 py-2 flex items-center gap-2 shadow-sm">
            <div className="w-3 h-3 rounded-full" style={{ background: STATUS_COLORS[s.status] }} />
            <span className="text-sm text-gray-700">{s.name}</span>
            <span className="text-sm font-bold text-gray-900">{s.value}</span>
          </div>
        ))}
      </div>

      <DataTable
        data={filteredReservations as any}
        columns={columns as any}
        loading={loading}
        searchPlaceholder="Rechercher..."
        emptyMessage="Aucune réservation pour cette période"
      />
    </div>
  )
}
