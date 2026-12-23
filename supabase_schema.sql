-- GoFleet Enhancer — Unified Supabase Table Schema ("marjane")
-- Exécutez ce script dans Supabase Dashboard > SQL Editor > New Query

CREATE TABLE IF NOT EXISTS public.marjane (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  city TEXT NOT NULL DEFAULT 'mohammedia',
  work_date DATE NOT NULL,
  rider_name TEXT NOT NULL,
  rider_key TEXT NOT NULL,
  tournee_id TEXT,
  tournee_key TEXT NOT NULL DEFAULT 'NONE',
  total_colis INTEGER NOT NULL DEFAULT 0,
  livree INTEGER NOT NULL DEFAULT 0,
  non_livree INTEGER NOT NULL DEFAULT 0,
  ajourne INTEGER NOT NULL DEFAULT 0,
  annule INTEGER NOT NULL DEFAULT 0,
  retour_recupere INTEGER NOT NULL DEFAULT 0,
  retour_non_recupere INTEGER NOT NULL DEFAULT 0,
  delivery_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  non_delivered_parcels JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_marjane_city_work_date_rider_tournee UNIQUE (city, work_date, rider_key, tournee_key)
);

-- Migration idempotente si la table public.marjane existait déjà sans la colonne city :
ALTER TABLE public.marjane ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT 'mohammedia';
ALTER TABLE public.marjane DROP CONSTRAINT IF EXISTS uq_marjane_work_date_rider_tournee;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_marjane_city_work_date_rider_tournee'
  ) THEN
    ALTER TABLE public.marjane
      ADD CONSTRAINT uq_marjane_city_work_date_rider_tournee UNIQUE (city, work_date, rider_key, tournee_key);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_marjane_city_date ON public.marjane (city, work_date DESC);

CREATE INDEX IF NOT EXISTS idx_marjane_work_date ON public.marjane (work_date DESC);

CREATE INDEX IF NOT EXISTS idx_marjane_rider_key ON public.marjane (rider_key);

CREATE INDEX IF NOT EXISTS idx_marjane_tournee_id ON public.marjane (tournee_id);

CREATE INDEX IF NOT EXISTS idx_marjane_parcels_gin ON public.marjane USING GIN (non_delivered_parcels);

ALTER TABLE public.marjane ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "marjane_anon_all" ON public.marjane;

CREATE POLICY "marjane_anon_all" ON public.marjane FOR ALL TO anon,
authenticated USING (true)
WITH
    CHECK (true);

GRANT
SELECT,
INSERT
,
UPDATE,
DELETE ON public.marjane TO anon,
authenticated;
