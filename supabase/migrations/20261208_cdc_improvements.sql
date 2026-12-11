-- Améliorations suite à l'analyse du Cahier des charges (BK HOUSE)
-- Rôles finaux : 'admin', 'responsable', 'receptionniste'

-- 1. Migration des éventuels anciens rôles vers les 3 rôles finaux
UPDATE gestappart.profiles
SET role = 'receptionniste'
WHERE role IN ('agent_reservation', 'agent_caisse');

UPDATE gestappart.profiles
SET role = 'responsable'
WHERE role = 'gestionnaire';

ALTER TABLE gestappart.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE gestappart.profiles ALTER COLUMN role SET DEFAULT 'receptionniste';
ALTER TABLE gestappart.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('admin', 'responsable', 'receptionniste'));

-- 2. Colonnes sur gestappart.payments (remboursements + suivi multi-devises USD / CDF)
ALTER TABLE gestappart.payments ADD COLUMN IF NOT EXISTS is_refund BOOLEAN DEFAULT false;
ALTER TABLE gestappart.payments ADD COLUMN IF NOT EXISTS currency_paid TEXT DEFAULT 'USD' CHECK (currency_paid IN ('USD', 'CDF'));
ALTER TABLE gestappart.payments ADD COLUMN IF NOT EXISTS amount_original NUMERIC(14,2);
ALTER TABLE gestappart.payments ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(12,4) DEFAULT 1;

-- 3. Nouveaux paramètres dans gestappart.settings
INSERT INTO gestappart.settings (key, value, description) VALUES
  ('turnover_buffer_hours', '0', 'Temps de battement ménage entre deux séjours (heures)'),
  ('long_stay_cycle_hours', '24', 'Cycle des échéances long séjour (heures : 24, 168, 720)'),
  ('exchange_rate_usd_cdf', '2850', 'Taux de change : 1 USD en CDF')
ON CONFLICT (key) DO NOTHING;

-- 4. Mise à jour des politiques RLS selon les 3 rôles (admin, responsable, receptionniste)
ALTER POLICY "payments_insert" ON gestappart.payments
  WITH CHECK (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'));

ALTER POLICY "payments_update" ON gestappart.payments
  USING (gestappart.current_user_role() IN ('admin', 'responsable'))
  WITH CHECK (gestappart.current_user_role() IN ('admin', 'responsable'));

ALTER POLICY "invoices_update" ON gestappart.invoices
  USING (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'))
  WITH CHECK (gestappart.current_user_role() IN ('admin', 'responsable', 'receptionniste'));
