-- Forja Gestión · Demo pública
--
-- Al publicar la web, cualquiera puede entrar con una cuenta de demostración.
-- Eso obliga a dos cosas:
--   1. Que esas cuentas solo vean datos inventados, nunca los de una persona real.
--   2. Que los datos de ejemplo no se queden viejos: una tarea nocturna los mantiene.

-- ---------------------------------------------------------------------------
-- Qué es de demostración
-- ---------------------------------------------------------------------------
alter table public.perfiles add column demo boolean not null default false;
alter table public.pruebas add column demo boolean not null default false;

update public.perfiles set demo = true
 where email like '%@demo.forjagym.test' or email like '%@acceso.forjagym.test';
update public.pruebas set demo = true where contacto like '346005551%';

-- ¿Quien hace la consulta es una cuenta de demostración?
create function public.soy_demo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.demo from public.perfiles p where p.id = (select auth.uid())), false);
$$;

-- ¿Ese perfil es de demostración?
create function public.es_demo(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.demo from public.perfiles p where p.id = p_id), false);
$$;

revoke all on function public.soy_demo() from public, anon;
revoke all on function public.es_demo(uuid) from public, anon;
grant execute on function public.soy_demo() to authenticated;
grant execute on function public.es_demo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reglas de lectura: una cuenta de demostración del equipo solo ve filas de
-- demostración. El equipo de verdad sigue viéndolo todo, y cada uno lo suyo.
-- ---------------------------------------------------------------------------
drop policy "Cada uno ve su perfil y el equipo ve todos" on public.perfiles;
create policy "Cada uno ve su perfil y el equipo ve todos"
  on public.perfiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or (
      (select public.mi_rol()) in ('entrenador', 'admin')
      and (demo or not (select public.soy_demo()))
    )
  );

drop policy "Cada uno ve sus reservas y el equipo todas" on public.reservas;
create policy "Cada uno ve sus reservas y el equipo todas" on public.reservas for select to authenticated
  using (
    socio_id = (select auth.uid())
    or (
      (select public.mi_rol()) in ('entrenador', 'admin')
      and (not (select public.soy_demo()) or public.es_demo(socio_id))
    )
  );

drop policy "Cada uno ve su suscripción y el equipo todas" on public.suscripciones;
create policy "Cada uno ve su suscripción y el equipo todas" on public.suscripciones for select to authenticated
  using (
    socio_id = (select auth.uid())
    or (
      (select public.mi_rol()) in ('entrenador', 'admin')
      and (not (select public.soy_demo()) or public.es_demo(socio_id))
    )
  );

drop policy "Cada uno ve sus pagos y el equipo todos" on public.pagos;
create policy "Cada uno ve sus pagos y el equipo todos" on public.pagos for select to authenticated
  using (
    socio_id = (select auth.uid())
    or (
      (select public.mi_rol()) in ('entrenador', 'admin')
      and (not (select public.soy_demo()) or public.es_demo(socio_id))
    )
  );

drop policy "El equipo ve las clases de prueba" on public.pruebas;
create policy "El equipo ve las clases de prueba" on public.pruebas for select to authenticated
  using (
    (select public.mi_rol()) in ('entrenador', 'admin')
    and (demo or not (select public.soy_demo()))
  );

-- ---------------------------------------------------------------------------
-- Las cuentas de demostración no se pueden cambiar a sí mismas: las comparte
-- todo el que visita la web, y uno no debe poder estropeársela al siguiente.
-- ---------------------------------------------------------------------------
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

  if new.demo is distinct from old.demo then
    raise exception 'La marca de demostración solo la pone el servidor';
  end if;

  if old.demo and public.mi_rol() is distinct from 'admin' then
    raise exception 'Las cuentas de demostración no se pueden cambiar';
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
-- Estadísticas: los totales son iguales para todos (no identifican a nadie),
-- pero la lista de personas con clase de prueba se limita a las de
-- demostración cuando quien mira es una cuenta de demostración.
-- ---------------------------------------------------------------------------
create or replace function public.estadisticas_panel()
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
  v_demo boolean := public.soy_demo();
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
           where p.demo or not v_demo
           order by p.creada desc
           limit 8
        ) as t
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Mantenimiento nocturno de la demo. Sin esto, a las dos semanas los gráficos
-- se quedarían vacíos: los socios de ejemplo no reservan solos.
-- ---------------------------------------------------------------------------
create function public.demo_mantener()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nombres text[] := array['Raquel Soto', 'Tomás Vidal', 'Inés Prado', 'Bruno Lema', 'Alba Mariño', 'Gael Rial',
                            'Vera Nogueira', 'Mateo Paz', 'Lola Quintela', 'Izan Bouzas', 'Noa Carballo', 'Xoel Formoso'];
  v_sesion record;
  v_objetivo integer;
  v_faltan integer;
  v_id bigint;
begin
  -- 1. Las cuentas con las que entran los visitantes empiezan el día sin reservas.
  update public.reservas r
     set estado = 'cancelada', cancelada_en = now()
    from public.perfiles p, public.sesiones s
   where p.id = r.socio_id and s.id = r.sesion_id
     and p.email like '%@acceso.forjagym.test'
     and r.estado = 'confirmada' and s.empieza > now();

  -- 2. Las fechas de alta avanzan un día, para que el gráfico de altas no envejezca.
  update public.perfiles set fecha_alta = fecha_alta + interval '1 day'
   where demo and email like '%@demo.forjagym.test';

  -- 3. Los socios de ejemplo reservan las clases de las próximas 24 horas:
  --    entre media clase y casi llena, y siempre queda al menos una plaza libre.
  for v_sesion in
    select s.id, s.aforo from public.sesiones s
     where not s.cancelada and s.empieza > now() and s.empieza <= now() + interval '24 hours'
     order by s.empieza
  loop
    v_objetivo := least(v_sesion.aforo - 1, round(v_sesion.aforo * (0.5 + random() * 0.4))::integer);
    v_faltan := v_objetivo - public.plazas_ocupadas(v_sesion.id);
    if v_faltan > 0 then
      insert into public.reservas (sesion_id, socio_id, origen)
      select v_sesion.id, p.id, case when random() < 0.25 then 'whatsapp' else 'web' end
        from public.perfiles p
        join public.planes pl on pl.id = p.plan_id
       where p.demo and p.email like '%@demo.forjagym.test'
         and p.rol = 'socio' and p.estado = 'activo' and pl.incluye_clases
         and not exists (
           select 1 from public.reservas r
            where r.sesion_id = v_sesion.id and r.socio_id = p.id and r.estado = 'confirmada')
       order by random()
       limit v_faltan;
    end if;
  end loop;

  -- 4. Una noche de cada dos, alguien que no es socio pide una clase de prueba por WhatsApp.
  if random() < 0.5 then
    select s.id into v_id
      from public.sesiones s
     where not s.cancelada and s.empieza > now() and s.empieza <= now() + interval '24 hours'
       and public.plazas_ocupadas(s.id) < s.aforo - 1
     order by random()
     limit 1;
    if found then
      insert into public.pruebas (sesion_id, nombre, contacto, origen, demo)
      values (
        v_id,
        v_nombres[1 + floor(random() * array_length(v_nombres, 1))::integer],
        '346005551' || lpad(floor(random() * 100000)::integer::text, 5, '0'),
        'whatsapp',
        true
      );
    end if;
  end if;
end;
$$;

revoke all on function public.demo_mantener() from public, anon, authenticated;

-- Cada noche a las 03:25 (hora UTC), diez minutos después de crear las sesiones nuevas.
select cron.schedule(
  'mantener-demo',
  '25 3 * * *',
  $$select public.demo_mantener()$$
);
