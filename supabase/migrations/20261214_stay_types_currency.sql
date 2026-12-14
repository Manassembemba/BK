-- Migration: Support des tarifs en USD ou CDF sur les types de séjour et exceptions par appartement
-- À exécuter dans Supabase SQL Editor (schéma gestappart)

ALTER TABLE gestappart.stay_types
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD'
    CHECK (currency IN ('USD', 'CDF'));

ALTER TABLE gestappart.apartment_stay_rates
  ADD COLUMN IF NOT EXISTS currency TEXT
    CHECK (currency IS NULL OR currency IN ('USD', 'CDF'));
