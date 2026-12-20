-- One row per linked account. Tokens live in a separate table that only the service role can touch.
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  workspace_id uuid not null,
  provider text not null check (provider in ('google','microsoft','slack','atlassian')),
  account_label text not null default '',   -- e.g. email or Slack team name, shown in the UI
  status text not null default 'active' check (status in ('active','needs_reauth','revoked')),
  created_at timestamptz not null default now()
);
create table public.connection_secrets (
  connection_id uuid primary key references public.connections on delete cascade,
  token_enc text not null,                   -- AES-GCM(JSON{access_token,refresh_token,expires_at}), base64; key = CONNECTOR_TOKEN_KEY
  updated_at timestamptz not null default now()
);
create table public.connection_sources (     -- what the user chose to bring in (folder, drive, channel, project, space)
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.connections on delete cascade,
  ref text not null,                         -- Drive folder id, Graph drive id, Slack channel, Jira project keys, Confluence space keys
  kind text not null default '',             -- 'jira' | 'confluence' for atlassian, else ''
  name text not null default '',
  cloud_id text not null default '',         -- atlassian only
  cursor text not null default '',
  last_sync_at timestamptz,
  last_error text not null default '',
  enabled boolean not null default true,
  unique (connection_id, ref, kind)
);
alter table public.connections enable row level security;
alter table public.connection_secrets enable row level security;   -- no policies: service role only
alter table public.connection_sources enable row level security;
create policy conn_owner on public.connections for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy src_owner on public.connection_sources for all
  using (exists (select 1 from public.connections c where c.id = connection_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.connections c where c.id = connection_id and c.user_id = auth.uid()));
create table public.oauth_states (state text primary key, user_id uuid not null, workspace_id uuid not null, provider text not null,
  verifier text not null, created_at timestamptz not null default now());
alter table public.oauth_states enable row level security;          -- service role only
