-- A reverse debt belongs to the payer's own ledger. A matched payment can
-- have a different ID in each ledger. Retain the last mutually approved split.
alter table public.payments add column reverse_debt_id uuid unique,
    add constraint payments_reverse_debt_owner foreign key (owner_user_id, reverse_debt_id)
        references public.debts(owner_user_id, id);
alter table public.payment_agreements add column counterpart_payment_id uuid,
    add column agreed_payload jsonb;
