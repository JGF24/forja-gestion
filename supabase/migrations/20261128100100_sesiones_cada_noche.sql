-- Tarea programada: cada noche, a las 03:15 (hora UTC), se crean las sesiones
-- que falten para tener siempre dos semanas de horario por delante.
-- pg_cron es la extensión de Supabase para ejecutar SQL de forma periódica.
create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'generar-sesiones',
  '15 3 * * *',
  $$select public.generar_sesiones(14)$$
);
