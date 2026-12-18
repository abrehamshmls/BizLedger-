
-- ============================================================
-- BizLedger Migration 030
-- Loan Repayment Accounting
-- ============================================================
-- Depends on migrations 028 and 029.
--
-- 1. Uses actual disbursed principal.
-- 2. Posts new loan repayments to account 2300.
-- 3. Preserves account 2000 for legacy loans.
-- 4. Supports principal-only and interest-only payments.
-- 5. Adds idempotency protection.
-- 6. Preserves existing frontend RPC signatures.
-- 7. Records accounting transaction references.
-- ============================================================

BEGIN;

-- 1. Add repayment accounting references.
ALTER TABLE public.loan_payments
    ADD COLUMN IF NOT EXISTS operation_key text,
    ADD COLUMN IF NOT EXISTS financial_transaction_id uuid;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.loan_payments'::regclass
          AND conname = 'loan_payments_financial_transaction_fk'
    ) THEN
        ALTER TABLE public.loan_payments
        ADD CONSTRAINT loan_payments_financial_transaction_fk
        FOREIGN KEY (financial_transaction_id)
        REFERENCES public.financial_transactions(id)
        ON DELETE RESTRICT;
    END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_loan_payments_operation_key
ON public.loan_payments (organization_id, operation_key)
WHERE operation_key IS NOT NULL;


-- 2. Internal repayment function.
CREATE OR REPLACE FUNCTION public.record_loan_payment_with_key(
    p_loan_id uuid,
    p_account_id uuid,
    p_date date,
    p_principal numeric,
    p_interest numeric,
    p_operation_key text,
    p_reference text DEFAULT NULL,
    p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    l public.loans%ROWTYPE;

    v_disbursed numeric(18,2);
    v_paid_principal numeric(18,2);
    v_outstanding numeric(18,2);

    v_principal numeric(18,2);
    v_interest numeric(18,2);
    v_total numeric(18,2);

    v_loan_account uuid;
    v_interest_account uuid;

    v_payment uuid;
    v_transaction uuid;
    v_existing uuid;
    v_existing_loan uuid;

    v_key text;
    v_is_new_loan boolean;
    v_lines jsonb;
BEGIN
    -- Validate required inputs.
    IF p_loan_id IS NULL
       OR p_account_id IS NULL
       OR p_date IS NULL
       OR p_principal IS NULL
       OR p_interest IS NULL
       OR p_principal < 0
       OR p_interest < 0 THEN
        RAISE EXCEPTION 'Invalid loan payment details';
    END IF;

    v_principal := ROUND(p_principal, 2);
    v_interest := ROUND(p_interest, 2);
    v_total := ROUND(v_principal + v_interest, 2);

    IF v_total <= 0 THEN
        RAISE EXCEPTION 'Payment amount must be greater than zero';
    END IF;

    v_key := NULLIF(BTRIM(p_operation_key), '');

    IF v_key IS NULL THEN
        RAISE EXCEPTION 'Payment operation key is required';
    END IF;

    -- Lock loan to serialize balance calculations.
    SELECT *
    INTO l
    FROM public.loans
    WHERE id = p_loan_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Loan not found';
    END IF;

    IF NOT public.is_org_member(l.organization_id)
       OR NOT public.has_permission(
           l.organization_id,
           'loans.manage'
       ) THEN
        RAISE EXCEPTION 'Not authorized to manage this loan';
    END IF;

    -- Serialize requests using the same operation key.
    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            l.organization_id::text || ':' || v_key,
            0
        )
    );

    -- Check whether this operation key was already used.
    SELECT id, loan_id
    INTO v_existing, v_existing_loan
    FROM public.loan_payments
    WHERE organization_id = l.organization_id
      AND operation_key = v_key;

    IF FOUND THEN
        IF v_existing_loan <> l.id THEN
            RAISE EXCEPTION
                'Operation key already belongs to another loan';
        END IF;

        RETURN v_existing;
    END IF;

    -- Repayments are allowed only after a loan is activated.
    IF l.status <> 'ACTIVE' THEN
        RAISE EXCEPTION
            'Only active loans can receive repayments';
    END IF;

    -- Validate receiving payment account.
    IF NOT EXISTS (
        SELECT 1
        FROM public.accounts
        WHERE id = p_account_id
          AND organization_id = l.organization_id
          AND active = true
          AND type IN ('CASH', 'BANK')
    ) THEN
        RAISE EXCEPTION 'Invalid active cash/bank account';
    END IF;

    -- Calculate actual disbursements.
    SELECT COALESCE(SUM(amount), 0)
    INTO v_disbursed
    FROM public.loan_disbursements
    WHERE organization_id = l.organization_id
      AND loan_id = l.id;

    -- Legacy loans without disbursement records use
    -- their original principal amount.
    v_is_new_loan := v_disbursed > 0;

    IF NOT v_is_new_loan THEN
        v_disbursed := l.principal_amount;
    END IF;

    -- Calculate previously repaid principal.
    SELECT COALESCE(SUM(principal_amount), 0)
    INTO v_paid_principal
    FROM public.loan_payments
    WHERE organization_id = l.organization_id
      AND loan_id = l.id;

    v_outstanding := v_disbursed - v_paid_principal;

    IF v_outstanding < 0 THEN
        RAISE EXCEPTION 'Loan principal balance is invalid';
    END IF;

    IF v_principal > v_outstanding + 0.01 THEN
        RAISE EXCEPTION
            'Principal repayment exceeds outstanding balance. Outstanding: %, Requested: %',
            v_outstanding,
            v_principal;
    END IF;

    -- Select the correct liability account.
    IF v_is_new_loan THEN
        v_loan_account := public.account_id_by_code(
            l.organization_id,
            '2300'
        );
    ELSE
        v_loan_account := public.account_id_by_code(
            l.organization_id,
            '2000'
        );
    END IF;

    v_interest_account := public.account_id_by_code(
        l.organization_id,
        '6100'
    );

    IF v_loan_account IS NULL
       OR v_interest_account IS NULL THEN
        RAISE EXCEPTION
            'Required loan or interest account is missing';
    END IF;

    -- Record repayment.
    INSERT INTO public.loan_payments (
        organization_id,
loan_id,
payment_date,
principal_amount,
interest_amount,
reference,
notes,
created_by,
operation_key
    )
    VALUES (
        l.organization_id,
l.id,
p_date,
v_principal,
v_interest,
p_reference,
p_notes,
auth.uid(),
v_key
    )
    RETURNING id INTO v_payment;

    -- Build journal lines without zero-value entries.
    SELECT jsonb_agg(line ORDER BY line_order)
    INTO v_lines
    FROM (
        SELECT
            1 AS line_order,
            jsonb_build_object(
                'account_id', v_loan_account,
                'debit', v_principal,
                'credit', 0,
                'description', 'Loan principal repayment'
            ) AS line
        WHERE v_principal > 0

        UNION ALL

        SELECT
            2,
            jsonb_build_object(
                'account_id', v_interest_account,
                'debit', v_interest,
                'credit', 0,
                'description', 'Loan interest expense'
            )
        WHERE v_interest > 0

        UNION ALL

        SELECT
            3,
            jsonb_build_object(
                'account_id', p_account_id,
                'debit', 0,
                'credit', v_total,
                'description', 'Cash/bank repayment'
            )
    ) journal_lines;

    -- Post balanced repayment journal.
    v_transaction := public.post_journal(
        l.organization_id,
        p_date,
        p_reference,
        'Loan repayment: ' || l.loan_number,
        'LOAN_PAYMENT',
        v_payment,
        v_lines
    );

    -- Link repayment to its accounting transaction.
    UPDATE public.loan_payments
    SET financial_transaction_id = v_transaction
    WHERE id = v_payment;

    -- Close loan when principal is fully repaid.
    IF v_principal >= v_outstanding - 0.01 THEN
        UPDATE public.loans
        SET status = 'CLOSED'
        WHERE id = l.id;
    END IF;

    RETURN v_payment;
END;
$function$;


-- 3. Preserve existing frontend RPC signature.
CREATE OR REPLACE FUNCTION public.record_loan_payment(
    p_loan_id uuid,
    p_account_id uuid,
    p_date date,
    p_principal numeric,
    p_interest numeric,
    p_reference text DEFAULT NULL,
    p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
    RETURN public.record_loan_payment_with_key(
        p_loan_id,
        p_account_id,
        p_date,
        p_principal,
        p_interest,
        'legacy-payment:' || gen_random_uuid()::text,
        p_reference,
        p_notes
    );
END;
$function$;


-- 4. Idempotent repayment function.
CREATE OR REPLACE FUNCTION public.record_loan_payment_idempotent(
    p_loan_id uuid,
    p_account_id uuid,
    p_date date,
    p_principal numeric,
    p_interest numeric,
    p_operation_key text,
    p_reference text DEFAULT NULL,
    p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
    RETURN public.record_loan_payment_with_key(
        p_loan_id,
        p_account_id,
        p_date,
        p_principal,
        p_interest,
        p_operation_key,
        p_reference,
        p_notes
    );
END;
$function$;


-- 5. Restrict function execution.
REVOKE ALL ON FUNCTION public.record_loan_payment_with_key(
    uuid, uuid, date, numeric, numeric, text, text, text
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.record_loan_payment(
    uuid, uuid, date, numeric, numeric, text, text
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.record_loan_payment_idempotent(
    uuid, uuid, date, numeric, numeric, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.record_loan_payment(
    uuid, uuid, date, numeric, numeric, text, text
) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.record_loan_payment_idempotent(
    uuid, uuid, date, numeric, numeric, text, text, text
) TO authenticated, service_role;

COMMIT;
