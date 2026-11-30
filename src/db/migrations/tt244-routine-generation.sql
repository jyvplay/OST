-- Apply before deploying the TT244 server. PostgreSQL 13+; take a backup and
-- schedule maintenance: this migration locks and updates all routine rows.
-- Re-running deliberately invalidates all outstanding generation tokens.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE public.routines ADD COLUMN IF NOT EXISTS generation uuid NOT NULL DEFAULT gen_random_uuid();
-- IF NOT EXISTS alone does not repair a partially installed column. Refuse a
-- different type rather than coercing or destroying an operator's data.
DO $check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.routines'::regclass AND attname = 'generation'
      AND atttypid = 'uuid'::regtype AND NOT attisdropped AND attgenerated = ''
  ) THEN
    RAISE EXCEPTION 'public.routines.generation must be a writable uuid column';
  END IF;
END
$check$;
ALTER TABLE public.routines ALTER COLUMN generation SET DEFAULT gen_random_uuid();
CREATE OR REPLACE FUNCTION public.ost_routine_generation_guard_fn()
RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  NEW.generation := gen_random_uuid();
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS ost_routine_generation_guard ON public.routines;
CREATE TRIGGER ost_routine_generation_guard BEFORE INSERT OR UPDATE ON public.routines
FOR EACH ROW EXECUTE FUNCTION public.ost_routine_generation_guard_fn();
UPDATE public.routines SET generation = gen_random_uuid();
ALTER TABLE public.routines ALTER COLUMN generation SET NOT NULL;
COMMIT;
