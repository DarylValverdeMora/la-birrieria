
-- =====================================================================
-- Etapa 3b · Teléfono del cliente y pedidos web sin confirmar
-- =====================================================================
alter table public.pedidos add column if not exists telefono text not null default '';

-- Normaliza un teléfono de Costa Rica a 8 dígitos (acepta +506, espacios y guiones).
create or replace function public.tel_cr(p text) returns text
language sql immutable as $$
  select case
    when length(d) = 11 and left(d, 3) = '506' then right(d, 8)
    when length(d) = 8 then d
    else null end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x;
$$;

-- Pedido web: ahora con teléfono obligatorio.
drop function if exists public.crear_pedido_web(jsonb, text, text, text, text);
create or replace function public.crear_pedido_web(
  p_items     jsonb,
  p_cliente   text default '',
  p_entrega   text default 'recojo',
  p_direccion text default '',
  p_nota      text default '',
  p_telefono  text default ''
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare
  v_pedido uuid; v_numero bigint; v_hash text; v_headers json; v_tel text;
begin
  if p_entrega not in ('recojo', 'expres') then raise exception 'Forma de entrega no válida.'; end if;
  v_tel := tel_cr(p_telefono);
  if v_tel is null then raise exception 'Escribí un teléfono de 8 dígitos.'; end if;

  v_headers := nullif(current_setting('request.headers', true), '')::json;
  v_hash := md5(coalesce(split_part(v_headers ->> 'x-forwarded-for', ',', 1), 'sin-ip') || 'la-birrieria');
  if (select count(*) from pedidos where origen_hash = v_hash and creado > now() - interval '10 minutes') >= 5 then
    raise exception 'Demasiados pedidos seguidos. Escribinos por WhatsApp.';
  end if;

  insert into pedidos (origen, estado, entrega, cliente, telefono, direccion, nota, origen_hash)
  values ('web', 'por_confirmar', p_entrega,
          left(trim(coalesce(p_cliente, '')), 60), v_tel,
          case when p_entrega = 'expres' then left(trim(coalesce(p_direccion, '')), 240) else '' end,
          left(trim(coalesce(p_nota, '')), 240), v_hash)
  returning id, pedidos.numero into v_pedido, v_numero;

  perform agregar_items_interno(v_pedido, p_items);
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;
revoke all on function public.crear_pedido_web(jsonb, text, text, text, text, text) from public;
grant execute on function public.crear_pedido_web(jsonb, text, text, text, text, text) to anon, authenticated;

-- Pedido en el local: teléfono opcional.
drop function if exists public.crear_pedido_local(text, text, jsonb, text);
create or replace function public.crear_pedido_local(
  p_origen text, p_cliente text, p_items jsonb, p_nota text default '', p_telefono text default ''
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare v_pedido uuid; v_numero bigint;
begin
  if not es_personal() then raise exception 'Sin permiso.'; end if;
  if p_origen not in ('local', 'llevar') then raise exception 'Elegí comer aquí o para llevar.'; end if;
  if trim(coalesce(p_cliente, '')) = '' then raise exception 'Falta el nombre del cliente.'; end if;
  if coalesce(trim(p_telefono), '') <> '' and tel_cr(p_telefono) is null then
    raise exception 'El teléfono debe tener 8 dígitos.';
  end if;
  insert into pedidos (origen, estado, cliente, telefono, nota, creado_por)
  values (p_origen, 'nuevo', left(trim(p_cliente), 60), coalesce(tel_cr(p_telefono), ''),
          left(trim(coalesce(p_nota, '')), 240), auth.uid())
  returning id, pedidos.numero into v_pedido, v_numero;
  perform agregar_items_interno(v_pedido, p_items);
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;
revoke all on function public.crear_pedido_local(text, text, jsonb, text, text) from public, anon;
grant execute on function public.crear_pedido_local(text, text, jsonb, text, text) to authenticated;

-- Pedidos web sin confirmar por más de 30 minutos pasan solos a "No confirmado".
-- La llama el panel cada vez que actualiza la lista.
create or replace function public.expirar_sin_confirmar() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not es_personal() then return 0; end if;
  update pedidos set estado = 'no_confirmado'
  where estado = 'por_confirmar' and creado < now() - interval '30 minutes';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.expirar_sin_confirmar() from public, anon;
grant execute on function public.expirar_sin_confirmar() to authenticated;
