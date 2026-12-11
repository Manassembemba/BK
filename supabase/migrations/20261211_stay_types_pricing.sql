-- Migration: Tarification par type de séjour (Passage 2H, Repos journée, Logement 24H, etc.)
-- À exécuter dans Supabase SQL Editor (schéma gestappart)

CREATE TABLE IF NOT EXISTS gestappart.stay_types (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('fixed_hours', 'day_use', 'daily')),
  duration_hours INTEGER NOT NULL DEFAULT 24 CHECK (duration_hours > 0),
  default_price NUMERIC(12, 2) NOT NULL CHECK (default_price >= 0),
  overtime_hourly_rate NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (overtime_hourly_rate >= 0),
  default_start_time TEXT,
  default_end_time TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gestappart.apartment_stay_rates (
  id BIGSERIAL PRIMARY KEY,
  apartment_id BIGINT NOT NULL REFERENCES gestappart.apartments(id) ON DELETE CASCADE,
  stay_type_id BIGINT NOT NULL REFERENCES gestappart.stay_types(id) ON DELETE CASCADE,
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  overtime_hourly_rate NUMERIC(12, 2) CHECK (overtime_hourly_rate IS NULL OR overtime_hourly_rate >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (apartment_id, stay_type_id)
);

ALTER TABLE gestappart.reservations
  ADD COLUMN IF NOT EXISTS stay_type_id BIGINT REFERENCES gestappart.stay_types(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS stay_type_name TEXT,
  ADD COLUMN IF NOT EXISTS billing_mode TEXT NOT NULL DEFAULT 'daily'
    CHECK (billing_mode IN ('fixed_hours', 'day_use', 'daily'));

ALTER TABLE gestappart.invoices
  ADD COLUMN IF NOT EXISTS stay_type_name TEXT,
  ADD COLUMN IF NOT EXISTS billing_mode TEXT NOT NULL DEFAULT 'daily'
    CHECK (billing_mode IN ('fixed_hours', 'day_use', 'daily'));

CREATE INDEX IF NOT EXISTS idx_stay_types_active ON gestappart.stay_types(is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_apartment_stay_rates_lookup ON gestappart.apartment_stay_rates(apartment_id, stay_type_id);
CREATE INDEX IF NOT EXISTS idx_reservations_stay_type ON gestappart.reservations(stay_type_id);

-- RLS
ALTER TABLE gestappart.stay_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE gestappart.apartment_stay_rates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stay_types_select_all_staff" ON gestappart.stay_types;
CREATE POLICY "stay_types_select_all_staff"
  ON gestappart.stay_types FOR SELECT
  TO authenticated
  USING (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'));

DROP POLICY IF EXISTS "stay_types_admin_all" ON gestappart.stay_types;
CREATE POLICY "stay_types_admin_all"
  ON gestappart.stay_types FOR ALL
  TO authenticated
  USING (gestappart.current_user_role() = 'admin')
  WITH CHECK (gestappart.current_user_role() = 'admin');

DROP POLICY IF EXISTS "apartment_stay_rates_select_all_staff" ON gestappart.apartment_stay_rates;
CREATE POLICY "apartment_stay_rates_select_all_staff"
  ON gestappart.apartment_stay_rates FOR SELECT
  TO authenticated
  USING (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'));

DROP POLICY IF EXISTS "apartment_stay_rates_admin_all" ON gestappart.apartment_stay_rates;
CREATE POLICY "apartment_stay_rates_admin_all"
  ON gestappart.apartment_stay_rates FOR ALL
  TO authenticated
  USING (gestappart.current_user_role() = 'admin')
  WITH CHECK (gestappart.current_user_role() = 'admin');

-- Données initiales par défaut (l'Admin peut modifier les prix dans Tarification)
INSERT INTO gestappart.stay_types (code, name, billing_mode, duration_hours, default_price, overtime_hourly_rate, default_start_time, default_end_time, is_active, sort_order)
VALUES
  ('PASSAGE_2H', 'Passage 2H', 'fixed_hours', 2, 15.00, 5.00, NULL, NULL, true, 1),
  ('REPOS_JOURNEE', 'Repos journée', 'day_use', 10, 25.00, 5.00, '08:00', '18:00', true, 2),
  ('LOGEMENT_24H', 'Logement 24H', 'daily', 24, 40.00, 0.00, '14:00', '12:00', true, 3)
ON CONFLICT (code) DO NOTHING;
