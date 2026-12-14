alter table public.sync_changes drop constraint sync_changes_entity_type_valid,
    add constraint sync_changes_entity_type_valid check (entity_type in ('member', 'debt', 'payment'));
alter table public.sync_mutations drop constraint sync_mutations_entity_type_valid,
    add constraint sync_mutations_entity_type_valid check (entity_type in ('member', 'debt', 'payment'));

-- Current transfer and active applications. Replacing a split does not change debt terms.
create unique index debts_owner_id_unique on public.debts(owner_user_id, id);

create table public.payments (
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    id uuid not null,
    member_id uuid not null,
    direction text not null check (direction in ('sent', 'received')),
    amount numeric(38, 8) not null check (amount > 0),
    credit numeric(38, 8) not null check (credit >= 0 and credit <= amount),
    currency text not null references public.currencies(code),
    paid_on date not null,
    note text not null,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    deleted_at timestamptz,
    version bigint not null check (version >= 0),
    primary key (owner_user_id, id),
    foreign key (owner_user_id, member_id) references public.members(owner_user_id, id)
);
create index payments_member_idx on public.payments(owner_user_id, member_id);

create table public.payment_allocations (
    owner_user_id uuid not null,
    payment_id uuid not null,
    debt_id uuid not null,
    amount numeric(38, 8) not null check (amount > 0),
    primary key (owner_user_id, payment_id, debt_id),
    foreign key (owner_user_id, payment_id) references public.payments(owner_user_id, id) on delete cascade,
    foreign key (owner_user_id, debt_id) references public.debts(owner_user_id, id)
);
create index payment_allocations_debt_idx on public.payment_allocations(owner_user_id, debt_id);

-- Full private transfer and split for every accepted version, including cancellations.
create table public.payment_revisions (
    owner_user_id uuid not null,
    payment_id uuid not null,
    version bigint not null,
    recorded_at timestamptz not null,
    deleted boolean not null,
    snapshot jsonb not null,
    primary key (owner_user_id, payment_id, version),
    foreign key (owner_user_id, payment_id) references public.payments(owner_user_id, id) on delete cascade
);

alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.payment_revisions enable row level security;
