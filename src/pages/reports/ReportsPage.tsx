import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart2, Calendar, FileText, AlertTriangle, TrendingUp, DollarSign, Home, Users } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import PageHeader from '../../components/ui/PageHeader'
import StatsCard from '../../components/ui/StatsCard'

interface KPIs {
  totalInvoiced: number
  totalCollected: number
  openBalance: number
  unpaidClients: number
}

const REPORT_CARDS = [
  {
    to: '/reports/occupation',
    icon: Home,
    title: "Taux d'occupation",
    description: "Occupation par appartement sur la période choisie, comparaison et export CSV.",
    color: 'blue' as const,
  },
  {
    to: '/reports/reservations',
    icon: Calendar,
    title: 'Réservations',
    description: 'Statistiques de réservations par statut, appartement et période.',
    color: 'purple' as const,
  },
  {
    to: '/reports/revenue',
    icon: TrendingUp,
    title: 'Facturation & revenus',
    description: 'Comparaison facturé vs encaissé, solde ouvert, par appartement et période.',
    color: 'green' as const,
  },
  {
    to: '/reports/unpaid',
    icon: AlertTriangle,
    title: 'Impayés',
    description: 'Clients débiteurs, factures en retard et montants dus.',
    color: 'red' as const,
  },
]

function formatMoney(amount: number) {
  return amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function ReportsPage() {
  const [kpis, setKpis] = useState<KPIs>({
    totalInvoiced: 0,
    totalCollected: 0,
    openBalance: 0,
    unpaidClients: 0,
  })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchKpis = async () => {
      setLoading(true)
      try {
        const [{ data: invoices }, { data: payments }, { data: unpaid }] = await Promise.all([
          supabase
            .from('invoices')
            .select('total_amount, status')
            .neq('status', 'cancelled'),
          supabase
            .from('payments')
            .select('amount, is_refund')
            .eq('is_cancelled', false),
          supabase
            .from('invoices')
            .select('client_id')
            .in('status', ['issued', 'partially_paid'])
            .neq('status', 'cancelled'),
        ])

        const totalInvoiced = (invoices || []).reduce((s, inv) => s + Number(inv.total_amount || 0), 0)
        const totalCollected = (payments || []).reduce((s, p: any) => {
          const amt = Math.abs(Number(p.amount || 0))
          return p.is_refund ? s - amt : s + amt
        }, 0)
        const openBalance = Math.max(0, totalInvoiced - totalCollected)
        const unpaidClients = new Set((unpaid || []).map((u) => u.client_id)).size

        setKpis({ totalInvoiced, totalCollected, openBalance, unpaidClients })
      } catch (err: any) {
        toast.error(err?.message || 'Erreur lors du chargement des KPIs')
      } finally {
        setLoading(false)
      }
    }

    fetchKpis()
  }, [])

  return (
    <div className="space-y-8">
      <PageHeader
        title="Rapports"
        subtitle="Vue d'ensemble des indicateurs et rapports détaillés de BK HOUSE"
      />

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          icon={FileText}
          label="Total facturé"
          value={loading ? '...' : `${formatMoney(kpis.totalInvoiced)} USD`}
          color="blue"
        />
        <StatsCard
          icon={DollarSign}
          label="Total encaissé"
          value={loading ? '...' : `${formatMoney(kpis.totalCollected)} USD`}
          color="green"
        />
        <StatsCard
          icon={BarChart2}
          label="Solde ouvert"
          value={loading ? '...' : `${formatMoney(kpis.openBalance)} USD`}
          color="orange"
        />
        <StatsCard
          icon={Users}
          label="Clients avec impayés"
          value={loading ? '...' : kpis.unpaidClients}
          color="red"
        />
      </div>

      {/* Report Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {REPORT_CARDS.map((card) => {
          const Icon = card.icon
          const colorMap: Record<string, string> = {
            blue: 'bg-blue-50 text-blue-600 hover:bg-blue-100',
            purple: 'bg-purple-50 text-purple-600 hover:bg-purple-100',
            green: 'bg-green-50 text-green-600 hover:bg-green-100',
            red: 'bg-red-50 text-red-600 hover:bg-red-100',
          }
          const iconBg = colorMap[card.color] || colorMap.blue

          return (
            <Link
              key={card.to}
              to={card.to}
              className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md hover:border-gray-300 transition-all p-6 flex items-start gap-4 group"
            >
              <div className={`p-3 rounded-lg flex-shrink-0 ${iconBg} transition-colors`}>
                <Icon className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-semibold text-gray-900 group-hover:text-blue-600 transition-colors">
                  {card.title}
                </h3>
                <p className="text-sm text-gray-500 mt-1">{card.description}</p>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
