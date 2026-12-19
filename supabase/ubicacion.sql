
-- =====================================================================
-- Ubicación de entrega (obligatoria en exprés)
-- El cliente la da con el GPS o eligiendo el punto en un mapa.
-- Se borra a los 90 días, igual que el teléfono y la dirección.
-- Correr DESPUÉS de pago.sql.
-- =====================================================================
alter table public.pedidos add column if not exists lat double precision;
alter table public.pedidos add column if not exists lng double precision;
do $$ begin
  -- Solo puntos dentro de Costa Rica.
  alter table public.pedidos add constraint pedidos_ubicacion_cr check (
    (lat is null and lng is null) or (lat between 8.0 and 11.3 and lng between -86.0 and -82.5));
exception when duplicate_object then null; end $$;

drop function if exists public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer);
create or replace function public.crear_pedido_web(
  p_items jsonb, p_cliente text default '', p_entrega text default 'recojo',
  p_direccion text default '', p_nota text default '', p_telefono text default '',
  p_pago text default '', p_paga_con integer default null,
  p_lat double precision default null, p_lng double precision default null
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare v_pedido uuid; v_numero bigint; v_hash text; v_tel text; v_pago text;
begin
  if not (select pedidos_web from ajustes where id = 1) then
    raise exception 'Los pedidos por la página están pausados en este momento.';
  end if;
  if p_entrega not in ('recojo', 'expres') then raise exception 'Forma de entrega no válida.'; end if;
  v_tel := tel_cr(p_telefono);
  if v_tel is null then raise exception 'Escribí un teléfono de 8 dígitos.'; end if;
  v_pago := nullif(trim(coalesce(p_pago, '')), '');
  if v_pago is not null and v_pago not in ('efectivo', 'sinpe', 'tarjeta') then
    raise exception 'Método de pago no válido.';
  end if;
  if v_pago = 'tarjeta' and p_entrega = 'expres' then
    raise exception 'En servicio exprés se paga en efectivo o SINPE.';
  end if;
  if p_paga_con is not null and (v_pago is distinct from 'efectivo' or p_entrega <> 'expres' or p_paga_con not between 0 and 500000) then
    raise exception 'Monto de efectivo no válido.';
  end if;
  if p_entrega = 'expres' and (p_lat is null or p_lng is null) then
    raise exception 'Marcá la ubicación de entrega para el servicio exprés.';
  end if;
  if p_lat is not null and not (p_lat between 8.0 and 11.3 and p_lng between -86.0 and -82.5) then
    raise exception 'La ubicación de entrega no es válida.';
  end if;

  v_hash := md5(ip_cliente() || 'la-birrieria');
  if (select count(*) from pedidos where origen_hash = v_hash and creado > now() - interval '10 minutes') >= 5 then
    raise exception 'Demasiados pedidos seguidos. Escribinos por WhatsApp.';
  end if;
  if (select count(*) from pedidos where origen = 'web' and creado > now() - interval '10 minutes') >= 40 then
    raise exception 'Estamos recibiendo muchos pedidos. Escribinos por WhatsApp al 7151-2453.';
  end if;

  insert into pedidos (origen, estado, entrega, cliente, telefono, direccion, nota, origen_hash, metodo_pago, paga_con, lat, lng)
  values ('web', 'por_confirmar', p_entrega, left(trim(coalesce(p_cliente, '')), 60), v_tel,
          case when p_entrega = 'expres' then left(trim(coalesce(p_direccion, '')), 240) else '' end,
          left(trim(coalesce(p_nota, '')), 240), v_hash, v_pago, p_paga_con,
          case when p_entrega = 'expres' then round(p_lat::numeric, 6)::double precision end,
          case when p_entrega = 'expres' then round(p_lng::numeric, 6)::double precision end)
  returning id, pedidos.numero into v_pedido, v_numero;
  perform agregar_items_interno(v_pedido, p_items);
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;
revoke all on function public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer, double precision, double precision) from public;
grant execute on function public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer, double precision, double precision) to anon, authenticated;

-- La limpieza de los 90 días ahora también borra la ubicación.
create or replace function public.expirar_sin_confirmar() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not es_personal() then return 0; end if;
  update pedidos set estado = 'no_confirmado'
  where estado = 'por_confirmar' and creado < now() - interval '30 minutes';
  get diagnostics n = row_count;
  update pedidos set telefono = '', direccion = '', origen_hash = null, lat = null, lng = null
  where creado < now() - interval '90 days'
    and (telefono <> '' or direccion <> '' or origen_hash is not null or lat is not null);
  return n;
end $$;
revoke all on function public.expirar_sin_confirmar() from public, anon;
grant execute on function public.expirar_sin_confirmar() to authenticated;
