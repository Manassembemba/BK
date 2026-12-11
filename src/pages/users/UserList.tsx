import React, { useEffect, useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Edit2, UserCheck, UserX, Shield, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Profile } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'
import DataTable, { Column } from '../../components/ui/DataTable'
import Modal from '../../components/ui/Modal'

const roleBadges: Record<Profile['role'], { label: string; classes: string }> = {
  admin: { label: 'Administrateur', classes: 'bg-red-100 text-red-800 border-red-200' },
  responsable: { label: 'Responsable', classes: 'bg-purple-100 text-purple-800 border-purple-200' },
  receptionniste: { label: 'Réceptionniste', classes: 'bg-blue-100 text-blue-800 border-blue-200' },
}

export default function UserList() {
  const { profile: currentUser } = useAuth()
  const [users, setUsers] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const [editingUser, setEditingUser] = useState<Profile | null>(null)
  const [editForm, setEditForm] = useState<{
    full_name: string
    username: string
    role: Profile['role']
  }>({ full_name: '', username: '', role: 'receptionniste' })
  const [savingEdit, setSavingEdit] = useState(false)

  const fetchUsers = async () => {
    try {
      setLoading(true)
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('full_name', { ascending: true })

      if (error) throw error
      setUsers((data as Profile[]) || [])
    } catch (err: any) {
      toast.error('Erreur lors du chargement des utilisateurs: ' + (err.message || ''))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchUsers()
  }, [])

  const handleToggleActive = async (u: Profile) => {
    if (u.id === currentUser?.id) {
      toast.error('Vous ne pouvez pas désactiver votre propre compte.')
      return
    }

    setTogglingId(u.id)
    try {
      const nextActive = !u.is_active
      const { error } = await supabase
        .from('profiles')
        .update({ is_active: nextActive })
        .eq('id', u.id)

      if (error) throw error

      await supabase.from('audit_logs').insert({
        user_id: currentUser?.id,
        action: nextActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
        entity_type: 'profiles',
        details: { target_user_id: u.id, username: u.username, is_active: nextActive },
      })

      toast.success(
        nextActive ? `Compte de ${u.full_name} activé.` : `Compte de ${u.full_name} désactivé.`
      )
      setUsers((prev) => prev.map((item) => (item.id === u.id ? { ...item, is_active: nextActive } : item)))
    } catch (err: any) {
      toast.error('Erreur lors de la modification du statut: ' + (err.message || ''))
    } finally {
      setTogglingId(null)
    }
  }

  const openEditModal = (u: Profile) => {
    setEditingUser(u)
    setEditForm({
      full_name: u.full_name,
      username: u.username,
      role: u.role,
    })
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingUser) return

    if (!editForm.full_name.trim() || !editForm.username.trim()) {
      toast.error('Le nom complet et le nom d\'utilisateur sont requis.')
      return
    }

    setSavingEdit(true)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: editForm.full_name.trim(),
          username: editForm.username.trim(),
          role: editForm.role,
        })
        .eq('id', editingUser.id)

      if (error) throw error

      await supabase.from('audit_logs').insert({
        user_id: currentUser?.id,
        action: 'UPDATE',
        entity_type: 'profiles',
        details: { target_user_id: editingUser.id, ...editForm },
      })

      toast.success('Utilisateur mis à jour avec succès.')
      setEditingUser(null)
      fetchUsers()
    } catch (err: any) {
      toast.error('Erreur lors de la mise à jour: ' + (err.message || ''))
    } finally {
      setSavingEdit(false)
    }
  }

  const columns: Column<Profile>[] = useMemo(
    () => [
      {
        header: 'Nom',
        accessor: 'full_name',
        sortable: true,
        render: (u) => (
          <div className="flex items-center gap-2 font-medium text-gray-900">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-sm font-semibold">
              {u.full_name.charAt(0).toUpperCase()}
            </div>
            <div>
              <div>{u.full_name}</div>
              {u.id === currentUser?.id && (
                <span className="text-[11px] text-blue-600 font-normal">(Vous)</span>
              )}
            </div>
          </div>
        ),
      },
      {
        header: 'Username',
        accessor: 'username',
        sortable: true,
        render: (u) => <span className="font-mono text-xs text-gray-600">@{u.username}</span>,
      },
      {
        header: 'Rôle',
        accessor: 'role',
        sortable: true,
        render: (u) => {
          const badge = roleBadges[u.role] || {
            label: u.role,
            classes: 'bg-gray-100 text-gray-800 border-gray-200',
          }
          return (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${badge.classes}`}
            >
              <Shield className="w-3 h-3" />
              {badge.label}
            </span>
          )
        },
      },
      {
        header: 'Actif',
        accessor: 'is_active',
        sortable: true,
        render: (u) => (
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
              u.is_active
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-gray-100 text-gray-600 border-gray-200'
            }`}
          >
            {u.is_active ? 'Actif' : 'Désactivé'}
          </span>
        ),
      },
      {
        header: 'Actions',
        className: 'text-right',
        render: (u) => (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => openEditModal(u)}
              className="p-1.5 text-gray-500 hover:text-amber-600 rounded-lg hover:bg-gray-100 transition-colors"
              title="Modifier"
            >
              <Edit2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={togglingId === u.id || u.id === currentUser?.id}
              onClick={() => handleToggleActive(u)}
              className={`p-1.5 rounded-lg transition-colors disabled:opacity-40 ${
                u.is_active
                  ? 'text-gray-500 hover:text-red-600 hover:bg-red-50'
                  : 'text-gray-500 hover:text-green-600 hover:bg-green-50'
              }`}
              title={u.is_active ? 'Désactiver' : 'Activer'}
            >
              {togglingId === u.id ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : u.is_active ? (
                <UserX className="w-4 h-4" />
              ) : (
                <UserCheck className="w-4 h-4" />
              )}
            </button>
          </div>
        ),
      },
    ],
    [currentUser?.id, togglingId]
  )

  return (
    <div>
      <PageHeader
        title="Utilisateurs"
        subtitle="Gestion des comptes et des rôles d'accès"
        actions={
          <Link
            to="/users/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Nouvel utilisateur</span>
          </Link>
        }
      />

      <DataTable
        data={users}
        columns={columns}
        loading={loading}
        searchable={true}
        searchPlaceholder="Rechercher par nom, username..."
        emptyMessage="Aucun utilisateur trouvé."
      />

      <Modal
        isOpen={!!editingUser}
        onClose={() => setEditingUser(null)}
        title={`Modifier ${editingUser?.full_name || "l'utilisateur"}`}
        size="sm"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nom complet *</label>
            <input
              type="text"
              required
              value={editForm.full_name}
              onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Username *</label>
            <input
              type="text"
              required
              value={editForm.username}
              onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Rôle</label>
            <select
              value={editForm.role}
              onChange={(e) => setEditForm({ ...editForm, role: e.target.value as Profile['role'] })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="admin">Administrateur</option>
              <option value="responsable">Responsable</option>
              <option value="receptionniste">Réceptionniste</option>
            </select>
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg disabled:opacity-50"
            >
              {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
