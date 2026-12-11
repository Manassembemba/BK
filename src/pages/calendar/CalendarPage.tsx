import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  endOfDay,
  isSameDay,
  isWithinInterval,
  parseISO,
  startOfDay,
} from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Apartment, Reservation, ReservationStatus } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'

type ViewMode = 'day' | 'month' | 'week'

const STATUS_COLORS: Record<ReservationStatus, string> = {
  pending: 'bg-yellow-400 text-yellow-900',
  confirmed: 'bg-blue-500 text-white',
  in_progress: 'bg-purple-600 text-white',
  completed: 'bg-green-500 text-white',
  cancelled: 'bg-red-400 text-white line-through opacity-60',
}

const LEGEND: { status: ReservationStatus; label: string }[] = [
  { status: 'pending', label: 'En attente' },
  { status: 'confirmed', label: 'Confirmée' },
  { status: 'in_progress', label: 'En cours' },
  { status: 'completed', label: 'Terminée' },
  { status: 'cancelled', label: 'Annulée' },
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export const CalendarPage: React.FC = () => {
  const navigate = useNavigate()
  const [viewMode, setViewMode] = useState<ViewMode>('month')
  const [currentDate, setCurrentDate] = useState(new Date())
  const [apartments, setApartments] = useState<Apartment[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [loading, setLoading] = useState(true)
  const [apartmentFilter, setApartmentFilter] = useState<string>('all')

  // Compute visible date range
  const { rangeStart, rangeEnd } = useMemo(() => {
    if (viewMode === 'day') {
      return {
        rangeStart: startOfDay(currentDate),
        rangeEnd: endOfDay(currentDate),
      }
    }
    if (viewMode === 'month') {
      return {
        rangeStart: startOfMonth(currentDate),
        rangeEnd: endOfMonth(currentDate),
      }
    } else {
      return {
        rangeStart: startOfWeek(currentDate, { weekStartsOn: 1 }),
        rangeEnd: endOfWeek(currentDate, { weekStartsOn: 1 }),
      }
    }
  }, [viewMode, currentDate])

  const days = useMemo(
    () => eachDayOfInterval({ start: rangeStart, end: rangeEnd }),
    [rangeStart, rangeEnd]
  )

  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      const [aptRes, resRes] = await Promise.all([
        supabase.from('apartments').select('*').neq('status', 'disabled').order('name'),
        supabase
          .from('reservations')
          .select('*, apartment:apartments(name), client:clients(full_name)')
          .gte('check_out_planned', rangeStart.toISOString())
          .lte('check_in_planned', rangeEnd.toISOString()),
      ])

      if (aptRes.error) throw aptRes.error
      if (resRes.error) throw resRes.error

      setApartments((aptRes.data as Apartment[]) ?? [])
      setReservations((resRes.data as Reservation[]) ?? [])
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors du chargement du calendrier')
    } finally {
      setLoading(false)
    }
  }, [rangeStart, rangeEnd])

  useEffect(() => {
    fetchData()

    const channel = supabase
      .channel('calendar-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'gestappart', table: 'reservations' },
        () => {
          fetchData()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [fetchData])

  const navigate_prev = () => {
    if (viewMode === 'day') setCurrentDate((d) => subDays(d, 1))
    else if (viewMode === 'month') setCurrentDate((d) => subMonths(d, 1))
    else setCurrentDate((d) => subWeeks(d, 1))
  }
  const navigate_next = () => {
    if (viewMode === 'day') setCurrentDate((d) => addDays(d, 1))
    else if (viewMode === 'month') setCurrentDate((d) => addMonths(d, 1))
    else setCurrentDate((d) => addWeeks(d, 1))
  }
  const navigate_today = () => setCurrentDate(new Date())

  const filteredApartments = useMemo(() => {
    if (apartmentFilter === 'all') return apartments
    return apartments.filter((a) => String(a.id) === apartmentFilter)
  }, [apartments, apartmentFilter])

  // For each apartment row, build reservation bars
  const getReservationsForApartment = useCallback(
    (apartmentId: number) => {
      return reservations.filter((r) => r.apartment_id === apartmentId)
    },
    [reservations]
  )

  // Calculate cell position and width for a reservation in the visible days grid
  const getBarProps = useCallback(
    (res: Reservation) => {
      const resStart = startOfDay(parseISO(res.check_in_planned))
      const resEnd = startOfDay(parseISO(res.check_out_planned))

      const firstDay = startOfDay(rangeStart)
      const lastDay = startOfDay(rangeEnd)

      const startIdx = Math.max(
        0,
        Math.round(
          (startOfDay(resStart).getTime() - firstDay.getTime()) / (1000 * 60 * 60 * 24)
        )
      )
      const endIdx = clamp(
        Math.round(
          (startOfDay(resEnd).getTime() - firstDay.getTime()) / (1000 * 60 * 60 * 24)
        ),
        0,
        days.length
      )

      const colStart = startIdx + 1
      const colSpan = Math.max(1, endIdx - startIdx)
      return { colStart, colSpan }
    },
    [days, rangeStart, rangeEnd]
  )

  const today = new Date()
  const periodLabel =
    viewMode === 'day'
      ? format(currentDate, 'EEEE d MMMM yyyy', { locale: fr })
      : viewMode === 'month'
      ? format(currentDate, 'MMMM yyyy', { locale: fr })
      : `Semaine du ${format(rangeStart, 'd MMM', { locale: fr })} au ${format(rangeEnd, 'd MMM yyyy', { locale: fr })}`

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendrier de disponibilité"
        subtitle="Vue Gantt des réservations par appartement"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={apartmentFilter}
              onChange={(e) => setApartmentFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">Tous les appartements</option>
              {apartments.map((apt) => (
                <option key={apt.id} value={String(apt.id)}>
                  {apt.name}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {/* Controls */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Période précédente"
            onClick={navigate_prev}
            className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={navigate_today}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            <CalendarDays className="w-4 h-4" />
            Aujourd'hui
          </button>
          <button
            type="button"
            aria-label="Période suivante"
            onClick={navigate_next}
            className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <span className="text-base font-semibold text-gray-900 ml-2 capitalize">
            {periodLabel}
          </span>
        </div>

        <div className="flex items-center rounded-lg border border-gray-300 overflow-hidden">
          <button
            type="button"
            onClick={() => setViewMode('day')}
            className={`px-4 py-1.5 text-sm font-medium transition-colors ${
              viewMode === 'day'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            Jour
          </button>
          <button
            type="button"
            onClick={() => setViewMode('week')}
            className={`px-4 py-1.5 text-sm font-medium transition-colors ${
              viewMode === 'week'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            Semaine
          </button>
          <button
            type="button"
            onClick={() => setViewMode('month')}
            className={`px-4 py-1.5 text-sm font-medium transition-colors ${
              viewMode === 'month'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            Mois
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3">
        {LEGEND.map(({ status, label }) => (
          <div key={status} className="flex items-center gap-1.5">
            <div className={`w-4 h-3 rounded ${STATUS_COLORS[status].split(' ')[0]}`} />
            <span className="text-xs text-gray-600">{label}</span>
          </div>
        ))}
      </div>

      {/* Gantt grid */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-500">Chargement du calendrier...</div>
        ) : filteredApartments.length === 0 ? (
          <div className="p-8 text-center text-gray-500">Aucun appartement trouvé.</div>
        ) : (
          <div className="overflow-x-auto calendar-grid-cols">
            {/* Header row: days */}
            <div
              className="grid border-b border-gray-200"
              style={{
                gridTemplateColumns: `var(--apt-col) repeat(${days.length}, minmax(32px, 1fr))`,
              }}
            >
              {/* Apartment label header */}
              <div className="px-2 sm:px-4 py-2 text-xs font-semibold text-gray-500 uppercase bg-gray-50 border-r border-gray-200 sticky left-0 z-10 truncate">
                Appartement
              </div>
              {days.map((day) => {
                const isToday = isSameDay(day, today)
                return (
                  <div
                    key={day.toISOString()}
                    className={`px-1 py-2 text-center border-r border-gray-100 last:border-r-0 ${
                      isToday ? 'bg-blue-50' : 'bg-gray-50'
                    }`}
                  >
                    <p
                      className={`text-xs font-medium ${
                        isToday ? 'text-blue-700' : 'text-gray-500'
                      } capitalize`}
                    >
                      {format(day, viewMode === 'month' ? 'EEE' : 'EEEE', { locale: fr })}
                    </p>
                    <p
                      className={`text-xs mt-0.5 font-bold ${
                        isToday
                          ? 'bg-blue-600 text-white rounded-full w-5 h-5 flex items-center justify-center mx-auto'
                          : 'text-gray-800'
                      }`}
                    >
                      {format(day, 'd')}
                    </p>
                  </div>
                )
              })}
            </div>

            {/* Apartment rows */}
            {filteredApartments.map((apt) => {
              const aptReservations = getReservationsForApartment(apt.id)
              return (
                <div
                  key={apt.id}
                  className="grid border-b border-gray-100 last:border-b-0 relative group"
                  style={{
                    gridTemplateColumns: `var(--apt-col) repeat(${days.length}, minmax(32px, 1fr))`,
                    minHeight: '52px',
                  }}
                >
                  {/* Apartment name (sticky left) */}
                  <div className="px-2 sm:px-4 py-3 text-xs sm:text-sm font-medium text-gray-900 border-r border-gray-200 sticky left-0 bg-white z-10 flex items-center group-hover:bg-gray-50 truncate">
                    <span className="truncate">{apt.name}</span>
                    <span className="hidden sm:inline ml-1.5 text-xs text-gray-400">(cap. {apt.capacity})</span>
                  </div>

                  {/* Day cells — click to create reservation */}
                  {days.map((day, dayIdx) => {
                    const isToday = isSameDay(day, today)
                    return (
                      <div
                        key={day.toISOString()}
                        className={`border-r border-gray-100 last:border-r-0 cursor-pointer hover:bg-blue-50/40 transition-colors ${
                          isToday ? 'bg-blue-50/30' : ''
                        }`}
                        onClick={() =>
                          navigate(
                            `/reservations/new?apartmentId=${apt.id}&date=${format(day, 'yyyy-MM-dd')}`
                          )
                        }
                        title={`Créer une réservation pour ${apt.name} le ${format(day, 'dd/MM/yyyy', { locale: fr })}`}
                      />
                    )
                  })}

                  {/* Reservation bars overlaid on the grid */}
                  {aptReservations.map((res) => {
                    const { colStart, colSpan } = getBarProps(res)
                    if (colSpan <= 0) return null
                    const colorClass = STATUS_COLORS[res.status] || 'bg-gray-400 text-white'
                    return (
                      <div
                        key={res.id}
                        className="absolute top-1/2 -translate-y-1/2 h-7 z-20 pointer-events-auto"
                        style={{
                          left: `calc(200px + ${(colStart - 1) * (100 / days.length)}%)`,
                          width: `calc(${(colSpan * 100) / days.length}%)`,
                          paddingLeft: 2,
                          paddingRight: 2,
                        }}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            navigate(`/reservations/${res.id}`)
                          }}
                          className={`w-full h-full rounded-md px-2 text-xs font-medium truncate flex items-center shadow-sm hover:brightness-105 transition-all ${colorClass}`}
                          title={`${res.client?.full_name || ''} · ${res.reservation_number}`}
                        >
                          {res.client?.full_name || res.reservation_number}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export default CalendarPage
