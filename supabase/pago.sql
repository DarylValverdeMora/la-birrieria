
-- =====================================================================
-- Método de pago desde la página
-- El cliente elige cómo paga (y con cuánto, si es efectivo) al hacer el pedido.
-- En exprés no se acepta tarjeta: el repartidor no lleva datáfono.
-- Correr DESPUÉS de seguridad.sql y advisor.sql.
-- =====================================================================
alter table public.pedidos add column if not exists paga_con integer check (paga_con is null or paga_con between 0 and 500000);

drop function if exists public.crear_pedido_web(jsonb, text, text, text, text, text);
create or replace function public.crear_pedido_web(
  p_items jsonb, p_cliente text default '', p_entrega text default 'recojo',
  p_direccion text default '', p_nota text default '', p_telefono text default '',
  p_pago text default '', p_paga_con integer default null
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
  if p_paga_con is not null and (v_pago is distinct from 'efectivo' or p_paga_con not between 0 and 500000) then
    raise exception 'Monto de efectivo no válido.';
  end if;

  v_hash := md5(ip_cliente() || 'la-birrieria');
  if (select count(*) from pedidos where origen_hash = v_hash and creado > now() - interval '10 minutes') >= 5 then
    raise exception 'Demasiados pedidos seguidos. Escribinos por WhatsApp.';
  end if;
  if (select count(*) from pedidos where origen = 'web' and creado > now() - interval '10 minutes') >= 40 then
    raise exception 'Estamos recibiendo muchos pedidos. Escribinos por WhatsApp al 7151-2453.';
  end if;

  insert into pedidos (origen, estado, entrega, cliente, telefono, direccion, nota, origen_hash, metodo_pago, paga_con)
  values ('web', 'por_confirmar', p_entrega, left(trim(coalesce(p_cliente, '')), 60), v_tel,
          case when p_entrega = 'expres' then left(trim(coalesce(p_direccion, '')), 240) else '' end,
          left(trim(coalesce(p_nota, '')), 240), v_hash, v_pago, p_paga_con)
  returning id, pedidos.numero into v_pedido, v_numero;
  perform agregar_items_interno(v_pedido, p_items);
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;
revoke all on function public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer) from public;
grant execute on function public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer) to anon, authenticated;
