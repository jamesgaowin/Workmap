-- Workspace CRM: SKU / workspace_orders / entitlements. Tenant column is workspace_id.

CREATE SCHEMA IF NOT EXISTS crm;

CREATE TABLE IF NOT EXISTS crm.sku_edition (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  feature_modules jsonb NOT NULL DEFAULT '{}'::jsonb,
  data_limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  period_type text NOT NULL DEFAULT 'month',
  quota_period text NOT NULL DEFAULT 'month',
  price_monthly numeric(10, 2),
  price_yearly numeric(10, 2),
  currency text NOT NULL DEFAULT 'USD',
  is_trial boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm.sku_addon (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text,
  description text,
  units int NOT NULL,
  price numeric(10, 2) NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm.workspace_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  sku_id uuid NOT NULL REFERENCES crm.sku_edition(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active',
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_ops_user_id uuid,
  source text NOT NULL DEFAULT 'registration',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_aim_workspace_orders_ws ON crm.workspace_orders (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS crm.workspace_ai_monthly_usage (
  workspace_id uuid NOT NULL,
  year_month text NOT NULL,
  turn_count int NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, year_month)
);

INSERT INTO crm.sku_edition (
  code, name, description, feature_modules, data_limits, period_type, quota_period,
  price_monthly, price_yearly, currency, is_trial, sort_order
) VALUES
(
  'WORKSPACE_TRIAL_30', 'Workspace trial (30 days)', 'Registration trial.',
  '{"projects": true, "workmap": true, "workmap_ai": true}'::jsonb,
  '{"billing_kind": "space_subscription", "space_target": "workspace", "members": 10, "projects": 20, "workmap_ai_turns_per_month": 30}'::jsonb,
  'month', 'month', NULL, NULL, 'USD', true, 10
),
(
  'WORKSPACE_TEAM_MONTHLY', 'Team monthly', 'Paid monthly workspace plan.',
  '{"projects": true, "workmap": true, "workmap_ai": true}'::jsonb,
  '{"billing_kind": "space_subscription", "space_target": "workspace", "members": 50, "projects": 200, "workmap_ai_turns_per_month": 200}'::jsonb,
  'month', 'month', 29, NULL, 'USD', false, 20
),
(
  'WORKSPACE_TEAM_YEARLY', 'Team yearly', 'Paid yearly workspace plan.',
  '{"projects": true, "workmap": true, "workmap_ai": true}'::jsonb,
  '{"billing_kind": "space_subscription", "space_target": "workspace", "members": 200, "projects": 999999, "workmap_ai_turns_per_month": 1000}'::jsonb,
  'year', 'year', NULL, 290, 'USD', false, 30
),
(
  'WORKMAP_AI_CREDIT_PACK', 'Work Map AI credit pack', 'Permanent extra AI turns.',
  '{"workmap_ai": true}'::jsonb,
  '{"billing_kind": "workmap_ai_credit_pack", "space_target": "workspace"}'::jsonb,
  'forever', 'month', NULL, NULL, 'USD', false, 40
)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    data_limits = EXCLUDED.data_limits,
    feature_modules = EXCLUDED.feature_modules;

INSERT INTO crm.sku_addon (code, name, units, price, currency, sort_order)
VALUES ('WORKMAP_AI_CREDITS_REF', 'Work Map AI credits (reference)', 50, 0, 'USD', 10)
ON CONFLICT (code) DO NOTHING;

CREATE OR REPLACE FUNCTION crm._active_workspace_subscription_row(p_workspace_id uuid)
RETURNS TABLE (
  order_id uuid,
  sku_id uuid,
  sku_code text,
  started_at timestamptz,
  expires_at timestamptz,
  is_trial boolean,
  data_limits jsonb,
  feature_modules jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = crm
AS $$
  SELECT so.id, so.sku_id, se.code, so.started_at, so.expires_at, se.is_trial, se.data_limits, se.feature_modules
  FROM crm.workspace_orders so
  JOIN crm.sku_edition se ON se.id = so.sku_id
  WHERE so.workspace_id = p_workspace_id
    AND so.status = 'active'
    AND so.expires_at IS NOT NULL
    AND so.expires_at > now()
    AND COALESCE(se.data_limits->>'billing_kind', 'space_subscription') = 'space_subscription'
  ORDER BY se.is_trial ASC, so.created_at DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION crm.get_workspace_entitlements(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = crm, public
AS $$
DECLARE
  v_order_id uuid;
  v_sku_code text;
  v_started timestamptz;
  v_expires timestamptz;
  v_is_trial boolean;
  v_limits jsonb;
  v_features jsonb;
  v_members int := 0;
  v_pending int := 0;
  v_projects int := 0;
  v_ai_used int := 0;
  v_ai_included int := 0;
  v_ai_credits int := 0;
  v_ym text := to_char(timezone('utc', now()), 'YYYY-MM');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKSPACE_NOT_FOUND');
  END IF;

  SELECT s.order_id, s.sku_code, s.started_at, s.expires_at, s.is_trial, s.data_limits, s.feature_modules
  INTO v_order_id, v_sku_code, v_started, v_expires, v_is_trial, v_limits, v_features
  FROM crm._active_workspace_subscription_row(p_workspace_id) s;
  SELECT count(*) INTO v_members FROM public.workspace_memberships WHERE workspace_id = p_workspace_id;
  SELECT count(*) INTO v_pending FROM public.workspace_invitations
    WHERE workspace_id = p_workspace_id AND status = 'pending';
  SELECT count(*) INTO v_projects FROM public.projects WHERE workspace_id = p_workspace_id;

  IF v_order_id IS NOT NULL THEN
    v_ai_included := COALESCE((v_limits->>'workmap_ai_turns_per_month')::int, 0);
  END IF;

  SELECT COALESCE(sum((so.metadata->>'workmap_ai_credits_added')::int), 0)
  INTO v_ai_credits
  FROM crm.workspace_orders so
  JOIN crm.sku_edition se ON se.id = so.sku_id
  WHERE so.workspace_id = p_workspace_id
    AND so.status = 'active'
    AND COALESCE(se.data_limits->>'billing_kind', '') = 'workmap_ai_credit_pack';

  SELECT COALESCE(turn_count, 0) INTO v_ai_used
  FROM crm.workspace_ai_monthly_usage
  WHERE workspace_id = p_workspace_id AND year_month = v_ym;

  RETURN jsonb_build_object(
    'ok', true,
    'space_kind', 'workspace',
    'active_subscription', CASE WHEN v_order_id IS NULL THEN NULL ELSE jsonb_build_object(
      'order_id', v_order_id,
      'sku_code', v_sku_code,
      'started_at', v_started,
      'expires_at', v_expires,
      'is_trial', v_is_trial
    ) END,
    'members', jsonb_build_object(
      'used', v_members,
      'pending', v_pending,
      'limit', COALESCE((v_limits->>'members')::int, 0)
    ),
    'projects', jsonb_build_object(
      'used', v_projects,
      'limit', COALESCE((v_limits->>'projects')::int, 0)
    ),
    'workmap_ai', jsonb_build_object(
      'enabled', COALESCE((v_features->>'workmap_ai')::boolean, false),
      'included_per_month', v_ai_included,
      'used_this_month', COALESCE(v_ai_used, 0),
      'credits_balance', v_ai_credits
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION crm.assert_can_invite_member(p_workspace_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = crm
AS $$
DECLARE
  ent jsonb;
  used int;
  pending int;
  lim int;
BEGIN
  ent := crm.get_workspace_entitlements(p_workspace_id);
  IF ent->>'ok' IS DISTINCT FROM 'true' OR ent->'active_subscription' IS NULL THEN
    RAISE EXCEPTION 'SUBSCRIPTION_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  used := COALESCE((ent->'members'->>'used')::int, 0);
  pending := COALESCE((ent->'members'->>'pending')::int, 0);
  lim := COALESCE((ent->'members'->>'limit')::int, 0);
  IF lim > 0 AND (used + pending) >= lim THEN
    RAISE EXCEPTION 'MEMBER_LIMIT' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION crm.assert_can_create_project(p_workspace_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = crm
AS $$
DECLARE
  ent jsonb;
  used int;
  lim int;
BEGIN
  ent := crm.get_workspace_entitlements(p_workspace_id);
  IF ent->>'ok' IS DISTINCT FROM 'true' OR ent->'active_subscription' IS NULL THEN
    RAISE EXCEPTION 'SUBSCRIPTION_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE((ent->'active_subscription') IS NULL, false) THEN
    RAISE EXCEPTION 'SUBSCRIPTION_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  used := COALESCE((ent->'projects'->>'used')::int, 0);
  lim := COALESCE((ent->'projects'->>'limit')::int, 0);
  IF lim > 0 AND used >= lim THEN
    RAISE EXCEPTION 'PROJECT_LIMIT' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION crm.consume_workmap_ai_turn(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = crm
AS $$
DECLARE
  ent jsonb;
  included int;
  used int;
  credits int;
  v_ym text := to_char(timezone('utc', now()), 'YYYY-MM');
BEGIN
  ent := crm.get_workspace_entitlements(p_workspace_id);
  IF ent->>'ok' IS DISTINCT FROM 'true' OR ent->'active_subscription' IS NULL THEN
    RAISE EXCEPTION 'SUBSCRIPTION_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE((ent->'workmap_ai'->>'enabled')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'WORKMAP_AI_DISABLED' USING ERRCODE = 'P0001';
  END IF;
  included := COALESCE((ent->'workmap_ai'->>'included_per_month')::int, 0);
  used := COALESCE((ent->'workmap_ai'->>'used_this_month')::int, 0);
  credits := COALESCE((ent->'workmap_ai'->>'credits_balance')::int, 0);
  IF used >= included AND credits <= 0 THEN
    RAISE EXCEPTION 'WORKMAP_AI_QUOTA' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO crm.workspace_ai_monthly_usage (workspace_id, year_month, turn_count)
  VALUES (p_workspace_id, v_ym, 1)
  ON CONFLICT (workspace_id, year_month)
  DO UPDATE SET turn_count = crm.workspace_ai_monthly_usage.turn_count + 1;

  IF used >= included THEN
    UPDATE crm.workspace_orders so
    SET metadata = jsonb_set(
      COALESCE(so.metadata, '{}'::jsonb),
      '{workmap_ai_credits_added}',
      to_jsonb(GREATEST(COALESCE((so.metadata->>'workmap_ai_credits_added')::int, 0) - 1, 0))
    )
    FROM crm.sku_edition se
    WHERE so.sku_id = se.id
      AND so.workspace_id = p_workspace_id
      AND so.status = 'active'
      AND COALESCE(se.data_limits->>'billing_kind', '') = 'workmap_ai_credit_pack'
      AND COALESCE((so.metadata->>'workmap_ai_credits_added')::int, 0) > 0;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION crm.on_workspace_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = crm
AS $$
DECLARE
  v_sku uuid;
BEGIN
  SELECT id INTO v_sku FROM crm.sku_edition WHERE code = 'WORKSPACE_TRIAL_30' LIMIT 1;
  IF v_sku IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1 FROM crm.workspace_orders wo
    WHERE wo.workspace_id = NEW.id AND wo.source = 'registration' AND wo.status = 'active'
  ) THEN
    RETURN NEW;
  END IF;
  INSERT INTO crm.workspace_orders (workspace_id, sku_id, status, started_at, expires_at, source)
  VALUES (NEW.id, v_sku, 'active', now(), now() + interval '30 days', 'registration');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workspaces_crm_on_created ON public.workspaces;
CREATE TRIGGER trg_workspaces_crm_on_created
  AFTER INSERT ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION crm.on_workspace_created();

INSERT INTO crm.workspace_orders (workspace_id, sku_id, status, started_at, expires_at, source)
SELECT w.id, se.id, 'active', now(), now() + interval '30 days', 'ops_grant'
FROM public.workspaces w
JOIN crm.sku_edition se ON se.code = 'WORKSPACE_TRIAL_30'
WHERE NOT EXISTS (
  SELECT 1 FROM crm.workspace_orders wo
  JOIN crm.sku_edition se2 ON se2.id = wo.sku_id
  WHERE wo.workspace_id = w.id
    AND wo.status = 'active'
    AND COALESCE(se2.data_limits->>'billing_kind', '') = 'space_subscription'
    AND wo.expires_at IS NOT NULL
    AND wo.expires_at > now()
);

CREATE OR REPLACE FUNCTION public.create_workspace_project(
  p_workspace_id uuid,
  p_title text,
  p_summary text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, crm
AS $$
DECLARE
  pid uuid;
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'Title is required';
  END IF;
  IF NOT public.is_workspace_participant(p_workspace_id) THEN
    RAISE EXCEPTION 'Not a workspace member';
  END IF;

  PERFORM crm.assert_can_create_project(p_workspace_id);

  SET LOCAL row_security = off;

  INSERT INTO public.projects (
    workspace_id,
    title,
    summary,
    created_by_user_id
  )
  VALUES (
    p_workspace_id,
    btrim(p_title),
    NULLIF(btrim(COALESCE(p_summary, '')), ''),
    uid
  )
  RETURNING id INTO pid;

  RETURN pid;
END;
$$;

CREATE OR REPLACE FUNCTION crm._prepend_assert_after_begin(p_schema text, p_name text, p_assert text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  def text;
  oid oid;
  pos int;
BEGIN
  SELECT p.oid INTO oid
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = p_schema AND p.proname = p_name
  ORDER BY p.oid
  LIMIT 1;
  IF oid IS NULL THEN
    RETURN;
  END IF;
  def := pg_get_functiondef(oid);
  IF position(p_assert IN def) > 0 THEN
    RETURN;
  END IF;
  pos := position('BEGIN' IN def);
  IF pos = 0 THEN
    RETURN;
  END IF;
  def := overlay(def placing E'BEGIN\n  ' || p_assert || E'\n' from pos for 5);
  EXECUTE def;
END;
$$;

SELECT crm._prepend_assert_after_begin(
  'public',
  'create_workspace_invitation',
  'PERFORM crm.assert_can_invite_member(p_workspace_id);'
);

ALTER TABLE crm.sku_edition ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sku_addon ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.workspace_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.workspace_ai_monthly_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sku_edition_select ON crm.sku_edition;
CREATE POLICY sku_edition_select ON crm.sku_edition FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS sku_addon_select ON crm.sku_addon;
CREATE POLICY sku_addon_select ON crm.sku_addon FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS workspace_orders_select_member ON crm.workspace_orders;
CREATE POLICY workspace_orders_select_member ON crm.workspace_orders
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_memberships m
    WHERE m.workspace_id = workspace_orders.workspace_id AND m.member_user_id = auth.uid()
  ));

GRANT USAGE ON SCHEMA crm TO authenticated, service_role, anon;
GRANT SELECT ON crm.sku_edition, crm.sku_addon, crm.workspace_orders TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA crm TO service_role;
GRANT EXECUTE ON FUNCTION crm.get_workspace_entitlements(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION crm.assert_can_invite_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION crm.assert_can_create_project(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION crm.consume_workmap_ai_turn(uuid) TO authenticated, service_role;

DO $$
BEGIN
  BEGIN
    EXECUTE $q$ALTER ROLE authenticator SET pgrst.db_schemas = 'public, crm'$q$;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
END $$;
NOTIFY pgrst, 'reload config';
