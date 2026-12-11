import React, { useEffect, useState } from 'react'
import { Save, Settings as SettingsIcon, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Setting } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'

interface SettingsFormState {
  long_stay_threshold_days: string
  pending_block_hours: string
  default_daily_rate: string
  default_currency: string
  partial_period_rule: 'full' | 'ignore' | 'prorata'
  timezone: string
  turnover_buffer_hours: string
  long_stay_cycle_hours: string
  exchange_rate_usd_cdf: string
}

const DEFAULT_SETTINGS: SettingsFormState = {
  long_stay_threshold_days: '30',
  pending_block_hours: '48',
  default_daily_rate: '10.00',
  default_currency: 'USD',
  partial_period_rule: 'full',
  timezone: 'Africa/Kinshasa',
  turnover_buffer_hours: '0',
  long_stay_cycle_hours: '24',
  exchange_rate_usd_cdf: '2850',
}

export default function SettingsPage() {
  const { profile } = useAuth()
  const [form, setForm] = useState<SettingsFormState>(DEFAULT_SETTINGS)
  const [existingKeys, setExistingKeys] = useState<Record<string, Setting>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        setLoading(true)
        const { data, error } = await supabase.from('settings').select('*')
        if (error) throw error

        const map: Record<string, Setting> = {}
        const nextForm = { ...DEFAULT_SETTINGS }

        if (data) {
          for (const row of data as Setting[]) {
            map[row.key] = row
          }

          if (map.long_stay_threshold) {
            nextForm.long_stay_threshold_days = map.long_stay_threshold.value
          } else if (map.long_stay_threshold_days) {
            nextForm.long_stay_threshold_days = map.long_stay_threshold_days.value
          }
          if (map.pending_block_hours) {
            nextForm.pending_block_hours = map.pending_block_hours.value
          } else if (map.pending_reservation_timeout_hours) {
            nextForm.pending_block_hours = map.pending_reservation_timeout_hours.value
          }
          if (map.default_daily_rate) {
            nextForm.default_daily_rate = map.default_daily_rate.value
          }
          if (map.currency) {
            nextForm.default_currency = map.currency.value
          } else if (map.default_currency) {
            nextForm.default_currency = map.default_currency.value
          } else if (map.reference_currency) {
            nextForm.default_currency = map.reference_currency.value
          }
          if (map.partial_day_rule) {
            nextForm.partial_period_rule = map.partial_day_rule.value as SettingsFormState['partial_period_rule']
          } else if (map.partial_period_rule) {
            nextForm.partial_period_rule = map.partial_period_rule.value as SettingsFormState['partial_period_rule']
          }
          if (map.timezone) {
            nextForm.timezone = map.timezone.value
          }
          if (map.turnover_buffer_hours) {
            nextForm.turnover_buffer_hours = map.turnover_buffer_hours.value
          }
          if (map.long_stay_cycle_hours) {
            nextForm.long_stay_cycle_hours = map.long_stay_cycle_hours.value
          }
          if (map.exchange_rate_usd_cdf) {
            nextForm.exchange_rate_usd_cdf = map.exchange_rate_usd_cdf.value
          }
        }

        setExistingKeys(map)
        setForm(nextForm)
      } catch (err: any) {
        toast.error('Erreur lors du chargement des paramètres: ' + (err.message || ''))
      } finally {
        setLoading(false)
      }
    }

    fetchSettings()
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)

    try {
      const pendingKey = existingKeys.pending_reservation_timeout_hours
        ? 'pending_reservation_timeout_hours'
        : 'pending_block_hours'
      const currencyKey = existingKeys.reference_currency
        ? 'reference_currency'
        : 'default_currency'

      const entries: { key: string; value: string; description: string }[] = [
        {
          key: 'long_stay_threshold',
          value: String(form.long_stay_threshold_days),
          description: 'Seuil long séjour (nombre de jours)',
        },
        {
          key: pendingKey,
          value: String(form.pending_block_hours),
          description: 'Durée blocage réservation en attente (heures)',
        },
        {
          key: 'default_daily_rate',
          value: String(form.default_daily_rate),
          description: 'Tarif journalier par défaut (USD)',
        },
        {
          key: existingKeys.currency ? 'currency' : currencyKey,
          value: form.default_currency.trim() || 'USD',
          description: 'Devise de référence',
        },
        {
          key: 'partial_day_rule',
          value: form.partial_period_rule,
          description: 'Règle période partielle: full, ignore, prorata',
        },
        {
          key: 'timezone',
          value: form.timezone.trim() || 'Africa/Kinshasa',
          description: 'Fuseau horaire de établissement',
        },
        {
          key: 'turnover_buffer_hours',
          value: String(form.turnover_buffer_hours || '0'),
          description: 'Temps de battement ménage entre deux séjours (heures)',
        },
        {
          key: 'long_stay_cycle_hours',
          value: String(form.long_stay_cycle_hours || '24'),
          description: 'Cycle des échéances long séjour (heures)',
        },
        {
          key: 'exchange_rate_usd_cdf',
          value: String(form.exchange_rate_usd_cdf || '2850'),
          description: 'Taux de change : 1 USD en CDF',
        },
      ]

      for (const entry of entries) {
        if (existingKeys[entry.key]) {
          const { error } = await supabase
            .from('settings')
            .update({ value: entry.value })
            .eq('key', entry.key)
          if (error) throw error
        } else {
          const { error } = await supabase
            .from('settings')
            .insert(entry)
          if (error) throw error
        }
      }

      await supabase.from('audit_logs').insert({
        user_id: profile?.id,
        action: 'UPDATE_SETTINGS',
        entity_type: 'settings',
        details: form,
      })

      toast.success('Paramètres enregistrés avec succès.')
    } catch (err: any) {
      toast.error("Erreur lors de l'enregistrement: " + (err.message || ''))
    } finally {
      setSaving(false)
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
    <div className="max-w-3xl mx-auto">
      <PageHeader
        title="Paramètres"
        subtitle="Configuration générale de BK HOUSE"
      />

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-6"
      >
        <div className="flex items-center gap-2 pb-4 border-b border-gray-100 text-gray-800 font-semibold">
          <SettingsIcon className="w-5 h-5 text-blue-600" />
          <span>Règles de réservation et facturation</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Seuil long séjour (nombre de jours)
            </label>
            <input
              type="number"
              min="1"
              required
              value={form.long_stay_threshold_days}
              onChange={(e) => setForm({ ...form, long_stay_threshold_days: e.target.value })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="mt-1 text-xs text-gray-400">
              Au-delà de ce nombre de jours, un échéancier de paiement est activé.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Durée blocage réservation en attente (heures)
            </label>
            <input
              type="number"
              min="1"
              required
              value={form.pending_block_hours}
              onChange={(e) => setForm({ ...form, pending_block_hours: e.target.value })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="mt-1 text-xs text-gray-400">
              Délai avant expiration d'une réservation en attente de confirmation.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Tarif journalier par défaut (USD)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={form.default_daily_rate}
              onChange={(e) => setForm({ ...form, default_daily_rate: e.target.value })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Devise de référence
            </label>
            <input
              type="text"
              required
              value={form.default_currency}
              onChange={(e) => setForm({ ...form, default_currency: e.target.value })}
              placeholder="USD"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Règle période partielle
            </label>
            <select
              value={form.partial_period_rule}
              onChange={(e) =>
                setForm({
                  ...form,
                  partial_period_rule: e.target.value as SettingsFormState['partial_period_rule'],
                })
              }
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="full">Journée complète (full)</option>
              <option value="ignore">Ignorer (ignore)</option>
              <option value="prorata">Au prorata (prorata)</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Fuseau horaire
            </label>
            <input
              type="text"
              required
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              placeholder="Africa/Kinshasa"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Battement ménage entre séjours (heures)
            </label>
            <input
              type="number"
              min="0"
              max="24"
              value={form.turnover_buffer_hours}
              onChange={(e) => setForm({ ...form, turnover_buffer_hours: e.target.value })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Cycle échéancier long séjour
            </label>
            <select
              value={form.long_stay_cycle_hours}
              onChange={(e) => setForm({ ...form, long_stay_cycle_hours: e.target.value })}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="24">Quotidien (24 h)</option>
              <option value="168">Hebdomadaire (7 jours / 168 h)</option>
              <option value="720">Mensuel (30 jours / 720 h)</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Taux de change (1 USD = ? CDF)
            </label>
            <input
              type="number"
              min="1"
              step="1"
              required
              value={form.exchange_rate_usd_cdf}
              onChange={(e) => setForm({ ...form, exchange_rate_usd_cdf: e.target.value })}
              placeholder="2850"
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-end pt-4 border-t border-gray-200">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 transition-colors"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Enregistrement...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Enregistrer les paramètres</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  )
}
