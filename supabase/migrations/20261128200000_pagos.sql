-- Forja Gestión · Fase 3: suscripciones y pagos con Stripe

-- Cada plan apunta a su precio en Stripe, y cada socio a su cliente de Stripe.
alter table public.planes add column stripe_price_id text unique;
alter table public.perfiles add column stripe_customer_id text unique;

-- ---------------------------------------------------------------------------
-- Suscripción de cada socio (como mucho una). Es una copia de lo que dice
-- Stripe: Stripe manda y aquí se guarda para no preguntarle en cada página.
-- ---------------------------------------------------------------------------
create table public.suscripciones (
  socio_id uuid primary key references public.perfiles (id) on delete cascade,
  stripe_subscription_id text not null unique,
  plan_id smallint references public.planes (id) on delete set null,
  -- Estado tal como lo da Stripe: active, past_due, canceled, incomplete...
  estado text not null,
  periodo_fin timestamptz,
  cancela_al_final boolean not null default false,
  actualizada timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Historial de pagos (una fila por factura de Stripe)
-- ---------------------------------------------------------------------------
create table public.pagos (
  id bigint generated always as identity primary key,
  socio_id uuid not null references public.perfiles (id) on delete cascade,
  stripe_invoice_id text not null unique,
  importe numeric(8, 2) not null,
  moneda text not null default 'eur',
  -- paid, open (pendiente o fallido), void, uncollectible
  estado text not null,
  fecha timestamptz not null,
  url_factura text
);

create index pagos_socio_idx on public.pagos (socio_id, fecha desc);

-- ---------------------------------------------------------------------------
-- Seguridad: los socios ven lo suyo y el equipo lo ve todo, pero NADIE escribe
-- desde la web. Solo escribe el servidor con la clave secreta, cuando Stripe
-- confirma un pago. Así un usuario no puede "regalarse" una suscripción.
-- ---------------------------------------------------------------------------
alter table public.suscripciones enable row level security;
alter table public.pagos enable row level security;

create policy "Cada uno ve su suscripción y el equipo todas" on public.suscripciones for select to authenticated
  using (socio_id = (select auth.uid()) or (select public.mi_rol()) in ('entrenador', 'admin'));

create policy "Cada uno ve sus pagos y el equipo todos" on public.pagos for select to authenticated
  using (socio_id = (select auth.uid()) or (select public.mi_rol()) in ('entrenador', 'admin'));

revoke all on public.suscripciones, public.pagos from anon, authenticated;
grant select on public.suscripciones, public.pagos to authenticated;

-- El identificador de cliente de Stripe tampoco lo puede tocar el usuario.
create or replace function public.proteger_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Sin usuario (panel de Supabase o clave de servicio): se permite todo.
  if (select auth.uid()) is null then
    return new;
  end if;

  if new.stripe_customer_id is distinct from old.stripe_customer_id then
    raise exception 'El cliente de Stripe solo lo asigna el servidor';
  end if;

  if public.mi_rol() is distinct from 'admin' and (
    new.rol is distinct from old.rol
    or new.estado is distinct from old.estado
    or new.plan_id is distinct from old.plan_id
    or new.email is distinct from old.email
    or new.fecha_alta is distinct from old.fecha_alta
  ) then
    raise exception 'Solo un administrador puede cambiar el rol, el estado o el plan';
  end if;

  -- Un administrador no puede quitarse a sí mismo el rol: así siempre queda uno.
  if new.id = (select auth.uid()) and old.rol = 'admin' and new.rol <> 'admin' then
    raise exception 'No puedes quitarte a ti mismo el rol de administrador';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Guardar lo que dice Stripe de una suscripción y ajustar el plan del socio,
-- todo en un solo paso. Solo la puede llamar el servidor (service_role).
--
--  · Suscripción en marcha (active, trialing, past_due): el socio tiene ese plan.
--  · Suscripción terminada (canceled, unpaid, incomplete_expired): se le quita
--    el plan, pero solo si el que tenía era el de esta suscripción.
--  · incomplete (primer pago a medias): no se toca el plan todavía.
-- ---------------------------------------------------------------------------
create function public.sincronizar_suscripcion(
  p_socio uuid,
  p_suscripcion text,
  p_precio text,
  p_estado text,
  p_periodo_fin timestamptz,
  p_cancela_al_final boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan smallint;
  v_anterior record;
begin
  select id into v_plan from public.planes where stripe_price_id = p_precio;

  select stripe_subscription_id, plan_id, estado into v_anterior
    from public.suscripciones where socio_id = p_socio for update;

  -- Si llega un aviso atrasado de una suscripción antigua ya terminada y el
  -- socio tiene otra más nueva en marcha, se ignora.
  if found
     and v_anterior.stripe_subscription_id <> p_suscripcion
     and v_anterior.estado in ('active', 'trialing', 'past_due')
     and p_estado not in ('active', 'trialing', 'past_due') then
    return;
  end if;

  insert into public.suscripciones (socio_id, stripe_subscription_id, plan_id, estado, periodo_fin, cancela_al_final, actualizada)
  values (p_socio, p_suscripcion, v_plan, p_estado, p_periodo_fin, p_cancela_al_final, now())
  on conflict (socio_id) do update
    set stripe_subscription_id = excluded.stripe_subscription_id,
        plan_id = excluded.plan_id,
        estado = excluded.estado,
        periodo_fin = excluded.periodo_fin,
        cancela_al_final = excluded.cancela_al_final,
        actualizada = now();

  if p_estado in ('active', 'trialing', 'past_due') then
    update public.perfiles set plan_id = v_plan where id = p_socio and plan_id is distinct from v_plan;
  elsif p_estado in ('canceled', 'unpaid', 'incomplete_expired') then
    update public.perfiles set plan_id = null where id = p_socio and plan_id is not distinct from v_plan;
  end if;
end;
$$;

revoke all on function public.sincronizar_suscripcion(uuid, text, text, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.sincronizar_suscripcion(uuid, text, text, text, timestamptz, boolean) to service_role;
