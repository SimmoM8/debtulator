-- Keep the previous owner-scoped terms on every versioned change, including
-- corrections accepted from another member and soft deletion. The current
-- revision remains in debts. Agreement decisions have their own request log.
create table public.debt_revisions (
    debt_id uuid not null references public.debts(id) on delete cascade,
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    version bigint not null,
    replaced_at timestamptz not null,
    snapshot jsonb not null,
    primary key (debt_id, version)
);

alter table public.debt_revisions enable row level security;

create function public.retain_debt_revision() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    insert into public.debt_revisions (debt_id, owner_user_id, version, replaced_at, snapshot)
    values (old.id, old.owner_user_id, old.version, new.updated_at, to_jsonb(old));
    return new;
end
$$;

create trigger retain_debt_revision
    after update of version on public.debts
    for each row when (old.version is distinct from new.version)
    execute function public.retain_debt_revision();
