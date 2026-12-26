-- =====================================================================
-- Pedidos web solo en horario: todos los días de 11 a.m. a 11 p.m., hora de Costa Rica.
-- Se revisa con el reloj de la base, no con el del cliente. Los pedidos que toma
-- el personal en el panel (comer aquí / para llevar) no se bloquean nunca.
-- Va en un trigger para no depender de qué versión de crear_pedido_web esté puesta.
-- Correr DESPUÉS de comprobante.sql.
-- Se puede volver a correr sin problema.
-- =====================================================================

-- Si cambia el horario, cambiarlo aquí y en js/data.js (negocio.horario).
-- Hay 5 minutos de gracia después del cierre, para quien tocó "Enviar" justo antes de las 11 p.m.
create or replace function public.web_en_horario(p_momento timestamptz default now()) returns boolean
language sql stable set search_path = public as $$
  select (p_momento at time zone 'America/Costa_Rica')::time >= time '11:00'
     and (p_momento at time zone 'America/Costa_Rica')::time <  time '23:05';
$$;
revoke all on function public.web_en_horario(timestamptz) from public, anon, authenticated;

create or replace function public.exigir_horario_web() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not web_en_horario() then
    -- La página reconoce el rechazo por el hint "cerrado".
    raise exception 'Ahora estamos cerrados. Recibimos pedidos todos los días de 11 a.m. a 11 p.m.' using hint = 'cerrado';
  end if;
  return new;
end $$;
revoke all on function public.exigir_horario_web() from public, anon, authenticated;

drop trigger if exists pedidos_web_en_horario on public.pedidos;
create trigger pedidos_web_en_horario before insert on public.pedidos
  for each row when (new.origen = 'web') execute function public.exigir_horario_web();
