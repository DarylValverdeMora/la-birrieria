
-- =====================================================================
-- Comprobante de SINPE Móvil (obligatorio en pedidos web para recoger que pagan con SINPE)
-- En exprés no se pide: el total se confirma por WhatsApp y el cliente paga después.
-- El cliente adjunta la foto o el PDF; el personal lo revisa en el panel y lo
-- marca como verificado o rechazado. Los archivos son PRIVADOS: solo el personal
-- con sesión puede abrirlos, y se borran a los 90 días.
-- Correr DESPUÉS de ubicacion.sql.
-- Se puede volver a correr sin problema.
-- =====================================================================

-- ---------- Datos en el pedido ----------
alter table public.pedidos add column if not exists comprobante text;             -- nombre del archivo
alter table public.pedidos add column if not exists comprobante_estado text
  check (comprobante_estado in ('pendiente', 'verificado', 'rechazado'));
alter table public.pedidos add column if not exists comprobante_monto integer;    -- total que debía cubrir al pedir
alter table public.pedidos add column if not exists comprobante_por uuid references auth.users on delete set null;
alter table public.pedidos add column if not exists comprobante_revisado timestamptz;
-- Un archivo sirve para un solo pedido.
create unique index if not exists pedidos_comprobante_idx on public.pedidos (comprobante) where comprobante is not null;

-- ---------- Bodega privada de archivos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Nombre al azar (uuid) y tope de archivos por cada 10 minutos, para frenar abusos.
create or replace function public.puede_subir_comprobante(p_nombre text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_nombre ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$'
    and (select pedidos_web from ajustes where id = 1)
    and (select count(*) from storage.objects
         where bucket_id = 'comprobantes' and created_at > now() - interval '10 minutes') < 60;
$$;
revoke all on function public.puede_subir_comprobante(text) from public;
grant execute on function public.puede_subir_comprobante(text) to anon, authenticated;

-- Vencido = tiene más de un día y ningún pedido lo usa (nunca se envió, o ya pasaron los 90 días).
create or replace function public.comprobante_vencido(p_nombre text) returns boolean
language sql stable security definer set search_path = public as $$
  select es_personal()
    and exists (select 1 from storage.objects where bucket_id = 'comprobantes' and name = p_nombre
                and created_at < now() - interval '1 day')
    and not exists (select 1 from pedidos where comprobante = p_nombre);
$$;
revoke all on function public.comprobante_vencido(text) from public, anon;
grant execute on function public.comprobante_vencido(text) to authenticated;

drop policy if exists "comprobantes: subir" on storage.objects;
create policy "comprobantes: subir" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'comprobantes' and public.puede_subir_comprobante(name));
drop policy if exists "comprobantes: ver el personal" on storage.objects;
create policy "comprobantes: ver el personal" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and public.es_personal());
drop policy if exists "comprobantes: borrar vencidos" on storage.objects;
create policy "comprobantes: borrar vencidos" on storage.objects for delete to authenticated
  using (bucket_id = 'comprobantes' and public.comprobante_vencido(name));

-- El panel pide esta lista y borra los archivos (Supabase no deja borrarlos desde SQL).
create or replace function public.comprobantes_vencidos() returns setof text
language sql stable security definer set search_path = public as $$
  select o.name from storage.objects o
  where es_personal() and o.bucket_id = 'comprobantes' and o.created_at < now() - interval '1 day'
    and not exists (select 1 from pedidos p where p.comprobante = o.name)
  order by o.created_at limit 100;
$$;
revoke all on function public.comprobantes_vencidos() from public, anon;
grant execute on function public.comprobantes_vencidos() to authenticated;

-- ---------- Crear pedido desde la página ----------
drop function if exists public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer, double precision, double precision);
create or replace function public.crear_pedido_web(
  p_items jsonb, p_cliente text default '', p_entrega text default 'recojo',
  p_direccion text default '', p_nota text default '', p_telefono text default '',
  p_pago text default '', p_paga_con integer default null,
  p_lat double precision default null, p_lng double precision default null,
  p_comprobante text default null
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare v_pedido uuid; v_numero bigint; v_hash text; v_tel text; v_pago text; v_comp text;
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

  v_comp := nullif(trim(coalesce(p_comprobante, '')), '');
  if v_pago is distinct from 'sinpe' and v_comp is not null then
    raise exception 'El comprobante es solo para pagos con SINPE Móvil.';
  end if;
  if v_pago = 'sinpe' and (p_entrega = 'recojo' or v_comp is not null) then
    if v_comp is null then raise exception 'Adjuntá el comprobante del SINPE Móvil.'; end if;
    -- Reintento tras un corte de internet: el pedido ya entró, se devuelve el mismo número.
    return query select p.numero, p.subtotal from pedidos p
      where p.comprobante = v_comp and p.telefono = v_tel and p.origen_hash = v_hash;
    if found then return; end if;
    if exists (select 1 from pedidos p where p.comprobante = v_comp) then
      raise exception 'Ese comprobante ya se usó en otro pedido.';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes' and o.name = v_comp
                   and o.created_at > now() - interval '2 hours') then
      raise exception 'No encontramos tu comprobante. Adjuntalo otra vez.';
    end if;
  end if;

  if (select count(*) from pedidos where origen_hash = v_hash and creado > now() - interval '10 minutes') >= 5 then
    raise exception 'Demasiados pedidos seguidos. Escribinos por WhatsApp.';
  end if;
  if (select count(*) from pedidos where origen = 'web' and creado > now() - interval '10 minutes') >= 40 then
    raise exception 'Estamos recibiendo muchos pedidos. Escribinos por WhatsApp al 7151-2453.';
  end if;

  insert into pedidos (origen, estado, entrega, cliente, telefono, direccion, nota, origen_hash, metodo_pago, paga_con, lat, lng,
                       comprobante, comprobante_estado)
  values ('web', 'por_confirmar', p_entrega, left(trim(coalesce(p_cliente, '')), 60), v_tel,
          case when p_entrega = 'expres' then left(trim(coalesce(p_direccion, '')), 240) else '' end,
          left(trim(coalesce(p_nota, '')), 240), v_hash, v_pago, p_paga_con,
          case when p_entrega = 'expres' then round(p_lat::numeric, 6)::double precision end,
          case when p_entrega = 'expres' then round(p_lng::numeric, 6)::double precision end,
          v_comp, case when v_comp is not null then 'pendiente' end)
  returning id, pedidos.numero into v_pedido, v_numero;
  perform agregar_items_interno(v_pedido, p_items);
  update pedidos p set comprobante_monto = p.subtotal where p.id = v_pedido and v_comp is not null;
  return query select v_numero, p.subtotal from pedidos p where p.id = v_pedido;
end $$;
revoke all on function public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer, double precision, double precision, text) from public;
grant execute on function public.crear_pedido_web(jsonb, text, text, text, text, text, text, integer, double precision, double precision, text) to anon, authenticated;

-- ---------- Revisar el comprobante (personal) ----------
-- Queda guardado quién lo revisó y cuándo.
create or replace function public.revisar_comprobante(p_pedido uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_personal() then raise exception 'Sin permiso.'; end if;
  if p_ok is null then raise exception 'Falta el resultado de la revisión.'; end if;
  update pedidos set comprobante_estado = case when p_ok then 'verificado' else 'rechazado' end,
    comprobante_por = auth.uid(), comprobante_revisado = now()
  where id = p_pedido and comprobante is not null;
  if not found then raise exception 'Ese pedido no tiene comprobante.'; end if;
end $$;
revoke all on function public.revisar_comprobante(uuid, boolean) from public, anon;
grant execute on function public.revisar_comprobante(uuid, boolean) to authenticated;

-- ---------- Limpieza ----------
-- Un pedido con comprobante no se archiva solo a los 30 minutos: puede estar ya pagado.
-- (Si lo rechazaron, sí.) A los 90 días se suelta el archivo para que el panel lo borre.
create or replace function public.expirar_sin_confirmar() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not es_personal() then return 0; end if;
  update pedidos set estado = 'no_confirmado'
  where estado = 'por_confirmar' and creado < now() - interval '30 minutes'
    and (comprobante is null or comprobante_estado = 'rechazado');
  get diagnostics n = row_count;
  update pedidos set telefono = '', direccion = '', origen_hash = null, lat = null, lng = null, comprobante = null
  where creado < now() - interval '90 days'
    and (telefono <> '' or direccion <> '' or origen_hash is not null or lat is not null or comprobante is not null);
  return n;
end $$;
revoke all on function public.expirar_sin_confirmar() from public, anon;
grant execute on function public.expirar_sin_confirmar() to authenticated;
