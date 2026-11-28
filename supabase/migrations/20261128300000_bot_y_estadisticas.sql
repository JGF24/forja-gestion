-- Forja Gestión · Fase 4: conexión con el bot de WhatsApp y estadísticas

-- ---------------------------------------------------------------------------
-- Por dónde se hizo cada reserva: la web de socios o un canal del bot
-- ---------------------------------------------------------------------------
alter table public.reservas add column origen text not null default 'web'
  check (origen in ('web', 'whatsapp', 'messenger', 'instagram', 'simulador'));

-- ---------------------------------------------------------------------------
-- Clases de prueba: la plaza de alguien que todavía no es socio y que reserva
-- por el bot. Ocupan aforo igual que una reserva normal.
-- ---------------------------------------------------------------------------
create table public.pruebas (
  id bigint generated always as identity primary key,
  sesion_id bigint not null references public.sesiones (id) on delete cascade,
  nombre text not null check (char_length(nombre) between 2 and 60),
  -- Quién es dentro de su canal: el teléfono (solo cifras) en WhatsApp, o el
  -- identificador del chat en los demás.
  contacto text not null check (char_length(contacto) between 4 and 80),
  origen text not null default 'whatsapp'
    check (origen in ('whatsapp', 'messenger', 'instagram', 'simulador')),
  estado public.estado_reserva not null default 'confirmada',
  creada timestamptz not null default now(),
  cancelada_en timestamptz
);

create unique index pruebas_una_por_sesion on public.pruebas (sesion_id, origen, contacto) where estado = 'confirmada';
create index pruebas_contacto_idx on public.pruebas (origen, contacto);

alter table public.pruebas enable row level security;

-- Solo el equipo las ve. Nadie las escribe desde la web: las crea el servidor
-- con las funciones de abajo cuando el bot lo pide.
create policy "El equipo ve las clases de prueba" on public.pruebas for select to authenticated
  using ((select public.mi_rol()) in ('entrenador', 'admin'));

revoke all on public.pruebas from anon, authenticated;
grant select on public.pruebas to authenticated;

-- ---------------------------------------------------------------------------
-- Teléfonos: se comparan solo las cifras. «612 34 56 78», «+34 612345678» y
-- «0034612345678» son el mismo número; WhatsApp lo manda como «34612345678».
-- ---------------------------------------------------------------------------
create function public.telefono_normal(p_telefono text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d like '00%' then substr(d, 3)
    when char_length(d) = 9 then '34' || d
    else d
  end
  from (select regexp_replace(coalesce(p_telefono, ''), '[^0-9]', '', 'g') as d) as cifras;
$$;

create index perfiles_telefono_idx on public.perfiles (public.telefono_normal(telefono)) where telefono <> '';

-- Plazas ocupadas de una sesión: reservas de socios + clases de prueba.
create function public.plazas_ocupadas(p_sesion bigint)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (
    (select count(*) from public.reservas r where r.sesion_id = p_sesion and r.estado = 'confirmada')
    + (select count(*) from public.pruebas p where p.sesion_id = p_sesion and p.estado = 'confirmada')
  )::integer;
$$;

revoke all on function public.plazas_ocupadas(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reservar para un socio concreto. Es la lógica de siempre (la de la fase 2),
-- sacada a una función interna para que la usen dos puertas: la web
-- («reservar») y el bot («bot_reservar»). Una sola regla, dos entradas.
-- ---------------------------------------------------------------------------
create function public.reservar_socio(p_socio uuid, p_sesion bigint, p_origen text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perfil record;
  v_sesion record;
begin
  select p.rol, p.estado, pl.incluye_clases
    into v_perfil
    from public.perfiles p
    left join public.planes pl on pl.id = p.plan_id
   where p.id = p_socio;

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
     where r.sesion_id = p_sesion and r.socio_id = p_socio and r.estado = 'confirmada'
  ) then
    return 'ya_reservada';
  end if;

  if public.plazas_ocupadas(p_sesion) >= v_sesion.aforo then
    return 'completa';
  end if;

  insert into public.reservas (sesion_id, socio_id, origen) values (p_sesion, p_socio, p_origen);
  return 'ok';
end;
$$;

revoke all on function public.reservar_socio(uuid, bigint, text) from public, anon, authenticated;

-- La puerta de la web: reserva para quien ha iniciado sesión.
create or replace function public.reservar(p_sesion bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := (select auth.uid());
begin
  if v_usuario is null then
    return 'sin_sesion';
  end if;
  return public.reservar_socio(v_usuario, p_sesion, 'web');
end;
$$;

-- ---------------------------------------------------------------------------
-- Las funciones del bot. Solo las puede llamar el servidor con la clave
-- secreta (service_role): el bot habla con la web, y la web con la base de datos.
-- ---------------------------------------------------------------------------

-- Cómo se guarda el contacto según el canal.
create function public.bot_contacto(p_origen text, p_contacto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_origen = 'whatsapp' then public.telefono_normal(p_contacto)
    else left(btrim(coalesce(p_contacto, '')), 80)
  end;
$$;

-- ¿Ese contacto es un socio? Solo en WhatsApp, porque ahí el teléfono lo
-- garantiza Meta. Si el número está en dos fichas, no se elige ninguna.
create function public.bot_socio(p_origen text, p_contacto text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_telefono text := public.telefono_normal(p_contacto);
  v_socios uuid[];
begin
  if p_origen <> 'whatsapp' or char_length(v_telefono) < 9 then
    return null;
  end if;
  select array_agg(p.id) into v_socios
    from public.perfiles p
   where p.telefono <> '' and public.telefono_normal(p.telefono) = v_telefono;
  if coalesce(array_length(v_socios, 1), 0) = 1 then
    return v_socios[1];
  end if;
  return null;
end;
$$;

-- Reservar desde el bot. El bot dice día, hora y clase; aquí se busca la
-- sesión. Si el teléfono es de un socio, la reserva va a su cuenta (con las
-- reglas de siempre). Si no, es una clase de prueba: una por persona.
create function public.bot_reservar(
  p_origen text,
  p_contacto text,
  p_nombre text,
  p_fecha date,
  p_hora time,
  p_clase text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contacto text := public.bot_contacto(p_origen, p_contacto);
  v_nombre text := left(btrim(coalesce(p_nombre, '')), 60);
  v_socio uuid;
  v_id bigint;
  v_sesion record;
begin
  if p_origen not in ('whatsapp', 'messenger', 'instagram', 'simulador') then
    raise exception 'Canal no válido';
  end if;
  if char_length(v_contacto) < 4 or char_length(v_nombre) < 2 then
    return jsonb_build_object('codigo', 'datos_no_validos');
  end if;

  select s.id into v_id
    from public.sesiones s
    join public.clases c on c.id = s.clase_id
   where c.nombre = p_clase
     and s.empieza = ((p_fecha + p_hora) at time zone 'Europe/Madrid');
  if not found then
    return jsonb_build_object('codigo', 'no_existe');
  end if;

  v_socio := public.bot_socio(p_origen, p_contacto);
  if v_socio is not null then
    return jsonb_build_object(
      'codigo', public.reservar_socio(v_socio, v_id, p_origen),
      'tipo', 'socio',
      'sesion', v_id
    );
  end if;

  -- Clase de prueba. Primero un cerrojo por persona, para que no pueda pedir
  -- dos pruebas a la vez en clases distintas; luego el de la sesión, como siempre.
  perform pg_advisory_xact_lock(hashtext(p_origen || ':' || v_contacto));

  select s.id, s.empieza, s.aforo, s.cancelada
    into v_sesion
    from public.sesiones s
   where s.id = v_id
     for update;

  if v_sesion.cancelada then
    return jsonb_build_object('codigo', 'cancelada', 'tipo', 'prueba', 'sesion', v_id);
  end if;
  if v_sesion.empieza <= now() then
    return jsonb_build_object('codigo', 'pasada', 'tipo', 'prueba', 'sesion', v_id);
  end if;
  if exists (
    select 1 from public.pruebas p
     where p.sesion_id = v_id and p.origen = p_origen and p.contacto = v_contacto and p.estado = 'confirmada'
  ) then
    return jsonb_build_object('codigo', 'ya_reservada', 'tipo', 'prueba', 'sesion', v_id);
  end if;
  if exists (
    select 1 from public.pruebas p
     where p.origen = p_origen and p.contacto = v_contacto and p.estado = 'confirmada'
  ) then
    return jsonb_build_object('codigo', 'prueba_usada', 'tipo', 'prueba', 'sesion', v_id);
  end if;
  if public.plazas_ocupadas(v_id) >= v_sesion.aforo then
    return jsonb_build_object('codigo', 'completa', 'tipo', 'prueba', 'sesion', v_id);
  end if;

  insert into public.pruebas (sesion_id, nombre, contacto, origen)
  values (v_id, v_nombre, v_contacto, p_origen);
  return jsonb_build_object('codigo', 'ok', 'tipo', 'prueba', 'sesion', v_id);
end;
$$;

-- Próximas reservas de un contacto: las de su cuenta de socio (también las
-- que hizo en la web) y su clase de prueba, si la tiene.
create function public.bot_reservas(p_origen text, p_contacto text)
returns table (sesion bigint, clase text, empieza timestamptz, entrenador text, tipo text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, c.nombre, s.empieza, coalesce(e.nombre, ''), x.tipo
    from (
      select r.sesion_id, 'socio' as tipo
        from public.reservas r
       where r.estado = 'confirmada' and r.socio_id = public.bot_socio(p_origen, p_contacto)
      union all
      select p.sesion_id, 'prueba'
        from public.pruebas p
       where p.estado = 'confirmada' and p.origen = p_origen
         and p.contacto = public.bot_contacto(p_origen, p_contacto)
    ) as x
    join public.sesiones s on s.id = x.sesion_id
    join public.clases c on c.id = s.clase_id
    left join public.perfiles e on e.id = s.entrenador_id
   where s.empieza > now() and not s.cancelada
   order by s.empieza
   limit 10;
$$;

-- Cancelar desde el bot la plaza de un contacto en una sesión.
create function public.bot_cancelar(p_origen text, p_contacto text, p_sesion bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_empieza timestamptz;
  v_socio uuid := public.bot_socio(p_origen, p_contacto);
  v_hechas integer := 0;
  v_filas integer;
begin
  select s.empieza into v_empieza from public.sesiones s where s.id = p_sesion;
  if not found then
    return 'no_existe';
  end if;
  if v_empieza <= now() then
    return 'pasada';
  end if;

  if v_socio is not null then
    update public.reservas
       set estado = 'cancelada', cancelada_en = now()
     where sesion_id = p_sesion and socio_id = v_socio and estado = 'confirmada';
    get diagnostics v_filas = row_count;
    v_hechas := v_hechas + v_filas;
  end if;

  update public.pruebas
     set estado = 'cancelada', cancelada_en = now()
   where sesion_id = p_sesion and origen = p_origen
     and contacto = public.bot_contacto(p_origen, p_contacto) and estado = 'confirmada';
  get diagnostics v_filas = row_count;
  v_hechas := v_hechas + v_filas;

  if v_hechas = 0 then
    return 'sin_reserva';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.bot_contacto(text, text) from public, anon, authenticated;
revoke all on function public.bot_socio(text, text) from public, anon, authenticated;
revoke all on function public.bot_reservar(text, text, text, date, time, text) from public, anon, authenticated;
revoke all on function public.bot_reservas(text, text) from public, anon, authenticated;
revoke all on function public.bot_cancelar(text, text, bigint) from public, anon, authenticated;
grant execute on function public.bot_reservar(text, text, text, date, time, text) to service_role;
grant execute on function public.bot_reservas(text, text) to service_role;
grant execute on function public.bot_cancelar(text, text, bigint) to service_role;

-- ---------------------------------------------------------------------------
-- La vista de la web cuenta también las clases de prueba como plazas ocupadas
-- ---------------------------------------------------------------------------
create or replace view public.sesiones_con_plazas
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
  (
    (select count(*) from public.reservas r where r.sesion_id = s.id and r.estado = 'confirmada')
    + (select count(*) from public.pruebas p where p.sesion_id = s.id and p.estado = 'confirmada')
  )::integer as ocupadas,
  exists (
    select 1 from public.reservas r
     where r.sesion_id = s.id and r.socio_id = (select auth.uid()) and r.estado = 'confirmada'
  ) as reservada
from public.sesiones s
join public.clases c on c.id = s.clase_id
left join public.perfiles e on e.id = s.entrenador_id;

-- ---------------------------------------------------------------------------
-- Estadísticas del panel. Las cuentas las hace la base de datos y devuelve
-- solo los totales: la web no descarga miles de filas para sumarlas.
-- ---------------------------------------------------------------------------
create function public.estadisticas_panel()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_mes date := date_trunc('month', now() at time zone 'Europe/Madrid')::date;
  v_rol public.rol := public.mi_rol();
begin
  if (select auth.uid()) is null or v_rol is null or v_rol not in ('entrenador', 'admin') then
    raise exception 'Solo el equipo puede ver las estadísticas';
  end if;

  return jsonb_build_object(
    'socios', (
      select jsonb_build_object(
        'activos', count(*) filter (where p.estado = 'activo'),
        'pausados', count(*) filter (where p.estado = 'pausado'),
        'bajas', count(*) filter (where p.estado = 'baja'))
      from public.perfiles p where p.rol = 'socio'
    ),
    'ingresos_previstos', (
      select coalesce(sum(pl.precio_mensual), 0)
        from public.perfiles p join public.planes pl on pl.id = p.plan_id
       where p.rol = 'socio' and p.estado = 'activo'
    ),
    'cobrado_mes', (
      select coalesce(sum(g.importe), 0) from public.pagos g
       where g.estado = 'paid' and (g.fecha at time zone 'Europe/Madrid')::date >= v_mes
    ),
    'por_plan', (
      select coalesce(jsonb_agg(jsonb_build_object('plan', t.plan, 'socios', t.socios) order by t.socios desc, t.plan), '[]'::jsonb)
        from (
          select coalesce(pl.nombre, 'Sin plan') as plan, count(*) as socios
            from public.perfiles p left join public.planes pl on pl.id = p.plan_id
           where p.rol = 'socio' and p.estado = 'activo'
           group by 1
        ) as t
    ),
    -- Altas de socios en cada uno de los últimos 6 meses (también los meses con cero).
    'altas', (
      select jsonb_agg(jsonb_build_object('mes', to_char(m.mes, 'YYYY-MM'), 'altas', (
               select count(*) from public.perfiles p
                where p.rol = 'socio'
                  and date_trunc('month', p.fecha_alta at time zone 'Europe/Madrid') = m.mes)) order by m.mes)
        from generate_series(v_mes::timestamp - interval '5 months', v_mes::timestamp, interval '1 month') as m (mes)
    ),
    -- Plazas reservadas en las clases de cada uno de los últimos 14 días, según el canal.
    'plazas_dia', (
      with plazas as (
        select (s.empieza at time zone 'Europe/Madrid')::date as dia, r.origen
          from public.reservas r join public.sesiones s on s.id = r.sesion_id
         where r.estado = 'confirmada' and not s.cancelada
        union all
        select (s.empieza at time zone 'Europe/Madrid')::date, p.origen
          from public.pruebas p join public.sesiones s on s.id = p.sesion_id
         where p.estado = 'confirmada' and not s.cancelada
      )
      select jsonb_agg(jsonb_build_object(
               'dia', d.dia,
               'web', (select count(*) from plazas z where z.dia = d.dia and z.origen = 'web'),
               'bot', (select count(*) from plazas z where z.dia = d.dia and z.origen <> 'web')) order by d.dia)
        from (select v_hoy - 13 + n as dia from generate_series(0, 13) as n) as d
    ),
    -- Ocupación de cada tipo de clase en los últimos 30 días.
    'ocupacion', (
      select coalesce(jsonb_agg(jsonb_build_object('clase', t.clase, 'sesiones', t.sesiones, 'plazas', t.plazas, 'ocupadas', t.ocupadas)
                                order by t.ocupadas::numeric / t.plazas desc, t.clase), '[]'::jsonb)
        from (
          select c.nombre as clase, count(*) as sesiones, sum(s.aforo) as plazas, sum(public.plazas_ocupadas(s.id)) as ocupadas
            from public.sesiones s join public.clases c on c.id = s.clase_id
           where not s.cancelada and s.empieza >= now() - interval '30 days' and s.empieza < now()
           group by c.nombre
        ) as t
    ),
    'pruebas_mes', (
      select count(*) from public.pruebas p
       where p.estado = 'confirmada' and (p.creada at time zone 'Europe/Madrid')::date >= v_mes
    ),
    'pruebas_recientes', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.creada desc), '[]'::jsonb)
        from (
          select p.id, p.nombre, p.contacto, p.origen, p.estado, p.creada, c.nombre as clase, s.empieza
            from public.pruebas p
            join public.sesiones s on s.id = p.sesion_id
            join public.clases c on c.id = s.clase_id
           order by p.creada desc
           limit 8
        ) as t
    )
  );
end;
$$;

revoke all on function public.estadisticas_panel() from public, anon;
grant execute on function public.estadisticas_panel() to authenticated;
