-- Imita lo mínimo de Supabase (Auth, Storage, Realtime) para correr las pruebas en un Postgres local.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, storage to anon, authenticated;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text,
  created_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated;
create publication supabase_realtime;
insert into storage.buckets (id, name, public) values ('otra', 'otra', true);
insert into auth.users values ('aaaaaaaa-0000-0000-0000-000000000001', 'admin@x'), ('aaaaaaaa-0000-0000-0000-000000000002', 'cocina@x'), ('aaaaaaaa-0000-0000-0000-000000000003', 'intruso@x');
