-- Forja Gestión · Fase 2: clases, sesiones y reservas con aforo

-- ---------------------------------------------------------------------------
-- Qué planes incluyen clases colectivas (el Básico solo da acceso a la sala)
-- ---------------------------------------------------------------------------
alter table public.planes add column incluye_clases boolean not null default true;
update public.planes set incluye_clases = false where nombre = 'Básico';

-- ---------------------------------------------------------------------------
-- Tipos de clase
-- ---------------------------------------------------------------------------
create table public.clases (
  id smallint generated always as identity primary key,
  nombre text not null unique,
  descripcion text not null default '',
  duracion_min smallint not null default 50 check (duracion_min between 10 and 180),
  aforo smallint not null default 12 check (aforo between 1 and 100),
  activa boolean not null default true
);

insert into public.clases (nombre, descripcion, duracion_min, aforo) values
  ('HIIT Express', 'Intervalos de alta intensidad para empezar el día.', 30, 16),
  ('Yoga Flow', 'Movilidad, respiración y fuerza suave.', 60, 12),
  ('Spinning', 'Ciclismo indoor con música.', 45, 15),
  ('Boxeo', 'Técnica y saco, para todos los niveles.', 60, 10),
  ('Fuerza total', 'Trabajo de fuerza con barra y mancuernas.', 50, 12),
  ('Movilidad', 'Estiramientos y control articular.', 45, 14),
  ('Cross Training', 'Circuitos funcionales en grupo.', 50, 14),
  ('Pilates', 'Control postural y core.', 50, 12),
  ('Powerlifting', 'Sentadilla, banca y peso muerto con técnica.', 60, 8),
  ('Entreno funcional', 'Sesión completa de sábado con todo el cuerpo.', 60, 14);

-- ---------------------------------------------------------------------------
-- Horario de una semana tipo. De aquí salen las sesiones de cada día.
-- dia_semana: 1 = lunes ... 7 = domingo
-- ---------------------------------------------------------------------------
create table public.horario_semanal (
  id smallint generated always as identity primary key,
  clase_id smallint not null references public.clases (id) on delete cascade,
  dia_semana smallint not null check (dia_semana between 1 and 7),
  hora time not null,
  entrenador_id uuid references public.perfiles (id) on delete set null,
  unique (clase_id, dia_semana, hora)
);

insert into public.horario_semanal (clase_id, dia_semana, hora)
select c.id, h.dia, h.hora::time
from (values
  ('HIIT Express', 1, '07:00'), ('Yoga Flow', 1, '10:00'), ('Spinning', 1, '18:30'), ('Boxeo', 1, '20:00'),
  ('Fuerza total', 2, '07:30'), ('Movilidad', 2, '12:00'), ('Cross Training', 2, '19:00'),
  ('HIIT Express', 3, '07:00'), ('Pilates', 3, '10:00'), ('Powerlifting', 3, '18:30'), ('Boxeo', 3, '20:00'),
  ('Fuerza total', 4, '07:30'), ('Spinning', 4, '18:00'), ('Yoga Flow', 4, '19:30'),
  ('HIIT Express', 5, '07:00'), ('Boxeo', 5, '17:00'), ('Cross Training', 5, '19:00'),
  ('Entreno funcional', 6, '10:00'), ('Yoga Flow', 6, '11:30')
) as h (clase, dia, hora)
join public.clases c on c.nombre = h.clase;

-- ---------------------------------------------------------------------------
-- Sesiones: una clase concreta, un día y a una hora
-- ---------------------------------------------------------------------------
create table public.sesiones (
  id bigint generated always as identity primary key,
  clase_id smallint not null references public.clases (id) on delete cascade,
  entrenador_id uuid references public.perfiles (id) on delete set null,
  empieza timestamptz not null,
  duracion_min smallint not null check (duracion_min between 10 and 180),
  aforo smallint not null check (aforo between 1 and 100),
  cancelada boolean not null default false,
  unique (clase_id, empieza)
);

create index sesiones_empieza_idx on public.sesiones (empieza);

-- ---------------------------------------------------------------------------
-- Reservas
-- ---------------------------------------------------------------------------
create type public.estado_reserva as enum ('confirmada', 'cancelada');

create table public.reservas (
  id bigint generated always as identity primary key,
  sesion_id bigint not null references public.sesiones (id) on delete cascade,
  socio_id uuid not null references public.perfiles (id) on delete cascade,
  estado public.estado_reserva not null default 'confirmada',
  creada timestamptz not null default now(),
  cancelada_en timestamptz
);

-- Una persona solo puede tener una reserva confirmada por sesión (puede volver
-- a reservar si antes canceló).
create unique index reservas_una_por_socio on public.reservas (sesion_id, socio_id) where estado = 'confirmada';
create index reservas_socio_idx on public.reservas (socio_id);

-- ---------------------------------------------------------------------------
-- Crear las sesiones de los próximos días a partir del horario semanal.
-- Se puede ejecutar las veces que haga falta: no duplica sesiones.
-- ---------------------------------------------------------------------------
create function public.generar_sesiones(p_dias integer default 14)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_creadas integer;
begin
  -- Desde la web solo puede el administrador. Sin usuario (tarea programada o
  -- panel de Supabase) se permite.
  if (select auth.uid()) is not null and public.mi_rol() is distinct from 'admin' then
    raise exception 'Solo un administrador puede generar sesiones';
  end if;
  if p_dias < 1 or p_dias > 60 then
    raise exception 'El número de días tiene que estar entre 1 y 60';
  end if;

  with dias as (
    select (((now() at time zone 'Europe/Madrid')::date) + n) as fecha
    from generate_series(0, p_dias - 1) as n
  ),
  nuevas as (
    insert into public.sesiones (clase_id, entrenador_id, empieza, duracion_min, aforo)
    select h.clase_id, h.entrenador_id, (d.fecha + h.hora) at time zone 'Europe/Madrid', c.duracion_min, c.aforo
    from dias d
    join public.horario_semanal h on h.dia_semana = extract(isodow from d.fecha)
    join public.clases c on c.id = h.clase_id and c.activa
    where (d.fecha + h.hora) at time zone 'Europe/Madrid' > now()
    on conflict (clase_id, empieza) do nothing
    returning 1
  )
  select count(*) into v_creadas from nuevas;

  return v_creadas;
end;
$$;

revoke all on function public.generar_sesiones(integer) from public, anon;
grant execute on function public.generar_sesiones(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Reservar una plaza. Devuelve un código: 'ok' o el motivo por el que no se puede.
--
-- Lo importante es el "for update": bloquea la fila de la sesión mientras se
-- cuentan las plazas y se guarda la reserva. Si dos personas intentan coger la
-- última plaza a la vez, la segunda espera a que termine la primera y se
-- encuentra la clase ya completa. Así nunca se pasa del aforo.
-- ---------------------------------------------------------------------------
create function public.reservar(p_sesion bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := (select auth.uid());
  v_perfil record;
  v_sesion record;
  v_ocupadas integer;
begin
  if v_usuario is null then
    return 'sin_sesion';
  end if;

  select p.rol, p.estado, pl.incluye_clases
    into v_perfil
    from public.perfiles p
    left join public.planes pl on pl.id = p.plan_id
   where p.id = v_usuario;

  if not found or v_perfil.estado <> 'activo' then
    return 'no_activo';
  end if;
  -- A los socios se les pide un plan con clases; el equipo puede apuntarse siempre.
  if v_perfil.rol = 'socio' and coalesce(v_perfil.incluye_clases, false) = false then
    return 'plan_sin_clases';
  end if;

  select s.id, s.empieza, s.aforo, s.cancelada
    into v_sesion
    from public.sesiones s
   where s.id = p_sesion
     for update;

  if not found then
    return 'no_existe';
  end if;
  if v_sesion.cancelada then
    return 'cancelada';
  end if;
  if v_sesion.empieza <= now() then
    return 'pasada';
  end if;

  if exists (
    select 1 from public.reservas r
     where r.sesion_id = p_sesion and r.socio_id = v_usuario and r.estado = 'confirmada'
  ) then
    return 'ya_reservada';
  end if;

  select count(*) into v_ocupadas
    from public.reservas r
   where r.sesion_id = p_sesion and r.estado = 'confirmada';

  if v_ocupadas >= v_sesion.aforo then
    return 'completa';
  end if;

  insert into public.reservas (sesion_id, socio_id) values (p_sesion, v_usuario);
  return 'ok';
end;
$$;

revoke all on function public.reservar(bigint) from public, anon;
grant execute on function public.reservar(bigint) to authenticated;

-- Cancelar la propia reserva (solo antes de que empiece la clase).
create function public.cancelar_reserva(p_sesion bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := (select auth.uid());
  v_empieza timestamptz;
begin
  if v_usuario is null then
    return 'sin_sesion';
  end if;

  select s.empieza into v_empieza from public.sesiones s where s.id = p_sesion;
  if not found then
    return 'no_existe';
  end if;
  if v_empieza <= now() then
    return 'pasada';
  end if;

  update public.reservas
     set estado = 'cancelada', cancelada_en = now()
   where sesion_id = p_sesion and socio_id = v_usuario and estado = 'confirmada';

  if not found then
    return 'sin_reserva';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.cancelar_reserva(bigint) from public, anon;
grant execute on function public.cancelar_reserva(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Vista para la web: cada sesión con su clase, su entrenador, las plazas
-- ocupadas y si quien consulta tiene reserva.
--
-- Un socio no puede leer las reservas de los demás ni los perfiles del equipo,
-- pero sí necesita saber cuántas plazas quedan y quién da la clase. Por eso
-- esta vista se ejecuta con los permisos de su dueño (security_invoker = off)
-- y solo enseña esos datos, nunca quién ha reservado.
-- ---------------------------------------------------------------------------
create view public.sesiones_con_plazas
with (security_invoker = off) as
select
  s.id,
  s.empieza,
  s.duracion_min,
  s.aforo,
  s.cancelada,
  c.nombre as clase,
  c.descripcion,
  coalesce(e.nombre, '') as entrenador,
  s.entrenador_id,
  (select count(*) from public.reservas r where r.sesion_id = s.id and r.estado = 'confirmada')::integer as ocupadas,
  exists (
    select 1 from public.reservas r
     where r.sesion_id = s.id and r.socio_id = (select auth.uid()) and r.estado = 'confirmada'
  ) as reservada
from public.sesiones s
join public.clases c on c.id = s.clase_id
left join public.perfiles e on e.id = s.entrenador_id;

revoke all on public.sesiones_con_plazas from public, anon;
grant select on public.sesiones_con_plazas to authenticated;

-- ---------------------------------------------------------------------------
-- Seguridad por filas
-- ---------------------------------------------------------------------------
alter table public.clases enable row level security;
alter table public.horario_semanal enable row level security;
alter table public.sesiones enable row level security;
alter table public.reservas enable row level security;

create policy "Los usuarios ven las clases" on public.clases for select to authenticated using (true);
create policy "El admin gestiona las clases" on public.clases for all to authenticated
  using ((select public.mi_rol()) = 'admin') with check ((select public.mi_rol()) = 'admin');

create policy "Los usuarios ven el horario" on public.horario_semanal for select to authenticated using (true);
create policy "El admin gestiona el horario" on public.horario_semanal for all to authenticated
  using ((select public.mi_rol()) = 'admin') with check ((select public.mi_rol()) = 'admin');

create policy "Los usuarios ven las sesiones" on public.sesiones for select to authenticated using (true);
create policy "El admin gestiona las sesiones" on public.sesiones for all to authenticated
  using ((select public.mi_rol()) = 'admin') with check ((select public.mi_rol()) = 'admin');

-- Reservas: cada uno ve las suyas; el equipo ve todas (lista de asistentes).
-- No hay políticas de insert, update ni delete: solo se reserva y se cancela
-- con las funciones de arriba, que comprueban todas las reglas.
create policy "Cada uno ve sus reservas y el equipo todas" on public.reservas for select to authenticated
  using (socio_id = (select auth.uid()) or (select public.mi_rol()) in ('entrenador', 'admin'));

revoke all on public.clases, public.horario_semanal, public.sesiones, public.reservas from anon;
grant select on public.clases, public.horario_semanal, public.sesiones, public.reservas to authenticated;
grant insert, update, delete on public.clases, public.horario_semanal, public.sesiones to authenticated;

-- Sesiones de las dos próximas semanas, para empezar con el horario lleno.
select public.generar_sesiones(14);
