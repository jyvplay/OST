-- Apply before deploying the TT244 server. PostgreSQL 13+; take a backup and
-- schedule maintenance: this migration locks and updates all routine rows.
-- Re-running deliberately invalidates all outstanding generation tokens.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE public.routines ADD COLUMN IF NOT EXISTS generation uuid NOT NULL DEFAULT gen_random_uuid();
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
COMMIT;
