-- Forja Gestión · Fase 1: planes, perfiles, roles y seguridad
-- Se ejecuta una sola vez en la base de datos de Supabase.

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.rol as enum ('socio', 'entrenador', 'admin');
create type public.estado_socio as enum ('activo', 'pausado', 'baja');

-- ---------------------------------------------------------------------------
-- Planes del gimnasio
-- ---------------------------------------------------------------------------
create table public.planes (
  id smallint generated always as identity primary key,
  nombre text not null unique,
  precio_mensual numeric(6, 2) not null check (precio_mensual >= 0),
  descripcion text not null default '',
  activo boolean not null default true
);

insert into public.planes (nombre, precio_mensual, descripcion) values
  ('Básico', 29, 'Sala de 6:00 a 23:00'),
  ('Premium', 45, 'Acceso 24/7, clases colectivas y wellness'),
  ('Élite', 79, 'Todo lo de Premium, entrenador personal y nutrición');

-- ---------------------------------------------------------------------------
-- Perfiles: una fila por cada usuario registrado (auth.users)
-- ---------------------------------------------------------------------------
create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null default '' check (char_length(nombre) <= 80),
  email text not null default '',
  telefono text not null default '' check (char_length(telefono) <= 20),
  rol public.rol not null default 'socio',
  estado public.estado_socio not null default 'activo',
  plan_id smallint references public.planes (id) on delete set null,
  fecha_alta timestamptz not null default now()
);

create index perfiles_rol_idx on public.perfiles (rol);
create index perfiles_plan_idx on public.perfiles (plan_id);

-- ---------------------------------------------------------------------------
-- Funciones de apoyo
-- ---------------------------------------------------------------------------

-- Rol del usuario que hace la consulta. "security definer" para que las
-- políticas de perfiles puedan usarla sin entrar en un bucle.
create function public.mi_rol()
returns public.rol
language sql
stable
security definer
set search_path = ''
as $$
  select rol from public.perfiles where id = (select auth.uid());
$$;

revoke all on function public.mi_rol() from public, anon;
grant execute on function public.mi_rol() to authenticated;

-- Al registrarse alguien, se crea su perfil. El primer usuario de todos es el
-- administrador del gimnasio; el resto entran como socios.
create function public.crear_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.perfiles (id, nombre, email, rol)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'nombre', ''), 80),
    coalesce(new.email, ''),
    case when exists (select 1 from public.perfiles) then 'socio'::public.rol else 'admin'::public.rol end
  );
  return new;
end;
$$;

revoke all on function public.crear_perfil() from public, anon, authenticated;

create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil();

-- Solo un administrador puede cambiar el rol, el estado, el plan o el email de
-- un perfil. Un socio puede cambiar su nombre y su teléfono, nada más.
create function public.proteger_perfil()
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

revoke all on function public.proteger_perfil() from public, anon, authenticated;

create trigger antes_de_actualizar_perfil
  before update on public.perfiles
  for each row execute function public.proteger_perfil();

-- ---------------------------------------------------------------------------
-- Seguridad por filas (RLS): quién puede leer y escribir cada fila
-- ---------------------------------------------------------------------------
alter table public.planes enable row level security;
alter table public.perfiles enable row level security;

-- Planes: cualquiera los puede ver (salen en la web pública); solo el admin los cambia.
create policy "Cualquiera ve los planes"
  on public.planes for select
  to anon, authenticated
  using (true);

create policy "El admin gestiona los planes"
  on public.planes for all
  to authenticated
  using ((select public.mi_rol()) = 'admin')
  with check ((select public.mi_rol()) = 'admin');

-- Perfiles: cada uno ve el suyo; entrenadores y admin ven todos.
create policy "Cada uno ve su perfil y el equipo ve todos"
  on public.perfiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or (select public.mi_rol()) in ('entrenador', 'admin')
  );

-- Cada uno edita su perfil (el trigger limita qué campos); el admin edita todos.
create policy "Cada uno edita su perfil y el admin todos"
  on public.perfiles for update
  to authenticated
  using (id = (select auth.uid()) or (select public.mi_rol()) = 'admin')
  with check (id = (select auth.uid()) or (select public.mi_rol()) = 'admin');

-- No hay políticas de insert ni delete: los perfiles los crea el trigger y se
-- borran al borrar el usuario.

grant select on public.planes to anon, authenticated;
grant insert, update, delete on public.planes to authenticated;
grant select, update on public.perfiles to authenticated;
