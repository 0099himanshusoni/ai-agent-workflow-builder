-- AI Agent Workflow Builder — rollback for initial schema migration.

DROP VIEW IF EXISTS public.organization_current_month_usage;

DROP TABLE IF EXISTS public.step_runs;
DROP TABLE IF EXISTS public.workflow_runs;
DROP TABLE IF EXISTS public.workflow_triggers;
DROP TABLE IF EXISTS public.workflow_steps;
DROP TABLE IF EXISTS public.workflows;
DROP TABLE IF EXISTS public.org_members;
DROP TABLE IF EXISTS public.organizations;

DROP TYPE IF EXISTS public.step_run_status;
DROP TYPE IF EXISTS public.workflow_run_status;
DROP TYPE IF EXISTS public.trigger_type;
DROP TYPE IF EXISTS public.step_type;
DROP TYPE IF EXISTS public.workflow_status;
DROP TYPE IF EXISTS public.org_member_role;