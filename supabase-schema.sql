-- Create the admin account in Supabase Auth and replace the email below before running.
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  phone text not null check (char_length(btrim(phone)) between 7 and 24),
  score integer not null check (score between 0 and 100),
  total integer not null check (total = 100),
  submitted_at timestamptz not null default now()
);

alter table public.submissions enable row level security;

revoke all on public.submissions from anon, authenticated;
grant insert (name, phone, score, total) on public.submissions to anon, authenticated;
grant select on public.submissions to authenticated;

drop policy if exists "Anyone can submit a test" on public.submissions;
create policy "Anyone can submit a test"
on public.submissions
for insert
to anon, authenticated
with check (
  char_length(btrim(name)) between 1 and 60
  and char_length(btrim(phone)) between 7 and 24
  and score between 0 and 100
  and total = 100
);

drop policy if exists "Admin can read submissions" on public.submissions;
create policy "Admin can read submissions"
on public.submissions
for select
to authenticated
using ((select auth.jwt() ->> 'email') = 'abdulsalamalao89@gmail.com');
