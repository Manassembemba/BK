import React, { useEffect } from 'react'
import { ArrowRightLeft, Sparkles } from 'lucide-react'
import { getSettings } from '../services/reservations'

export interface SmartPaymentValues {
  usdAmount: string
  cdfAmount: string
  exchangeRate: number
}

interface SmartPaymentFieldsProps {
  remainingBalanceUsd: number | null
  values: SmartPaymentValues
  onChange: (next: SmartPaymentValues) => void
}

export interface PaymentPayloadEntry {
  amount: number // Équivalent comptable en USD
  currency_paid: 'USD' | 'CDF'
  amount_original: number
  exchange_rate: number
}

export function buildPaymentPayloads(values: SmartPaymentValues): PaymentPayloadEntry[] {
  const usd = Math.max(0, Number(values.usdAmount) || 0)
  const cdf = Math.max(0, Number(values.cdfAmount) || 0)
  const rate = Math.max(1, Number(values.exchangeRate) || 2850)
  const entries: PaymentPayloadEntry[] = []

  if (usd > 0) {
    entries.push({
      amount: Number(usd.toFixed(2)),
      currency_paid: 'USD',
      amount_original: Number(usd.toFixed(2)),
      exchange_rate: 1,
    })
  }

  if (cdf > 0) {
    const equivUsd = Number((cdf / rate).toFixed(2))
    if (equivUsd > 0) {
      entries.push({
        amount: equivUsd,
        currency_paid: 'CDF',
        amount_original: Number(cdf.toFixed(2)),
        exchange_rate: rate,
      })
    }
  }

  return entries
}

export const SmartPaymentFields: React.FC<SmartPaymentFieldsProps> = ({
  remainingBalanceUsd,
  values,
  onChange,
}) => {
  useEffect(() => {
    let active = true
    getSettings()
      .then((s) => {
        if (!active) return
        const rate = Number(s.exchange_rate_usd_cdf || 2850)
        if (Number.isFinite(rate) && rate > 0) {
          onChange({ ...values, exchangeRate: rate })
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const rate = Math.max(1, Number(values.exchangeRate) || 2850)
  const usdVal = Math.max(0, Number(values.usdAmount) || 0)
  const cdfVal = Math.max(0, Number(values.cdfAmount) || 0)

  const cdfInUsd = cdfVal / rate
  const totalPaidUsd = usdVal + cdfInUsd

  const hasBalance = remainingBalanceUsd !== null && remainingBalanceUsd > 0
  const balanceUsd = remainingBalanceUsd ?? 0
  const balanceCdf = Math.round(balanceUsd * rate)

  const missingAfterUsd = Math.max(0, Number((balanceUsd - usdVal).toFixed(2)))
  const suggestedCdfForRemainder = Math.round(missingAfterUsd * rate)

  const missingAfterCdf = Math.max(0, Number((balanceUsd - cdfInUsd).toFixed(2)))

  const diffAfterPayment = Number((balanceUsd - totalPaidUsd).toFixed(2))

  return (
    <div className="space-y-3">
      {/* Bandeau taux de change & solde dû */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
            <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600" />
            <span>Taux du jour : 1 USD =</span>
            <input
              type="number"
              min="1"
              step="1"
              value={values.exchangeRate}
              onChange={(e) =>
                onChange({ ...values, exchangeRate: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-20 px-2 py-0.5 border border-slate-300 rounded text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <span>CDF</span>
          </div>

          {hasBalance && (
            <div className="text-right">
              <span className="text-slate-500">Reste à payer : </span>
              <span className="font-bold text-slate-900">{balanceUsd.toFixed(2)} USD</span>
              <span className="text-slate-500"> ({balanceCdf.toLocaleString('fr-FR')} CDF)</span>
            </div>
          )}
        </div>

        {hasBalance && (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...values,
                  usdAmount: balanceUsd.toFixed(2),
                  cdfAmount: '',
                })
              }
              className="text-xs px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 font-medium"
            >
              Tout en USD ({balanceUsd.toFixed(2)} $)
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...values,
                  usdAmount: '',
                  cdfAmount: String(balanceCdf),
                })
              }
              className="text-xs px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 font-medium"
            >
              Tout en CDF ({balanceCdf.toLocaleString('fr-FR')} FC)
            </button>
          </div>
        )}
      </div>

      {/* Champs de saisie USD & CDF */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Montant reçu en USD ($)
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={values.usdAmount}
            onChange={(e) => onChange({ ...values, usdAmount: e.target.value })}
            placeholder="0.00"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {usdVal > 0 && (
            <p className="mt-1 text-xs text-gray-500">
              ≈ {Math.round(usdVal * rate).toLocaleString('fr-FR')} CDF
            </p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Montant reçu en CDF (FC)
          </label>
          <input
            type="number"
            min="0"
            step="1"
            value={values.cdfAmount}
            onChange={(e) => onChange({ ...values, cdfAmount: e.target.value })}
            placeholder="0"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          {cdfVal > 0 && (
            <p className="mt-1 text-xs text-gray-500">
              ≈ {cdfInUsd.toFixed(2)} USD
            </p>
          )}
        </div>
      </div>

      {/* Suggestions intelligentes automatiques */}
      {hasBalance && usdVal > 0 && cdfVal === 0 && missingAfterUsd > 0 && (
        <button
          type="button"
          onClick={() =>
            onChange({
              ...values,
              cdfAmount: String(suggestedCdfForRemainder),
            })
          }
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-600" />
          Suggestion : compléter le solde ({missingAfterUsd.toFixed(2)} USD) avec{' '}
          <span className="font-bold">{suggestedCdfForRemainder.toLocaleString('fr-FR')} CDF</span>
        </button>
      )}

      {hasBalance && cdfVal > 0 && usdVal === 0 && missingAfterCdf > 0 && (
        <button
          type="button"
          onClick={() =>
            onChange({
              ...values,
              usdAmount: missingAfterCdf.toFixed(2),
            })
          }
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-600" />
          Suggestion : compléter le solde avec{' '}
          <span className="font-bold">{missingAfterCdf.toFixed(2)} USD</span>
        </button>
      )}

      {/* Résumé calculé en temps réel */}
      {totalPaidUsd > 0 && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-2.5 text-xs space-y-1">
          <div className="flex justify-between font-semibold text-blue-900">
            <span>Total encaissé (équivalent USD) :</span>
            <span>{totalPaidUsd.toFixed(2)} USD</span>
          </div>
          {hasBalance && diffAfterPayment > 0 && (
            <div className="flex justify-between text-orange-700">
              <span>Solde restant après paiement :</span>
              <span>
                {diffAfterPayment.toFixed(2)} USD ({Math.round(diffAfterPayment * rate).toLocaleString('fr-FR')} CDF)
              </span>
            </div>
          )}
          {hasBalance && diffAfterPayment === 0 && (
            <div className="flex justify-between text-green-700 font-medium">
              <span>Statut après paiement :</span>
              <span>Soldé intégralement</span>
            </div>
          )}
          {hasBalance && diffAfterPayment < 0 && (
            <div className="flex justify-between text-purple-700 font-medium">
              <span>Monnaie / surplus à rendre :</span>
              <span>
                {Math.abs(diffAfterPayment).toFixed(2)} USD (
                {Math.round(Math.abs(diffAfterPayment) * rate).toLocaleString('fr-FR')} CDF)
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
