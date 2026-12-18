
-- ============================================================
-- BizLedger Migration 028
-- Loan Foundation
-- ============================================================
-- Adds:
--   1. Loan categories, approved amounts and ETB currency
--   2. Multiple loan disbursements
--   3. Organization-level foreign key integrity
--   4. Cash/bank receiving account validation
--   5. Approved amount disbursement limit
--   6. Subscription and migration cutover protection
--   7. Loans Payable account (2300)
--
-- IMPORTANT:
-- This migration creates the foundation only.
-- Repayment schedules, posting RPCs, fees and allocations
-- will be implemented in subsequent migrations.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Extend existing loans table
-- ------------------------------------------------------------

ALTER TABLE public.loans
    ADD COLUMN IF NOT EXISTS loan_category text
        NOT NULL DEFAULT 'OTHER',
    ADD COLUMN IF NOT EXISTS approved_amount numeric(18,2),
    ADD COLUMN IF NOT EXISTS purpose text,
    ADD COLUMN IF NOT EXISTS currency text
        NOT NULL DEFAULT 'ETB';

-- Preserve existing loans.
UPDATE public.loans
SET approved_amount = principal_amount
WHERE approved_amount IS NULL;

ALTER TABLE public.loans
    ALTER COLUMN approved_amount SET NOT NULL;

-- ------------------------------------------------------------
-- 2. Maintain compatibility with the existing Loans form
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_loan_approved_amount_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
    IF NEW.approved_amount IS NULL THEN
        NEW.approved_amount := NEW.principal_amount;
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_loan_approved_amount_default()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_set_loan_approved_amount_default
ON public.loans;

CREATE TRIGGER trg_set_loan_approved_amount_default
BEFORE INSERT ON public.loans
FOR EACH ROW
EXECUTE FUNCTION public.set_loan_approved_amount_default();

-- ------------------------------------------------------------
-- 3. Loan constraints
-- ------------------------------------------------------------

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.loans'::regclass
        AND conname = 'loans_approved_amount_positive'
    ) THEN
        ALTER TABLE public.loans
        ADD CONSTRAINT loans_approved_amount_positive
        CHECK (approved_amount >= 0);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.loans'::regclass
        AND conname = 'loans_category_valid'
    ) THEN
        ALTER TABLE public.loans
        ADD CONSTRAINT loans_category_valid
        CHECK (loan_category IN (
            'BANK',
            'MICROFINANCE',
            'PERSONAL',
            'RELATED_PARTY',
            'EQUIPMENT',
            'VEHICLE',
            'WORKING_CAPITAL',
            'OTHER'
        ));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.loans'::regclass
        AND conname = 'loans_currency_etb_only'
    ) THEN
        ALTER TABLE public.loans
        ADD CONSTRAINT loans_currency_etb_only
        CHECK (currency = 'ETB');
    END IF;
END;
$$;

-- ------------------------------------------------------------
-- 4. Organization-level composite indexes
-- ------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS uq_loans_org_id
ON public.loans (organization_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_accounts_org_id
ON public.accounts (organization_id, id);

-- ------------------------------------------------------------
-- 5. Loan disbursements table
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.loan_disbursements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    organization_id uuid NOT NULL
        REFERENCES public.organizations(id),

    loan_id uuid NOT NULL,

    disbursement_date date NOT NULL,

    amount numeric(18,2) NOT NULL
        CHECK (amount > 0),

    account_id uuid NOT NULL,

    reference text,
    notes text,

    created_by uuid DEFAULT auth.uid(),

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT loan_disbursements_loan_org_fk
        FOREIGN KEY (organization_id, loan_id)
        REFERENCES public.loans (organization_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT loan_disbursements_account_org_fk
        FOREIGN KEY (organization_id, account_id)
        REFERENCES public.accounts (organization_id, id)
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_loan_disbursements_loan
ON public.loan_disbursements (loan_id, disbursement_date);

CREATE INDEX IF NOT EXISTS idx_loan_disbursements_org
ON public.loan_disbursements (organization_id);

-- ------------------------------------------------------------
-- 6. Validate disbursement account and approved amount
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_loan_disbursement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_account_type text;
    v_approved_amount numeric(18,2);
    v_total_disbursed numeric(18,2);
BEGIN

    -- Lock the loan row to prevent concurrent over-disbursement.
    SELECT approved_amount
    INTO v_approved_amount
    FROM public.loans
    WHERE id = NEW.loan_id
      AND organization_id = NEW.organization_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Loan does not belong to this organization';
    END IF;

    -- Validate receiving account.
    SELECT type::text
    INTO v_account_type
    FROM public.accounts
    WHERE id = NEW.account_id
      AND organization_id = NEW.organization_id
      AND active = true;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Disbursement account must belong to the organization and be active';
    END IF;

    IF v_account_type NOT IN ('CASH', 'BANK') THEN
        RAISE EXCEPTION
            'Disbursement account must be CASH or BANK';
    END IF;

    -- Calculate previous disbursements, excluding this row on UPDATE.
    SELECT COALESCE(SUM(amount), 0)
    INTO v_total_disbursed
    FROM public.loan_disbursements
    WHERE organization_id = NEW.organization_id
      AND loan_id = NEW.loan_id
      AND id <> NEW.id;

    -- Prevent exceeding approved financing.
    IF v_total_disbursed + NEW.amount > v_approved_amount THEN
        RAISE EXCEPTION
            'Total disbursements cannot exceed the approved loan amount. Approved: %, Previous disbursements: %, New disbursement: %',
            v_approved_amount,
            v_total_disbursed,
            NEW.amount;
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.validate_loan_disbursement()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_loan_disbursement
ON public.loan_disbursements;

CREATE TRIGGER trg_validate_loan_disbursement
BEFORE INSERT OR UPDATE ON public.loan_disbursements
FOR EACH ROW
EXECUTE FUNCTION public.validate_loan_disbursement();

-- ------------------------------------------------------------
-- 7. Subscription feature enforcement
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_subscription_loan_disbursement_feature()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
    PERFORM public.assert_subscription_feature(
        NEW.organization_id,
        'loans'
    );

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_subscription_loan_disbursement_feature()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_subscription_loan_disbursement_feature
ON public.loan_disbursements;

CREATE TRIGGER trg_subscription_loan_disbursement_feature
BEFORE INSERT OR UPDATE ON public.loan_disbursements
FOR EACH ROW
EXECUTE FUNCTION public.trg_subscription_loan_disbursement_feature();

-- ------------------------------------------------------------
-- 8. Migration cutover protection
-- ------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_cutover_loan_disbursements
ON public.loan_disbursements;

CREATE TRIGGER trg_cutover_loan_disbursements
BEFORE INSERT OR UPDATE OR DELETE ON public.loan_disbursements
FOR EACH ROW
EXECUTE FUNCTION public.block_cutover_writes();

-- ------------------------------------------------------------
-- 9. Row-level security
-- ------------------------------------------------------------

ALTER TABLE public.loan_disbursements
ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS loan_disbursements_read
ON public.loan_disbursements;

CREATE POLICY loan_disbursements_read
ON public.loan_disbursements
FOR SELECT
TO authenticated
USING (
    public.is_org_member(organization_id)
    AND public.has_permission(organization_id, 'loans.view')
);

GRANT SELECT ON public.loan_disbursements
TO authenticated;

-- No direct authenticated INSERT, UPDATE or DELETE policy.
-- Future secure RPC functions will manage disbursement writes.

-- ------------------------------------------------------------
-- 10. Update default account initialization
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.seed_default_accounts(p_org uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
    INSERT INTO public.accounts (
        organization_id,
        code,
        name,
        type
    )
    VALUES
        (p_org, '1000', 'Cash on Hand', 'CASH'),
        (p_org, '1010', 'Bank Account', 'BANK'),
        (p_org, '1100', 'Accounts Receivable', 'RECEIVABLE'),
        (p_org, '1200', 'Inventory', 'INVENTORY'),
        (p_org, '1300', 'Withholding Tax Receivable', 'ASSET'),
        (p_org, '1310', 'Input Tax Receivable', 'ASSET'),
        (p_org, '2000', 'Accounts Payable', 'PAYABLE'),
        (p_org, '2100', 'Tax Payable', 'LIABILITY'),
        (p_org, '2200', 'Withholding Tax Payable', 'LIABILITY'),
        (p_org, '2300', 'Loans Payable', 'LIABILITY'),
        (p_org, '3000', 'Owner Equity', 'EQUITY'),
        (p_org, '4000', 'Sales Revenue', 'INCOME'),
        (p_org, '5000', 'Cost of Goods Sold', 'EXPENSE'),
        (p_org, '6000', 'Operating Expenses', 'EXPENSE'),
        (p_org, '6100', 'Interest Expense', 'EXPENSE')
    ON CONFLICT (organization_id, code) DO NOTHING;
END;
$function$;

-- ------------------------------------------------------------
-- 11. Add Loans Payable to existing organizations
-- ------------------------------------------------------------

INSERT INTO public.accounts (
    organization_id,
    code,
    name,
    type
)
SELECT
    id,
    '2300',
    'Loans Payable',
    'LIABILITY'
FROM public.organizations
ON CONFLICT (organization_id, code) DO NOTHING;

COMMIT;

-- ============================================================
-- END MIGRATION 028
-- ============================================================
