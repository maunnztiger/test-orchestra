-- TestOrchestra - Add creation timestamp

ALTER TABLE public.test_runs
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
