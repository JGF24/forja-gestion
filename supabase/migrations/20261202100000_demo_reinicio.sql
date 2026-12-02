-- ---------------------------------------------------------------------------
-- La cuenta de socio de la demo pública vuelve sola a su estado inicial
-- ---------------------------------------------------------------------------
-- Esa cuenta la usa cualquiera que visita la demo. Si un visitante prueba el
-- pago (con la tarjeta de prueba) y elige el plan Básico, que no incluye
-- clases, el siguiente visitante se encuentra una cuenta que no puede reservar.
--
-- Estado inicial: plan Premium, sin suscripción y sin pagos.
--
-- Dos caminos la devuelven ahí:
--  · la web, al entrar alguien en la demo, si la suscripción lleva un rato
--    puesta: la cancela en Stripe y llama a demo_reiniciar_socio();
--  · el aviso de Stripe de que la suscripción ha terminado, que pasa por
--    sincronizar_suscripcion().

create function public.demo_reiniciar_socio()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_socio uuid;
begin
  select id into v_socio from public.perfiles where demo and email = 'socio@acceso.forjagym.test';
  if not found then
    return;
  end if;

  delete from public.suscripciones where socio_id = v_socio;
  delete from public.pagos where socio_id = v_socio;
  update public.perfiles
     set plan_id = (select id from public.planes where nombre = 'Premium'), estado = 'activo'
   where id = v_socio;
end;
$$;

revoke all on function public.demo_reiniciar_socio() from public, anon, authenticated;
grant execute on function public.demo_reiniciar_socio() to service_role;

-- La misma función de antes, con un paso más al final para la cuenta de la demo.
create or replace function public.sincronizar_suscripcion(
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

    -- La cuenta de la demo pública no se queda sin plan: vuelve al de siempre.
    if exists (select 1 from public.perfiles where id = p_socio and demo and email = 'socio@acceso.forjagym.test') then
      delete from public.suscripciones where socio_id = p_socio;
      update public.perfiles set plan_id = (select id from public.planes where nombre = 'Premium') where id = p_socio;
    end if;
  end if;
end;
$$;
