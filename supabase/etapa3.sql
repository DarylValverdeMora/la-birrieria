
-- =====================================================================
-- Etapa 3 · Pedidos en el local (comer aquí / para llevar)
-- Solo el personal con sesión puede usarlas. Los precios salen del menú.
-- =====================================================================
create or replace function public.agregar_items_interno(p_pedido uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_item jsonb; v_menu menu%rowtype; v_cant integer;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 60 then
    raise exception 'El pedido no tiene productos válidos.';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_menu from menu where id = v_item ->> 'id' and disponible;
    if not found then raise exception 'Producto no disponible: %', v_item ->> 'id'; end if;
    v_cant := (v_item ->> 'cantidad')::integer;
    if v_cant is null or v_cant not between 1 and 50 then raise exception 'Cantidad no válida.'; end if;
    insert into pedido_items (pedido_id, menu_id, nombre, variante, precio, cantidad, nota)
    values (p_pedido, v_menu.id, v_menu.nombre, v_menu.variante, v_menu.precio, v_cant,
            left(trim(coalesce(v_item ->> 'nota', '')), 120));
  end loop;
  update pedidos set subtotal = (select coalesce(sum(precio * cantidad), 0) from pedido_items where pedido_id = p_pedido)
  where id = p_pedido;
end $$;
revoke all on function public.agregar_items_interno(uuid, jsonb) from public, anon, authenticated;

create or replace function public.crear_pedido_local(
  p_origen text, p_cliente text, p_items jsonb, p_nota text default ''
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare v_pedido uuid; v_numero bigint;
begin
  if not es_personal() then raise exception 'Sin permiso.'; end if;
  if p_origen not in ('local', 'llevar') then raise exception 'Elegí comer aquí o para llevar.'; end if;
  if trim(coalesce(p_cliente, '')) = '' then raise exception 'Falta el nombre del cliente.'; end if;
  insert into pedidos (origen, estado, cliente, nota, creado_por)
  values (p_origen, 'nuevo', left(trim(p_cliente), 60), left(trim(coalesce(p_nota, '')), 240), auth.uid())
  returning id, pedidos.numero into v_pedido, v_numero;
  perform agregar_items_interno(v_pedido, p_items);
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;
revoke all on function public.crear_pedido_local(text, text, jsonb, text) from public, anon;
grant execute on function public.crear_pedido_local(text, text, jsonb, text) to authenticated;

-- Agregar productos a un pedido abierto (por ejemplo, otro refresco en la mesa).
create or replace function public.agregar_a_pedido(p_pedido uuid, p_items jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_estado text; v_numero bigint;
begin
  if not es_personal() then raise exception 'Sin permiso.'; end if;
  select estado, numero into v_estado, v_numero from pedidos where id = p_pedido for update;
  if not found then raise exception 'Ese pedido no existe.'; end if;
  if v_estado not in ('por_confirmar', 'nuevo', 'preparando', 'listo') then
    raise exception 'El pedido ya está cerrado.';
  end if;
  perform agregar_items_interno(p_pedido, p_items);
  if v_estado = 'listo' then update pedidos set estado = 'preparando' where id = p_pedido; end if;
  return v_numero;
end $$;
revoke all on function public.agregar_a_pedido(uuid, jsonb) from public, anon;
grant execute on function public.agregar_a_pedido(uuid, jsonb) to authenticated;
