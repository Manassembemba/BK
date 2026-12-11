-- Migration: Gestion des deux caisses (USD & CDF) - mouvements manuels (dépenses, versements, fonds de caisse, change)
-- Les encaissements et remboursements des réservations proviennent automatiquement de gestappart.payments (via currency_paid et amount_original).

CREATE TABLE IF NOT EXISTS gestappart.cash_movements (
  id BIGSERIAL PRIMARY KEY,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'CDF')),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out')),
  category TEXT NOT NULL DEFAULT 'expense',
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  reference TEXT,
  movement_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID REFERENCES gestappart.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_movements_currency_date
  ON gestappart.cash_movements(currency, movement_date DESC);

ALTER TABLE gestappart.cash_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cash_movements_select_staff" ON gestappart.cash_movements;
CREATE POLICY "cash_movements_select_staff"
  ON gestappart.cash_movements FOR SELECT
  TO authenticated
  USING (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'));

DROP POLICY IF EXISTS "cash_movements_insert_managers" ON gestappart.cash_movements;
CREATE POLICY "cash_movements_insert_managers"
  ON gestappart.cash_movements FOR INSERT
  TO authenticated
  WITH CHECK (gestappart.current_user_role() IN ('admin', 'responsable'));

DROP POLICY IF EXISTS "cash_movements_delete_admin" ON gestappart.cash_movements;
CREATE POLICY "cash_movements_delete_admin"
  ON gestappart.cash_movements FOR DELETE
  TO authenticated
  USING (gestappart.current_user_role() = 'admin');
