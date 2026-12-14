-- Migration: Module de recouvrement des dettes (relances, promesses de paiement, statuts)
-- À exécuter dans Supabase SQL Editor (schéma gestappart)

CREATE TABLE IF NOT EXISTS gestappart.debt_followups (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES gestappart.clients(id) ON DELETE CASCADE,
  reservation_id BIGINT REFERENCES gestappart.reservations(id) ON DELETE SET NULL,
  invoice_id BIGINT REFERENCES gestappart.invoices(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('call', 'whatsapp', 'sms', 'email', 'visit', 'promise', 'dispute', 'note')),
  recovery_status TEXT NOT NULL DEFAULT 'to_follow_up'
    CHECK (recovery_status IN ('to_follow_up', 'promised', 'disputed', 'recovered', 'uncollectible')),
  promised_amount NUMERIC(12, 2) CHECK (promised_amount IS NULL OR promised_amount >= 0),
  promised_date DATE,
  next_followup_date DATE,
  notes TEXT NOT NULL,
  recorded_by UUID REFERENCES gestappart.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_debt_followups_client_created
  ON gestappart.debt_followups(client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_debt_followups_next_date
  ON gestappart.debt_followups(next_followup_date);

ALTER TABLE gestappart.debt_followups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "debt_followups_select_staff" ON gestappart.debt_followups;
CREATE POLICY "debt_followups_select_staff"
  ON gestappart.debt_followups FOR SELECT
  TO authenticated
  USING (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'));

DROP POLICY IF EXISTS "debt_followups_insert_staff" ON gestappart.debt_followups;
CREATE POLICY "debt_followups_insert_staff"
  ON gestappart.debt_followups FOR INSERT
  TO authenticated
  WITH CHECK (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'));

DROP POLICY IF EXISTS "debt_followups_update_managers" ON gestappart.debt_followups;
CREATE POLICY "debt_followups_update_managers"
  ON gestappart.debt_followups FOR UPDATE
  TO authenticated
  USING (gestappart.current_user_role() IN ('admin', 'responsable'))
  WITH CHECK (gestappart.current_user_role() IN ('admin', 'responsable'));

DROP POLICY IF EXISTS "debt_followups_delete_admin" ON gestappart.debt_followups;
CREATE POLICY "debt_followups_delete_admin"
  ON gestappart.debt_followups FOR DELETE
  TO authenticated
  USING (gestappart.current_user_role() = 'admin');
