import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import {
  ArrowLeft,
  Building2,
  Calendar,
  Check,
  Plus,
  Search,
  User,
  Users,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Apartment, Client } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import {
  calculateBillableDays,
  checkAvailability,
  expireStalePendingReservations,
  generatePaymentSchedule,
  generateReservationNumber,
  getSettings,
  PartialDayRule,
  syncDraftInvoiceWithStay,
} from '../../services/reservations'
import PageHeader from '../../components/ui/PageHeader'

function toDatetimeLocal(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return format(d, "yyyy-MM-dd'T'HH:mm")
}

export const ReservationForm: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { profile } = useAuth()

  const [loading, setLoading] = useState(isEdit)
  const [submitting, setSubmitting] = useState(false)

  // Settings
  const [defaultRate, setDefaultRate] = useState(10)
  const [longStayThreshold, setLongStayThreshold] = useState(30)
  const [partialRule, setPartialRule] = useState<PartialDayRule>('full')

  // Form fields
  const [checkIn, setCheckIn] = useState<string>(() => {
    const dateParam = searchParams.get('date')
    return dateParam ? `${dateParam}T14:00` : ''
  })
  const [checkOut, setCheckOut] = useState<string>(() => {
    const dateParam = searchParams.get('date')
    if (dateParam) {
      const next = new Date(dateParam)
      next.setDate(next.getDate() + 1)
      return `${format(next, 'yyyy-MM-dd')}T12:00`
    }
    return ''
  })
  const [selectedApartmentId, setSelectedApartmentId] = useState<number | null>(() => {
    const aptParam = searchParams.get('apartmentId')
    return aptParam ? Number(aptParam) : null
  })
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null)
  const [dailyRate, setDailyRate] = useState<number>(10)
  const [paymentTerms, setPaymentTerms] = useState<string>('')
  const [notes, setNotes] = useState<string>('')
  const [status, setStatus] = useState<'pending' | 'confirmed'>('pending')

  // Available apartments
  const [availableApartments, setAvailableApartments] = useState<Apartment[]>([])
  const [loadingApartments, setLoadingApartments] = useState(false)

  // Clients
  const [clients, setClients] = useState<Client[]>([])
  const [clientSearch, setClientSearch] = useState('')
  const [showNewClientForm, setShowNewClientForm] = useState(false)
  const [newClientName, setNewClientName] = useState('')
  const [newClientPhone, setNewClientPhone] = useState('')
  const [newClientEmail, setNewClientEmail] = useState('')
  const [creatingClient, setCreatingClient] = useState(false)

  useEffect(() => {
    const init = async () => {
      try {
        const [settings, clientsRes] = await Promise.all([
          getSettings(),
          supabase.from('clients').select('*').order('full_name'),
        ])

        const rate = Number(settings.default_daily_rate || '10')
        const threshold = Number(settings.long_stay_threshold || settings.long_stay_threshold_days || '30')
        const rule = (settings.partial_day_rule as PartialDayRule) || 'full'
        setDefaultRate(rate)
        setLongStayThreshold(threshold)
        setPartialRule(rule)
        if (!isEdit) {
          setDailyRate(rate)
        }

        if (clientsRes.data) {
          setClients(clientsRes.data as Client[])
        }

        if (isEdit && id) {
          const { data: resData, error } = await supabase
            .from('reservations')
            .select('*')
            .eq('id', Number(id))
            .single()

          if (error) throw error
          if (resData) {
            if (resData.status === 'completed' || resData.status === 'cancelled') {
              toast.error('Une réservation terminée ou annulée ne peut plus être modifiée.')
              navigate(`/reservations/${id}`)
              return
            }
            setCheckIn(toDatetimeLocal(resData.check_in_planned))
            setCheckOut(toDatetimeLocal(resData.check_out_planned))
            setSelectedApartmentId(resData.apartment_id)
            setSelectedClientId(resData.client_id)
            setDailyRate(Number(resData.daily_rate))
            setPaymentTerms(resData.payment_terms || '')
            setNotes(resData.notes || '')
            setStatus(resData.status === 'confirmed' ? 'confirmed' : 'pending')
          }
        }
      } catch (error: any) {
        toast.error(error.message || 'Erreur lors du chargement')
      } finally {
        setLoading(false)
      }
    }

    init()
  }, [id, isEdit])

  // Fetch available apartments whenever dates change
  useEffect(() => {
    const fetchAvailable = async () => {
      if (!checkIn || !checkOut) {
        setAvailableApartments([])
        return
      }
      const start = new Date(checkIn)
      const end = new Date(checkOut)
      if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
        setAvailableApartments([])
        return
      }

      try {
        setLoadingApartments(true)
        await expireStalePendingReservations()
        const { data: allApts, error: aptError } = await supabase
          .from('apartments')
          .select('*')
          .eq('status', 'available')
          .order('name')

        if (aptError) throw aptError

        let overlapQuery = supabase
          .from('reservations')
          .select('apartment_id')
          .in('status', ['pending', 'confirmed', 'in_progress'])
          .lt('check_in_planned', end.toISOString())
          .gt('check_out_planned', start.toISOString())

        if (isEdit && id) {
          overlapQuery = overlapQuery.neq('id', Number(id))
        }

        const { data: overlapping, error: ovError } = await overlapQuery
        if (ovError) throw ovError

        const busyIds = new Set((overlapping ?? []).map((r) => r.apartment_id))
        const available = ((allApts as Apartment[]) ?? []).filter((a) => !busyIds.has(a.id))
        setAvailableApartments(available)
      } catch (error: any) {
        toast.error(error.message || 'Erreur lors de la vérification des disponibilités')
      } finally {
        setLoadingApartments(false)
      }
    }

    fetchAvailable()
  }, [checkIn, checkOut, isEdit, id])

  const filteredClients = useMemo(() => {
    if (!clientSearch.trim()) return clients
    const q = clientSearch.toLowerCase()
    return clients.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q))
    )
  }, [clients, clientSearch])

  const billableDays = useMemo(() => {
    if (!checkIn || !checkOut) return 0
    return calculateBillableDays(checkIn, checkOut, partialRule)
  }, [checkIn, checkOut, partialRule])

  const totalAmount = useMemo(() => {
    return billableDays * (Number(dailyRate) || 0)
  }, [billableDays, dailyRate])

  const isLongStay = billableDays >= longStayThreshold

  const handleCreateClient = async () => {
    if (!newClientName.trim()) {
      toast.error('Le nom complet du client est requis')
      return
    }
    try {
      setCreatingClient(true)
      const { data, error } = await supabase
        .from('clients')
        .insert({
          full_name: newClientName.trim(),
          phone: newClientPhone.trim() || null,
          email: newClientEmail.trim() || null,
        })
        .select()
        .single()

      if (error) throw error
      const created = data as Client
      setClients((prev) => [...prev, created].sort((a, b) => a.full_name.localeCompare(b.full_name)))
      setSelectedClientId(created.id)
      setShowNewClientForm(false)
      setNewClientName('')
      setNewClientPhone('')
      setNewClientEmail('')
      toast.success('Client créé et sélectionné')
    } catch (error: any) {
      toast.error(error.message || 'Erreur lors de la création du client')
    } finally {
      setCreatingClient(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!checkIn || !checkOut) {
      toast.error("Veuillez sélectionner les dates d'arrivée et de départ")
      return
    }
    if (new Date(checkOut) <= new Date(checkIn)) {
      toast.error('La date de départ doit être postérieure à la date d’arrivée')
      return
    }
    if (!selectedApartmentId) {
      toast.error('Veuillez sélectionner un appartement')
      return
    }
    if (!selectedClientId) {
      toast.error('Veuillez sélectionner un client')
      return
    }

    try {
      setSubmitting(true)
      const checkInIso = new Date(checkIn).toISOString()
      const checkOutIso = new Date(checkOut).toISOString()

      const isAvailable = await checkAvailability(
        selectedApartmentId,
        checkInIso,
        checkOutIso,
        isEdit && id ? Number(id) : undefined
      )

      if (!isAvailable) {
        toast.error("Cet appartement n'est plus disponible pour ces dates")
        return
      }

      if (isEdit && id) {
        const { error } = await supabase
          .from('reservations')
          .update({
            apartment_id: selectedApartmentId,
            client_id: selectedClientId,
            check_in_planned: checkInIso,
            check_out_planned: checkOutIso,
            daily_rate: dailyRate,
            billable_days: billableDays,
            total_planned_amount: totalAmount,
            payment_terms: paymentTerms || null,
            notes: notes || null,
            status,
            is_long_stay: isLongStay,
            long_stay_tracking: isLongStay,
          })
          .eq('id', Number(id))

        if (error) throw error

        await syncDraftInvoiceWithStay(
          Number(id),
          checkInIso,
          checkOutIso,
          dailyRate,
          partialRule
        )
        if (isLongStay && status === 'confirmed') {
          await generatePaymentSchedule(Number(id), checkInIso, checkOutIso, dailyRate, partialRule)
        }

        await supabase.from('audit_logs').insert({
          user_id: profile?.id ?? null,
          action: 'update_reservation',
          entity_type: 'reservation',
          entity_id: Number(id),
          details: { billable_days: billableDays, total_planned_amount: totalAmount, status },
        })

        toast.success('Réservation mise à jour')
        navigate(`/reservations/${id}`)
      } else {
        const reservationNumber = await generateReservationNumber()
        const { data: inserted, error } = await supabase
          .from('reservations')
          .insert({
            reservation_number: reservationNumber,
            apartment_id: selectedApartmentId,
            client_id: selectedClientId,
            created_by: profile?.id,
            check_in_planned: checkInIso,
            check_out_planned: checkOutIso,
            daily_rate: dailyRate || defaultRate,
            currency: 'USD',
            billable_days: billableDays,
            total_planned_amount: totalAmount,
            payment_terms: paymentTerms || null,
            notes: notes || null,
            status,
            is_long_stay: isLongStay,
            long_stay_tracking: isLongStay,
          })
          .select()
          .single()

        if (error) throw error

        if (isLongStay && status === 'confirmed') {
          await generatePaymentSchedule(inserted.id, checkInIso, checkOutIso, dailyRate, partialRule)
        }

        await supabase.from('audit_logs').insert({
          user_id: profile?.id ?? null,
          action: 'create_reservation',
          entity_type: 'reservation',
          entity_id: inserted.id,
          details: { reservation_number: reservationNumber, status },
        })

        toast.success('Réservation créée avec succès')
        navigate(`/reservations/${inserted.id}`)
      }
    } catch (error: any) {
      toast.error(error.message || "Erreur lors de l'enregistrement")
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-gray-500">Chargement de la réservation...</div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={isEdit ? 'Modifier la réservation' : 'Nouvelle réservation'}
        actions={
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour
          </button>
        }
      />

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* 1. Dates */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
            <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-blue-600" />
              1. Dates du séjour
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Arrivée prévue *
                </label>
                <input
                  type="datetime-local"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Départ prévu *
                </label>
                <input
                  type="datetime-local"
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          {/* 2. Appartements disponibles */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
            <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-blue-600" />
              2. Appartement disponible
            </h2>
            {!checkIn || !checkOut ? (
              <p className="text-sm text-gray-500">
                Sélectionnez d'abord les dates d'arrivée et de départ pour voir les appartements
                disponibles.
              </p>
            ) : loadingApartments ? (
              <p className="text-sm text-gray-500">Recherche des disponibilités...</p>
            ) : availableApartments.length === 0 ? (
              <p className="text-sm text-red-600">
                Aucun appartement disponible pour cette période.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {availableApartments.map((apt) => {
                  const selected = selectedApartmentId === apt.id
                  return (
                    <button
                      key={apt.id}
                      type="button"
                      onClick={() => setSelectedApartmentId(apt.id)}
                      className={`text-left p-4 rounded-xl border-2 transition-all flex items-center justify-between ${
                        selected
                          ? 'border-blue-600 bg-blue-50/50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div>
                        <p className="font-semibold text-gray-900">{apt.name}</p>
                        <p className="text-xs text-gray-500 flex items-center gap-1 mt-1">
                          <Users className="w-3.5 h-3.5" />
                          Capacité : {apt.capacity} pers.
                        </p>
                      </div>
                      {selected && (
                        <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center">
                          <Check className="w-4 h-4" />
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* 3. Client */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
                <User className="w-5 h-5 text-blue-600" />
                3. Client
              </h2>
              <button
                type="button"
                onClick={() => setShowNewClientForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700"
              >
                <Plus className="w-4 h-4" />
                Nouveau client
              </button>
            </div>

            {showNewClientForm && (
              <div className="p-4 bg-gray-50 rounded-lg border border-gray-200 space-y-3">
                <p className="text-sm font-medium text-gray-800">Créer un client rapidement</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="Nom complet *"
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  />
                  <input
                    type="text"
                    placeholder="Téléphone"
                    value={newClientPhone}
                    onChange={(e) => setNewClientPhone(e.target.value)}
                    className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  />
                  <input
                    type="email"
                    placeholder="Email"
                    value={newClientEmail}
                    onChange={(e) => setNewClientEmail(e.target.value)}
                    className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewClientForm(false)}
                    className="px-3 py-1.5 text-xs font-medium text-gray-600 bg-white border border-gray-300 rounded-lg"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateClient}
                    disabled={creatingClient}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                  >
                    {creatingClient ? 'Création...' : 'Enregistrer le client'}
                  </button>
                </div>
              </div>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Rechercher un client par nom ou téléphone..."
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              value={selectedClientId ?? ''}
              onChange={(e) => setSelectedClientId(e.target.value ? Number(e.target.value) : null)}
              required
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">-- Sélectionner un client --</option>
              {filteredClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name} {c.phone ? `(${c.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Détails */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
            <h2 className="text-base font-semibold text-gray-900">4. Détails de la réservation</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Tarif journalier (USD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={dailyRate}
                  onChange={(e) => setDailyRate(Number(e.target.value))}
                  required
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Statut</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'pending' | 'confirmed')}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="pending">En attente</option>
                  <option value="confirmed">Confirmée</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Conditions de paiement
              </label>
              <textarea
                rows={2}
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                placeholder="Ex: Paiement à l'arrivée, acompte de 50%..."
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes internes..."
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Summary sidebar */}
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4 sticky top-6">
            <h2 className="text-base font-semibold text-gray-900">Résumé</h2>
            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Nombre de jours</span>
                <span className="font-medium text-gray-900">{billableDays} jour(s)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Tarif journalier</span>
                <span className="font-medium text-gray-900">{Number(dailyRate).toFixed(2)} USD</span>
              </div>
              <div className="border-t border-gray-200 pt-2.5 flex justify-between text-base font-bold">
                <span className="text-gray-900">Montant total</span>
                <span className="text-blue-600">{totalAmount.toFixed(2)} USD</span>
              </div>
            </div>

            {isLongStay && (
              <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-800">
                <strong>Long séjour détecté</strong> ({billableDays} jours ≥ {longStayThreshold}{' '}
                jours). Un échéancier de paiement sera généré automatiquement lors de la
                confirmation.
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {submitting
                ? 'Enregistrement...'
                : isEdit
                ? 'Mettre à jour la réservation'
                : 'Créer la réservation'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}

export default ReservationForm
