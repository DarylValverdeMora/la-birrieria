
-- =====================================================================
-- Etapa 4 · Herramientas del dueño
-- Pausar pedidos web, resumen del día, costo de envío y edición del menú.
-- =====================================================================

-- ---------- Ajustes generales (una sola fila) ----------
create table if not exists public.ajustes (
  id            integer primary key default 1 check (id = 1),
  pedidos_web   boolean not null default true,
  mensaje_pausa text not null default 'En este momento no estamos recibiendo pedidos por la página. Escribinos por WhatsApp al 7151-2453.',
  actualizado   timestamptz not null default now()
);
insert into public.ajustes (id) values (1) on conflict (id) do nothing;
alter table public.ajustes enable row level security;
drop policy if exists "ajustes visibles" on public.ajustes;
create policy "ajustes visibles" on public.ajustes for select using (true);
grant select on public.ajustes to anon, authenticated;

create or replace function public.pausar_pedidos_web(p_abierto boolean, p_mensaje text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo el administrador puede pausar los pedidos.'; end if;
  update ajustes set pedidos_web = p_abierto,
    mensaje_pausa = coalesce(nullif(trim(p_mensaje), ''), mensaje_pausa),
    actualizado = now()
  where id = 1;
end $$;
revoke all on function public.pausar_pedidos_web(boolean, text) from public, anon;
grant execute on function public.pausar_pedidos_web(boolean, text) to authenticated;

-- El pedido web respeta la pausa (mismo cuerpo que etapa 3b, con la revisión al inicio).
create or replace function public.crear_pedido_web(
  p_items jsonb, p_cliente text default '', p_entrega text default 'recojo',
  p_direccion text default '', p_nota text default '', p_telefono text default ''
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare v_pedido uuid; v_numero bigint; v_hash text; v_headers json; v_tel text;
begin
  if not (select pedidos_web from ajustes where id = 1) then
    raise exception 'Los pedidos por la página están pausados en este momento.';
  end if;
  if p_entrega not in ('recojo', 'expres') then raise exception 'Forma de entrega no válida.'; end if;
  v_tel := tel_cr(p_telefono);
  if v_tel is null then raise exception 'Escribí un teléfono de 8 dígitos.'; end if;
  v_headers := nullif(current_setting('request.headers', true), '')::json;
  v_hash := md5(coalesce(split_part(v_headers ->> 'x-forwarded-for', ',', 1), 'sin-ip') || 'la-birrieria');
  if (select count(*) from pedidos where origen_hash = v_hash and creado > now() - interval '10 minutes') >= 5 then
    raise exception 'Demasiados pedidos seguidos. Escribinos por WhatsApp.';
  end if;
  insert into pedidos (origen, estado, entrega, cliente, telefono, direccion, nota, origen_hash)
  values ('web', 'por_confirmar', p_entrega, left(trim(coalesce(p_cliente, '')), 60), v_tel,
          case when p_entrega = 'expres' then left(trim(coalesce(p_direccion, '')), 240) else '' end,
          left(trim(coalesce(p_nota, '')), 240), v_hash)
  returning id, pedidos.numero into v_pedido, v_numero;
  perform agregar_items_interno(v_pedido, p_items);
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;

-- ---------- Resumen del día (solo administrador) ----------
create or replace function public.resumen_dia(p_dia date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_dia date; v_desde timestamptz; v_hasta timestamptz; r jsonb;
begin
  if not es_admin() then raise exception 'Solo el administrador puede ver el resumen.'; end if;
  v_dia := coalesce(p_dia, (now() at time zone 'America/Costa_Rica')::date);
  v_desde := v_dia::timestamp at time zone 'America/Costa_Rica';
  v_hasta := (v_dia + 1)::timestamp at time zone 'America/Costa_Rica';
  with p as (select * from pedidos where creado >= v_desde and creado < v_hasta),
       e as (select * from p where estado = 'entregado')
  select jsonb_build_object(
    'dia', v_dia,
    'entregados', (select count(*) from e),
    'ventas', (select coalesce(sum(total), 0) from e),
    'ticket_promedio', (select coalesce(round(avg(total)), 0) from e),
    'por_metodo', (select coalesce(jsonb_object_agg(m, t), '{}') from
                    (select coalesce(metodo_pago, 'sin_marcar') m, sum(total) t from e group by 1) x),
    'por_origen', (select coalesce(jsonb_object_agg(origen, n), '{}') from
                    (select origen, count(*) n from e group by 1) x),
    'abiertos', (select count(*) from p where estado in ('por_confirmar', 'nuevo', 'preparando', 'listo')),
    'no_confirmados', (select count(*) from p where estado = 'no_confirmado'),
    'cancelados', (select count(*) from p where estado = 'cancelado'),
    'top', (select coalesce(jsonb_agg(t order by cant desc, monto desc), '[]') from (
              select i.nombre || case when i.variante <> '' then ' ' || i.variante else '' end as nombre,
                     sum(i.cantidad) cant, sum(i.cantidad * i.precio) monto
              from pedido_items i join e on e.id = i.pedido_id
              group by 1 order by 2 desc, 3 desc limit 8) t)
  ) into r;
  return r;
end $$;
revoke all on function public.resumen_dia(date) from public, anon;
grant execute on function public.resumen_dia(date) to authenticated;

-- ---------- Menú: quién lo edita ----------
-- Solo las cuentas marcadas con edita_menu (la de limboh) pueden cambiar precios y agotados.
alter table public.perfiles add column if not exists edita_menu boolean not null default false;

create or replace function public.actualizar_menu(p_id text, p_precio integer, p_disponible boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and edita_menu) then
    raise exception 'Esta cuenta no puede editar el menú.';
  end if;
  if p_precio is null or p_precio < 0 or p_precio > 200000 then raise exception 'Precio no válido.'; end if;
  update menu set precio = p_precio, disponible = p_disponible where id = p_id;
  if not found then raise exception 'Ese producto no existe.'; end if;
end $$;
revoke all on function public.actualizar_menu(text, integer, boolean) from public, anon;
grant execute on function public.actualizar_menu(text, integer, boolean) to authenticated;

-- =====================================================================
-- Para darle a tu cuenta el editor de menú, cambiá el correo y corré:
-- update public.perfiles set edita_menu = true
-- where user_id = (select id from auth.users where email = 'tu-correo@ejemplo.com');
-- =====================================================================
