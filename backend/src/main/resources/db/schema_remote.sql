-- Debtulator remote PostgreSQL / Supabase schema
-- Effective schema after Flyway migrations V1 through V18.
--
-- Consolidated from:
--   V1__create_initial_schema.sql
--   V2__create_sync_model.sql
--   V3__create_auth_profile_provisioning.sql
--   V4__enhance_currency_catalog.sql
--   V5__create_user_discovery.sql
--   V6__create_member_linking.sql
--   V7__harden_linking_and_create_agreements.sql
--   V8__add_usernames_and_expand_user_discovery.sql
--   V9__defer_member_link_display_name_choice.sql
--   V10__remove_deferred_member_link_name_choice.sql
--   V11__create_realtime_event_outbox.sql
--   V12__create_debt_collaborations_and_simplify_realtime.sql
--   V13__enable_rls_and_close_data_api.sql
--   V14__revoke_default_public_function_execute.sql
--   V15__retain_debt_revisions.sql
--   V16__private_payments.sql
--   V17__payment_agreements.sql
--   V18__payment_distribution.sql
--
-- This is a current-schema snapshot for a fresh deployment. Historical ALTER,
-- RENAME, DROP TYPE, and table-rebuild steps have been folded into the final
-- object definitions.
--
-- External Supabase dependencies:
--   - auth.users
--   - roles: anon, authenticated


-- ============================================================================
-- Extensions
-- ============================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;


-- ============================================================================
-- Currencies
-- ============================================================================

create table public.currencies (
    code text primary key,
    name text not null,
    symbol text not null,
    decimal_places smallint not null default 2,
    enabled boolean not null default false,
    display_order integer not null,

    constraint currencies_code_format
        check (code ~ '^[A-Z]{3}$'),

    constraint currencies_name_not_empty
        check (char_length(trim(name)) > 0),

    constraint currencies_symbol_not_empty
        check (char_length(trim(symbol)) > 0),

    constraint currencies_decimal_places_range
        check (decimal_places between 0 and 8),

    constraint currencies_display_order_non_negative
        check (display_order >= 0)
);

insert into public.currencies (
    code,
    name,
    symbol,
    decimal_places,
    enabled,
    display_order
)
values
    ('AUD', 'Australian Dollar', 'A$', 2, true, 10),
    ('EUR', 'Euro', '€', 2, true, 20),
    ('GBP', 'British Pound', '£', 2, true, 30),
    ('SEK', 'Swedish Krona', 'kr', 2, true, 40),
    ('USD', 'US Dollar', '$', 2, true, 50);

create index currencies_enabled_display_order_idx
    on public.currencies (
        display_order,
        code
    )
    where enabled = true;


-- ============================================================================
-- Profiles
-- ============================================================================

create table public.profiles (
    user_id uuid primary key
        references auth.users(id)
        on delete cascade,

    username text not null,
    name text,
    phone_number text,

    base_currency text not null default 'SEK'
        references public.currencies(code)
        on update cascade
        on delete restrict,

    created_at timestamptz not null,
    updated_at timestamptz not null,

    member_discovery_enabled boolean not null default false,
    discoverable_by_username boolean not null default true,
    discoverable_by_name boolean not null default true,
    discoverable_by_email boolean not null default false,
    discoverable_by_phone boolean not null default false,
    incoming_member_link_requests_enabled boolean not null default true,

    -- Constraint name is preserved from V1. PostgreSQL retained the name when
    -- V7 renamed display_name to name.
    constraint profiles_display_name_length
        check (
            name is null
            or char_length(trim(name)) between 1 and 120
        ),

    constraint profiles_username_format
        check (
            username = lower(username)
            and username ~ '^[a-z0-9_]{3,40}$'
        ),

    constraint profiles_phone_number_format
        check (
            phone_number is null
            or phone_number ~ '^\+[1-9][0-9]{7,14}$'
        )
);

create unique index profiles_username_lower_unique_idx
    on public.profiles (lower(username));

create index profiles_discovery_username_trgm_idx
    on public.profiles
    using gin (lower(username) gin_trgm_ops)
    where member_discovery_enabled = true
      and discoverable_by_username = true;

create index profiles_discovery_name_trgm_idx
    on public.profiles
    using gin (lower(name) gin_trgm_ops)
    where member_discovery_enabled = true
      and discoverable_by_name = true
      and name is not null;

create index profiles_discovery_phone_idx
    on public.profiles (phone_number)
    where member_discovery_enabled = true
      and discoverable_by_phone = true
      and phone_number is not null;


-- ============================================================================
-- Members
-- ============================================================================

create table public.members (
    id uuid primary key,

    owner_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    display_name text not null,

    linked_user_id uuid
        references auth.users(id)
        on delete set null,

    created_at timestamptz not null,
    updated_at timestamptz not null,

    version bigint not null,
    deleted_at timestamptz,

    constraint members_display_name_not_empty
        check (char_length(trim(display_name)) > 0),

    constraint members_display_name_length
        check (char_length(display_name) <= 120),

    constraint members_not_linked_to_owner
        check (
            linked_user_id is null
            or linked_user_id <> owner_user_id
        ),

    constraint members_owner_id_unique
        unique (
            owner_user_id,
            id
        )
);

create index members_owner_user_id_idx
    on public.members (
        owner_user_id
    );

create index members_owner_display_name_idx
    on public.members (
        owner_user_id,
        display_name
    );

create unique index members_owner_linked_user_unique_idx
    on public.members (
        owner_user_id,
        linked_user_id
    )
    where linked_user_id is not null;

create index members_owner_active_idx
    on public.members (
        owner_user_id,
        id
    )
    where deleted_at is null;


-- ============================================================================
-- Debts
-- ============================================================================

create table public.debts (
    id uuid primary key,

    owner_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    member_id uuid not null,

    direction text not null,

    amount numeric(38, 8) not null,

    currency text not null
        references public.currencies(code)
        on update cascade
        on delete restrict,

    title text not null,

    due_date date,

    created_at timestamptz not null,
    updated_at timestamptz not null,

    version bigint not null,
    deleted_at timestamptz,

    constraint debts_direction_valid
        check (
            direction in ('you_owe', 'they_owe')
        ),

    constraint debts_amount_positive
        check (amount > 0),

    constraint debts_title_length
        check (char_length(title) <= 120),

    constraint debts_member_owned_by_same_user
        foreign key (
            owner_user_id,
            member_id
        )
        references public.members (
            owner_user_id,
            id
        )
        on delete restrict
);

create index debts_owner_user_id_idx
    on public.debts (
        owner_user_id
    );

create index debts_member_id_idx
    on public.debts (
        member_id
    );

create index debts_owner_created_at_idx
    on public.debts (
        owner_user_id,
        created_at desc
    );

create index debts_owner_due_date_idx
    on public.debts (
        owner_user_id,
        due_date
    )
    where due_date is not null;

create index debts_owner_active_idx
    on public.debts (
        owner_user_id,
        id
    )
    where deleted_at is null;


-- ============================================================================
-- Sync changes
-- ============================================================================

create table public.sync_changes (
    sequence bigint generated always as identity primary key,

    owner_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    entity_type text not null,

    entity_id uuid not null,

    operation text not null,

    payload jsonb,

    changed_at timestamptz not null,

    constraint sync_changes_entity_type_valid
        check (
            entity_type in ('member', 'debt', 'payment')
        ),

    constraint sync_changes_operation_valid
        check (
            operation in ('upsert', 'delete')
        ),

    constraint sync_changes_payload_valid
        check (
            (
                operation = 'upsert'
                and payload is not null
            )
            or
            (
                operation = 'delete'
                and payload is null
            )
        )
);

create index sync_changes_owner_sequence_idx
    on public.sync_changes (
        owner_user_id,
        sequence
    );


-- ============================================================================
-- Processed sync mutations
-- ============================================================================

create table public.sync_mutations (
    id uuid primary key,

    owner_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    entity_type text not null,

    entity_id uuid not null,

    operation text not null,

    request_hash text not null,

    payload jsonb,

    base_version bigint,

    status text not null,

    result_version bigint,

    error_code text,

    error_message text,

    processed_at timestamptz not null,

    constraint sync_mutations_entity_type_valid
        check (
            entity_type in ('member', 'debt', 'payment')
        ),

    constraint sync_mutations_operation_valid
        check (
            operation in ('upsert', 'delete')
        ),

    constraint sync_mutations_request_hash_length
        check (
            char_length(request_hash) = 64
        ),

    constraint sync_mutations_status_valid
        check (
            status in ('applied', 'conflict', 'rejected')
        ),

    constraint sync_mutations_base_version_valid
        check (
            status = 'rejected'
            or base_version is null
            or base_version >= 0
        ),

    constraint sync_mutations_result_version_valid
        check (
            result_version is null
            or result_version >= 0
        ),

    constraint sync_mutations_error_shape_valid
        check (
            (
                status = 'applied'
                and error_code is null
                and error_message is null
            )
            or
            (
                status in ('conflict', 'rejected')
                and error_code is not null
            )
        ),

    constraint sync_mutations_payload_valid
        check (
            status = 'rejected'
            or (
                operation = 'upsert'
                and payload is not null
            )
            or (
                operation = 'delete'
                and payload is null
            )
        )
);

create index sync_mutations_owner_processed_at_idx
    on public.sync_mutations (
        owner_user_id,
        processed_at
    );


-- ============================================================================
-- Sync metadata
-- ============================================================================

create table public.sync_metadata (
    id smallint primary key,

    retained_from_sequence bigint not null,

    constraint sync_metadata_singleton
        check (
            id = 1
        ),

    constraint sync_metadata_retained_from_sequence_valid
        check (
            retained_from_sequence >= 0
        )
);

insert into public.sync_metadata (
    id,
    retained_from_sequence
)
values (
    1,
    0
);


-- ============================================================================
-- Account-registration reservations
-- ============================================================================

create table public.pending_account_registrations (
    normalized_email text primary key,
    username text not null unique,
    name text not null,
    phone_number text,

    base_currency text not null
        references public.currencies(code)
        on update cascade
        on delete restrict,

    created_at timestamptz not null,
    expires_at timestamptz not null,

    constraint pending_account_registrations_email_normalized
        check (
            normalized_email = lower(trim(normalized_email))
            and char_length(normalized_email) between 3 and 320
        ),

    constraint pending_account_registrations_username_format
        check (
            username = lower(username)
            and username ~ '^[a-z0-9_]{3,40}$'
        ),

    constraint pending_account_registrations_name_valid
        check (char_length(trim(name)) between 1 and 120),

    constraint pending_account_registrations_phone_format
        check (
            phone_number is null
            or phone_number ~ '^\+[1-9][0-9]{7,14}$'
        ),

    constraint pending_account_registrations_expiry_valid
        check (expires_at > created_at)
);

create index pending_account_registrations_expires_at_idx
    on public.pending_account_registrations (expires_at);


-- ============================================================================
-- Auth profile provisioning
-- ============================================================================

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    registration public.pending_account_registrations%rowtype;
begin
    select pending.*
    into registration
    from public.pending_account_registrations pending
    where pending.normalized_email = lower(trim(new.email))
      and pending.expires_at > now()
    limit 1;

    if registration.normalized_email is not null then
        insert into public.profiles (
            user_id,
            username,
            name,
            phone_number,
            base_currency,
            created_at,
            updated_at,
            member_discovery_enabled,
            discoverable_by_username,
            discoverable_by_name,
            discoverable_by_email,
            discoverable_by_phone,
            incoming_member_link_requests_enabled
        )
        values (
            new.id,
            registration.username,
            registration.name,
            registration.phone_number,
            registration.base_currency,
            now(),
            now(),
            true,
            true,
            true,
            true,
            registration.phone_number is not null,
            true
        )
        on conflict (user_id) do nothing;

        delete from public.pending_account_registrations
        where normalized_email = registration.normalized_email;
    else
        -- Auth users created outside Debtulator's registration endpoint receive
        -- a safe, undiscoverable fallback profile until completed through the
        -- backend profile flow.
        insert into public.profiles (
            user_id,
            username,
            name,
            base_currency,
            created_at,
            updated_at
        )
        values (
            new.id,
            'user_' || replace(new.id::text, '-', ''),
            null,
            'SEK',
            now(),
            now()
        )
        on conflict (user_id) do nothing;
    end if;

    return new;
end;
$$;

revoke all privileges
    on function public.handle_new_auth_user()
    from public, anon, authenticated;

-- Backfill profiles for Supabase Auth users that may already exist before this
-- application schema snapshot is installed. These fallback profiles remain
-- undiscoverable until completed through the backend profile flow.
insert into public.profiles (
    user_id,
    username,
    name,
    base_currency,
    created_at,
    updated_at
)
select
    users.id,
    'user_' || replace(users.id::text, '-', ''),
    null,
    'SEK',
    now(),
    now()
from auth.users users
where not exists (
    select 1
    from public.profiles profile
    where profile.user_id = users.id
);

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_auth_user();


-- ============================================================================
-- User discovery
-- ============================================================================

create view public.user_discovery_auth_accounts
with (security_barrier = true, security_invoker = true)
as
select
    users.id as user_id,
    users.email
from auth.users users;

create table public.user_discovery_rate_limits (
    user_id uuid primary key
        references auth.users(id)
        on delete cascade,

    window_started_at timestamptz not null,

    request_count integer not null,

    constraint user_discovery_rate_limits_request_count_positive
        check (
            request_count > 0
        )
);


-- ============================================================================
-- Member linking
-- ============================================================================

create table public.member_link_requests (
    id uuid primary key,

    requester_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    target_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    requester_name text not null,

    target_name text not null,

    requester_member_id uuid,

    target_member_id uuid,

    status text not null,

    created_at timestamptz not null,

    resolved_at timestamptz,

    unlinked_at timestamptz,

    constraint member_link_requests_users_different
        check (
            requester_user_id <> target_user_id
        ),

    constraint member_link_requests_requester_name_valid
        check (
            char_length(trim(requester_name)) between 1 and 120
        ),

    constraint member_link_requests_target_name_valid
        check (
            char_length(trim(target_name)) between 1 and 120
        ),

    constraint member_link_requests_status_valid
        check (
            status in (
                'pending',
                'accepted',
                'rejected',
                'cancelled',
                'unlinked'
            )
        ),

    constraint member_link_requests_requester_member_owned
        foreign key (
            requester_user_id,
            requester_member_id
        )
        references public.members (
            owner_user_id,
            id
        )
        on delete restrict,

    constraint member_link_requests_target_member_owned
        foreign key (
            target_user_id,
            target_member_id
        )
        references public.members (
            owner_user_id,
            id
        )
        on delete restrict,

    constraint member_link_requests_state_shape
        check (
            (
                status = 'pending'
                and target_member_id is null
                and resolved_at is null
                and unlinked_at is null
            )
            or
            (
                status = 'accepted'
                and requester_member_id is not null
                and target_member_id is not null
                and resolved_at is not null
                and unlinked_at is null
            )
            or
            (
                status in ('rejected', 'cancelled')
                and target_member_id is null
                and resolved_at is not null
                and unlinked_at is null
            )
            or
            (
                status = 'unlinked'
                and requester_member_id is not null
                and target_member_id is not null
                and resolved_at is not null
                and unlinked_at is not null
            )
        ),

    constraint member_link_requests_pending_requester_member_required
        check (
            status <> 'pending'
            or requester_member_id is not null
        )
);

create unique index member_link_requests_pending_pair_unique_idx
    on public.member_link_requests (
        least(requester_user_id::text, target_user_id::text),
        greatest(requester_user_id::text, target_user_id::text)
    )
    where status = 'pending';

create unique index member_link_requests_active_pair_unique_idx
    on public.member_link_requests (
        least(requester_user_id::text, target_user_id::text),
        greatest(requester_user_id::text, target_user_id::text)
    )
    where status = 'accepted';

create index member_link_requests_incoming_pending_idx
    on public.member_link_requests (
        target_user_id,
        created_at desc
    )
    where status = 'pending';

create index member_link_requests_outgoing_pending_idx
    on public.member_link_requests (
        requester_user_id,
        created_at desc
    )
    where status = 'pending';

create index member_link_requests_requester_member_active_idx
    on public.member_link_requests (
        requester_user_id,
        requester_member_id
    )
    where status = 'accepted';

create index member_link_requests_target_member_active_idx
    on public.member_link_requests (
        target_user_id,
        target_member_id
    )
    where status = 'accepted';

create unique index member_link_requests_pending_member_unique_idx
    on public.member_link_requests (
        requester_user_id,
        requester_member_id
    )
    where status = 'pending'
      and requester_member_id is not null;


-- ============================================================================
-- Agreement requests
-- ============================================================================

create table public.agreement_requests (
    id uuid primary key,

    requester_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    target_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    entity_type text not null,

    entity_id uuid not null,

    entity_version bigint not null,

    action text not null,

    payload jsonb,

    status text not null,

    created_at timestamptz not null,

    resolved_at timestamptz,

    constraint agreement_requests_users_different
        check (
            requester_user_id <> target_user_id
        ),

    constraint agreement_requests_entity_type_valid
        check (
            char_length(trim(entity_type)) between 1 and 50
        ),

    constraint agreement_requests_action_valid
        check (
            action in ('create', 'update', 'delete')
        ),

    constraint agreement_requests_status_valid
        check (
            status in (
                'pending',
                'accepted',
                'rejected',
                'cancelled',
                'superseded'
            )
        )
);

create unique index agreement_requests_pending_entity_unique_idx
    on public.agreement_requests (
        requester_user_id,
        entity_type,
        entity_id
    )
    where status = 'pending';

create index agreement_requests_incoming_idx
    on public.agreement_requests (
        target_user_id,
        created_at desc
    );

create index agreement_requests_outgoing_idx
    on public.agreement_requests (
        requester_user_id,
        created_at desc
    );


-- ============================================================================
-- Agreement entity states
-- ============================================================================

create table public.agreement_entity_states (
    owner_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    entity_type text not null,

    entity_id uuid not null,

    entity_version bigint not null,

    status text not null,

    latest_request_id uuid
        references public.agreement_requests(id)
        on delete set null,

    updated_at timestamptz not null,

    primary key (
        owner_user_id,
        entity_type,
        entity_id
    ),

    constraint agreement_entity_states_entity_type_valid
        check (
            char_length(trim(entity_type)) between 1 and 50
        ),

    constraint agreement_entity_states_status_valid
        check (
            status in ('private', 'pending', 'agreed', 'rejected')
        )
);

create index agreement_entity_states_owner_status_idx
    on public.agreement_entity_states (
        owner_user_id,
        status,
        updated_at desc
    );


-- ============================================================================
-- Existing-debt agreement-state backfill
--
-- Harmless on a fresh deployment; retained because V7 establishes this as the
-- required state for debt rows that predate the agreement model.
-- ============================================================================

insert into public.agreement_entity_states (
    owner_user_id,
    entity_type,
    entity_id,
    entity_version,
    status,
    latest_request_id,
    updated_at
)
select
    debt.owner_user_id,
    'debt',
    debt.id,
    debt.version,
    'private',
    null,
    now()
from public.debts debt
where debt.deleted_at is null
on conflict (
    owner_user_id,
    entity_type,
    entity_id
) do nothing;


-- ============================================================================
-- Transactional realtime event outbox
-- ============================================================================

create table public.outbox_events (
    sequence bigint generated always as identity primary key,

    id uuid not null unique,

    recipient_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    event_type text not null,
    payload jsonb not null,
    occurred_at timestamptz not null,

    constraint outbox_events_event_type_valid
        check (
            char_length(trim(event_type)) between 1 and 100
        ),

    constraint outbox_events_payload_object
        check (
            jsonb_typeof(payload) = 'object'
        )
);

create index outbox_events_recipient_sequence_idx
    on public.outbox_events (
        recipient_user_id,
        sequence
    );


-- ============================================================================
-- Realtime connection tickets
-- ============================================================================

create table public.realtime_connection_tickets (
    id uuid primary key,

    user_id uuid not null
        references auth.users(id)
        on delete cascade,

    created_at timestamptz not null,
    expires_at timestamptz not null,
    resume_after_sequence bigint not null,
    consumed_at timestamptz,

    constraint realtime_connection_tickets_expiry_valid
        check (
            expires_at > created_at
        ),

    constraint realtime_connection_tickets_resume_sequence_valid
        check (
            resume_after_sequence >= 0
        ),

    constraint realtime_connection_tickets_consumed_valid
        check (
            consumed_at is null
            or consumed_at >= created_at
        )
);

create index realtime_connection_tickets_expires_at_idx
    on public.realtime_connection_tickets (
        expires_at
    );


-- ============================================================================
-- Remote database access boundary
--
-- Application data is accessed through the backend API. Supabase mobile roles
-- must not directly read or mutate application tables/views.
-- ============================================================================

revoke all privileges
    on table public.currencies
    from anon, authenticated;

revoke all privileges
    on table public.profiles
    from anon, authenticated;

revoke all privileges
    on table public.members
    from anon, authenticated;

revoke all privileges
    on table public.debts
    from anon, authenticated;

revoke all privileges
    on table public.sync_changes
    from anon, authenticated;

revoke all privileges
    on table public.sync_mutations
    from anon, authenticated;

revoke all privileges
    on table public.sync_metadata
    from anon, authenticated;

revoke all privileges
    on sequence public.sync_changes_sequence_seq
    from anon, authenticated;

revoke all privileges
    on table public.user_discovery_auth_accounts
    from public, anon, authenticated;

revoke all privileges
    on table public.user_discovery_rate_limits
    from anon, authenticated;

revoke all privileges
    on table public.member_link_requests
    from anon, authenticated;

revoke all privileges
    on table public.agreement_requests
    from anon, authenticated;

revoke all privileges
    on table public.agreement_entity_states
    from anon, authenticated;

revoke all privileges
    on table public.pending_account_registrations
    from anon, authenticated;

revoke all privileges
    on table public.outbox_events
    from anon, authenticated;

revoke all privileges
    on sequence public.outbox_events_sequence_seq
    from anon, authenticated;

revoke all privileges
    on table public.realtime_connection_tickets
    from anon, authenticated;



-- ============================================================================
-- V12 final collaboration and event-delivery adjustments
--
-- This final section is intentionally kept aligned one-for-one with V12 so the
-- snapshot remains executable against the consolidated V1-V11 object layout.
-- ============================================================================

-- ============================================================================
-- Debt collaboration model
--
-- A debt remains a private, owner-scoped ledger record. When two linked users
-- agree on a debt, their two private debt rows are connected by one durable
-- collaboration that stores the last mutually agreed snapshot. Either user may
-- continue editing their private debt without waiting for the other user.
-- ============================================================================

alter table public.debts
    add column agreement_status text not null default 'private',
    add column collaboration_id uuid,
    add column agreed_revision bigint;

alter table public.debts
    add constraint debts_agreement_status_valid
        check (agreement_status in ('private', 'pending', 'agreed', 'disagreed')),
    add constraint debts_agreed_revision_valid
        check (agreed_revision is null or agreed_revision > 0);

create table public.debt_collaborations (
    id uuid primary key,

    first_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    first_debt_id uuid not null
        references public.debts(id)
        on delete restrict,

    second_user_id uuid not null
        references auth.users(id)
        on delete cascade,

    second_debt_id uuid not null
        references public.debts(id)
        on delete restrict,

    agreed_revision bigint not null,
    agreed_deleted boolean not null default false,

    agreed_debtor_user_id uuid not null
        references auth.users(id)
        on delete restrict,

    agreed_creditor_user_id uuid not null
        references auth.users(id)
        on delete restrict,

    agreed_amount numeric(38, 8) not null,

    agreed_currency text not null
        references public.currencies(code)
        on update cascade
        on delete restrict,

    agreed_title text not null,
    agreed_due_date date,

    last_agreed_request_id uuid
        references public.agreement_requests(id)
        on delete set null,

    created_at timestamptz not null,
    updated_at timestamptz not null,

    constraint debt_collaborations_users_different
        check (first_user_id <> second_user_id),

    constraint debt_collaborations_debts_different
        check (first_debt_id <> second_debt_id),

    constraint debt_collaborations_revision_positive
        check (agreed_revision > 0),

    constraint debt_collaborations_amount_positive
        check (agreed_amount > 0),

    constraint debt_collaborations_title_length
        check (char_length(agreed_title) <= 120),

    constraint debt_collaborations_parties_valid
        check (
            agreed_debtor_user_id <> agreed_creditor_user_id
            and agreed_debtor_user_id in (first_user_id, second_user_id)
            and agreed_creditor_user_id in (first_user_id, second_user_id)
        )
);

create unique index debt_collaborations_first_debt_unique_idx
    on public.debt_collaborations (first_debt_id);

create unique index debt_collaborations_second_debt_unique_idx
    on public.debt_collaborations (second_debt_id);

create index debt_collaborations_first_user_idx
    on public.debt_collaborations (first_user_id, updated_at desc);

create index debt_collaborations_second_user_idx
    on public.debt_collaborations (second_user_id, updated_at desc);

alter table public.debts
    add constraint debts_collaboration_fk
        foreign key (collaboration_id)
        references public.debt_collaborations(id)
        on delete set null;

alter table public.agreement_requests
    add column collaboration_id uuid
        references public.debt_collaborations(id)
        on delete set null,
    add column base_agreed_revision bigint;

alter table public.agreement_requests
    add constraint agreement_requests_base_agreed_revision_valid
        check (base_agreed_revision is null or base_agreed_revision > 0);

alter table public.agreement_entity_states
    add column collaboration_id uuid
        references public.debt_collaborations(id)
        on delete set null,
    add column agreed_revision bigint;

alter table public.agreement_entity_states
    drop constraint agreement_entity_states_status_valid;

update public.agreement_entity_states
set status = 'disagreed'
where entity_type = 'debt'
  and status in ('agreed', 'rejected');

alter table public.agreement_entity_states
    add constraint agreement_entity_states_status_valid
        check (status in ('private', 'pending', 'agreed', 'disagreed')),
    add constraint agreement_entity_states_agreed_revision_valid
        check (agreed_revision is null or agreed_revision > 0);

-- Accepted debt requests created before this migration did not create the
-- recipient's private debt, so they cannot truthfully be represented as a
-- complete shared agreement. Keep the request history but expose the owner's
-- debt as disagreed until a new proposal establishes a complete collaboration.
update public.debts debt
set agreement_status = state.status
from public.agreement_entity_states state
where state.owner_user_id = debt.owner_user_id
  and state.entity_type = 'debt'
  and state.entity_id = debt.id;

-- Realtime delivery now uses authenticated HTTP polling over durable events.
-- Connection tickets and WebSocket session infrastructure are no longer part
-- of the persistence model.
drop table if exists public.realtime_connection_tickets;

revoke all privileges
    on table public.debt_collaborations
    from anon, authenticated;




-- ============================================================================
-- V13 Data API boundary
--
-- Same closure as V13__enable_rls_and_close_data_api.sql, applied after the
-- objects above exist. Flyway is authoritative; this snapshot must stay
-- aligned with that migration. Row-level security on flyway_schema_history
-- is applied by FlywaySchemaHistoryGuard after migrate(), not in this script.
-- ============================================================================

-- Close the Supabase Data API off every public table.
--
-- The phone never reads or writes these tables. It calls the Spring Boot API,
-- and that API connects with JDBC as the table owner (the Supabase `postgres`
-- role). Table owners bypass row-level security unless it is forced, so the
-- API keeps working with no policies defined.
--
-- anon and authenticated do not. With row-level security enabled and no
-- policy, a grant would still return zero rows. service_role bypasses
-- row-level security, so leftover grants to that role are revoked as well.
-- The backend does not use the service-role key for table access.
--
-- Supabase used to grant every new public table, sequence, and function to
-- anon, authenticated, and service_role ("new table grants"). Flyway creates
-- public.flyway_schema_history itself, before any migration can revoke it,
-- and that was the table the security advisor reported. Its grants are
-- revoked here. Enabling row-level security on it takes an exclusive lock,
-- and Flyway holds a shared lock on that table until migrate() returns, so
-- the API enables row-level security in FlywaySchemaHistoryGuard after
-- startup. Default privileges for the migration role are revoked so the next
-- object created by postgres is not auto-exposed. An event trigger enables
-- row-level security on public tables created after this migration. New
-- migrations should still revoke Data API grants themselves; the trigger
-- does not grant or revoke privileges.


-- ============================================================================
-- Existing public tables, views, and sequences
-- ============================================================================

do $$
declare
    relation record;
    routine record;
    data_api_roles text := 'anon, authenticated';
begin
    if exists (select 1 from pg_roles where rolname = 'service_role') then
        data_api_roles := data_api_roles || ', service_role';
    end if;

    for relation in
        select class.relname, class.relkind
        from pg_class class
        join pg_namespace namespace
            on namespace.oid = class.relnamespace
        where namespace.nspname = 'public'
          and class.relkind in ('r', 'p', 'v', 'S')
    loop
        if relation.relkind = 'S' then
            execute format(
                'revoke all privileges on sequence public.%I from %s',
                relation.relname,
                data_api_roles
            );
        elsif relation.relkind = 'v' then
            -- security_invoker stops a later grant on the view from running
            -- the view as its owner and reading auth.users behind the caller.
            execute format(
                'alter view public.%I set (security_invoker = true)',
                relation.relname
            );
            execute format(
                'revoke all privileges on table public.%I from public, %s',
                relation.relname,
                data_api_roles
            );
        elsif relation.relname = 'flyway_schema_history' then
            -- ENABLE ROW LEVEL SECURITY takes AccessExclusiveLock. Flyway
            -- holds AccessShareLock on this table from another connection
            -- until migrate() returns, so altering it here waits forever.
            -- Grants are revoked now. The API enables row-level security
            -- on this table after Flyway releases that lock.
            execute format(
                'revoke all privileges on table public.%I from %s',
                relation.relname,
                data_api_roles
            );
        else
            execute format(
                'alter table public.%I enable row level security',
                relation.relname
            );
            execute format(
                'revoke all privileges on table public.%I from %s',
                relation.relname,
                data_api_roles
            );
        end if;
    end loop;

    -- Extension functions (for example pg_trgm) stay as the extension
    -- installed them. Application functions in public are not callable
    -- through the Data API.
    for routine in
        select procedure.oid::regprocedure as signature
        from pg_proc procedure
        join pg_namespace namespace
            on namespace.oid = procedure.pronamespace
        where namespace.nspname = 'public'
          and not exists (
              select 1
              from pg_depend dependency
              where dependency.objid = procedure.oid
                and dependency.deptype = 'e'
          )
    loop
        execute format(
            'revoke all privileges on function %s from public, %s',
            routine.signature,
            data_api_roles
        );
    end loop;
end
$$;


-- ============================================================================
-- Default privileges for objects created later
-- ============================================================================

do $$
declare
    data_api_roles text := 'anon, authenticated';
begin
    if exists (select 1 from pg_roles where rolname = 'service_role') then
        data_api_roles := data_api_roles || ', service_role';
    end if;

    execute format(
        'alter default privileges in schema public revoke all on tables from %s',
        data_api_roles
    );
    execute format(
        'alter default privileges in schema public revoke all on sequences from %s',
        data_api_roles
    );
    execute format(
        'alter default privileges in schema public revoke all on functions from %s, public',
        data_api_roles
    );

    -- Hosted Flyway connects as postgres, so the statements above already
    -- cover that role. A superuser running this migration under another name
    -- (the test database) must clear postgres as well when that role exists.
    if exists (select 1 from pg_roles where rolname = 'postgres')
       and current_user is distinct from 'postgres' then
        execute format(
            'alter default privileges for role postgres in schema public revoke all on tables from %s',
            data_api_roles
        );
        execute format(
            'alter default privileges for role postgres in schema public revoke all on sequences from %s',
            data_api_roles
        );
        execute format(
            'alter default privileges for role postgres in schema public revoke all on functions from %s, public',
            data_api_roles
        );
    end if;
end
$$;

-- supabase_admin still carries the legacy defaults on existing projects.
-- postgres is not a member of that role, and Supabase does not allow changing
-- its default privileges from this migration. Objects created by postgres
-- (Flyway and the SQL editor) are covered above. Dashboard objects created
-- as supabase_admin are not.
do $$
begin
    if exists (select 1 from pg_roles where rolname = 'supabase_admin') then
        begin
            execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from anon, authenticated, service_role';
            execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from anon, authenticated, service_role';
            execute 'alter default privileges for role supabase_admin in schema public revoke all on functions from anon, authenticated, service_role, public';
        exception
            when insufficient_privilege then
                raise notice
                    'supabase_admin default privileges were left unchanged: %',
                    sqlerrm;
        end;
    end if;
end
$$;


-- ============================================================================
-- Row-level security for public tables created after this migration
-- ============================================================================

create schema if not exists debtulator_private;

revoke all privileges on schema debtulator_private from public;
revoke all privileges on schema debtulator_private from anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'service_role') then
        execute 'revoke all privileges on schema debtulator_private from service_role';
    end if;
end
$$;

create or replace function debtulator_private.enable_rls_on_new_public_table()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    command record;
begin
    for command in
        select *
        from pg_event_trigger_ddl_commands()
        where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
          and object_type in ('table', 'partitioned table')
          and schema_name = 'public'
    loop
        execute format(
            'alter table if exists %s enable row level security',
            command.object_identity
        );
    end loop;
end;
$$;

revoke all privileges
    on function debtulator_private.enable_rls_on_new_public_table()
    from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'service_role') then
        execute 'revoke all privileges on function debtulator_private.enable_rls_on_new_public_table() from service_role';
    end if;
end
$$;

drop event trigger if exists debtulator_enable_rls_on_new_public_table;

create event trigger debtulator_enable_rls_on_new_public_table
    on ddl_command_end
    when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
    execute function debtulator_private.enable_rls_on_new_public_table();


-- ============================================================================
-- Fail the migration if a public object is still exposed
-- ============================================================================

do $$
declare
    missing_rls text;
    still_granted text;
    still_executable text;
    remaining_defaults text;
    invoker_views text;
begin
    select string_agg(class.relname, ', ' order by class.relname)
    into missing_rls
    from pg_class class
    join pg_namespace namespace
        on namespace.oid = class.relnamespace
    where namespace.nspname = 'public'
      and class.relkind = 'r'
      and class.relname <> 'flyway_schema_history'
      and not class.relrowsecurity;

    if missing_rls is not null then
        raise exception
            'public tables without row level security: %',
            missing_rls;
    end if;

    select string_agg(distinct class.relname, ', ' order by class.relname)
    into still_granted
    from pg_class class
    join pg_namespace namespace
        on namespace.oid = class.relnamespace
    cross join lateral aclexplode(class.relacl) as entry
    where namespace.nspname = 'public'
      and (
          entry.grantee = 0
          or entry.grantee in (
              select role.oid
              from pg_roles role
              where role.rolname in ('anon', 'authenticated', 'service_role')
          )
      );

    if still_granted is not null then
        raise exception
            'public relations still granted to Data API roles: %',
            still_granted;
    end if;

    select string_agg(procedure.proname, ', ' order by procedure.proname)
    into still_executable
    from pg_proc procedure
    join pg_namespace namespace
        on namespace.oid = procedure.pronamespace
    where namespace.nspname = 'public'
      and not exists (
          select 1
          from pg_depend dependency
          where dependency.objid = procedure.oid
            and dependency.deptype = 'e'
      )
      and (
          procedure.proacl is null
          or exists (
              select 1
              from aclexplode(procedure.proacl) as entry(
                  grantor oid,
                  grantee oid,
                  privilege_type text,
                  is_grantable boolean
              )
              where entry.grantee = 0
                 or entry.grantee in (
                     select role.oid
                     from pg_roles role
                     where role.rolname in ('anon', 'authenticated', 'service_role')
                 )
          )
      );

    if still_executable is not null then
        raise exception
            'public functions still executable by Data API roles: %',
            still_executable;
    end if;

    select string_agg(class.relname, ', ' order by class.relname)
    into invoker_views
    from pg_class class
    join pg_namespace namespace
        on namespace.oid = class.relnamespace
    where namespace.nspname = 'public'
      and class.relkind = 'v'
      and not exists (
          select 1
          from unnest(coalesce(class.reloptions, array[]::text[])) as option
          where option = 'security_invoker=true'
      );

    if invoker_views is not null then
        raise exception
            'public views without security_invoker: %',
            invoker_views;
    end if;

    select string_agg(
        pg_get_userbyid(default_acl.defaclrole) || ':' || default_acl.defaclobjtype::text,
        ', '
    )
    into remaining_defaults
    from pg_default_acl default_acl
    join pg_namespace namespace
        on namespace.oid = default_acl.defaclnamespace
    where namespace.nspname = 'public'
      and pg_get_userbyid(default_acl.defaclrole) in (current_user, 'postgres')
      and default_acl.defaclacl::text ~ '(anon|authenticated|service_role)=';

    if remaining_defaults is not null then
        raise exception
            'public default privileges still grant Data API roles: %',
            remaining_defaults;
    end if;
end
$$;


-- ============================================================================
-- V14 Future function EXECUTE defaults
-- Same closure as V14__revoke_default_public_function_execute.sql.
-- ============================================================================

-- V13 revoked the existing Data API grants and schema-local defaults.
-- PostgreSQL still grants EXECUTE on newly created functions to PUBLIC through
-- its global defaults. A schema-local REVOKE cannot cancel a global grant.
--
-- Revoke the default EXECUTE privilege for functions created by the Flyway
-- connection role. This affects future functions in all schemas for that role,
-- not existing functions or functions created by unrelated roles. Functions
-- requiring direct execution by another role must be granted explicitly.

do $$
declare
    data_api_roles text := 'public, anon, authenticated';
begin
    if exists (select 1 from pg_roles where rolname = 'service_role') then
        data_api_roles := data_api_roles || ', service_role';
    end if;

    execute format(
        'alter default privileges revoke execute on functions from %s',
        data_api_roles
    );

    -- Hosted Flyway runs as postgres. Testcontainers runs Flyway under a
    -- separate superuser, so cover postgres explicitly in that environment.
    if exists (select 1 from pg_roles where rolname = 'postgres')
       and current_user is distinct from 'postgres' then
        execute format(
            'alter default privileges for role postgres revoke execute on functions from %s',
            data_api_roles
        );
    end if;
end
$$;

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

-- A reverse debt belongs to the payer's own ledger. A matched payment can
-- have a different ID in each ledger. Retain the last mutually approved split.
alter table public.payments add column reverse_debt_id uuid unique,
    add constraint payments_reverse_debt_owner foreign key (owner_user_id, reverse_debt_id)
        references public.debts(owner_user_id, id);
alter table public.payment_agreements add column counterpart_payment_id uuid,
    add column agreed_payload jsonb;
