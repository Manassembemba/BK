import React, { useEffect, useMemo, useState } from 'react'
import {
  startOfMonth,
  endOfMonth,
  differenceInDays,
  format,
  parseISO,
  min as dateMin,
  max as dateMax,
} from 'date-fns'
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
  Cell,
} from 'recharts'
import { supabase } from '../../lib/supabase'
import { Apartment, Reservation } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'
import DateQuickFilters from '../../components/ui/DateQuickFilters'

interface OccupancyRow {
  apartment_id: number
  apartment_name: string
  capacity: number
  occupied_days: number
  available_days: number
  occupancy_rate: number
}

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#f97316']

function exportCSV(rows: OccupancyRow[], start: string, end: string) {
  const header = 'Appartement,Capacité,Jours occupés,Jours disponibles,Taux d\'occupation (%)'
  const lines = rows.map(
    (r) =>
      `"${r.apartment_name}",${r.capacity},${r.occupied_days},${r.available_days},${r.occupancy_rate.toFixed(1)}`
  )
  const csv = [header, ...lines].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `occupation_${start}_${end}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export default function OccupationReport() {
  const navigate = useNavigate()
  const now = new Date()
  const [dateFrom, setDateFrom] = useState(format(startOfMonth(now), 'yyyy-MM-dd'))
  const [dateTo, setDateTo] = useState(format(endOfMonth(now), 'yyyy-MM-dd'))
  const [apartmentFilter, setApartmentFilter] = useState<number | 'all'>('all')
  const [apartments, setApartments] = useState<Apartment[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetch = async () => {
      setLoading(true)
      try {
        const [{ data: apts }, { data: resv }] = await Promise.all([
          supabase.from('apartments').select('*').neq('status', 'disabled').order('name'),
          supabase
            .from('reservations')
            .select('*, apartment:apartments(*)')
            .not('status', 'eq', 'cancelled')
            .lte('check_in_planned', `${dateTo}T23:59:59`)
            .gte('check_out_planned', dateFrom),
        ])
        setApartments(apts || [])
        setReservations(resv || [])
      } catch (err: any) {
        toast.error(err?.message || 'Erreur lors du chargement')
      } finally {
        setLoading(false)
      }
    }
    fetch()
  }, [dateFrom, dateTo])

  const periodStart = useMemo(() => parseISO(dateFrom), [dateFrom])
  const periodEnd = useMemo(() => parseISO(dateTo), [dateTo])
  const totalDays = useMemo(
    () => Math.max(1, differenceInDays(periodEnd, periodStart) + 1),
    [periodStart, periodEnd]
  )

  const occupancyData = useMemo(() => {
    const filteredApts = apartmentFilter === 'all'
      ? apartments
      : apartments.filter((a) => a.id === apartmentFilter)

    return filteredApts.map((apt): OccupancyRow => {
      const aptReservations = reservations.filter((r) => r.apartment_id === apt.id)
      let occupiedDays = 0

      // Merge overlapping intervals
      const intervals = aptReservations
        .map((r) => ({
          s: dateMax([periodStart, parseISO(r.check_in_planned)]),
          e: dateMin([periodEnd, parseISO(r.check_out_planned)]),
        }))
        .filter((iv) => iv.s <= iv.e)
        .sort((a, b) => a.s.getTime() - b.s.getTime())

      let merged: { s: Date; e: Date }[] = []
      for (const iv of intervals) {
        if (merged.length === 0 || iv.s > merged[merged.length - 1].e) {
          merged.push({ ...iv })
        } else {
          merged[merged.length - 1].e = dateMax([merged[merged.length - 1].e, iv.e])
        }
      }
      for (const { s, e } of merged) {
        occupiedDays += differenceInDays(e, s) + 1
      }

      const occupancyRate = Math.min(100, (occupiedDays / totalDays) * 100)
      return {
        apartment_id: apt.id,
        apartment_name: apt.name,
        capacity: apt.capacity,
        occupied_days: occupiedDays,
        available_days: totalDays - occupiedDays,
        occupancy_rate: parseFloat(occupancyRate.toFixed(1)),
      }
    })
  }, [apartments, reservations, apartmentFilter, totalDays, periodStart, periodEnd])

  const overallRate = useMemo(() => {
    if (!occupancyData.length) return 0
    const avg = occupancyData.reduce((s, r) => s + r.occupancy_rate, 0) / occupancyData.length
    return parseFloat(avg.toFixed(1))
  }, [occupancyData])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rapport d'occupation"
        subtitle={`Période : ${format(periodStart, 'dd/MM/yyyy', { locale: fr })} → ${format(periodEnd, 'dd/MM/yyyy', { locale: fr })} — Taux global : ${overallRate}%`}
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
              onClick={() => exportCSV(occupancyData, dateFrom, dateTo)}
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
          <label className="block text-xs font-medium text-gray-500 mb-1">Début de période</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Fin de période</label>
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

      {/* Chart */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        <h2 className="text-base font-semibold text-gray-900 mb-4">Taux d'occupation par appartement</h2>
        {loading ? (
          <div className="h-64 bg-gray-100 rounded animate-pulse" />
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={occupancyData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis
                dataKey="apartment_name"
                tick={{ fontSize: 12 }}
                angle={-20}
                textAnchor="end"
                height={50}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 12 }}
              />
              <Tooltip formatter={(value) => [`${value}%`, "Taux d'occupation"]} />
              <Legend formatter={() => "Taux d'occupation (%)"} />
              <Bar dataKey="occupancy_rate" radius={[4, 4, 0, 0]}>
                {occupancyData.map((_, idx) => (
                  <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase">
                <th className="px-4 py-3">Appartement</th>
                <th className="px-4 py-3 text-center">Capacité</th>
                <th className="px-4 py-3 text-center">Jours occupés</th>
                <th className="px-4 py-3 text-center">Jours disponibles</th>
                <th className="px-4 py-3 text-center">Taux d'occupation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-gray-400">
                    Chargement...
                  </td>
                </tr>
              ) : occupancyData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                    Aucune donnée pour cette période
                  </td>
                </tr>
              ) : (
                <>
                  {occupancyData.map((row) => (
                    <tr key={row.apartment_id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-900">{row.apartment_name}</td>
                      <td className="px-4 py-3 text-center text-gray-700">{row.capacity}</td>
                      <td className="px-4 py-3 text-center text-blue-700 font-medium">{row.occupied_days}</td>
                      <td className="px-4 py-3 text-center text-gray-700">{row.available_days}</td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <div className="w-24 bg-gray-200 rounded-full h-2">
                            <div
                              className="h-2 rounded-full bg-blue-500"
                              style={{ width: `${Math.min(100, row.occupancy_rate)}%` }}
                            />
                          </div>
                          <span className="text-sm font-semibold text-gray-900 w-12 text-right">
                            {row.occupancy_rate}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {/* Overall row */}
                  <tr className="bg-blue-50 border-t-2 border-blue-200 font-semibold">
                    <td className="px-4 py-3 text-blue-900">Total / Moyenne</td>
                    <td className="px-4 py-3 text-center">—</td>
                    <td className="px-4 py-3 text-center text-blue-900">
                      {occupancyData.reduce((s, r) => s + r.occupied_days, 0)}
                    </td>
                    <td className="px-4 py-3 text-center text-blue-900">
                      {occupancyData.reduce((s, r) => s + r.available_days, 0)}
                    </td>
                    <td className="px-4 py-3 text-center text-blue-900">{overallRate}%</td>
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
