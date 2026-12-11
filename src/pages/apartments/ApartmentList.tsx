import React, { useEffect, useState, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Eye, Edit2, Power, Building } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Apartment } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'
import StatusBadge from '../../components/ui/StatusBadge'
import ConfirmDialog from '../../components/ui/ConfirmDialog'

export default function ApartmentList() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const isAdmin = profile?.role === 'admin'

  const [apartments, setApartments] = useState<Apartment[]>([])
  const [loading, setLoading] = useState(true)
  const [apartmentToDelete, setApartmentToDelete] = useState<Apartment | null>(null)
  const [deleting, setDeleting] = useState(false)

  const fetchApartments = async () => {
    try {
      setLoading(true)
      const { data, error } = await supabase
        .from('apartments')
        .select('*')
        .order('name', { ascending: true })

      if (error) throw error
      setApartments((data as Apartment[]) || [])
    } catch (err: any) {
      toast.error('Erreur lors du chargement des appartements: ' + (err.message || ''))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchApartments()
  }, [])

  const handleToggleDisabled = async () => {
    if (!apartmentToDelete) return
    const nextStatus = apartmentToDelete.status === 'disabled' ? 'available' : 'disabled'
    setDeleting(true)
    try {
      const { error } = await supabase
        .from('apartments')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', apartmentToDelete.id)

      if (error) throw error

      // Audit log
      await supabase.from('audit_logs').insert({
        user_id: profile?.id,
        action: nextStatus === 'disabled' ? 'DISABLE_APARTMENT' : 'ENABLE_APARTMENT',
        entity_type: 'apartments',
        entity_id: apartmentToDelete.id,
        details: { name: apartmentToDelete.name, status: nextStatus },
      })

      toast.success(
        nextStatus === 'disabled'
          ? 'Appartement désactivé avec succès.'
          : 'Appartement réactivé avec succès.'
      )
      setApartmentToDelete(null)
      fetchApartments()
    } catch (err: any) {
      toast.error('Impossible de modifier le statut: ' + (err.message || ''))
    } finally {
      setDeleting(false)
    }
  }

  const columns: Column<Apartment>[] = useMemo(
    () => [
      {
        header: 'Nom',
        accessor: 'name',
        sortable: true,
        render: (apt) => (
          <div className="flex items-center gap-2 font-medium text-gray-900">
            <Building className="w-4 h-4 text-gray-400" />
            <Link
              to={`/apartments/${apt.id}`}
              className="text-blue-600 hover:text-blue-800 hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {apt.name}
            </Link>
          </div>
        ),
      },
      {
        header: 'Capacité',
        accessor: 'capacity',
        sortable: true,
        render: (apt) => (
          <span className="text-gray-600">
            {apt.capacity} {apt.capacity > 1 ? 'personnes' : 'personne'}
          </span>
        ),
      },
      {
        header: 'Statut',
        accessor: 'status',
        sortable: true,
        render: (apt) => <StatusBadge status={apt.status} />,
      },
      {
        header: 'Actions',
        className: 'text-right',
        render: (apt) => (
          <div
            className="flex items-center justify-end gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => navigate(`/apartments/${apt.id}`)}
              className="p-1.5 text-gray-500 hover:text-blue-600 rounded-lg hover:bg-gray-100 transition-colors"
              title="Voir"
            >
              <Eye className="w-4 h-4" />
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => navigate(`/apartments/${apt.id}/edit`)}
                  className="p-1.5 text-gray-500 hover:text-amber-600 rounded-lg hover:bg-gray-100 transition-colors"
                  title="Modifier"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setApartmentToDelete(apt)}
                  className={`p-2 sm:p-1.5 rounded-lg hover:bg-gray-100 transition-colors ${
                    apt.status === 'disabled'
                      ? 'text-green-600 hover:text-green-700'
                      : 'text-gray-500 hover:text-red-600'
                  }`}
                  title={apt.status === 'disabled' ? 'Réactiver' : 'Désactiver'}
                >
                  <Power className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        ),
      },
    ],
    [isAdmin, navigate]
  )

  return (
    <div>
      <PageHeader
        title="Appartements"
        subtitle="Gestion du parc d'appartements et de leur disponibilité"
        actions={
          isAdmin ? (
            <Link
              to="/apartments/new"
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Nouvel appartement</span>
            </Link>
          ) : undefined
        }
      />

      <DataTable
        data={apartments}
        columns={columns}
        loading={loading}
        searchable={true}
        searchPlaceholder="Rechercher par nom..."
        emptyMessage="Aucun appartement trouvé."
        onRowClick={(apt) => navigate(`/apartments/${apt.id}`)}
      />

      <ConfirmDialog
        isOpen={!!apartmentToDelete}
        onClose={() => setApartmentToDelete(null)}
        onConfirm={handleToggleDisabled}
        title={
          apartmentToDelete?.status === 'disabled'
            ? "Réactiver l'appartement"
            : "Désactiver l'appartement"
        }
        message={
          apartmentToDelete?.status === 'disabled'
            ? `Voulez-vous réactiver l'appartement "${apartmentToDelete?.name}" ?`
            : `Voulez-vous désactiver l'appartement "${apartmentToDelete?.name}" ? Il ne pourra plus recevoir de nouvelles réservations.`
        }
        confirmLabel={apartmentToDelete?.status === 'disabled' ? 'Réactiver' : 'Désactiver'}
        variant={apartmentToDelete?.status === 'disabled' ? 'primary' : 'danger'}
        loading={deleting}
      />
    </div>
  )
}
