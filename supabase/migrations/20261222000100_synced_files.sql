-- What has been pulled in, per source. Files live in Storage bucket `connector-files` at <workspace_id>/<source_id>/<name>.
insert into storage.buckets (id, name, public) values ('connector-files', 'connector-files', false) on conflict do nothing;
create table public.synced_files (
  source_id uuid not null references public.connection_sources on delete cascade,
  remote_id text not null,
  name text not null,
  path text not null default '',             -- folder path inside the source
  url text not null default '',              -- link to the original
  version text not null default '',          -- md5 / modifiedTime from the provider; unchanged version = no download
  sha256 text not null default '',
  storage_path text not null,
  readers text[] not null default '{}',      -- who can read it at the source (permissions metadata)
  tags text[] not null default '{}',
  removed boolean not null default false,
  revisions int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (source_id, remote_id)
);
alter table public.synced_files enable row level security;
create policy files_owner on public.synced_files for select using (exists (
  select 1 from public.connection_sources s join public.connections c on c.id = s.connection_id where s.id = source_id and c.user_id = auth.uid()));
-- Hourly sync of every enabled source (enable pg_cron + pg_net; replace the two placeholders once).
-- select cron.schedule('connector-sync', '0 * * * *', $$
--   select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/connection-sync', body := '{"all":true}'::jsonb,
--     headers := '{"Authorization":"Bearer <service-role-key>","Content-Type":"application/json"}'::jsonb) $$);

-- The app downloads synced files in the browser, so anyone who can read the workspace (first path segment) may read them.
create policy connector_files_read on storage.objects for select to authenticated
  using (bucket_id = 'connector-files' and public.can_read_workspace(((storage.foldername(name))[1])::uuid));
