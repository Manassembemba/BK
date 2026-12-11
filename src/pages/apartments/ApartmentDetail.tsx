import React, { useEffect, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { ArrowLeft, Edit2, Calendar, Users, Info, Loader2 } from 'lucide-react'
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, isWithinInterval, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Apartment, Reservation } from '../../lib/types'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'

export default function ApartmentDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [apartment, setApartment] = useState<Apartment | null>(null)
  const [reservations, setReservations] = useState<(Reservation & { client?: { full_name: string } })[]>([])
  const [loading, setLoading] = useState(true)

  const today = new Date()
  const monthStart = startOfMonth(today)
  const monthEnd = endOfMonth(today)
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd })

  useEffect(() => {
    if (!id) return

    const fetchData = async () => {
      try {
        setLoading(true)

        const [aptRes, resRes] = await Promise.all([
          supabase.from('apartments').select('*').eq('id', id).single(),
          supabase
            .from('reservations')
            .select('*, client:clients(full_name)')
            .eq('apartment_id', id)
            .not('status', 'in', '("cancelled")')
            .gte('check_out_planned', new Date().toISOString())
            .order('check_in_planned', { ascending: true })
            .limit(20),
        ])

        if (aptRes.error) throw aptRes.error
        setApartment(aptRes.data as Apartment)

        if (!resRes.error) {
          setReservations((resRes.data || []) as any)
        }
      } catch (err: any) {
        toast.error('Erreur lors du chargement: ' + (err.message || ''))
        navigate('/apartments')
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [id, navigate])

  const getDayStatus = (day: Date): 'occupied' | 'free' => {
    const isOccupied = reservations.some((r) => {
      try {
        const checkIn = parseISO(r.check_in_planned)
        const checkOut = parseISO(r.check_out_planned)
        return isWithinInterval(day, { start: checkIn, end: checkOut }) ||
               isSameDay(day, checkIn) ||
               isSameDay(day, checkOut)
      } catch {
        return false
      }
    })
    return isOccupied ? 'occupied' : 'free'
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    )
  }

  if (!apartment) return null

  return (
    <div className="space-y-6">
      <PageHeader
        title={apartment.name}
        subtitle="Détails et disponibilité de l'appartement"
        actions={
          <div className="flex items-center gap-3">
            <Link
              to="/apartments"
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour
            </Link>
            <Link
              to={`/apartments/${apartment.id}/edit`}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg shadow-sm transition-colors"
            >
              <Edit2 className="w-4 h-4" />
              Modifier
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Info Card */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center gap-2 text-gray-700 font-semibold">
            <Info className="w-5 h-5 text-blue-500" />
            <span>Informations</span>
          </div>
          <div className="space-y-3 divide-y divide-gray-100">
            <div className="flex items-center justify-between pt-3 first:pt-0">
              <span className="text-sm text-gray-500">Statut</span>
              <StatusBadge status={apartment.status} />
            </div>
            <div className="flex items-center justify-between pt-3">
              <span className="text-sm text-gray-500 flex items-center gap-1">
                <Users className="w-4 h-4" /> Capacité
              </span>
              <span className="text-sm font-medium text-gray-900">
                {apartment.capacity} {apartment.capacity > 1 ? 'personnes' : 'personne'}
              </span>
            </div>
            {apartment.description && (
              <div className="pt-3">
                <span className="text-sm text-gray-500 block mb-1">Description</span>
                <p className="text-sm text-gray-700 leading-relaxed">{apartment.description}</p>
              </div>
            )}
            <div className="flex items-center justify-between pt-3">
              <span className="text-sm text-gray-500">Ajouté le</span>
              <span className="text-sm text-gray-700">
                {format(parseISO(apartment.created_at), 'dd MMM yyyy', { locale: fr })}
              </span>
            </div>
          </div>
        </div>

        {/* Monthly Calendar */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
          <div className="flex items-center gap-2 text-gray-700 font-semibold mb-4">
            <Calendar className="w-5 h-5 text-blue-500" />
            <span>Disponibilité — {format(today, 'MMMM yyyy', { locale: fr })}</span>
          </div>

          <div className="grid grid-cols-7 gap-1 text-xs text-center mb-2">
            {['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'].map((d) => (
              <span key={d} className="font-medium text-gray-500 py-1">{d}</span>
            ))}
          </div>

          {/* Fill leading blank cells */}
          <div className="grid grid-cols-7 gap-1 text-xs text-center">
            {/* Offset for first day: Mon=0 */}
            {Array.from({ length: (monthStart.getDay() + 6) % 7 }).map((_, i) => (
              <span key={`empty-${i}`} />
            ))}
            {daysInMonth.map((day) => {
              const status = getDayStatus(day)
              const isToday = isSameDay(day, today)
              return (
                <span
                  key={day.toISOString()}
                  className={`rounded-lg py-1 font-medium ${
                    isToday ? 'ring-2 ring-blue-400' : ''
                  } ${
                    status === 'occupied'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-green-50 text-green-700'
                  }`}
                >
                  {format(day, 'd')}
                </span>
              )
            })}
          </div>

          <div className="flex items-center gap-4 mt-4 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-green-100 inline-block" />
              <span className="text-gray-500">Libre</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-red-100 inline-block" />
              <span className="text-gray-500">Occupé</span>
            </span>
          </div>
        </div>

        {/* Upcoming Reservations */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
          <div className="flex items-center gap-2 text-gray-700 font-semibold mb-4">
            <Calendar className="w-5 h-5 text-purple-500" />
            <span>Réservations à venir</span>
          </div>

          {reservations.length === 0 ? (
            <p className="text-sm text-gray-400 italic">Aucune réservation à venir.</p>
          ) : (
            <div className="space-y-3">
              {reservations.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-lg border border-gray-100 hover:border-blue-200 hover:bg-blue-50/30 transition-colors cursor-pointer"
                  onClick={() => navigate(`/reservations/${r.id}`)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-mono text-gray-500">{r.reservation_number}</span>
                    <StatusBadge status={r.status} />
                  </div>
                  <p className="text-sm font-medium text-gray-900 mt-1">
                    {(r as any).client?.full_name || '—'}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {format(parseISO(r.check_in_planned), 'dd MMM', { locale: fr })} →{' '}
                    {format(parseISO(r.check_out_planned), 'dd MMM yyyy', { locale: fr })}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
