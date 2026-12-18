
-- =====================================================================
-- Seguridad · endurecimiento antes de la entrega
-- Correr DESPUÉS de etapa4.sql. Se puede volver a correr sin problema.
-- =====================================================================

-- 1) Permisos mínimos por tabla (segunda capa, además de las reglas RLS).
--    Nadie anónimo lee pedidos ni personal; el personal solo puede cambiar
--    estado, envío y pago de un pedido (no precios, cliente ni teléfono).
revoke all on public.pedidos, public.pedido_items, public.perfiles, public.menu, public.ajustes from anon, authenticated;
grant select on public.menu, public.ajustes to anon, authenticated;
grant select on public.pedidos, public.pedido_items, public.perfiles to authenticated;
grant update (estado, ajuste, metodo_pago, pagado) on public.pedidos to authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- Las funciones nuevas no quedan abiertas por defecto.
alter default privileges in schema public revoke execute on functions from anon;
revoke execute on function public.tocar_actualizado() from public, anon, authenticated;

-- 2) El envío no puede ser negativo (evita "descuentos" escondidos).
do $$ begin
  alter table public.pedidos add constraint pedidos_ajuste_rango check (ajuste between 0 and 30000);
exception when duplicate_object then null; end $$;

-- 3) Pedido web con límite antispam más difícil de engañar:
--    usa la IP que pone la red de Supabase (no la que manda el navegador)
--    y un tope general de pedidos por cada 10 minutos.
create or replace function public.ip_cliente() returns text
language sql stable as $$
  with h as (select nullif(current_setting('request.headers', true), '')::json j)
  select coalesce(
    nullif(j ->> 'cf-connecting-ip', ''),
    nullif(j ->> 'x-real-ip', ''),
    nullif(trim((string_to_array(j ->> 'x-forwarded-for', ','))[array_length(string_to_array(j ->> 'x-forwarded-for', ','), 1)]), ''),
    'sin-ip')
  from h;
$$;
revoke execute on function public.ip_cliente() from public, anon, authenticated;

create or replace function public.crear_pedido_web(
  p_items jsonb, p_cliente text default '', p_entrega text default 'recojo',
  p_direccion text default '', p_nota text default '', p_telefono text default ''
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare v_pedido uuid; v_numero bigint; v_hash text; v_tel text;
begin
  if not (select pedidos_web from ajustes where id = 1) then
    raise exception 'Los pedidos por la página están pausados en este momento.';
  end if;
  if p_entrega not in ('recojo', 'expres') then raise exception 'Forma de entrega no válida.'; end if;
  v_tel := tel_cr(p_telefono);
  if v_tel is null then raise exception 'Escribí un teléfono de 8 dígitos.'; end if;

  v_hash := md5(ip_cliente() || 'la-birrieria');
  if (select count(*) from pedidos where origen_hash = v_hash and creado > now() - interval '10 minutes') >= 5 then
    raise exception 'Demasiados pedidos seguidos. Escribinos por WhatsApp.';
  end if;
  if (select count(*) from pedidos where origen = 'web' and creado > now() - interval '10 minutes') >= 40 then
    raise exception 'Estamos recibiendo muchos pedidos. Escribinos por WhatsApp al 7151-2453.';
  end if;

  insert into pedidos (origen, estado, entrega, cliente, telefono, direccion, nota, origen_hash)
  values ('web', 'por_confirmar', p_entrega, left(trim(coalesce(p_cliente, '')), 60), v_tel,
          case when p_entrega = 'expres' then left(trim(coalesce(p_direccion, '')), 240) else '' end,
          left(trim(coalesce(p_nota, '')), 240), v_hash)
  returning id, pedidos.numero into v_pedido, v_numero;
  perform agregar_items_interno(v_pedido, p_items);
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;
revoke all on function public.crear_pedido_web(jsonb, text, text, text, text, text) from public;
grant execute on function public.crear_pedido_web(jsonb, text, text, text, text, text) to anon, authenticated;

-- 4) Privacidad (Ley 8968): teléfono, dirección y huella de conexión se borran
--    a los 90 días. Los totales quedan para el historial de ventas.
create or replace function public.expirar_sin_confirmar() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not es_personal() then return 0; end if;
  update pedidos set estado = 'no_confirmado'
  where estado = 'por_confirmar' and creado < now() - interval '30 minutes';
  get diagnostics n = row_count;
  update pedidos set telefono = '', direccion = '', origen_hash = null
  where creado < now() - interval '90 days' and (telefono <> '' or direccion <> '' or origen_hash is not null);
  return n;
end $$;
revoke all on function public.expirar_sin_confirmar() from public, anon;
grant execute on function public.expirar_sin_confirmar() to authenticated;
