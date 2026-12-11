import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Alert } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { checkOverduePayments } from '../../services/reservations'
import PageHeader from '../../components/ui/PageHeader'

const ALERT_TYPE_META: Record<string, { label: string; badge: string }> = {
  overdue_payment: { label: 'Impayé', badge: 'bg-red-100 text-red-800 border-red-200' },
  late_checkout: { label: 'Départ tardif', badge: 'bg-yellow-100 text-yellow-800 border-yellow-200' },
  conflict: { label: 'Conflit', badge: 'bg-orange-100 text-orange-800 border-orange-200' },
}

export default function AlertsPage() {
  const { profile } = useAuth()
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<'unresolved' | 'resolved' | 'all'>('unresolved')
  const [typeFilter, setTypeFilter] = useState<string>('all')

  const fetchAlerts = async () => {
    setLoading(true)
    try {
      await checkOverduePayments()
      const { data, error } = await supabase
        .from('alerts')
        .select('*, reservation:reservations(id, reservation_number, client:clients(full_name), apartment:apartments(name))')
        .order('created_at', { ascending: false })

      if (error) throw error
      setAlerts((data as Alert[]) || [])
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors du chargement des alertes')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAlerts()
  }, [])

  const handleResolve = async (alertId: number) => {
    try {
      const { error } = await supabase
        .from('alerts')
        .update({
          is_resolved: true,
          resolved_by: profile?.id ?? null,
          resolved_at: new Date().toISOString(),
        })
        .eq('id', alertId)

      if (error) throw error

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'resolve_alert',
        entity_type: 'alert',
        entity_id: alertId,
      })

      toast.success('Alerte marquée comme résolue')
      fetchAlerts()
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la résolution')
    }
  }

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (statusFilter === 'unresolved' && a.is_resolved) return false
      if (statusFilter === 'resolved' && !a.is_resolved) return false
      if (typeFilter !== 'all' && a.alert_type !== typeFilter) return false
      return true
    })
  }, [alerts, statusFilter, typeFilter])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Centre d'alertes"
        subtitle="Suivi des impayés, départs tardifs et conflits de disponibilité"
        actions={
          <button
            type="button"
            onClick={fetchAlerts}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            <RefreshCw className="w-4 h-4" />
            Actualiser
          </button>
        }
      />

      {/* Filtres */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-wrap gap-4 items-center">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Statut</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="unresolved">Non résolues</option>
            <option value="resolved">Résolues</option>
            <option value="all">Toutes</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Type</label>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Tous les types</option>
            <option value="overdue_payment">Impayé</option>
            <option value="late_checkout">Départ tardif</option>
            <option value="conflict">Conflit</option>
          </select>
        </div>
      </div>

      {/* Liste */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-400">Chargement des alertes...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-green-500 mx-auto" />
            <p className="text-sm text-gray-500">Aucune alerte correspondant aux filtres.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-200">
            {filtered.map((alert) => {
              const meta = ALERT_TYPE_META[alert.alert_type] || {
                label: alert.alert_type,
                badge: 'bg-gray-100 text-gray-800 border-gray-200',
              }
              const resv = alert.reservation as any
              return (
                <div
                  key={alert.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-gray-50"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle
                      className={`w-5 h-5 mt-0.5 flex-shrink-0 ${
                        alert.is_resolved ? 'text-gray-400' : 'text-red-500'
                      }`}
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${meta.badge}`}
                        >
                          {meta.label}
                        </span>
                        {resv && (
                          <Link
                            to={`/reservations/${resv.id}`}
                            className="text-sm font-semibold text-blue-600 hover:underline"
                          >
                            {resv.reservation_number}
                          </Link>
                        )}
                        {resv?.client?.full_name && (
                          <span className="text-xs text-gray-500">
                            · {resv.client.full_name} ({resv.apartment?.name || '-'})
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-gray-800">{alert.message}</p>
                      <p className="text-xs text-gray-400">
                        Créée le {format(new Date(alert.created_at), 'dd/MM/yyyy HH:mm', { locale: fr })}
                        {alert.is_resolved && alert.resolved_at && (
                          <> · Résolue le {format(new Date(alert.resolved_at), 'dd/MM/yyyy HH:mm', { locale: fr })}</>
                        )}
                      </p>
                    </div>
                  </div>

                  {!alert.is_resolved && (
                    <button
                      type="button"
                      onClick={() => handleResolve(alert.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-0 text-xs font-medium text-green-700 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 flex-shrink-0"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Résoudre
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
