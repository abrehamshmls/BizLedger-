
-- ============================================================
-- BizLedger Migration 029
-- Loan Disbursement Accounting
-- ============================================================
-- Depends on Migration 028.
--
-- Adds:
-- 1. Disbursement-to-journal transaction tracking.
-- 2. Idempotent loan disbursement RPC.
-- 3. Debit Cash/Bank and credit Loans Payable (2300).
-- 4. Multiple and partial disbursements.
-- 5. Legacy post_loan compatibility.
-- 6. Direct table-write restrictions.
-- ============================================================

BEGIN;

-- 1. Add accounting and idempotency references.
ALTER TABLE public.loan_disbursements
    ADD COLUMN IF NOT EXISTS financial_transaction_id uuid,
    ADD COLUMN IF NOT EXISTS operation_key text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.loan_disbursements'::regclass
          AND conname = 'loan_disbursements_financial_transaction_fk'
    ) THEN
        ALTER TABLE public.loan_disbursements
        ADD CONSTRAINT loan_disbursements_financial_transaction_fk
        FOREIGN KEY (financial_transaction_id)
        REFERENCES public.financial_transactions(id)
        ON DELETE RESTRICT;
    END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_loan_disbursements_operation_key
ON public.loan_disbursements (organization_id, operation_key)
WHERE operation_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_loan_disbursements_financial_transaction
ON public.loan_disbursements (financial_transaction_id)
WHERE financial_transaction_id IS NOT NULL;


-- 2. Secure disbursement RPC.
CREATE OR REPLACE FUNCTION public.record_loan_disbursement(
    p_loan_id uuid,
    p_account_id uuid,
    p_disbursement_date date,
    p_amount numeric,
    p_reference text DEFAULT NULL,
    p_notes text DEFAULT NULL,
    p_operation_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    l public.loans%ROWTYPE;
    v_amount numeric(18,2);
    v_key text;
    v_existing_tx uuid;
    v_existing_loan uuid;
    v_cash_account uuid;
    v_loan_account uuid;
    v_disbursement_id uuid;
    v_transaction_id uuid;
BEGIN
    IF p_loan_id IS NULL
       OR p_account_id IS NULL
       OR p_disbursement_date IS NULL
       OR p_amount IS NULL
       OR p_amount <= 0 THEN
        RAISE EXCEPTION
            'Valid loan, account, date and positive amount are required';
    END IF;

    v_amount := p_amount;

    IF v_amount <= 0 THEN
        RAISE EXCEPTION 'Disbursement amount must be positive';
    END IF;

    v_key := COALESCE(
        NULLIF(BTRIM(p_operation_key), ''),
        'auto:' || gen_random_uuid()::text
    );

    -- Lock the loan to serialize its disbursements.
    SELECT *
    INTO l
    FROM public.loans
    WHERE id = p_loan_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Loan not found';
    END IF;

    IF NOT public.is_org_member(l.organization_id) THEN
        RAISE EXCEPTION 'Not authorized for this organization';
    END IF;

    IF NOT public.has_permission(
        l.organization_id,
        'loans.manage'
    ) THEN
        RAISE EXCEPTION 'Permission denied: loans.manage required';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            l.organization_id::text || ':' || v_key,
            0
        )
    );

    -- Return the original transaction for a repeated request.
    SELECT financial_transaction_id, loan_id
    INTO v_existing_tx, v_existing_loan
    FROM public.loan_disbursements
    WHERE organization_id = l.organization_id
      AND operation_key = v_key;

    IF FOUND THEN
        IF v_existing_loan <> l.id THEN
            RAISE EXCEPTION
                'Operation key already belongs to another loan';
        END IF;

        IF v_existing_tx IS NULL THEN
            RAISE EXCEPTION
                'Existing disbursement has no linked accounting transaction';
        END IF;

        RETURN v_existing_tx;
    END IF;

    IF l.status NOT IN ('DRAFT', 'ACTIVE') THEN
        RAISE EXCEPTION
            'Only draft or active loans can receive disbursements';
    END IF;

    -- Validate receiving account.
    SELECT id
    INTO v_cash_account
    FROM public.accounts
    WHERE id = p_account_id
      AND organization_id = l.organization_id
      AND active = true
      AND type IN ('CASH', 'BANK');

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Receiving account must be an active CASH or BANK account';
    END IF;

    -- Find Loans Payable account 2300.
    SELECT id
    INTO v_loan_account
    FROM public.accounts
    WHERE organization_id = l.organization_id
      AND code = '2300'
      AND active = true
      AND type = 'LIABILITY';

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Loans Payable account 2300 is missing or inactive';
    END IF;

    -- Insert the disbursement.
    INSERT INTO public.loan_disbursements (
        organization_id,
        loan_id,
        disbursement_date,
        amount,
        account_id,
        reference,
        notes,
        operation_key
    )
    VALUES (
        l.organization_id,
        l.id,
        p_disbursement_date,
        v_amount,
        v_cash_account,
        p_reference,
        p_notes,
        v_key
    )
    RETURNING id INTO v_disbursement_id;

    -- Debit Cash/Bank; credit Loans Payable.
    v_transaction_id := public.post_journal(
        l.organization_id,
        p_disbursement_date,
        COALESCE(p_reference, l.loan_number),
        'Loan disbursement: ' || l.loan_number,
        'LOAN_DISBURSEMENT',
        v_disbursement_id,
        jsonb_build_array(
            jsonb_build_object(
                'account_id', v_cash_account,
                'debit', v_amount,
                'credit', 0,
                'description', 'Loan proceeds received'
            ),
            jsonb_build_object(
                'account_id', v_loan_account,
                'debit', 0,
                'credit', v_amount,
                'description', 'Loan liability recognized'
            )
        )
    );

    UPDATE public.loan_disbursements
    SET financial_transaction_id = v_transaction_id
    WHERE id = v_disbursement_id;

    -- Activate loan after its first disbursement.
    UPDATE public.loans
    SET status = 'ACTIVE'
    WHERE id = l.id
      AND status = 'DRAFT';

    RETURN v_transaction_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_loan_disbursement(
    uuid, uuid, date, numeric, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.record_loan_disbursement(
    uuid, uuid, date, numeric, text, text, text
) TO authenticated, service_role;


-- 3. Replace legacy post_loan function.
CREATE OR REPLACE FUNCTION public.post_loan(
    p_loan_id uuid,
    p_account_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    l public.loans%ROWTYPE;
    v_existing_tx uuid;
    v_key text;
BEGIN
    -- IMPORTANT: Lock the loan row before checking its status.
    SELECT *
    INTO l
    FROM public.loans
    WHERE id = p_loan_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Loan not found';
    END IF;

    IF NOT public.is_org_member(l.organization_id) THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF NOT public.has_permission(
        l.organization_id,
        'loans.manage'
    ) THEN
        RAISE EXCEPTION 'Permission denied: loans.manage required';
    END IF;

    v_key := 'legacy-post-loan:' || l.id::text;

    SELECT financial_transaction_id
    INTO v_existing_tx
    FROM public.loan_disbursements
    WHERE organization_id = l.organization_id
      AND operation_key = v_key;

    IF FOUND THEN
        IF v_existing_tx IS NULL THEN
            RAISE EXCEPTION
                'Existing legacy disbursement has no accounting transaction';
        END IF;

        RETURN v_existing_tx;
    END IF;

    IF l.status <> 'DRAFT' THEN
        RAISE EXCEPTION
            'Only draft loans can be posted through the legacy function';
    END IF;

    RETURN public.record_loan_disbursement(
        l.id,
        p_account_id,
        l.start_date,
        l.approved_amount,
        l.loan_number,
        'Legacy loan posting compatibility',
        v_key
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.post_loan(uuid, uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.post_loan(uuid, uuid)
TO authenticated, service_role;


-- 4. Restrict direct table access.
REVOKE ALL ON TABLE public.loan_disbursements
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.loan_disbursements
TO authenticated;

COMMIT;
