create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  user_agent text,
  creado_en timestamptz default now(),
  actualizado_en timestamptz default now()
);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users can read their push subscriptions" on public.push_subscriptions;
create policy "Users can read their push subscriptions"
  on public.push_subscriptions for select to authenticated
  using (auth.uid() = usuario_id);

drop policy if exists "Users can insert their push subscriptions" on public.push_subscriptions;
create policy "Users can insert their push subscriptions"
  on public.push_subscriptions for insert to authenticated
  with check (auth.uid() = usuario_id);

drop policy if exists "Users can update their push subscriptions" on public.push_subscriptions;
create policy "Users can update their push subscriptions"
  on public.push_subscriptions for update to authenticated
  using (auth.uid() = usuario_id)
  with check (auth.uid() = usuario_id);

drop policy if exists "Users can delete their push subscriptions" on public.push_subscriptions;
create policy "Users can delete their push subscriptions"
  on public.push_subscriptions for delete to authenticated
  using (auth.uid() = usuario_id);

grant select, insert, update, delete on public.push_subscriptions to authenticated;

alter table public.recordatorios
  add column if not exists notificado_en timestamptz;

create or replace function public.reiniciar_notificacion_recordatorio_reprogramado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado = 'pendiente'
     and (old.estado <> 'pendiente' or new.fecha_hora is distinct from old.fecha_hora) then
    new.notificado_en := null;
  end if;
  return new;
end;
$$;

drop trigger if exists recordatorios_reiniciar_notificado_en on public.recordatorios;
create trigger recordatorios_reiniciar_notificado_en
  before update of estado, fecha_hora on public.recordatorios
  for each row execute function public.reiniciar_notificacion_recordatorio_reprogramado();
