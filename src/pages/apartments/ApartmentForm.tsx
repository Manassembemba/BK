import React, { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { ArrowLeft, Save, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'

interface FormData {
  name: string
  capacity: number
  description: string
  status: 'available' | 'maintenance' | 'disabled'
}

export default function ApartmentForm() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isEdit = Boolean(id)

  const [formData, setFormData] = useState<FormData>({
    name: '',
    capacity: 1,
    description: '',
    status: 'available',
  })
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!isEdit || !id) return

    const fetchApartment = async () => {
      try {
        setLoading(true)
        const { data, error } = await supabase
          .from('apartments')
          .select('*')
          .eq('id', id)
          .single()

        if (error) throw error
        if (data) {
          setFormData({
            name: data.name,
            capacity: data.capacity,
            description: data.description || '',
            status: data.status,
          })
        }
      } catch (err: any) {
        toast.error('Erreur lors du chargement de l\'appartement: ' + (err.message || ''))
        navigate('/apartments')
      } finally {
        setLoading(false)
      }
    }

    fetchApartment()
  }, [id, isEdit, navigate])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.name.trim()) {
      toast.error('Le nom de l\'appartement est requis.')
      return
    }

    if (formData.capacity <= 0) {
      toast.error('La capacité doit être au moins de 1 personne.')
      return
    }

    setSubmitting(true)
    try {
      if (isEdit && id) {
        const { error } = await supabase
          .from('apartments')
          .update({
            name: formData.name.trim(),
            capacity: Number(formData.capacity),
            description: formData.description.trim() || null,
            status: formData.status,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id)

        if (error) throw error

        if (formData.status !== 'available') {
          const { data: futureResv } = await supabase
            .from('reservations')
            .select('id, reservation_number, check_in_planned')
            .eq('apartment_id', Number(id))
            .in('status', ['pending', 'confirmed', 'in_progress'])
            .gte('check_out_planned', new Date().toISOString())

          if (futureResv && futureResv.length > 0) {
            await supabase.from('alerts').insert(
              futureResv.map((r) => ({
                reservation_id: r.id,
                alert_type: 'conflict',
                message: `L'appartement "${formData.name.trim()}" est passé en ${formData.status} alors que la réservation ${r.reservation_number} est active.`,
                is_resolved: false,
              }))
            )
            toast(
              `Attention : ${futureResv.length} réservation(s) active(s) impactée(s) — alerte(s) de conflit créée(s).`,
              { icon: '⚠️', duration: 6000 }
            )
          }
        }

        // Audit log
        await supabase.from('audit_logs').insert({
          user_id: profile?.id,
          action: 'UPDATE',
          entity_type: 'apartments',
          entity_id: Number(id),
          details: formData,
        })

        toast.success('Appartement mis à jour avec succès.')
      } else {
        const { data, error } = await supabase
          .from('apartments')
          .insert({
            name: formData.name.trim(),
            capacity: Number(formData.capacity),
            description: formData.description.trim() || null,
            status: formData.status,
          })
          .select()
          .single()

        if (error) throw error

        // Audit log
        await supabase.from('audit_logs').insert({
          user_id: profile?.id,
          action: 'CREATE',
          entity_type: 'apartments',
          entity_id: data.id,
          details: formData,
        })

        toast.success('Appartement créé avec succès.')
      }

      navigate('/apartments')
    } catch (err: any) {
      toast.error('Erreur lors de l\'enregistrement: ' + (err.message || ''))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto">
      <PageHeader
        title={isEdit ? 'Modifier l\'appartement' : 'Nouvel appartement'}
        subtitle={
          isEdit
            ? `Modification des informations de ${formData.name || 'l\'appartement'}`
            : 'Enregistrer une nouvelle unité dans la résidence'
        }
        actions={
          <Link
            to="/apartments"
            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour</span>
          </Link>
        }
      />

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-6"
      >
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Nom / Référence de l'appartement *
          </label>
          <input
            type="text"
            required
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="ex: Appartement 101, Villa Bleu..."
            className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Capacité (personnes) *
            </label>
            <input
              type="number"
              min="1"
              required
              value={formData.capacity}
              onChange={(e) =>
                setFormData({ ...formData, capacity: parseInt(e.target.value, 10) || 1 })
              }
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Statut initial
            </label>
            <select
              value={formData.status}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  status: e.target.value as FormData['status'],
                })
              }
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="available">Disponible</option>
              <option value="maintenance">En maintenance</option>
              <option value="disabled">Désactivé / Indisponible</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Description / Caractéristiques
          </label>
          <textarea
            rows={4}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            placeholder="ex: Vue sur mer, 1 chambre double, climatisation, balcon, wifi haut débit..."
            className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200">
          <Link
            to="/apartments"
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            Annuler
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Enregistrement...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>{isEdit ? 'Mettre à jour' : 'Créer l\'appartement'}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  )
}
