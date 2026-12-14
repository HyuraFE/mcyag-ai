-- 0001_initial_schema.sql
-- Initial schema for mcyag-ai: core tables, rate limiting RPC, indexes, triggers, and strict RLS.

-- ============================================================================
-- 1. Core Tables (T2.1)
-- ============================================================================

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider_preset text not null default 'pylex'
    check (provider_preset in ('pylex', 'openrouter', 'openai', 'custom')),
  base_url text not null,
  api_key_encrypted text not null,
  api_key_hint text not null,
  model_id text not null,
  custom_system_prompt text,
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  mode text not null default 'santai'
    check (mode in ('santai', 'fokus')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null
    check (role in ('user', 'assistant')),
  content text not null,
  feedback text
    check (feedback is null or feedback in ('like')),
  model_used text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 2. Rate Limiting Table & Atomic RPC (T2.2)
-- ============================================================================

create table if not exists public.rate_limit_buckets (
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  window_start timestamptz not null,
  count integer not null default 1 check (count >= 0),
  primary key (user_id, endpoint, window_start)
);

create or replace function public.check_rate_limit(
  p_endpoint text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_window_start timestamptz;
  v_count integer;
begin
  if v_user_id is null then
    return false;
  end if;

  if p_endpoint is null or btrim(p_endpoint) = '' or p_limit <= 0 or p_window_seconds <= 0 then
    raise exception 'Invalid rate limit parameters' using errcode = '22023';
  end if;

  v_window_start := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds)::bigint * p_window_seconds
  );

  delete from public.rate_limit_buckets
  where user_id = v_user_id
    and endpoint = p_endpoint
    and window_start < v_window_start;

  insert into public.rate_limit_buckets (user_id, endpoint, window_start, count)
  values (v_user_id, p_endpoint, v_window_start, 1)
  on conflict (user_id, endpoint, window_start)
  do update set count = public.rate_limit_buckets.count + 1
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.check_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.check_rate_limit(text, integer, integer) to authenticated;

-- ============================================================================
-- 3. Performance Indexes & updated_at Triggers (T2.3)
-- ============================================================================

create index if not exists idx_conversations_user_updated_at
  on public.conversations (user_id, updated_at desc);

create index if not exists idx_messages_conversation_created_at
  on public.messages (conversation_id, created_at asc);

create index if not exists idx_messages_user_id
  on public.messages (user_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_user_settings_updated_at on public.user_settings;
create trigger trg_user_settings_updated_at
  before update on public.user_settings
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row
  execute function public.set_updated_at();

create or replace function public.touch_conversation_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id
    and user_id = new.user_id;
  return new;
end;
$$;

drop trigger if exists trg_messages_touch_conversation on public.messages;
create trigger trg_messages_touch_conversation
  after insert on public.messages
  for each row
  execute function public.touch_conversation_updated_at();

-- ============================================================================
-- 4. Row Level Security (RLS) (T2.4)
-- ============================================================================

alter table public.user_settings enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.rate_limit_buckets enable row level security;

-- user_settings policies
drop policy if exists user_settings_select_own on public.user_settings;
create policy user_settings_select_own
  on public.user_settings
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists user_settings_insert_own on public.user_settings;
create policy user_settings_insert_own
  on public.user_settings
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists user_settings_update_own on public.user_settings;
create policy user_settings_update_own
  on public.user_settings
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists user_settings_delete_own on public.user_settings;
create policy user_settings_delete_own
  on public.user_settings
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- conversations policies
drop policy if exists conversations_select_own on public.conversations;
create policy conversations_select_own
  on public.conversations
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists conversations_insert_own on public.conversations;
create policy conversations_insert_own
  on public.conversations
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists conversations_update_own on public.conversations;
create policy conversations_update_own
  on public.conversations
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists conversations_delete_own on public.conversations;
create policy conversations_delete_own
  on public.conversations
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- messages policies
drop policy if exists messages_select_own on public.messages;
create policy messages_select_own
  on public.messages
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists messages_insert_own on public.messages;
create policy messages_insert_own
  on public.messages
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.conversations c
      where c.id = conversation_id
        and c.user_id = auth.uid()
    )
  );

drop policy if exists messages_update_own on public.messages;
create policy messages_update_own
  on public.messages
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.conversations c
      where c.id = conversation_id
        and c.user_id = auth.uid()
    )
  );

drop policy if exists messages_delete_own on public.messages;
create policy messages_delete_own
  on public.messages
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- rate_limit_buckets policies
drop policy if exists rate_limit_buckets_select_own on public.rate_limit_buckets;
create policy rate_limit_buckets_select_own
  on public.rate_limit_buckets
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists rate_limit_buckets_insert_own on public.rate_limit_buckets;
create policy rate_limit_buckets_insert_own
  on public.rate_limit_buckets
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists rate_limit_buckets_update_own on public.rate_limit_buckets;
create policy rate_limit_buckets_update_own
  on public.rate_limit_buckets
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists rate_limit_buckets_delete_own on public.rate_limit_buckets;
create policy rate_limit_buckets_delete_own
  on public.rate_limit_buckets
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- ============================================================================
-- 5. Table Grants for authenticated role (required before RLS evaluation)
-- ============================================================================

grant usage on schema public to authenticated;
grant select, insert, update, delete on table
  public.user_settings,
  public.conversations,
  public.messages,
  public.rate_limit_buckets
to authenticated;
