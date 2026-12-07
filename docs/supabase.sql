-- Supabase → SQL Editor дээр нэг удаа ажиллуулна.
create table if not exists public.generations (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  land_area   double precision,
  best_layout text,
  request     jsonb not null,
  response    jsonb not null
);

-- Policy байхгүй RLS = зөвхөн backend-ийн service key хандана. anon key-ээр унших, бичих боломжгүй.
alter table public.generations enable row level security;
