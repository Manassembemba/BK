import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { Plus, Eye, Edit } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Apartment, Reservation } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'
import StatusBadge from '../../components/ui/StatusBadge'
import DateQuickFilters from '../../components/ui/DateQuickFilters'

export const ReservationList: React.FC = () => {
  const navigate = useNavigate()
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [apartments, setApartments] = useState<Apartment[]>([])
  const [loading, setLoading] = useState(true)

  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [apartmentFilter, setApartmentFilter] = useState<string>('all')
  const [dateFrom, setDateFrom] = useState<string>('')
  const [dateTo, setDateTo] = useState<string>('')

  const fetchData = async () => {
    try {
      setLoading(true)
      const [resResult, aptResult] = await Promise.all([
        supabase
          .from('reservations')
          .select('*, apartment:apartments(name), client:clients(full_name)')
          .order('created_at', { ascending: false }),
        supabase.from('apartments').select('id, name').order('name'),
      ])

      if (resResult.error) throw resResult.error
      if (aptResult.error) throw aptResult.error

      setReservations((resResult.data as Reservation[]) ?? [])
      setApartments((aptResult.data as Apartment[]) ?? [])
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors du chargement des réservations')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  const filteredReservations = useMemo(() => {
    return reservations.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (apartmentFilter !== 'all' && String(r.apartment_id) !== apartmentFilter) return false
      if (dateFrom && r.check_in_planned < dateFrom) return false
      if (dateTo && r.check_in_planned > `${dateTo}T23:59:59`) return false
      return true
    })
  }, [reservations, statusFilter, apartmentFilter, dateFrom, dateTo])

  const columns: Column<Reservation>[] = [
    {
      header: 'N° Réservation',
      accessor: 'reservation_number',
      sortable: true,
      render: (row) => (
        <Link
          to={`/reservations/${row.id}`}
          className="font-medium text-blue-600 hover:underline"
        >
          {row.reservation_number}
        </Link>
      ),
    },
    {
      header: 'Client',
      accessor: 'client.full_name',
      sortable: true,
      render: (row) => row.client?.full_name || '-',
    },
    {
      header: 'Appartement',
      accessor: 'apartment.name',
      sortable: true,
      render: (row) => (
        <div>
          <span className="font-medium text-gray-900">{row.apartment?.name || '-'}</span>
          {row.stay_type_name && (
            <span className="ml-2 inline-block text-[11px] font-medium px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
              {row.stay_type_name}
            </span>
          )}
        </div>
      ),
    },
    {
      header: 'Arrivée',
      accessor: 'check_in_planned',
      sortable: true,
      render: (row) =>
        format(new Date(row.check_in_planned), 'dd/MM/yyyy HH:mm', { locale: fr }),
    },
    {
      header: 'Départ',
      accessor: 'check_out_planned',
      sortable: true,
      render: (row) =>
        format(new Date(row.check_out_planned), 'dd/MM/yyyy HH:mm', { locale: fr }),
    },
    {
      header: 'Statut',
      accessor: 'status',
      sortable: true,
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      header: 'Montant',
      accessor: 'total_planned_amount',
      sortable: true,
      render: (row) =>
        row.total_planned_amount != null
          ? `${Number(row.total_planned_amount).toFixed(2)} ${row.currency || 'USD'}`
          : '-',
    },
    {
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <Link
            to={`/reservations/${row.id}`}
            className="p-1.5 text-gray-500 hover:text-blue-600 rounded-md hover:bg-blue-50 transition-colors"
            title="Voir"
          >
            <Eye className="w-4 h-4" />
          </Link>
          {row.status !== 'completed' && row.status !== 'cancelled' && (
            <Link
              to={`/reservations/${row.id}/edit`}
              className="p-1.5 text-gray-500 hover:text-amber-600 rounded-md hover:bg-amber-50 transition-colors"
              title="Modifier"
            >
              <Edit className="w-4 h-4" />
            </Link>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Réservations"
        subtitle="Gérez les réservations d'appartements"
        actions={
          <Link
            to="/reservations/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Nouvelle réservation
          </Link>
        }
      />

      {/* Filter bar */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Statut</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">Tous les statuts</option>
              <option value="pending">En attente</option>
              <option value="confirmed">Confirmée</option>
              <option value="in_progress">En cours</option>
              <option value="completed">Terminée</option>
              <option value="cancelled">Annulée</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Appartement</label>
            <select
              value={apartmentFilter}
              onChange={(e) => setApartmentFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">Tous les appartements</option>
              {apartments.map((apt) => (
                <option key={apt.id} value={String(apt.id)}>
                  {apt.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Du</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Au</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
        <div className="pt-3 border-t border-gray-100">
          <DateQuickFilters
            dateFrom={dateFrom}
            dateTo={dateTo}
            onChange={(from, to) => {
              setDateFrom(from)
              setDateTo(to)
            }}
            allowAll
          />
        </div>
      </div>

      <DataTable
        data={filteredReservations}
        columns={columns}
        loading={loading}
        searchPlaceholder="Rechercher par numéro, client, appartement..."
        emptyMessage="Aucune réservation trouvée"
        onRowClick={(row) => navigate(`/reservations/${row.id}`)}
      />
    </div>
  )
}

export default ReservationList
