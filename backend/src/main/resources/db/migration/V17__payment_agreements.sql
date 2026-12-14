-- An accepted payment has two independent owner versions. Never overwrite
-- a recipient's later correction just because the other copy was edited.
create table public.payment_agreements (
    owner_user_id uuid not null,
    payment_id uuid not null,
    collaboration_id uuid not null references public.debt_collaborations(id) on delete cascade,
    agreed_version bigint not null check (agreed_version >= 0),
    agreed_amount numeric(38, 8) not null check (agreed_amount > 0),
    paid_on date not null,
    primary key (owner_user_id, payment_id),
    foreign key (owner_user_id, payment_id) references public.payments(owner_user_id, id) on delete cascade
);
alter table public.payment_agreements enable row level security;
