export interface CurrencyPaymentLike {
  amount: number | string
  currency_paid?: string | null
  amount_original?: number | string | null
  exchange_rate?: number | string | null
  is_cancelled?: boolean | null
  is_refund?: boolean | null
}

export interface PaymentCurrencySummary {
  usdNet: number
  cdfNet: number
  equivUsd: number
  hasMixed: boolean
  hasCdf: boolean
  /** Ex: "10.00 USD + 12 000 CDF" ou "10.00 USD" ou "12 000 CDF" */
  primaryLabel: string
  /** Ex: "équiv. 15.00 USD" si CDF présent, sinon null */
  equivLabel: string | null
}

export type CurrencyCode = 'USD' | 'CDF'

export function convertToUsd(
  amount: number,
  currency?: string | null,
  exchangeRate = 2850
): number {
  const num = Number(amount) || 0
  if (currency === 'CDF') {
    const rate = Math.max(1, Number(exchangeRate) || 2850)
    return Number((num / rate).toFixed(2))
  }
  return Number(num.toFixed(2))
}

export function formatAmountByCurrency(
  amount: number,
  currency?: string | null
): string {
  return currency === 'CDF' ? formatCdf(amount) : formatUsd(amount)
}

export function formatUsd(amount: number): string {
  return `${amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
}

export function formatCdf(amount: number): string {
  return `${Math.round(amount).toLocaleString('fr-FR')} CDF`
}

export function formatUsdWithCdf(amountUsd: number, exchangeRate = 2850): string {
  const rate = Math.max(1, Number(exchangeRate) || 2850)
  const cdf = Math.round(amountUsd * rate)
  return `${formatUsd(amountUsd)} (≈ ${cdf.toLocaleString('fr-FR')} CDF)`
}

export function summarizePaymentsByCurrency(
  payments: CurrencyPaymentLike[] | null | undefined
): PaymentCurrencySummary {
  let usdNet = 0
  let cdfNet = 0
  let equivUsd = 0

  for (const p of payments ?? []) {
    if (p.is_cancelled) continue
    const sign = p.is_refund ? -1 : 1
    const usdAmt = Math.abs(Number(p.amount || 0))
    equivUsd += sign * usdAmt

    if (p.currency_paid === 'CDF' && p.amount_original != null) {
      cdfNet += sign * Math.abs(Number(p.amount_original || 0))
    } else {
      const orig = p.amount_original != null ? Math.abs(Number(p.amount_original)) : usdAmt
      usdNet += sign * orig
    }
  }

  usdNet = Number(usdNet.toFixed(2))
  cdfNet = Math.round(cdfNet)
  equivUsd = Number(equivUsd.toFixed(2))

  const hasUsd = Math.abs(usdNet) >= 0.01
  const hasCdf = Math.abs(cdfNet) >= 1
  const hasMixed = hasUsd && hasCdf

  let primaryLabel = formatUsd(0)
  if (hasMixed) {
    primaryLabel = `${formatUsd(usdNet)} + ${formatCdf(cdfNet)}`
  } else if (hasCdf) {
    primaryLabel = formatCdf(cdfNet)
  } else if (hasUsd) {
    primaryLabel = formatUsd(usdNet)
  }

  const equivLabel = hasCdf ? `équiv. ${formatUsd(equivUsd)}` : null

  return {
    usdNet,
    cdfNet,
    equivUsd,
    hasMixed,
    hasCdf,
    primaryLabel,
    equivLabel,
  }
}

export function formatSinglePaymentDisplay(p: CurrencyPaymentLike): {
  primary: string
  secondary: string | null
} {
  const sign = p.is_refund ? '-' : ''
  const usdAmt = Math.abs(Number(p.amount || 0))

  if (p.currency_paid === 'CDF' && p.amount_original != null) {
    const cdfAmt = Math.abs(Number(p.amount_original || 0))
    return {
      primary: `${sign}${formatCdf(cdfAmt)}`,
      secondary: `équiv. ${sign}${formatUsd(usdAmt)}${p.exchange_rate ? ` (taux ${p.exchange_rate})` : ''}`,
    }
  }

  return {
    primary: `${sign}${formatUsd(usdAmt)}`,
    secondary: null,
  }
}
