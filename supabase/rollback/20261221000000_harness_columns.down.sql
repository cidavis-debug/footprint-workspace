-- Undo for 20261221000000_harness_columns.sql (drops the added columns and their data).
DROP INDEX IF EXISTS public.engineering_claims_harness_id;
ALTER TABLE public.engineering_claims
  DROP COLUMN IF EXISTS harness_claim_id, DROP COLUMN IF EXISTS page, DROP COLUMN IF EXISTS region,
  DROP COLUMN IF EXISTS significance, DROP COLUMN IF EXISTS check_status, DROP COLUMN IF EXISTS checks, DROP COLUMN IF EXISTS tags;
ALTER TABLE public.sources
  DROP COLUMN IF EXISTS role, DROP COLUMN IF EXISTS revision, DROP COLUMN IF EXISTS doc_status, DROP COLUMN IF EXISTS tags;
