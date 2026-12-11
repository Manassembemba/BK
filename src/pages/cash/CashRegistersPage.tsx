import React, { useEffect, useMemo, useState } from 'react'
import { format, isSameDay, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale/fr'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CreditCard,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { CashCurrency, CashMovement } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import PageHeader from '../../components/ui/PageHeader'
import Modal from '../../components/ui/Modal'
import DateQuickFilters from '../../components/ui/DateQuickFilters'

interface LedgerEntry {
  key: string
  source: 'payment' | 'manual'
  sourceId: number
  date: string
  currency: CashCurrency
  direction: 'in' | 'out'
  amount: number
  paymentMethod: string
  isCash: boolean
  label: string
  subLabel: string
  reservationId?: number
  recorderName: string
}

const CATEGORIES = [
  { value: 'expense', label: 'Dépense / Charge', direction: 'out' as const },
  { value: 'bank_deposit', label: 'Versement banque / gérant', direction: 'out' as const },
  { value: 'opening', label: 'Fond de caisse / Apport', direction: 'in' as const },
  { value: 'exchange_in', label: 'Entrée de change', direction: 'in' as const },
  { value: 'exchange_out', label: 'Sortie de change', direction: 'out' as const },
  { value: 'adjustment', label: 'Ajustement manuel', direction: 'in' as const },
]

function isCashMethod(method: string | null | undefined): boolean {
  if (!method) return true
  const m = method.toLowerCase()
  return m.includes('esp') || m.includes('cash')
}

function formatAmount(amount: number, currency: CashCurrency): string {
  if (currency === 'CDF') {
    return `${Math.round(amount).toLocaleString('fr-FR')} CDF`
  }
  return `${amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
}

export default function CashRegistersPage() {
  const { user, profile } = useAuth()
  const canManageCash = profile?.role === 'admin' || profile?.role === 'responsable'
  const isAdmin = profile?.role === 'admin'

  const [loading, setLoading] = useState(true)
  const [entries, setEntries] = useState<LedgerEntry[]>([])
  const [missingTable, setMissingTable] = useState(false)

  // Filters
  const [currencyFilter, setCurrencyFilter] = useState<'all' | CashCurrency>('all')
  const [channelFilter, setChannelFilter] = useState<'all' | 'cash' | 'electronic'>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [currency, setCurrency] = useState<CashCurrency>('USD')
  const [category, setCategory] = useState('expense')
  const [direction, setDirection] = useState<'in' | 'out'>('out')
  const [paymentMethod, setPaymentMethod] = useState('Espèces')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [reference, setReference] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const loadLedger = async () => {
    setLoading(true)
    try {
      const [payRes, movRes] = await Promise.all([
        supabase
          .from('payments')
          .select(
            'id, reservation_id, amount, currency_paid, amount_original, exchange_rate, payment_date, payment_method, reference, is_refund, is_cancelled, notes, reservation:reservations(reservation_number, client:clients(full_name)), recorder:profiles(full_name)'
          )
          .eq('is_cancelled', false)
          .order('payment_date', { ascending: false }),
        supabase
          .from('cash_movements')
          .select('*, recorder:profiles(full_name)')
          .order('movement_date', { ascending: false }),
      ])

      if (payRes.error) throw payRes.error

      const combined: LedgerEntry[] = []

      for (const p of (payRes.data ?? []) as any[]) {
        const cur: CashCurrency = p.currency_paid === 'CDF' ? 'CDF' : 'USD'
        const rawAmt =
          p.amount_original !== null && p.amount_original !== undefined
            ? Math.abs(Number(p.amount_original))
            : Math.abs(Number(p.amount))
        const dir: 'in' | 'out' = p.is_refund ? 'out' : 'in'
        const method = p.payment_method || 'Espèces'
        const clientName = p.reservation?.client?.full_name || 'Client'
        const resNum = p.reservation?.reservation_number || `#${p.reservation_id}`

        combined.push({
          key: `pay-${p.id}`,
          source: 'payment',
          sourceId: p.id,
          date: p.payment_date,
          currency: cur,
          direction: dir,
          amount: rawAmt,
          paymentMethod: method,
          isCash: isCashMethod(method),
          label: p.is_refund ? `Remboursement ${resNum}` : `Encaissement ${resNum}`,
          subLabel: `${clientName}${p.reference ? ` • Réf: ${p.reference}` : ''}`,
          reservationId: p.reservation_id,
          recorderName: p.recorder?.full_name || '-',
        })
      }

      if (movRes.error) {
        if (movRes.error.code === '42P01' || movRes.error.message?.includes('cash_movements')) {
          setMissingTable(true)
        } else {
          throw movRes.error
        }
      } else {
        setMissingTable(false)
        for (const m of (movRes.data ?? []) as CashMovement[]) {
          combined.push({
            key: `mov-${m.id}`,
            source: 'manual',
            sourceId: m.id,
            date: m.movement_date,
            currency: m.currency,
            direction: m.movement_type,
            amount: Number(m.amount),
            paymentMethod: m.payment_method || 'Espèces',
            isCash: isCashMethod(m.payment_method),
            label: m.description,
            subLabel: `${
              CATEGORIES.find((c) => c.value === m.category)?.label || m.category
            }${m.reference ? ` • Réf: ${m.reference}` : ''}`,
            recorderName: m.recorder?.full_name || '-',
          })
        }
      }

      combined.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      setEntries(combined)
    } catch (err: any) {
      toast.error(err.message || 'Erreur lors du chargement des caisses')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadLedger()
  }, [])

  const stats = useMemo(() => {
    const today = new Date()
    const computeFor = (cur: CashCurrency) => {
      let cashBalance = 0
      let electronicBalance = 0
      let todayIn = 0
      let todayOut = 0

      for (const e of entries) {
        if (e.currency !== cur) continue
        const signed = e.direction === 'in' ? e.amount : -e.amount
        if (e.isCash) {
          cashBalance += signed
        } else {
          electronicBalance += signed
        }

        if (isSameDay(parseISO(e.date), today)) {
          if (e.direction === 'in') todayIn += e.amount
          else todayOut += e.amount
        }
      }

      return { cashBalance, electronicBalance, todayIn, todayOut }
    }

    return {
      USD: computeFor('USD'),
      CDF: computeFor('CDF'),
    }
  }, [entries])

  const filteredEntries = useMemo(() => {
    return entries.filter((e) => {
      if (currencyFilter !== 'all' && e.currency !== currencyFilter) return false
      if (channelFilter === 'cash' && !e.isCash) return false
      if (channelFilter === 'electronic' && e.isCash) return false
      if (dateFrom && e.date.slice(0, 10) < dateFrom) return false
      if (dateTo && e.date.slice(0, 10) > dateTo) return false
      return true
    })
  }, [entries, currencyFilter, channelFilter, dateFrom, dateTo])

  const handleCategoryChange = (nextCat: string) => {
    setCategory(nextCat)
    const found = CATEGORIES.find((c) => c.value === nextCat)
    if (found) setDirection(found.direction)
  }

  const handleCreateMovement = async (e: React.FormEvent) => {
    e.preventDefault()
    const numAmount = Number(amount)
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      toast.error('Veuillez saisir un montant strictement positif.')
      return
    }
    if (!description.trim()) {
      toast.error('Veuillez saisir un motif / description.')
      return
    }

    setSubmitting(true)
    try {
      const { error } = await supabase.from('cash_movements').insert({
        currency,
        movement_type: direction,
        category,
        payment_method: paymentMethod,
        amount: numAmount,
        description: description.trim(),
        reference: reference.trim() || null,
        movement_date: new Date().toISOString(),
        recorded_by: user?.id ?? null,
      })

      if (error) throw error

      await supabase.from('audit_logs').insert({
        user_id: profile?.id ?? null,
        action: 'create_cash_movement',
        entity_type: 'cash_movement',
        details: {
          currency,
          movement_type: direction,
          category,
          amount: numAmount,
          description: description.trim(),
        },
      })

      toast.success(`Mouvement enregistré en caisse ${currency}`)
      setModalOpen(false)
      setAmount('')
      setDescription('')
      setReference('')
      await loadLedger()
    } catch (err: any) {
      toast.error(err.message || "Erreur lors de l'enregistrement du mouvement")
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteManual = async (entry: LedgerEntry) => {
    if (!isAdmin || entry.source !== 'manual') return
    if (!window.confirm(`Supprimer le mouvement "${entry.label}" ?`)) return

    try {
      const { error } = await supabase
        .from('cash_movements')
        .delete()
        .eq('id', entry.sourceId)
      if (error) throw error
      toast.success('Mouvement supprimé')
      await loadLedger()
    } catch (err: any) {
      toast.error(err.message || 'Erreur lors de la suppression')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Caisses USD & CDF"
        subtitle="Suivi séparé de la caisse en Dollars (USD) et de la caisse en Francs Congolais (CDF), alimentées en temps réel par les réservations."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadLedger}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
            >
              <RefreshCw className="w-4 h-4" />
              Actualiser
            </button>
            {canManageCash && !missingTable && (
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Mouvement de caisse
              </button>
            )}
          </div>
        }
      />

      {missingTable && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">
          La table <code>gestappart.cash_movements</code> n&apos;est pas encore créée dans Supabase. Les encaissements de réservations sont déjà affichés ci-dessous ; exécutez la migration <code>20261211_dual_cash_registers.sql</code> pour activer les sorties/dépenses manuelles.
        </div>
      )}

      {/* Two Cash Registers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {(['USD', 'CDF'] as CashCurrency[]).map((cur) => {
          const s = stats[cur]
          const isUsd = cur === 'USD'
          return (
            <div
              key={cur}
              className={`rounded-2xl border p-6 shadow-sm bg-white ${
                isUsd ? 'border-emerald-200' : 'border-blue-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                      isUsd
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-blue-100 text-blue-700'
                    }`}
                  >
                    <Wallet className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {isUsd ? 'Caisse Dollars (USD)' : 'Caisse Francs Congolais (CDF)'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Solde physique en espèces dans le tiroir-caisse
                    </p>
                  </div>
                </div>
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                    isUsd
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-blue-50 text-blue-700'
                  }`}
                >
                  {cur}
                </span>
              </div>

              <div className="mt-5">
                <p className="text-3xl font-extrabold text-slate-900 tabular-nums">
                  {formatAmount(s.cashBalance, cur)}
                </p>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Entrées aujourd&apos;hui</span>
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    +{formatAmount(s.todayIn, cur)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Sorties aujourd&apos;hui</span>
                  <span className="font-semibold text-rose-600 tabular-nums">
                    -{formatAmount(s.todayOut, cur)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Mobile / Banque</span>
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {formatAmount(s.electronicBalance, cur)}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
          {(['all', 'USD', 'CDF'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCurrencyFilter(c)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                currencyFilter === c
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {c === 'all' ? 'Toutes caisses' : `Caisse ${c}`}
            </button>
          ))}
        </div>

        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as any)}
          className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-700 bg-white"
        >
          <option value="all">Tous les canaux</option>
          <option value="cash">Espèces uniquement (tiroir)</option>
          <option value="electronic">Mobile Money / Banque / Carte</option>
        </select>

        <div className="flex flex-wrap items-center gap-2 ml-auto text-xs">
          <DateQuickFilters
            dateFrom={dateFrom}
            dateTo={dateTo}
            onChange={(from, to) => {
              setDateFrom(from)
              setDateTo(to)
            }}
            allowAll
          />
          <span className="text-slate-500">Du</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
          />
          <span className="text-slate-500">au</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {/* Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            Chargement du journal des caisses...
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            Aucun mouvement trouvé pour ces critères.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Caisse</th>
                  <th className="px-4 py-3">Opération</th>
                  <th className="px-4 py-3">Canal</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3">Agent</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((entry) => (
                  <tr key={entry.key} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                      {format(parseISO(entry.date), 'dd/MM/yyyy HH:mm', { locale: fr })}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${
                          entry.currency === 'USD'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {entry.currency}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {entry.direction === 'in' ? (
                          <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                        <div>
                          {entry.reservationId ? (
                            <Link
                              to={`/reservations/${entry.reservationId}`}
                              className="font-semibold text-slate-900 hover:text-indigo-600"
                            >
                              {entry.label}
                            </Link>
                          ) : (
                            <span className="font-semibold text-slate-900">{entry.label}</span>
                          )}
                          <p className="text-xs text-slate-500">{entry.subLabel}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        {entry.isCash ? (
                          <Banknote className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        {entry.paymentMethod}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 whitespace-nowrap text-right font-bold tabular-nums ${
                        entry.direction === 'in' ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {entry.direction === 'in' ? '+' : '-'}
                      {formatAmount(entry.amount, entry.currency)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                      {entry.recorderName}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3 whitespace-nowrap text-right">
                        {entry.source === 'manual' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteManual(entry)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            title="Supprimer ce mouvement"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Mouvement */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nouveau mouvement de caisse"
      >
        <form onSubmit={handleCreateMovement} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Caisse</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CashCurrency)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
              >
                <option value="USD">Caisse Dollars (USD)</option>
                <option value="CDF">Caisse Francs (CDF)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Catégorie</label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Sens</label>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'in' | 'out')}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
              >
                <option value="out">Sortie (-)</option>
                <option value="in">Entrée (+)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Canal</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
              >
                <option value="Espèces">Espèces</option>
                <option value="Mobile Money">Mobile Money</option>
                <option value="Virement bancaire">Virement bancaire</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Montant ({currency}) <span className="text-rose-500">*</span>
            </label>
            <input
              type="number"
              min="0.01"
              step={currency === 'CDF' ? '1' : '0.01'}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={currency === 'CDF' ? 'Ex: 50000' : 'Ex: 100.00'}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Motif / Description <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Achat produits d'entretien, Versement banque..."
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Référence</label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="N° reçu ou bordereau (optionnel)"
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
            />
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
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
