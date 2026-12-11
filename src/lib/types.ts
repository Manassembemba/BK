export interface Profile {
  id: string
  username: string
  full_name: string
  role: 'admin' | 'responsable' | 'receptionniste'
  is_active: boolean
  created_at: string
}

export interface Apartment {
  id: number
  name: string
  capacity: number
  description: string | null
  status: 'available' | 'maintenance' | 'disabled'
  created_at: string
  updated_at: string
}

export interface Client {
  id: number
  full_name: string
  phone: string | null
  email: string | null
  id_type: string | null
  id_number: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type ReservationStatus = 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled'

export interface Reservation {
  id: number
  reservation_number: string
  apartment_id: number
  client_id: number
  created_by: string
  check_in_planned: string
  check_out_planned: string
  check_in_actual: string | null
  check_out_actual: string | null
  status: ReservationStatus
  daily_rate: number
  currency: string
  total_planned_amount: number | null
  billable_days: number | null
  payment_terms: string | null
  is_long_stay: boolean
  long_stay_tracking: boolean
  notes: string | null
  cancellation_reason: string | null
  created_at: string
  updated_at: string
  // Joined
  apartment?: Apartment
  client?: Client
  creator?: Profile
  invoices?: Invoice[]
  payments?: Payment[]
}

export type InvoiceStatus = 'draft' | 'issued' | 'partially_paid' | 'paid' | 'cancelled'

export interface Invoice {
  id: number
  invoice_number: string
  reservation_id: number
  client_id: number
  period_start: string
  period_end: string
  daily_rate: number
  days_billed: number
  total_amount: number
  status: InvoiceStatus
  cancellation_reason: string | null
  created_at: string
  updated_at: string
  // Joined
  reservation?: Reservation
  client?: Client
  payments?: Payment[]
}

export interface Payment {
  id: number
  invoice_id: number | null
  reservation_id: number
  amount: number
  payment_date: string
  payment_method: string | null
  reference: string | null
  recorded_by: string
  notes: string | null
  is_correction: boolean
  is_cancelled: boolean
  is_refund?: boolean
  currency_paid?: 'USD' | 'CDF'
  amount_original?: number | null
  exchange_rate?: number | null
  original_payment_id: number | null
  correction_reason: string | null
  created_at: string
  recorder?: Profile
}

export interface PaymentSchedule {
  id: number
  reservation_id: number
  due_date: string
  amount_due: number
  amount_paid: number
  status: 'pending' | 'paid' | 'overdue' | 'partially_paid'
  created_at: string
}

export interface Alert {
  id: number
  reservation_id: number
  schedule_entry_id: number | null
  alert_type: 'overdue_payment' | 'conflict' | 'late_checkout'
  message: string
  is_resolved: boolean
  resolved_by: string | null
  resolved_at: string | null
  created_at: string
  reservation?: Reservation
}

export interface AuditLog {
  id: number
  user_id: string | null
  action: string
  entity_type: string
  entity_id: number | null
  details: Record<string, any> | null
  created_at: string
  user?: Profile
}

export interface Setting {
  id: number
  key: string
  value: string
  description: string | null
}
