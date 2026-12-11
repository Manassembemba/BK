import React, { useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { History, RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { AuditLog } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'

interface AuditRow extends AuditLog {
  user_name?: string
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditRow[]>([])
  const [loading, setLoading] = useState(true)
  const [entityFilter, setEntityFilter] = useState('all')

  const fetchLogs = async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*, user:profiles(full_name, role)')
        .order('created_at', { ascending: false })
        .limit(300)

      if (error) throw error

      const rows: AuditRow[] = (data || []).map((row: any) => ({
        ...row,
        user_name: row.user?.full_name || 'Système',
      }))
      setLogs(rows)
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors du chargement du journal d'audit")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchLogs()
  }, [])

  const entityTypes = useMemo(() => {
    return Array.from(new Set(logs.map((l) => l.entity_type))).sort()
  }, [logs])

  const filteredLogs = useMemo(() => {
    if (entityFilter === 'all') return logs
    return logs.filter((l) => l.entity_type === entityFilter)
  }, [logs, entityFilter])

  const columns: Column<AuditRow>[] = [
    {
      header: 'Date',
      accessor: 'created_at',
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap tabular-nums text-xs text-gray-600">
          {format(new Date(row.created_at), 'dd/MM/yyyy HH:mm:ss', { locale: fr })}
        </span>
      ),
    },
    {
      header: 'Auteur',
      accessor: 'user_name',
      sortable: true,
      render: (row) => <span className="font-medium text-gray-900">{row.user_name}</span>,
    },
    {
      header: 'Action',
      accessor: 'action',
      sortable: true,
      render: (row) => (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-800">
          <History className="w-3 h-3" />
          {row.action}
        </span>
      ),
    },
    {
      header: 'Entité',
      accessor: 'entity_type',
      sortable: true,
      render: (row) => (
        <span className="text-xs text-gray-700">
          {row.entity_type} {row.entity_id ? `#${row.entity_id}` : ''}
        </span>
      ),
    },
    {
      header: 'Détails',
      render: (row) =>
        row.details && Object.keys(row.details).length > 0 ? (
          <span className="text-xs text-gray-500 break-all">
            {Object.entries(row.details)
              .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
              .join(' · ')}
          </span>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Journal d'audit"
        subtitle="Traçabilité des créations, modifications, annulations et paiements"
        actions={
          <button
            type="button"
            onClick={fetchLogs}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            <RefreshCw className="w-4 h-4" />
            Actualiser
          </button>
        }
      />

      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-wrap gap-4 items-center">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Type d'entité</label>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Toutes les entités</option>
            {entityTypes.map((et) => (
              <option key={et} value={et}>
                {et}
              </option>
            ))}
          </select>
        </div>
      </div>

      <DataTable
        data={filteredLogs}
        columns={columns}
        loading={loading}
        pageSize={20}
        searchPlaceholder="Rechercher par auteur, action, entité..."
        emptyMessage="Aucune trace d'audit trouvée"
      />
    </div>
  )
}
