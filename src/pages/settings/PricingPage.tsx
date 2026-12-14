import React, { useEffect, useState } from 'react'
import {
  Building2,
  Clock,
  DollarSign,
  Edit2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Tag,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import { Apartment, ApartmentStayRate, BillingMode, PricingCurrency, StayType } from '../../lib/types'
import { convertToUsd, formatCdf, formatUsd } from '../../lib/currency'
import { getSettings } from '../../services/reservations'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'
import Modal from '../../components/ui/Modal'

const BILLING_MODE_LABELS: Record<BillingMode, string> = {
  fixed_hours: 'Forfait horaire (Passage)',
  day_use: 'Forfait journée (Repos)',
  daily: 'À la journée (24H)',
}

interface StayTypeFormState {
  id?: number
  code: string
  name: string
  billing_mode: BillingMode
  duration_hours: number
  currency: PricingCurrency
  default_price: number
  overtime_hourly_rate: number
  default_start_time: string
  default_end_time: string
  is_active: boolean
  sort_order: number
}

const EMPTY_FORM: StayTypeFormState = {
  code: '',
  name: '',
  billing_mode: 'fixed_hours',
  duration_hours: 2,
  currency: 'USD',
  default_price: 15,
  overtime_hourly_rate: 5,
  default_start_time: '',
  default_end_time: '',
  is_active: true,
  sort_order: 10,
}

export default function PricingPage() {
  const { profile } = useAuth()
  const [activeTab, setActiveTab] = useState<'types' | 'apartments'>('types')
  const [stayTypes, setStayTypes] = useState<StayType[]>([])
  const [apartments, setApartments] = useState<Apartment[]>([])
  const [overrides, setOverrides] = useState<ApartmentStayRate[]>([])
  const [loading, setLoading] = useState(true)

  // Modal state for stay type
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<StayTypeFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  // Apartment override state
  const [selectedApartmentId, setSelectedApartmentId] = useState<number | ''>('')
  const [draftPrices, setDraftPrices] = useState<Record<number, string>>({})
  const [draftCurrencies, setDraftCurrencies] = useState<Record<number, PricingCurrency>>({})
  const [savingOverrideId, setSavingOverrideId] = useState<number | null>(null)
  const [exchangeRate, setExchangeRate] = useState<number>(2850)

  const loadData = async () => {
    try {
      setLoading(true)
      const [typesRes, aptsRes, ratesRes, settings] = await Promise.all([
        supabase
          .from('stay_types')
          .select('*')
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true }),
        supabase.from('apartments').select('*').neq('status', 'disabled').order('name'),
        supabase.from('apartment_stay_rates').select('*'),
        getSettings().catch(() => ({} as Record<string, string>)),
      ])

      if (typesRes.error) throw typesRes.error
      if (aptsRes.error) throw aptsRes.error
      if (ratesRes.error) throw ratesRes.error

      const rate = Number(settings.exchange_rate_usd_cdf || 2850)
      if (Number.isFinite(rate) && rate > 0) {
        setExchangeRate(rate)
      }

      setStayTypes((typesRes.data ?? []) as StayType[])
      const aptList = (aptsRes.data ?? []) as Apartment[]
      setApartments(aptList)
      setOverrides((ratesRes.data ?? []) as ApartmentStayRate[])

      if (!selectedApartmentId && aptList.length > 0) {
        setSelectedApartmentId(aptList[0].id)
      }
    } catch (err: any) {
      toast.error('Erreur lors du chargement des tarifs : ' + (err.message || ''))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  useEffect(() => {
    if (!selectedApartmentId) {
      setDraftPrices({})
      setDraftCurrencies({})
      return
    }
    const nextPrices: Record<number, string> = {}
    const nextCurrencies: Record<number, PricingCurrency> = {}
    for (const st of stayTypes) {
      const ov = overrides.find(
        (o) => o.apartment_id === Number(selectedApartmentId) && o.stay_type_id === st.id
      )
      nextPrices[st.id] = ov ? String(ov.price) : ''
      const defaultCur: PricingCurrency = st.currency === 'CDF' ? 'CDF' : 'USD'
      nextCurrencies[st.id] =
        ov?.currency === 'CDF' || ov?.currency === 'USD' ? ov.currency : defaultCur
    }
    setDraftPrices(nextPrices)
    setDraftCurrencies(nextCurrencies)
  }, [selectedApartmentId, stayTypes, overrides])

  const openCreateModal = () => {
    setForm({
      ...EMPTY_FORM,
      sort_order: stayTypes.length + 1,
    })
    setModalOpen(true)
  }

  const openEditModal = (st: StayType) => {
    setForm({
      id: st.id,
      code: st.code,
      name: st.name,
      billing_mode: st.billing_mode,
      duration_hours: Number(st.duration_hours),
      currency: st.currency === 'CDF' ? 'CDF' : 'USD',
      default_price: Number(st.default_price),
      overtime_hourly_rate: Number(st.overtime_hourly_rate || 0),
      default_start_time: st.default_start_time || '',
      default_end_time: st.default_end_time || '',
      is_active: st.is_active,
      sort_order: Number(st.sort_order || 0),
    })
    setModalOpen(true)
  }

  const handleSaveStayType = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) {
      toast.error('Le nom du type de séjour est requis.')
      return
    }
    const code = (form.code.trim() || form.name.trim())
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '')

    if (!code) {
      toast.error('Le code est requis.')
      return
    }
    if (Number(form.duration_hours) <= 0) {
      toast.error('La durée doit être supérieure à 0 heure.')
      return
    }
    if (Number(form.default_price) < 0) {
      toast.error('Le tarif ne peut pas être négatif.')
      return
    }

    setSaving(true)
    try {
      const payload = {
        code,
        name: form.name.trim(),
        billing_mode: form.billing_mode,
        duration_hours: Number(form.duration_hours),
        currency: form.currency,
        default_price: Number(form.default_price),
        overtime_hourly_rate: Number(form.overtime_hourly_rate || 0),
        default_start_time: form.default_start_time.trim() || null,
        default_end_time: form.default_end_time.trim() || null,
        is_active: form.is_active,
        sort_order: Number(form.sort_order || 0),
        updated_at: new Date().toISOString(),
      }

      if (form.id) {
        const { error } = await supabase
          .from('stay_types')
          .update(payload)
          .eq('id', form.id)
        if (error) throw error

        await supabase.from('audit_logs').insert({
          user_id: profile?.id,
          action: 'UPDATE',
          entity_type: 'stay_types',
          entity_id: form.id,
          details: payload,
        })
        toast.success('Type de séjour mis à jour.')
      } else {
        const { data, error } = await supabase
          .from('stay_types')
          .insert(payload)
          .select()
          .single()
        if (error) throw error

        await supabase.from('audit_logs').insert({
          user_id: profile?.id,
          action: 'CREATE',
          entity_type: 'stay_types',
          entity_id: data.id,
          details: payload,
        })
        toast.success('Type de séjour créé.')
      }

      setModalOpen(false)
      await loadData()
    } catch (err: any) {
      toast.error(err.message || 'Erreur lors de la sauvegarde.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (st: StayType) => {
    try {
      const { error } = await supabase
        .from('stay_types')
        .update({ is_active: !st.is_active, updated_at: new Date().toISOString() })
        .eq('id', st.id)
      if (error) throw error
      toast.success(st.is_active ? 'Type désactivé.' : 'Type activé.')
      await loadData()
    } catch (err: any) {
      toast.error(err.message || 'Erreur lors du changement de statut.')
    }
  }

  const handleSaveApartmentRate = async (st: StayType) => {
    if (!selectedApartmentId) return
    const raw = (draftPrices[st.id] ?? '').trim()
    setSavingOverrideId(st.id)

    try {
      if (raw === '') {
        const { error } = await supabase
          .from('apartment_stay_rates')
          .delete()
          .eq('apartment_id', Number(selectedApartmentId))
          .eq('stay_type_id', st.id)
        if (error) throw error
        toast.success(`Tarif par défaut restauré pour "${st.name}".`)
      } else {
        const num = Number(raw)
        if (isNaN(num) || num < 0) {
          toast.error('Veuillez saisir un prix valide.')
          return
        }
        const selectedCurrency: PricingCurrency =
          draftCurrencies[st.id] ?? (st.currency === 'CDF' ? 'CDF' : 'USD')
        const { error } = await supabase
          .from('apartment_stay_rates')
          .upsert(
            {
              apartment_id: Number(selectedApartmentId),
              stay_type_id: st.id,
              price: num,
              currency: selectedCurrency,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'apartment_id,stay_type_id' }
          )
        if (error) throw error

        await supabase.from('audit_logs').insert({
          user_id: profile?.id,
          action: 'UPSERT_APARTMENT_RATE',
          entity_type: 'apartment_stay_rates',
          entity_id: Number(selectedApartmentId),
          details: {
            stay_type_id: st.id,
            stay_type_name: st.name,
            price: num,
            currency: selectedCurrency,
          },
        })
        toast.success(`Tarif spécifique enregistré pour "${st.name}".`)
      }
      await loadData()
    } catch (err: any) {
      toast.error(err.message || 'Erreur lors de la mise à jour du tarif.')
    } finally {
      setSavingOverrideId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tarification & Types de séjour"
        subtitle="Définissez les tarifs officiels (Passage 2H, Repos journée, Logement 24H...). Les réceptionnistes appliquent ces prix en lecture seule."
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Nouveau type de séjour
          </button>
        }
      />

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('types')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'types'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Tag className="w-4 h-4" />
          Grille tarifaire globale
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('apartments')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'apartments'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Building2 className="w-4 h-4" />
          Exceptions par appartement
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex items-center justify-center gap-3 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          Chargement des tarifs...
        </div>
      ) : activeTab === 'types' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {stayTypes.map((st) => (
            <div
              key={st.id}
              className={`bg-white rounded-2xl border p-5 flex flex-col justify-between transition-all ${
                st.is_active ? 'border-slate-200 shadow-sm' : 'border-slate-200 bg-slate-50 opacity-75'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-block text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600 mb-1.5">
                      {st.code}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">{st.name}</h3>
                  </div>
                  <span
                    className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                      st.is_active
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {st.is_active ? 'Actif' : 'Inactif'}
                  </span>
                </div>

                <div className="mt-4">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-extrabold text-indigo-600 tabular-nums">
                      {st.currency === 'CDF'
                        ? Math.round(Number(st.default_price)).toLocaleString('fr-FR')
                        : Number(st.default_price).toFixed(2)}
                    </span>
                    <span className="text-sm font-medium text-slate-500">
                      {st.currency === 'CDF' ? 'CDF' : 'USD'} /{' '}
                      {st.billing_mode === 'daily' ? '24h' : `${st.duration_hours}h`}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                    {st.currency === 'CDF'
                      ? `≈ ${formatUsd(convertToUsd(Number(st.default_price), 'CDF', exchangeRate))} (taux ${exchangeRate.toLocaleString('fr-FR')})`
                      : `≈ ${formatCdf(Number(st.default_price) * exchangeRate)}`}
                  </p>
                </div>

                <div className="mt-4 space-y-1.5 text-sm text-slate-600">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-slate-400" />
                    <span>{BILLING_MODE_LABELS[st.billing_mode]}</span>
                  </div>
                  {st.default_start_time && st.default_end_time && (
                    <div className="text-xs text-slate-500 pl-6">
                      Créneau indicatif : {st.default_start_time} → {st.default_end_time}
                    </div>
                  )}
                  {Number(st.overtime_hourly_rate) > 0 && (
                    <div className="flex items-center gap-2 text-xs text-amber-700">
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>
                        Dépassement : +
                        {st.currency === 'CDF'
                          ? formatCdf(Number(st.overtime_hourly_rate))
                          : formatUsd(Number(st.overtime_hourly_rate))}{' '}
                        / heure
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleActive(st)}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  {st.is_active ? 'Désactiver' : 'Activer'}
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(st)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 transition-colors"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Modifier le prix
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Personnaliser les prix pour un appartement
              </h3>
              <p className="text-sm text-slate-500">
                Laissez vide pour utiliser le tarif global par défaut. Utile si une suite ou un studio a un prix différent.
              </p>
            </div>
            <select
              value={selectedApartmentId}
              onChange={(e) => setSelectedApartmentId(Number(e.target.value))}
              className="px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[220px]"
            >
              {apartments.map((apt) => (
                <option key={apt.id} value={apt.id}>
                  {apt.name}
                </option>
              ))}
            </select>
          </div>

          {apartments.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Aucun appartement actif disponible.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {stayTypes.map((st) => {
                const defaultCur: PricingCurrency = st.currency === 'CDF' ? 'CDF' : 'USD'
                const activeCur = draftCurrencies[st.id] ?? defaultCur
                const hasOverride = overrides.some(
                  (o) =>
                    o.apartment_id === Number(selectedApartmentId) && o.stay_type_id === st.id
                )
                const rawDraft = draftPrices[st.id] ?? ''
                const numericDraft = Number(rawDraft)
                return (
                  <div
                    key={st.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{st.name}</span>
                        {hasOverride ? (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                            Prix spécifique
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            Tarif global (
                            {defaultCur === 'CDF'
                              ? formatCdf(Number(st.default_price))
                              : formatUsd(Number(st.default_price))}
                            )
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {BILLING_MODE_LABELS[st.billing_mode]} • {st.duration_hours}h
                        {rawDraft.trim() !== '' && !isNaN(numericDraft) && numericDraft >= 0 && (
                          <span className="ml-2 text-slate-400">
                            •{' '}
                            {activeCur === 'CDF'
                              ? `≈ ${formatUsd(convertToUsd(numericDraft, 'CDF', exchangeRate))}`
                              : `≈ ${formatCdf(numericDraft * exchangeRate)}`}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        step={activeCur === 'CDF' ? '1' : '0.01'}
                        placeholder={String(st.default_price)}
                        value={rawDraft}
                        onChange={(e) =>
                          setDraftPrices((prev) => ({ ...prev, [st.id]: e.target.value }))
                        }
                        className="w-32 px-3 py-2 border border-slate-300 rounded-xl text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <select
                        value={activeCur}
                        onChange={(e) =>
                          setDraftCurrencies((prev) => ({
                            ...prev,
                            [st.id]: e.target.value as PricingCurrency,
                          }))
                        }
                        className="px-2.5 py-2 border border-slate-300 rounded-xl text-sm font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="USD">USD</option>
                        <option value="CDF">CDF</option>
                      </select>
                      {hasOverride && (
                        <button
                          type="button"
                          title="Revenir au tarif global"
                          onClick={() => {
                            setDraftPrices((prev) => ({ ...prev, [st.id]: '' }))
                            setDraftCurrencies((prev) => ({ ...prev, [st.id]: defaultCur }))
                          }}
                          className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingOverrideId === st.id}
                        onClick={() => handleSaveApartmentRate(st)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {savingOverrideId === st.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        Enregistrer
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? `Modifier : ${form.name}` : 'Nouveau type de séjour'}
      >
        <form onSubmit={handleSaveStayType} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Libellé <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="Ex: Passage 2H, Repos journée..."
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Code interne
              </label>
              <input
                type="text"
                placeholder="Ex: PASSAGE_2H"
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Mode de facturation
              </label>
              <select
                value={form.billing_mode}
                onChange={(e) =>
                  setForm((f) => ({ ...f, billing_mode: e.target.value as BillingMode }))
                }
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="fixed_hours">Forfait horaire (Passage)</option>
                <option value="day_use">Forfait journée (Repos)</option>
                <option value="daily">À la journée (Logement 24H)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Durée incluse (heures) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min="1"
                required
                value={form.duration_hours}
                onChange={(e) =>
                  setForm((f) => ({ ...f, duration_hours: Number(e.target.value) }))
                }
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Devise du tarif
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['USD', 'CDF'] as PricingCurrency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, currency: cur }))}
                  className={`py-2 px-3 rounded-xl border text-sm font-medium transition-colors ${
                    form.currency === cur
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cur === 'USD' ? 'USD — Dollar ($)' : 'CDF — Franc congolais'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Prix par défaut ({form.currency}) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min="0"
                step={form.currency === 'CDF' ? '1' : '0.01'}
                required
                value={form.default_price}
                onChange={(e) =>
                  setForm((f) => ({ ...f, default_price: Number(e.target.value) }))
                }
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <p className="text-xs text-slate-400 mt-1 tabular-nums">
                {form.currency === 'CDF'
                  ? `≈ ${formatUsd(convertToUsd(Number(form.default_price || 0), 'CDF', exchangeRate))} (taux ${exchangeRate.toLocaleString('fr-FR')})`
                  : `≈ ${formatCdf(Number(form.default_price || 0) * exchangeRate)}`}
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Heure supplémentaire ({form.currency}/h)
              </label>
              <input
                type="number"
                min="0"
                step={form.currency === 'CDF' ? '1' : '0.01'}
                value={form.overtime_hourly_rate}
                onChange={(e) =>
                  setForm((f) => ({ ...f, overtime_hourly_rate: Number(e.target.value) }))
                }
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Heure début indicative
              </label>
              <input
                type="time"
                value={form.default_start_time}
                onChange={(e) =>
                  setForm((f) => ({ ...f, default_start_time: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Heure fin indicative
              </label>
              <input
                type="time"
                value={form.default_end_time}
                onChange={(e) =>
                  setForm((f) => ({ ...f, default_end_time: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {form.id ? 'Mettre à jour' : 'Créer'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
