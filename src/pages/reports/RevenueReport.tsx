import React, { useEffect, useMemo, useState } from 'react'
import { format, startOfMonth, endOfMonth } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { ArrowLeft, DollarSign, Download, FileText, Wallet } from 'lucide-react'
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
} from 'recharts'
import { supabase } from '../../lib/supabase'
import { Apartment } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'
import StatsCard from '../../components/ui/StatsCard'
import DateQuickFilters from '../../components/ui/DateQuickFilters'

interface RevenueRow {
  apartment_id: number
  apartment_name: string
  invoiced_count: number
  total_billed: number
  total_collected: number
  open_balance: number
}

function formatMoney(amount: number) {
  return `${amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
}

function exportCSV(rows: RevenueRow[], dateFrom: string, dateTo: string) {
  const header = 'Appartement,Nombre de factures,Total facturé,Total encaissé,Solde ouvert'
  const lines = rows.map(
    (r) =>
      `"${r.apartment_name}",${r.invoiced_count},${r.total_billed.toFixed(2)},${r.total_collected.toFixed(2)},${r.open_balance.toFixed(2)}`
  )
  const csv = [header, ...lines].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `revenus_${dateFrom}_${dateTo}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export default function RevenueReport() {
  const navigate = useNavigate()
  const now = new Date()
  const [dateFrom, setDateFrom] = useState(format(startOfMonth(now), 'yyyy-MM-dd'))
  const [dateTo, setDateTo] = useState(format(endOfMonth(now), 'yyyy-MM-dd'))
  const [apartmentFilter, setApartmentFilter] = useState<number | 'all'>('all')
  const [apartments, setApartments] = useState<Apartment[]>([])
  const [invoices, setInvoices] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true)
      try {
        const [{ data: apts }, { data: invs, error }] = await Promise.all([
          supabase.from('apartments').select('*').order('name'),
          supabase
            .from('invoices')
            .select('*, reservation:reservations(apartment_id, apartment:apartments(id, name)), payments(amount, is_cancelled)')
            .neq('status', 'cancelled')
            .gte('period_start', dateFrom)
            .lte('period_start', `${dateTo}T23:59:59`),
        ])
        if (error) throw error
        setApartments(apts || [])
        setInvoices(invs || [])
      } catch (err: any) {
        toast.error(err?.message || 'Erreur lors du chargement des revenus')
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [dateFrom, dateTo])

  const filteredInvoices = useMemo(() => {
    if (apartmentFilter === 'all') return invoices
    return invoices.filter((inv) => inv.reservation?.apartment_id === apartmentFilter)
  }, [invoices, apartmentFilter])

  const groupedRows = useMemo(() => {
    const map = new Map<number, RevenueRow>()

    for (const inv of filteredInvoices) {
      const aptId = inv.reservation?.apartment_id || 0
      const aptName = inv.reservation?.apartment?.name || 'Non assigné'
      const current = map.get(aptId) || {
        apartment_id: aptId,
        apartment_name: aptName,
        invoiced_count: 0,
        total_billed: 0,
        total_collected: 0,
        open_balance: 0,
      }

      const billed = Number(inv.total_amount || 0)
      const collected = (inv.payments || [])
        .filter((p: any) => !p.is_cancelled)
        .reduce((s: number, p: any) => s + Number(p.amount || 0), 0)

      current.invoiced_count += 1
      current.total_billed += billed
      current.total_collected += collected
      current.open_balance = Math.max(0, current.total_billed - current.total_collected)

      map.set(aptId, current)
    }

    return Array.from(map.values()).sort((a, b) => b.total_billed - a.total_billed)
  }, [filteredInvoices])

  const totals = useMemo(() => {
    const totalBilled = groupedRows.reduce((s, r) => s + r.total_billed, 0)
    const totalCollected = groupedRows.reduce((s, r) => s + r.total_collected, 0)
    const openBalance = Math.max(0, totalBilled - totalCollected)
    return { totalBilled, totalCollected, openBalance }
  }, [groupedRows])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Facturation et revenus"
        subtitle={`Période : ${format(new Date(dateFrom), 'dd/MM/yyyy', { locale: fr })} → ${format(new Date(dateTo), 'dd/MM/yyyy', { locale: fr })}`}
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
              onClick={() => exportCSV(groupedRows, dateFrom, dateTo)}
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
          <label className="block text-xs font-medium text-gray-500 mb-1">Appartement</label>
          <select
            value={apartmentFilter === 'all' ? 'all' : String(apartmentFilter)}
            onChange={(e) => setApartmentFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Tous</option>
            {apartments.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatsCard
          icon={FileText}
          label="Total facturé"
          value={loading ? '...' : formatMoney(totals.totalBilled)}
          color="blue"
        />
        <StatsCard
          icon={DollarSign}
          label="Total encaissé"
          value={loading ? '...' : formatMoney(totals.totalCollected)}
          color="green"
        />
        <StatsCard
          icon={Wallet}
          label="Solde ouvert"
          value={loading ? '...' : formatMoney(totals.openBalance)}
          color="orange"
        />
      </div>

      {/* BarChart */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h2 className="text-base font-semibold text-gray-900 mb-4">Facturé vs Encaissé par appartement</h2>
        {loading ? (
          <div className="h-64 bg-gray-100 rounded animate-pulse" />
        ) : groupedRows.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-12">Aucune donnée sur cette période</p>
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={groupedRows} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis
                dataKey="apartment_name"
                tick={{ fontSize: 12 }}
                angle={-15}
                textAnchor="end"
                height={50}
              />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => formatMoney(Number(v))} />
              <Legend />
              <Bar dataKey="total_billed" name="Facturé" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              <Bar dataKey="total_collected" name="Encaissé" fill="#10b981" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Grouped Table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase">
                <th className="px-4 py-3">Appartement</th>
                <th className="px-4 py-3 text-center">Factures</th>
                <th className="px-4 py-3 text-right">Total facturé</th>
                <th className="px-4 py-3 text-right">Total encaissé</th>
                <th className="px-4 py-3 text-right">Solde ouvert</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-gray-400">
                    Chargement...
                  </td>
                </tr>
              ) : groupedRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                    Aucune donnée disponible
                  </td>
                </tr>
              ) : (
                <>
                  {groupedRows.map((row) => (
                    <tr key={row.apartment_id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-900">{row.apartment_name}</td>
                      <td className="px-4 py-3 text-center text-gray-700">{row.invoiced_count}</td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900">
                        {formatMoney(row.total_billed)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-green-700">
                        {formatMoney(row.total_collected)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-red-600">
                        {formatMoney(row.open_balance)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-blue-50 border-t-2 border-blue-200 font-semibold">
                    <td className="px-4 py-3 text-blue-900">Total</td>
                    <td className="px-4 py-3 text-center text-blue-900">
                      {groupedRows.reduce((s, r) => s + r.invoiced_count, 0)}
                    </td>
                    <td className="px-4 py-3 text-right text-blue-900">{formatMoney(totals.totalBilled)}</td>
                    <td className="px-4 py-3 text-right text-green-800">{formatMoney(totals.totalCollected)}</td>
                    <td className="px-4 py-3 text-right text-red-700">{formatMoney(totals.openBalance)}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
