-- Task 10: safe, schema-controlled destination for db_write step results.
-- This table is org-isolated through the run -> workflow -> organization chain
-- and is the ONLY destination the db_write step is permitted to write to.
CREATE TABLE public.workflow_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_run_id uuid NOT NULL
    REFERENCES public.workflow_runs (id) ON DELETE CASCADE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX workflow_results_workflow_run_id_idx
  ON public.workflow_results (workflow_run_id);
