import React, { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { ArrowLeft, Save, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { createIsolatedAuthClient, supabase } from '../../lib/supabase'
import { Profile } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'

interface UserFormData {
  email: string
  password: string
  full_name: string
  username: string
  role: Profile['role']
}

export default function UserForm() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile: currentUser } = useAuth()
  const isEdit = Boolean(id)

  const [formData, setFormData] = useState<UserFormData>({
    email: '',
    password: '',
    full_name: '',
    username: '',
    role: 'receptionniste',
  })
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!isEdit || !id) return

    const fetchUser = async () => {
      try {
        setLoading(true)
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', id)
          .single()

        if (error) throw error
        if (data) {
          setFormData((prev) => ({
            ...prev,
            full_name: data.full_name,
            username: data.username,
            role: data.role,
          }))
        }
      } catch (err: any) {
        toast.error("Erreur lors du chargement de l'utilisateur: " + (err.message || ''))
        navigate('/users')
      } finally {
        setLoading(false)
      }
    }

    fetchUser()
  }, [id, isEdit, navigate])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.full_name.trim() || !formData.username.trim()) {
      toast.error("Le nom complet et le nom d'utilisateur sont requis.")
      return
    }

    if (!isEdit && (!formData.email.trim() || formData.password.length < 6)) {
      toast.error("L'email et un mot de passe d'au moins 6 caractères sont requis.")
      return
    }

    setSubmitting(true)
    try {
      if (isEdit && id) {
        const { error } = await supabase
          .from('profiles')
          .update({
            full_name: formData.full_name.trim(),
            username: formData.username.trim(),
            role: formData.role,
          })
          .eq('id', id)

        if (error) throw error

        await supabase.from('audit_logs').insert({
          user_id: currentUser?.id,
          action: 'UPDATE',
          entity_type: 'profiles',
          details: {
            target_user_id: id,
            full_name: formData.full_name.trim(),
            username: formData.username.trim(),
            role: formData.role,
          },
        })

        toast.success('Utilisateur mis à jour avec succès.')
        navigate('/users')
        return
      }

      // Create new user via isolated client so admin session is preserved
      const isolatedAuth = createIsolatedAuthClient()
      const { data: signUpData, error: signUpError } = await isolatedAuth.auth.signUp({
        email: formData.email.trim(),
        password: formData.password,
        options: {
          data: {
            full_name: formData.full_name.trim(),
            username: formData.username.trim(),
            role: formData.role,
          },
        },
      })
      if (signUpError) throw signUpError
      const createdUserId = signUpData.user?.id

      if (
        signUpData.user &&
        Array.isArray(signUpData.user.identities) &&
        signUpData.user.identities.length === 0
      ) {
        throw new Error(
          'Un compte utilisateur existe déjà avec cette adresse e-mail.'
        )
      }

      if (!createdUserId) {
        throw new Error("Impossible de récupérer l'identifiant du nouvel utilisateur.")
      }

      const { error: profileError } = await supabase.from('profiles').upsert(
        {
          id: createdUserId,
          full_name: formData.full_name.trim(),
          username: formData.username.trim(),
          role: formData.role,
          is_active: true,
        },
        { onConflict: 'id' }
      )

      if (profileError) {
        if (profileError.message?.includes('profiles_id_fkey')) {
          throw new Error(
            "Le compte d'authentification n'a pas pu être créé (e-mail déjà utilisé ou confirmation requise dans Supabase Auth)."
          )
        }
        throw profileError
      }

      await supabase.from('audit_logs').insert({
        user_id: currentUser?.id,
        action: 'CREATE',
        entity_type: 'profiles',
        details: {
          target_user_id: createdUserId,
          email: formData.email.trim(),
          username: formData.username.trim(),
          role: formData.role,
        },
      })

      toast.success('Utilisateur créé avec succès.')
      navigate('/users')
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
        title={isEdit ? "Modifier l'utilisateur" : 'Nouvel utilisateur'}
        subtitle={
          isEdit
            ? `Modification du profil de ${formData.full_name || "l'utilisateur"}`
            : 'Créer un nouveau compte pour le personnel'
        }
        actions={
          <Link
            to="/users"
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
        {!isEdit && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Adresse email *
              </label>
              <input
                type="email"
                required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="utilisateur@bkhouse.com"
                className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Mot de passe *
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder="Minimum 6 caractères"
                className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nom complet *
            </label>
            <input
              type="text"
              required
              value={formData.full_name}
              onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
              placeholder="Prénom Nom"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nom d'utilisateur (username) *
            </label>
            <input
              type="text"
              required
              value={formData.username}
              onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              placeholder="jdupont"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Rôle *
          </label>
          <select
            value={formData.role}
            onChange={(e) =>
              setFormData({ ...formData, role: e.target.value as Profile['role'] })
            }
            className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          >
            <option value="receptionniste">Réceptionniste</option>
            <option value="responsable">Responsable</option>
            <option value="admin">Administrateur</option>
          </select>
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200">
          <Link
            to="/users"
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
                <span>{isEdit ? 'Mettre à jour' : "Créer l'utilisateur"}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  )
}
