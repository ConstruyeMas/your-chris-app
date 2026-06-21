-- ============================================================================
-- Your CHRIS App — esquema de identidad y suscripcion (Fase 1)
-- Ejecutar en Supabase: Dashboard > SQL Editor > pega y corre.
-- Idempotente: se puede correr varias veces sin romper.
--
-- Idea central (cierra H1 desde la raiz):
--   - La suscripcion premium es DUEÑA de un usuario (auth.users), no de un
--     navegador / installationId.
--   - Row Level Security (RLS) permite al usuario LEER su propia suscripcion,
--     pero NUNCA escribirla. Solo el backend (service_role) puede cambiar el
--     estado a 'active'. Asi, editar localStorage o llamar a la DB desde el
--     cliente no desbloquea premium.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- profiles: una fila por usuario autenticado
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- subscriptions: estado premium atado al usuario (no al dispositivo)
--   status: inactive | pending | active | expired
-- ---------------------------------------------------------------------------
create table if not exists public.subscriptions (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  status              text        not null default 'inactive'
                       check (status in ('inactive','pending','active','expired')),
  mp_preapproval_id   text,                 -- id de la suscripcion recurrente en Mercado Pago (Fase 3)
  mp_payer_id         text,
  current_period_end  timestamptz,          -- hasta cuando esta pagado
  last_payment_id     text,
  payment_reference   text,
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Alta automatica de profile + subscription al registrarse un usuario nuevo
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email)
    values (new.id, new.email)
    on conflict (id) do nothing;

  insert into public.subscriptions (user_id, status)
    values (new.id, 'inactive')
    on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.subscriptions enable row level security;

-- profiles: el usuario ve y edita SOLO su propia fila
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id);

-- subscriptions: el usuario SOLO puede LEER su propia suscripcion.
-- NO existe policy de insert/update/delete para usuarios normales =>
-- ningun cliente puede escribir el estado premium. Solo el backend, que usa
-- la service_role key, salta RLS y es el unico que puede activar premium.
drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own"
  on public.subscriptions for select
  using (auth.uid() = user_id);

-- (Intencional: sin policies de escritura para el rol anon/authenticated.)
