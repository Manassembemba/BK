import { supabase } from '../lib/supabase'
import { format } from 'date-fns'
import { ApartmentStayRate, BillingMode, StayType } from '../lib/types'

export type PartialDayRule = 'full' | 'ignore' | 'prorata'

/**
 * Libère automatiquement les réservations en attente ayant dépassé `pending_block_hours`.
 */
export async function expireStalePendingReservations(): Promise<number> {
  try {
    const settings = await getSettings()
    const blockHours = Number(settings.pending_block_hours || 48)
    if (!Number.isFinite(blockHours) || blockHours <= 0) return 0

    const cutoff = new Date(Date.now() - blockHours * 60 * 60 * 1000).toISOString()

    const { data: stale, error: fetchError } = await supabase
      .from('reservations')
      .select('id, reservation_number')
      .eq('status', 'pending')
      .lt('created_at', cutoff)

    if (fetchError || !stale || stale.length === 0) return 0

    const ids = stale.map((r) => r.id)
    const { error: updateError } = await supabase
      .from('reservations')
      .update({
        status: 'cancelled',
        cancellation_reason: `Expiration automatique après ${blockHours}h sans confirmation`,
      })
      .in('id', ids)

    if (updateError) return 0

    await supabase.from('audit_logs').insert(
      stale.map((r) => ({
        user_id: null,
        action: 'auto_expire_pending',
        entity_type: 'reservation',
        entity_id: r.id,
        details: { reservation_number: r.reservation_number, block_hours: blockHours },
      }))
    )

    return stale.length
  } catch {
    return 0
  }
}

export async function checkAvailability(
  apartmentId: number,
  checkIn: string,
  checkOut: string,
  excludeReservationId?: number
): Promise<boolean> {
  await expireStalePendingReservations()

  const settings = await getSettings()
  const bufferHours = Math.max(0, Number(settings.turnover_buffer_hours || 0))
  const bufferMs = bufferHours * 60 * 60 * 1000

  const effectiveStart = new Date(new Date(checkIn).getTime() - bufferMs).toISOString()
  const effectiveEnd = new Date(new Date(checkOut).getTime() + bufferMs).toISOString()

  const { data: hasOverlap, error: rpcError } = await supabase.rpc('check_reservation_overlap', {
    p_apartment_id: apartmentId,
    p_check_in: effectiveStart,
    p_check_out: effectiveEnd,
    p_exclude_reservation_id: excludeReservationId ?? null,
  })

  if (!rpcError && typeof hasOverlap === 'boolean') {
    return !hasOverlap
  }

  let query = supabase
    .from('reservations')
    .select('id')
    .eq('apartment_id', apartmentId)
    .in('status', ['pending', 'confirmed', 'in_progress'])
    .lt('check_in_planned', effectiveEnd)
    .gt('check_out_planned', effectiveStart)

  if (excludeReservationId) {
    query = query.neq('id', excludeReservationId)
  }

  const { data, error } = await query
  if (error) throw error
  return !data || data.length === 0
}

export async function generateReservationNumber(): Promise<string> {
  const { data, error } = await supabase.rpc('next_reservation_number')
  if (!error && typeof data === 'string' && data.length > 0) {
    return data
  }

  const todayStr = format(new Date(), 'yyyyMMdd')
  const prefix = `RES-${todayStr}-`
  const { count, error: countErr } = await supabase
    .from('reservations')
    .select('*', { count: 'exact', head: true })
    .like('reservation_number', `${prefix}%`)

  if (countErr) throw countErr
  const seq = ((count ?? 0) + 1).toString().padStart(4, '0')
  return `${prefix}${seq}`
}

export async function generateInvoiceNumber(): Promise<string> {
  const { data, error } = await supabase.rpc('next_invoice_number')
  if (!error && typeof data === 'string' && data.length > 0) {
    return data
  }

  const todayStr = format(new Date(), 'yyyyMMdd')
  const prefix = `INV-${todayStr}-`
  const { count, error: countErr } = await supabase
    .from('invoices')
    .select('*', { count: 'exact', head: true })
    .like('invoice_number', `${prefix}%`)

  if (countErr) throw countErr
  const seq = ((count ?? 0) + 1).toString().padStart(4, '0')
  return `${prefix}${seq}`
}

export function calculateBillableDays(
  checkIn: string,
  checkOut: string,
  partialRule: PartialDayRule = 'full'
): number {
  const start = new Date(checkIn).getTime()
  const end = new Date(checkOut).getTime()
  if (isNaN(start) || isNaN(end) || end <= start) return 0

  const diffHours = (end - start) / (1000 * 60 * 60)

  if (partialRule === 'ignore') {
    return Math.max(1, Math.floor(diffHours / 24))
  }
  if (partialRule === 'prorata') {
    return Math.max(0.01, Number((diffHours / 24).toFixed(2)))
  }
  return Math.max(1, Math.ceil(diffHours / 24))
}

export async function generatePaymentSchedule(
  reservationId: number,
  checkIn: string,
  checkOut: string,
  dailyRate: number,
  partialRule: PartialDayRule = 'full'
): Promise<void> {
  const settings = await getSettings()
  const cycleHours = Math.max(24, Number(settings.long_stay_cycle_hours || 24))
  const cycleDays = cycleHours / 24

  const { data: existing } = await supabase
    .from('payment_schedules')
    .select('id, due_date, amount_due')
    .eq('reservation_id', reservationId)
    .order('due_date', { ascending: true })

  const totalDays = calculateBillableDays(checkIn, checkOut, partialRule)
  if (totalDays <= 0) return

  const coveredDays = (existing ?? []).reduce(
    (sum, e) => sum + (dailyRate > 0 ? Number(e.amount_due) / dailyRate : 0),
    0
  )
  const remainingDays = Number((totalDays - coveredDays).toFixed(2))
  if (remainingDays <= 0.01) return

  const startDate = new Date(checkIn)
  const entries = []
  let cursorDays = coveredDays

  while (cursorDays < totalDays - 0.01) {
    const sliceDays = Math.min(cycleDays, Number((totalDays - cursorDays).toFixed(2)))
    const dueDate = new Date(startDate.getTime() + cursorDays * 24 * 60 * 60 * 1000)
    entries.push({
      reservation_id: reservationId,
      due_date: dueDate.toISOString(),
      amount_due: Number((sliceDays * dailyRate).toFixed(2)),
      amount_paid: 0,
      status: 'pending' as const,
    })
    cursorDays += sliceDays
  }

  if (entries.length > 0) {
    const { error } = await supabase.from('payment_schedules').insert(entries)
    if (error) throw error
  }
}

/**
 * Répartit le total net encaissé (paiements actifs - remboursements) sur les échéances
 * par ordre chronologique (dette la plus ancienne d'abord), et résout les alertes soldées.
 */
export async function recalculateSchedulesAfterPayment(reservationId: number): Promise<void> {
  const [{ data: schedules }, { data: payments }] = await Promise.all([
    supabase
      .from('payment_schedules')
      .select('*')
      .eq('reservation_id', reservationId)
      .order('due_date', { ascending: true }),
    supabase
      .from('payments')
      .select('amount, is_cancelled, is_refund')
      .eq('reservation_id', reservationId),
  ])

  if (!schedules || schedules.length === 0) return

  let remainingPool = (payments ?? [])
    .filter((p) => !p.is_cancelled)
    .reduce((sum, p) => {
      const amt = Number(p.amount)
      return p.is_refund ? sum - Math.abs(amt) : sum + amt
    }, 0)

  const now = new Date()
  const newlyPaidScheduleIds: number[] = []

  for (const sched of schedules) {
    const due = Number(sched.amount_due)
    const allocated = Math.min(due, Math.max(0, Number(remainingPool.toFixed(2))))
    remainingPool = Math.max(0, Number((remainingPool - allocated).toFixed(2)))

    let nextStatus: 'pending' | 'paid' | 'overdue' | 'partially_paid'
    if (allocated >= due && due > 0) {
      nextStatus = 'paid'
      newlyPaidScheduleIds.push(sched.id)
    } else if (new Date(sched.due_date) < now) {
      nextStatus = 'overdue'
    } else if (allocated > 0) {
      nextStatus = 'partially_paid'
    } else {
      nextStatus = 'pending'
    }

    if (Number(sched.amount_paid) !== allocated || sched.status !== nextStatus) {
      await supabase
        .from('payment_schedules')
        .update({ amount_paid: allocated, status: nextStatus })
        .eq('id', sched.id)
    }
  }

  if (newlyPaidScheduleIds.length > 0) {
    await supabase
      .from('alerts')
      .update({ is_resolved: true, resolved_at: new Date().toISOString() })
      .in('schedule_entry_id', newlyPaidScheduleIds)
      .eq('alert_type', 'overdue_payment')
      .eq('is_resolved', false)
  }
}

/**
 * Met à jour les factures encore en brouillon lorsqu'un séjour est prolongé ou clôturé.
 */
export async function syncDraftInvoiceWithStay(
  reservationId: number,
  checkIn: string,
  checkOut: string,
  dailyRate: number,
  partialRule: PartialDayRule = 'full',
  billingInfo?: {
    stayTypeName?: string | null
    billingMode?: BillingMode
    durationHours?: number
    overtimeHourlyRate?: number
  }
): Promise<void> {
  const { data: drafts } = await supabase
    .from('invoices')
    .select('id')
    .eq('reservation_id', reservationId)
    .eq('status', 'draft')

  if (!drafts || drafts.length === 0) return

  const billing = calculateStayBilling(
    checkIn,
    checkOut,
    dailyRate,
    billingInfo?.billingMode
      ? {
          billing_mode: billingInfo.billingMode,
          duration_hours: billingInfo.durationHours ?? 24,
          overtime_hourly_rate: billingInfo.overtimeHourlyRate ?? 0,
        }
      : null,
    partialRule
  )

  await supabase
    .from('invoices')
    .update({
      period_start: checkIn,
      period_end: checkOut,
      days_billed: Math.ceil(billing.units),
      daily_rate: dailyRate,
      total_amount: billing.totalAmount,
      ...(billingInfo?.stayTypeName !== undefined ? { stay_type_name: billingInfo.stayTypeName } : {}),
      ...(billingInfo?.billingMode ? { billing_mode: billingInfo.billingMode } : {}),
    })
    .in(
      'id',
      drafts.map((d) => d.id)
    )
}

/**
 * Vérifie les échéances dépassées et génère une alerte par échéance impayée (sans doublon).
 */
export async function checkOverduePayments(reservationId?: number): Promise<void> {
  const now = new Date().toISOString()

  let query = supabase
    .from('payment_schedules')
    .select('*, reservation:reservations!inner(id, long_stay_tracking, status)')
    .lt('due_date', now)
    .in('status', ['pending', 'partially_paid'])
    .eq('reservation.long_stay_tracking', true)
    .in('reservation.status', ['confirmed', 'in_progress'])

  if (reservationId) {
    query = query.eq('reservation_id', reservationId)
  }

  const { data: schedules, error: schedError } = await query
  if (schedError || !schedules || schedules.length === 0) return

  for (const sched of schedules) {
    if (Number(sched.amount_paid) < Number(sched.amount_due)) {
      await supabase
        .from('payment_schedules')
        .update({ status: 'overdue' })
        .eq('id', sched.id)

      const { data: existingAlerts } = await supabase
        .from('alerts')
        .select('id')
        .eq('schedule_entry_id', sched.id)
        .eq('alert_type', 'overdue_payment')
        .limit(1)

      if (!existingAlerts || existingAlerts.length === 0) {
        await supabase.from('alerts').insert({
          reservation_id: sched.reservation_id,
          schedule_entry_id: sched.id,
          alert_type: 'overdue_payment',
          message: `Échéance du ${format(new Date(sched.due_date), 'dd/MM/yyyy')} impayée (${(
            Number(sched.amount_due) - Number(sched.amount_paid)
          ).toFixed(2)} USD restant)`,
          is_resolved: false,
        })
      }
    }
  }
}

/**
 * Vérifie si un départ réel tardif empiète sur une réservation suivante et crée une alerte si besoin.
 */
export async function checkLateCheckoutConflict(
  reservationId: number,
  apartmentId: number,
  checkOutPlanned: string,
  checkOutActual: string
): Promise<boolean> {
  if (new Date(checkOutActual) <= new Date(checkOutPlanned)) return false

  const { data: conflicts } = await supabase
    .from('reservations')
    .select('id, reservation_number, check_in_planned')
    .eq('apartment_id', apartmentId)
    .neq('id', reservationId)
    .in('status', ['pending', 'confirmed', 'in_progress'])
    .lt('check_in_planned', checkOutActual)
    .gte('check_out_planned', checkOutPlanned)

  if (conflicts && conflicts.length > 0) {
    const nextRes = conflicts[0]
    await supabase.from('alerts').insert({
      reservation_id: reservationId,
      alert_type: 'late_checkout',
      message: `Libération tardive le ${format(new Date(checkOutActual), 'dd/MM/yyyy HH:mm')} en conflit avec la réservation ${nextRes.reservation_number} prévue le ${format(new Date(nextRes.check_in_planned), 'dd/MM/yyyy HH:mm')}.`,
      is_resolved: false,
    })
    return true
  }

  return false
}

export async function getSettings(): Promise<Record<string, string>> {
  const { data, error } = await supabase.from('settings').select('key, value')
  if (error) throw error
  const result: Record<string, string> = {}
  if (data) {
    for (const row of data) {
      result[row.key] = row.value
    }
  }
  return result
}

export async function getStayTypes(onlyActive = true): Promise<StayType[]> {
  let query = supabase
    .from('stay_types')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })

  if (onlyActive) {
    query = query.eq('is_active', true)
  }

  const { data, error } = await query
  if (error) throw error
  return (data ?? []) as StayType[]
}

export async function getApartmentStayRates(): Promise<ApartmentStayRate[]> {
  const { data, error } = await supabase.from('apartment_stay_rates').select('*')
  if (error) throw error
  return (data ?? []) as ApartmentStayRate[]
}

export function resolveStayRate(
  stayType: StayType,
  apartmentId: number | null,
  overrides: ApartmentStayRate[]
): { price: number; overtimeRate: number; isApartmentOverride: boolean } {
  if (apartmentId) {
    const match = overrides.find(
      (o) => o.apartment_id === apartmentId && o.stay_type_id === stayType.id
    )
    if (match) {
      return {
        price: Number(match.price),
        overtimeRate:
          match.overtime_hourly_rate !== null && match.overtime_hourly_rate !== undefined
            ? Number(match.overtime_hourly_rate)
            : Number(stayType.overtime_hourly_rate || 0),
        isApartmentOverride: true,
      }
    }
  }
  return {
    price: Number(stayType.default_price),
    overtimeRate: Number(stayType.overtime_hourly_rate || 0),
    isApartmentOverride: false,
  }
}

export function computeDefaultCheckOut(checkInLocal: string, stayType: StayType): string {
  const start = new Date(checkInLocal)
  if (isNaN(start.getTime())) return ''

  if (stayType.billing_mode === 'day_use' && stayType.default_end_time) {
    const [hh, mm] = stayType.default_end_time.split(':').map(Number)
    if (!isNaN(hh) && !isNaN(mm)) {
      const end = new Date(start)
      end.setHours(hh, mm, 0, 0)
      if (end <= start) {
        end.setTime(start.getTime() + Math.max(1, stayType.duration_hours) * 60 * 60 * 1000)
      }
      return format(end, "yyyy-MM-dd'T'HH:mm")
    }
  }

  const hours = Math.max(1, Number(stayType.duration_hours || 24))
  const end = new Date(start.getTime() + hours * 60 * 60 * 1000)
  if (stayType.billing_mode === 'daily' && stayType.default_end_time) {
    const [hh, mm] = stayType.default_end_time.split(':').map(Number)
    if (!isNaN(hh) && !isNaN(mm)) {
      const nextDay = new Date(start)
      nextDay.setDate(nextDay.getDate() + 1)
      nextDay.setHours(hh, mm, 0, 0)
      if (nextDay > start) {
        return format(nextDay, "yyyy-MM-dd'T'HH:mm")
      }
    }
  }
  return format(end, "yyyy-MM-dd'T'HH:mm")
}

export function calculateStayBilling(
  checkIn: string,
  checkOut: string,
  unitPrice: number,
  stayType?: Pick<StayType, 'billing_mode' | 'duration_hours' | 'overtime_hourly_rate'> | null,
  partialRule: PartialDayRule = 'full'
): { units: number; totalAmount: number; overtimeHours: number; unitLabel: string } {
  const start = new Date(checkIn).getTime()
  const end = new Date(checkOut).getTime()
  if (isNaN(start) || isNaN(end) || end <= start) {
    return { units: 0, totalAmount: 0, overtimeHours: 0, unitLabel: 'jour(s)' }
  }

  const mode = stayType?.billing_mode ?? 'daily'

  if (mode === 'fixed_hours' || mode === 'day_use') {
    const diffHours = (end - start) / (1000 * 60 * 60)
    const includedHours = Math.max(1, Number(stayType?.duration_hours || (mode === 'fixed_hours' ? 2 : 10)))
    const overtimeHours = diffHours > includedHours + 0.05 ? Math.ceil(diffHours - includedHours) : 0
    const overtimeRate = Number(stayType?.overtime_hourly_rate || 0)
    const totalAmount = Number((unitPrice + overtimeHours * overtimeRate).toFixed(2))
    return {
      units: 1,
      totalAmount,
      overtimeHours,
      unitLabel: 'forfait',
    }
  }

  const days = calculateBillableDays(checkIn, checkOut, partialRule)
  return {
    units: days,
    totalAmount: Number((days * unitPrice).toFixed(2)),
    overtimeHours: 0,
    unitLabel: 'jour(s)',
  }
}
