import React, { useEffect, useState, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Eye, Edit2, Users } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Client } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'

const idTypeLabels: Record<string, string> = {
  passport: 'Passeport',
  carte_identite: "Carte d'identité",
  permis_conduire: 'Permis de conduire',
  autre: 'Autre',
}

export default function ClientList() {
  const navigate = useNavigate()
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchClients = async () => {
      try {
        setLoading(true)
        const { data, error } = await supabase
          .from('clients')
          .select('*')
          .order('full_name', { ascending: true })

        if (error) throw error
        setClients((data as Client[]) || [])
      } catch (err: any) {
        toast.error('Erreur lors du chargement des clients: ' + (err.message || ''))
      } finally {
        setLoading(false)
      }
    }

    fetchClients()
  }, [])

  const columns: Column<Client>[] = useMemo(
    () => [
      {
        header: 'Nom complet',
        accessor: 'full_name',
        sortable: true,
        render: (c) => (
          <div className="flex items-center gap-2 font-medium text-gray-900">
            <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-sm font-semibold flex-shrink-0">
              {c.full_name.charAt(0).toUpperCase()}
            </div>
            <Link
              to={`/clients/${c.id}`}
              className="text-blue-600 hover:text-blue-800 hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {c.full_name}
            </Link>
          </div>
        ),
      },
      {
        header: 'Téléphone',
        accessor: 'phone',
        render: (c) => c.phone ? (
          <a href={`tel:${c.phone}`} className="text-gray-700 hover:text-blue-600">
            {c.phone}
          </a>
        ) : <span className="text-gray-400">—</span>,
      },
      {
        header: 'Email',
        accessor: 'email',
        render: (c) => c.email ? (
          <a href={`mailto:${c.email}`} className="text-gray-700 hover:text-blue-600 text-sm">
            {c.email}
          </a>
        ) : <span className="text-gray-400">—</span>,
      },
      {
        header: "Pièce d'identité",
        render: (c) =>
          c.id_type ? (
            <span className="text-gray-700">
              {idTypeLabels[c.id_type] || c.id_type}
              {c.id_number && (
                <span className="ml-1 text-gray-500 text-xs">({c.id_number})</span>
              )}
            </span>
          ) : (
            <span className="text-gray-400">—</span>
          ),
      },
      {
        header: 'Actions',
        className: 'text-right',
        render: (c) => (
          <div
            className="flex items-center justify-end gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => navigate(`/clients/${c.id}`)}
              className="p-1.5 text-gray-500 hover:text-blue-600 rounded-lg hover:bg-gray-100 transition-colors"
              title="Voir"
            >
              <Eye className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate(`/clients/${c.id}/edit`)}
              className="p-1.5 text-gray-500 hover:text-amber-600 rounded-lg hover:bg-gray-100 transition-colors"
              title="Modifier"
            >
              <Edit2 className="w-4 h-4" />
            </button>
          </div>
        ),
      },
    ],
    [navigate]
  )

  return (
    <div>
      <PageHeader
        title="Clients"
        subtitle="Gestion du portefeuille clients"
        actions={
          <Link
            to="/clients/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Nouveau client</span>
          </Link>
        }
      />

      <DataTable
        data={clients}
        columns={columns}
        loading={loading}
        searchable={true}
        searchPlaceholder="Rechercher par nom, téléphone, numéro de pièce..."
        emptyMessage="Aucun client enregistré."
        onRowClick={(c) => navigate(`/clients/${c.id}`)}
      />
    </div>
  )
}
