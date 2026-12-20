-- DRAFT (not applied): extra evidence columns for claims produced by footprint-harness. Additive; existing rows and code keep working.
ALTER TABLE public.engineering_claims
  ADD COLUMN IF NOT EXISTS harness_claim_id text,          -- stable hash; drives the v1->v2 diff
  ADD COLUMN IF NOT EXISTS page integer,
  ADD COLUMN IF NOT EXISTS region jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [x0,y0,x1,y1] on 0-1000 page coords, for click-to-source
  ADD COLUMN IF NOT EXISTS significance text CHECK (significance IN ('high','medium','low')),
  ADD COLUMN IF NOT EXISTS check_status text CHECK (check_status IN ('passed_checks','needs_review')),
  ADD COLUMN IF NOT EXISTS checks jsonb NOT NULL DEFAULT '[]'::jsonb,  -- failed checks only
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS engineering_claims_harness_id ON public.engineering_claims(workspace_id, harness_claim_id);

ALTER TABLE public.sources
  ADD COLUMN IF NOT EXISTS role text,              -- bom, requirements, icd, design_review, ... (from fh ingest)
  ADD COLUMN IF NOT EXISTS revision text,
  ADD COLUMN IF NOT EXISTS doc_status text,        -- draft, approved, released, obsolete
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
