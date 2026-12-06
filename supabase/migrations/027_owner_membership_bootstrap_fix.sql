
-- BizLedger migration 027
-- Fix first-owner membership bootstrap during organization creation.

CREATE OR REPLACE FUNCTION public.trg_subscription_member_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_bootstrap_org text;
  v_free_plan record;
  v_owner_role boolean;
BEGIN
  IF NEW.status = 'ACTIVE'
     AND (TG_OP = 'INSERT' OR OLD.status <> 'ACTIVE') THEN

    v_bootstrap_org := current_setting(
      'bizledger.organization_bootstrap_org', true
    );

    IF TG_OP = 'INSERT'
       AND v_bootstrap_org = NEW.organization_id::text
       AND auth.uid() IS NOT NULL
       AND NEW.user_id = auth.uid()
       AND NOT EXISTS (
         SELECT 1
         FROM public.organization_members m
         WHERE m.organization_id = NEW.organization_id
       )
    THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.roles r
        WHERE r.id = NEW.role_id
          AND r.organization_id = NEW.organization_id
          AND r.name = 'Owner'
          AND r.is_system = true
      ) INTO v_owner_role;

      SELECT p.max_members, p.active
      INTO v_free_plan
      FROM public.organization_subscriptions s
      JOIN public.subscription_plans p ON p.id = s.plan_id
      WHERE s.organization_id = NEW.organization_id
        AND s.status = 'TRIALING'
        AND s.trial_ends_at > now()
        AND p.code = 'FREE';

      IF v_owner_role
         AND FOUND
         AND v_free_plan.active
         AND v_free_plan.max_members >= 1 THEN
        RETURN NEW;
      END IF;
    END IF;

    PERFORM public.assert_subscription_capacity(
      NEW.organization_id, 'members'
    );
  END IF;

  RETURN NEW;
END;
$function$;


CREATE OR REPLACE FUNCTION public.create_organization(
  p_name text,
  p_legal_name text DEFAULT NULL,
  p_tin text DEFAULT NULL,
  p_trade_license text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_address text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid;
  v_role uuid;
  v_plan uuid;
  v_previous_bootstrap_org text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF nullif(trim(p_name), '') IS NULL THEN
    RAISE EXCEPTION 'Business name is required';
  END IF;

  SELECT id INTO v_plan
  FROM public.subscription_plans
  WHERE code = 'FREE'
    AND active = true
    AND max_members >= 1;

  IF v_plan IS NULL THEN
    RAISE EXCEPTION 'The FREE subscription plan is not configured correctly';
  END IF;

  INSERT INTO public.organizations(
    name, legal_name, tin, trade_license, phone, email, address
  )
  VALUES (
    trim(p_name),
    nullif(trim(p_legal_name), ''),
    nullif(trim(p_tin), ''),
    nullif(trim(p_trade_license), ''),
    nullif(trim(p_phone), ''),
    nullif(trim(p_email), ''),
    nullif(trim(p_address), '')
  )
  RETURNING id INTO v_org;

  INSERT INTO public.profiles(id)
  VALUES (auth.uid())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.roles(
    organization_id, name, description, is_system
  )
  VALUES (
    v_org, 'Owner', 'Full access to the organization', true
  )
  RETURNING id INTO v_role;

  INSERT INTO public.role_permissions(role_id, permission_id)
  SELECT v_role, id FROM public.permissions;

  INSERT INTO public.organization_subscriptions(
    organization_id, plan_id, status, trial_ends_at,
    current_period_start, current_period_end
  )
  VALUES (
    v_org, v_plan, 'TRIALING', now() + interval '14 days',
    now(), now() + interval '14 days'
  );

  v_previous_bootstrap_org := current_setting(
    'bizledger.organization_bootstrap_org', true
  );

  PERFORM set_config(
    'bizledger.organization_bootstrap_org', v_org::text, true
  );

  INSERT INTO public.organization_members(
    organization_id, user_id, role_id, status
  )
  VALUES (v_org, auth.uid(), v_role, 'ACTIVE');

  PERFORM set_config(
    'bizledger.organization_bootstrap_org',
    coalesce(v_previous_bootstrap_org, ''),
    true
  );

  INSERT INTO public.organization_settings(organization_id)
  VALUES (v_org);

  RETURN v_org;
END;
$function$;


REVOKE ALL ON FUNCTION public.assert_subscription_capacity(uuid, text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.create_organization(text, text, text, text, text, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_organization(text, text, text, text, text, text, text)
TO authenticated;
