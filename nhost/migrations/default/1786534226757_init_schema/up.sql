-- AI Agent Workflow Builder — initial schema
-- Creates: enums, 7 tables, FKs, uniqueness constraints, indexes, usage view.
-- Applied via scripts/apply-schema.mjs (Hasura run_sql against the Nhost cloud project).

-- ============================================================
-- Enum types
-- ============================================================

CREATE TYPE public.org_member_role AS ENUM ('owner', 'editor', 'viewer');

CREATE TYPE public.workflow_status AS ENUM ('active', 'archived');

CREATE TYPE public.step_type AS ENUM (
  'llm_call',
  'http_request',
  'db_write',
  'notify',
  'conditional_branch',
  'approval_gate'
);

CREATE TYPE public.trigger_type AS ENUM (
  'manual',
  'webhook',
  'scheduled',
  'database_event'
);

CREATE TYPE public.workflow_run_status AS ENUM (
  'pending',
  'running',
  'paused',
  'completed',
  'failed'
);

CREATE TYPE public.step_run_status AS ENUM (
  'pending',
  'running',
  'paused',
  'completed',
  'failed',
  'skipped'
);

-- ============================================================
-- organizations
-- ============================================================

CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  usage_calls_used integer NOT NULL DEFAULT 0,
  usage_calls_allowed integer NOT NULL DEFAULT 0,
  usage_period_start timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organizations_usage_calls_used_nonnegative
    CHECK (usage_calls_used >= 0),
  CONSTRAINT organizations_usage_calls_allowed_nonnegative
    CHECK (usage_calls_allowed >= 0)
);

-- ============================================================
-- org_members (FK: organizations + auth.users)
-- ============================================================

CREATE TABLE public.org_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL
    REFERENCES public.organizations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES auth.users (id) ON DELETE CASCADE,
  role public.org_member_role NOT NULL DEFAULT 'viewer',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT org_members_org_user_unique UNIQUE (org_id, user_id)
);

-- ============================================================
-- workflows
-- ============================================================

CREATE TABLE public.workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL
    REFERENCES public.organizations (id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  status public.workflow_status NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- workflow_steps
-- ============================================================

CREATE TABLE public.workflow_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL
    REFERENCES public.workflows (id) ON DELETE CASCADE,
  name text NOT NULL,
  type public.step_type NOT NULL,
  position integer NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workflow_steps_position_nonnegative CHECK (position >= 0),
  CONSTRAINT workflow_steps_workflow_position_unique
    UNIQUE (workflow_id, position)
);

-- ============================================================
-- workflow_triggers
-- ============================================================

CREATE TABLE public.workflow_triggers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL
    REFERENCES public.workflows (id) ON DELETE CASCADE,
  type public.trigger_type NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- workflow_runs
-- ============================================================

CREATE TABLE public.workflow_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL
    REFERENCES public.workflows (id) ON DELETE CASCADE,
  status public.workflow_run_status NOT NULL DEFAULT 'pending',
  started_at timestamptz,
  completed_at timestamptz,
  paused_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- step_runs
-- ============================================================

CREATE TABLE public.step_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_run_id uuid NOT NULL
    REFERENCES public.workflow_runs (id) ON DELETE CASCADE,
  workflow_step_id uuid NOT NULL
    REFERENCES public.workflow_steps (id) ON DELETE RESTRICT,
  status public.step_run_status NOT NULL DEFAULT 'pending',
  input jsonb,
  output jsonb,
  error text,
  attempt_count integer NOT NULL DEFAULT 1,
  approved_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  approved_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT step_runs_attempt_count_positive CHECK (attempt_count >= 1),
  CONSTRAINT step_runs_run_step_unique UNIQUE (workflow_run_id, workflow_step_id)
);

-- ============================================================
-- Indexes
-- (org_members.org_id and workflow_steps.workflow_id lookups are
--  already served by the leftmost prefix of the UNIQUE constraints
--  org_members_org_user_unique and workflow_steps_workflow_position_unique.)
-- ============================================================

CREATE INDEX idx_org_members_user_id
  ON public.org_members (user_id);

CREATE INDEX idx_workflows_org_id
  ON public.workflows (org_id);

CREATE INDEX idx_workflow_steps_workflow_id
  ON public.workflow_steps (workflow_id);

CREATE INDEX idx_workflow_triggers_workflow_id
  ON public.workflow_triggers (workflow_id);

CREATE INDEX idx_workflow_runs_workflow_id_created_at
  ON public.workflow_runs (workflow_id, created_at DESC);

CREATE INDEX idx_workflow_runs_status
  ON public.workflow_runs (status);

CREATE INDEX idx_step_runs_workflow_run_id
  ON public.step_runs (workflow_run_id);

CREATE INDEX idx_step_runs_workflow_step_id
  ON public.step_runs (workflow_step_id);

-- ============================================================
-- organization_current_month_usage (view)
-- COUNTED: workflow runs started in the current calendar month (UTC).
--   runs_started     -> total runs this month (maps to usage_calls_used)
--   runs_completed   -> completed runs this month
--   runs_failed      -> failed runs this month
--   avg_duration_seconds -> average run duration (completed_at - started_at)
-- Organizations with no runs this month still appear with zero counts.
-- ============================================================

CREATE VIEW public.organization_current_month_usage AS
SELECT
  o.id AS org_id,
  count(r.id)::integer AS runs_started,
  count(r.id) FILTER (WHERE r.status = 'completed')::integer AS runs_completed,
  count(r.id) FILTER (WHERE r.status = 'failed')::integer AS runs_failed,
  round(
    avg(EXTRACT(EPOCH FROM (r.completed_at - r.started_at)))::numeric,
    2
  ) AS avg_duration_seconds
FROM public.organizations o
LEFT JOIN public.workflows w ON w.org_id = o.id
LEFT JOIN public.workflow_runs r
  ON r.workflow_id = w.id
  AND date_trunc('month', COALESCE(r.started_at, r.created_at)) = date_trunc('month', now())
GROUP BY o.id;