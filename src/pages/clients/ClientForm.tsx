import React, { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { ArrowLeft, Save, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'

interface FormData {
  full_name: string
  phone: string
  email: string
  id_type: string
  id_number: string
  notes: string
}

export default function ClientForm() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isEdit = Boolean(id)

  const [formData, setFormData] = useState<FormData>({
    full_name: '',
    phone: '',
    email: '',
    id_type: '',
    id_number: '',
    notes: '',
  })
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!isEdit || !id) return

    const fetchClient = async () => {
      try {
        setLoading(true)
        const { data, error } = await supabase
          .from('clients')
          .select('*')
          .eq('id', id)
          .single()

        if (error) throw error
        if (data) {
          setFormData({
            full_name: data.full_name,
            phone: data.phone || '',
            email: data.email || '',
            id_type: data.id_type || '',
            id_number: data.id_number || '',
            notes: data.notes || '',
          })
        }
      } catch (err: any) {
        toast.error("Erreur lors du chargement du client: " + (err.message || ''))
        navigate('/clients')
      } finally {
        setLoading(false)
      }
    }

    fetchClient()
  }, [id, isEdit, navigate])

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.full_name.trim()) {
      toast.error("Le nom complet est obligatoire.")
      return
    }
    if (!formData.phone.trim()) {
      toast.error("Le numéro de téléphone est obligatoire.")
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        full_name: formData.full_name.trim(),
        phone: formData.phone.trim() || null,
        email: formData.email.trim() || null,
        id_type: formData.id_type || null,
        id_number: formData.id_number.trim() || null,
        notes: formData.notes.trim() || null,
        updated_at: new Date().toISOString(),
      }

      if (isEdit && id) {
        const { error } = await supabase.from('clients').update(payload).eq('id', id)
        if (error) throw error

        await supabase.from('audit_logs').insert({
          user_id: profile?.id,
          action: 'UPDATE',
          entity_type: 'clients',
          entity_id: Number(id),
          details: { full_name: formData.full_name },
        })

        toast.success("Client mis à jour avec succès.")
      } else {
        const { data, error } = await supabase
          .from('clients')
          .insert(payload)
          .select()
          .single()
        if (error) throw error

        await supabase.from('audit_logs').insert({
          user_id: profile?.id,
          action: 'CREATE',
          entity_type: 'clients',
          entity_id: data.id,
          details: { full_name: formData.full_name },
        })

        toast.success("Client créé avec succès.")
      }

      navigate('/clients')
    } catch (err: any) {
      toast.error("Erreur lors de l'enregistrement: " + (err.message || ''))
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
        title={isEdit ? "Modifier le client" : "Nouveau client"}
        subtitle={isEdit ? `Modification de ${formData.full_name || 'ce client'}` : "Enregistrer un nouveau client"}
        actions={
          <Link
            to="/clients"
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
        {/* Full Name */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Nom complet *
          </label>
          <input
            type="text"
            name="full_name"
            required
            value={formData.full_name}
            onChange={handleChange}
            placeholder="Prénom et nom du client"
            className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        {/* Contact */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Téléphone *
            </label>
            <input
              type="tel"
              name="phone"
              required
              value={formData.phone}
              onChange={handleChange}
              placeholder="+243 XXX XXX XXX"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Email
            </label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="client@exemple.com"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
        </div>

        {/* Identity Document */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Type de pièce d'identité
            </label>
            <select
              name="id_type"
              value={formData.id_type}
              onChange={handleChange}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="">— Sélectionner —</option>
              <option value="carte_identite">Carte d'identité nationale</option>
              <option value="carte_etudiant">Carte d'étudiant</option>
              <option value="passport">Passeport</option>
              <option value="permis_conduire">Permis de conduire</option>
              <option value="autre">Autre document</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Numéro de pièce
            </label>
            <input
              type="text"
              name="id_number"
              value={formData.id_number}
              onChange={handleChange}
              placeholder="Numéro du document"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
        </div>

        {/* Notes */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Notes internes
          </label>
          <textarea
            name="notes"
            rows={3}
            value={formData.notes}
            onChange={handleChange}
            placeholder="Remarques, préférences, historique particulier..."
            className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200">
          <Link
            to="/clients"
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
                <span>{isEdit ? 'Mettre à jour' : 'Enregistrer le client'}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  )
}
