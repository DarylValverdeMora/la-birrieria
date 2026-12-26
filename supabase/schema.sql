-- =====================================================================
-- La Birrieria · base de datos (etapa 1)
-- Pegar completo en Supabase → SQL Editor → New query → Run.
-- Se puede volver a correr sin perder pedidos: actualiza el menú y las funciones.
-- =====================================================================

-- ---------- Menú ----------
-- Lo mantiene limboh. id = item_id, o item_id|variante para los tamaños.
create table if not exists public.menu (
  id          text primary key,
  item_id     text not null,
  variante    text not null default '',
  categoria   text not null,
  nombre      text not null,
  precio      integer not null check (precio >= 0),
  disponible  boolean not null default true,
  orden       integer not null default 0
);

-- ---------- Personal (cocina y dueño) ----------
create table if not exists public.perfiles (
  user_id  uuid primary key references auth.users on delete cascade,
  nombre   text not null default '',
  rol      text not null check (rol in ('admin', 'cocina')),
  creado   timestamptz not null default now()
);

-- ---------- Pedidos ----------
create table if not exists public.pedidos (
  id           uuid primary key default gen_random_uuid(),
  numero       bigint generated always as identity (start with 100) unique,
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now(),
  origen       text not null check (origen in ('web', 'local', 'llevar')),  -- local = comer en el local
  estado       text not null default 'nuevo'
               check (estado in ('por_confirmar', 'nuevo', 'preparando', 'listo', 'entregado', 'no_confirmado', 'cancelado')),
  entrega      text check (entrega in ('recojo', 'expres')),
  cliente      text not null default '',          -- en el local se identifica al cliente por su nombre
  direccion    text not null default '',
  nota         text not null default '',
  subtotal     integer not null default 0,
  ajuste       integer not null default 0,          -- envío o cambios al confirmar por WhatsApp
  total        integer generated always as (subtotal + ajuste) stored,
  metodo_pago  text check (metodo_pago in ('efectivo', 'sinpe', 'tarjeta')),
  pagado       boolean not null default false,
  creado_por   uuid references auth.users,
  origen_hash  text                                  -- huella anónima para limitar spam
);
create index if not exists pedidos_creado_idx on public.pedidos (creado desc);
create index if not exists pedidos_estado_idx on public.pedidos (estado);

create table if not exists public.pedido_items (
  id         bigint generated always as identity primary key,
  pedido_id  uuid not null references public.pedidos on delete cascade,
  menu_id    text not null references public.menu,
  nombre     text not null,
  variante   text not null default '',
  precio     integer not null,
  cantidad   integer not null check (cantidad between 1 and 50),
  nota       text not null default '',
  creado     timestamptz not null default now()
);
create index if not exists pedido_items_pedido_idx on public.pedido_items (pedido_id);

-- ---------- Ayudantes ----------
create or replace function public.es_personal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid());
$$;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid() and rol = 'admin');
$$;

create or replace function public.tocar_actualizado() returns trigger
language plpgsql as $$ begin new.actualizado := now(); return new; end $$;
drop trigger if exists pedidos_actualizado on public.pedidos;
create trigger pedidos_actualizado before update on public.pedidos
  for each row execute function public.tocar_actualizado();

-- ---------- Seguridad (RLS) ----------
alter table public.menu         enable row level security;
alter table public.perfiles     enable row level security;
alter table public.pedidos      enable row level security;
alter table public.pedido_items enable row level security;

drop policy if exists "menu visible para todos" on public.menu;
create policy "menu visible para todos" on public.menu for select using (true);

drop policy if exists "perfil propio o admin" on public.perfiles;
create policy "perfil propio o admin" on public.perfiles for select
  using (user_id = auth.uid() or public.es_admin());

drop policy if exists "personal lee pedidos" on public.pedidos;
create policy "personal lee pedidos" on public.pedidos for select using (public.es_personal());
drop policy if exists "personal actualiza pedidos" on public.pedidos;
create policy "personal actualiza pedidos" on public.pedidos for update
  using (public.es_personal()) with check (public.es_personal());

drop policy if exists "personal lee items" on public.pedido_items;
create policy "personal lee items" on public.pedido_items for select using (public.es_personal());

-- Permisos de lectura y escritura (las reglas RLS de arriba deciden qué filas ve cada quien).
grant usage on schema public to anon, authenticated;
grant select on public.menu to anon, authenticated;
grant select on public.perfiles to authenticated;
grant select, update on public.pedidos to authenticated;
grant select on public.pedido_items to authenticated;
-- La Edge Function de usuarios (smooth-worker) maneja las cuentas del personal con service_role.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.perfiles to service_role;

-- Desde la página nadie escribe directo en las tablas: solo por la función de abajo.
revoke insert, update, delete on public.menu, public.pedidos, public.pedido_items, public.perfiles from anon;
revoke insert, delete on public.pedidos, public.pedido_items from authenticated;

-- ---------- Crear pedido desde la página ----------
-- Recalcula los precios con el menú de la base (el navegador no decide el total),
-- valida los datos y limita a 5 pedidos cada 10 minutos por conexión.
create or replace function public.crear_pedido_web(
  p_items     jsonb,
  p_cliente   text default '',
  p_entrega   text default 'recojo',
  p_direccion text default '',
  p_nota      text default ''
) returns table (numero bigint, subtotal integer)
language plpgsql security definer set search_path = public as $$
declare
  v_pedido   uuid;
  v_numero   bigint;
  v_subtotal integer := 0;
  v_item     jsonb;
  v_menu     menu%rowtype;
  v_cant     integer;
  v_hash     text;
  v_headers  json;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 40 then
    raise exception 'El pedido no tiene productos válidos.';
  end if;
  if p_entrega not in ('recojo', 'expres') then
    raise exception 'Forma de entrega no válida.';
  end if;

  v_headers := nullif(current_setting('request.headers', true), '')::json;
  v_hash := md5(coalesce(split_part(v_headers ->> 'x-forwarded-for', ',', 1), 'sin-ip') || 'la-birrieria');
  if (select count(*) from pedidos
      where origen_hash = v_hash and creado > now() - interval '10 minutes') >= 5 then
    raise exception 'Demasiados pedidos seguidos. Escribinos por WhatsApp.';
  end if;

  insert into pedidos (origen, estado, entrega, cliente, direccion, nota, origen_hash)
  values ('web', 'por_confirmar', p_entrega,
          left(trim(coalesce(p_cliente, '')), 60),
          case when p_entrega = 'expres' then left(trim(coalesce(p_direccion, '')), 240) else '' end,
          left(trim(coalesce(p_nota, '')), 240),
          v_hash)
  returning id, pedidos.numero into v_pedido, v_numero;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_menu from menu where id = v_item ->> 'id' and disponible;
    if not found then
      raise exception 'Un producto ya no está disponible: %', v_item ->> 'id';
    end if;
    v_cant := (v_item ->> 'cantidad')::integer;
    if v_cant is null or v_cant not between 1 and 50 then
      raise exception 'Cantidad no válida.';
    end if;
    insert into pedido_items (pedido_id, menu_id, nombre, variante, precio, cantidad)
    values (v_pedido, v_menu.id, v_menu.nombre, v_menu.variante, v_menu.precio, v_cant);
    v_subtotal := v_subtotal + v_menu.precio * v_cant;
  end loop;

  update pedidos set subtotal = v_subtotal where id = v_pedido;
  return query select v_numero, v_subtotal;
end $$;

revoke all on function public.crear_pedido_web(jsonb, text, text, text, text) from public;
grant execute on function public.crear_pedido_web(jsonb, text, text, text, text) to anon, authenticated;

-- ---------- Tiempo real para el panel ----------
do $$ begin
  alter publication supabase_realtime add table public.pedidos;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.pedido_items;
exception when duplicate_object then null; end $$;

-- ---------- Menú (precios del menú impreso) ----------
insert into public.menu (id, item_id, variante, categoria, nombre, precio, orden) values
  ('birriatacos|3 ×', 'birriatacos', '3 ×', 'Birriatacos', 'Birriatacos', 2900, 10),
  ('birriatacos|4 ×', 'birriatacos', '4 ×', 'Birriatacos', 'Birriatacos', 3700, 20),
  ('birriatacos|6 ×', 'birriatacos', '6 ×', 'Birriatacos', 'Birriatacos', 5500, 30),
  ('birriatacos|8 ×', 'birriatacos', '8 ×', 'Birriatacos', 'Birriatacos', 7000, 40),
  ('birriatacos|10 ×', 'birriatacos', '10 ×', 'Birriatacos', 'Birriatacos', 8500, 50),
  ('birriatacos|12 ×', 'birriatacos', '12 ×', 'Birriatacos', 'Birriatacos', 9900, 60),
  ('tacos-pollo|3 ×', 'tacos-pollo', '3 ×', 'Birriatacos', 'Tacos de pollo', 2900, 61),
  ('tacos-pollo', 'tacos-pollo', '4 ×', 'Birriatacos', 'Tacos de pollo', 3700, 62),
  ('tacos-pollo|6 ×', 'tacos-pollo', '6 ×', 'Birriatacos', 'Tacos de pollo', 5500, 63),
  ('tacos-pollo|8 ×', 'tacos-pollo', '8 ×', 'Birriatacos', 'Tacos de pollo', 7000, 64),
  ('tacos-pollo|10 ×', 'tacos-pollo', '10 ×', 'Birriatacos', 'Tacos de pollo', 8500, 65),
  ('tacos-pollo|12 ×', 'tacos-pollo', '12 ×', 'Birriatacos', 'Tacos de pollo', 9900, 66),
  ('papas-tacos', 'papas-tacos', '', 'Birriatacos', 'Adicionar papas', 990, 70),
  ('quesabirrias|4 ×', 'quesabirrias', '4 ×', 'Quesabirrias o Quesacrispys', 'Quesabirrias', 2800, 80),
  ('quesabirrias|6 ×', 'quesabirrias', '6 ×', 'Quesabirrias o Quesacrispys', 'Quesabirrias', 3800, 90),
  ('quesabirrias|8 ×', 'quesabirrias', '8 ×', 'Quesabirrias o Quesacrispys', 'Quesabirrias', 4800, 100),
  ('quesabirrias|10 ×', 'quesabirrias', '10 ×', 'Quesabirrias o Quesacrispys', 'Quesabirrias', 5800, 110),
  ('quesacrispys|4 ×', 'quesacrispys', '4 ×', 'Quesabirrias o Quesacrispys', 'Quesacrispys', 2800, 112),
  ('quesacrispys|6 ×', 'quesacrispys', '6 ×', 'Quesabirrias o Quesacrispys', 'Quesacrispys', 3800, 114),
  ('quesacrispys|8 ×', 'quesacrispys', '8 ×', 'Quesabirrias o Quesacrispys', 'Quesacrispys', 4800, 116),
  ('quesacrispys|10 ×', 'quesacrispys', '10 ×', 'Quesabirrias o Quesacrispys', 'Quesacrispys', 5800, 118),
  ('papas-quesas', 'papas-quesas', '', 'Quesabirrias o Quesacrispys', 'Adicionar papas', 990, 120),
  ('birriaramen', 'birriaramen', '', 'Antojos con birria', 'Birriaramen', 3500, 130),
  ('platanos-goat', 'platanos-goat', '', 'Antojos con birria', 'Plátanos GOAT', 3500, 140),
  ('birriaempanada', 'birriaempanada', '', 'Antojos con birria', 'Birriaempanada', 3500, 150),
  ('birriarice', 'birriarice', '', 'Antojos con birria', 'Birriarice', 3500, 160),
  ('birriapatacones', 'birriapatacones', '', 'Antojos con birria', 'Birriapatacones', 4200, 170),
  ('quesasteak', 'quesasteak', '', 'Burritos y wraps', 'Quesasteak', 4500, 180),
  ('burribirria', 'burribirria', '', 'Burritos y wraps', 'Burribirria', 5000, 190),
  ('burritico', 'burritico', '', 'Burritos y wraps', 'Burritico', 5000, 200),
  ('burricrispy', 'burricrispy', '', 'Burritos y wraps', 'Burricrispy', 5500, 210),
  ('burripizza', 'burripizza', '', 'Burritos y wraps', 'Burripizza', 5500, 220),
  ('chimichanga', 'chimichanga', '', 'Burritos y wraps', 'Chimichanga', 5900, 230),
  ('supreme-wrap', 'supreme-wrap', '', 'Burritos y wraps', 'Supreme Wrap', 5900, 240),
  ('birriadogs', 'birriadogs', '', 'Sándwich y hamburguesas', 'Birriadogs', 3990, 250),
  ('cheese-burger', 'cheese-burger', '', 'Sándwich y hamburguesas', 'Cheese Burger', 3990, 260),
  ('torta-chivo', 'torta-chivo', '', 'Sándwich y hamburguesas', 'Torta Chivo', 4700, 270),
  ('beast-burger', 'beast-burger', '', 'Sándwich y hamburguesas', 'Beast Burger', 5500, 280),
  ('crispy-burger', 'crispy-burger', '', 'Sándwich y hamburguesas', 'Crispy Burger', 5500, 290),
  ('torta-milanesa', 'torta-milanesa', '', 'Sándwich y hamburguesas', 'Torta Milanesa', 5500, 300),
  ('cheese-steak', 'cheese-steak', '', 'Sándwich y hamburguesas', 'Cheese Steak Sandwich', 5500, 310),
  ('mini-burgers', 'mini-burgers', '', 'Sándwich y hamburguesas', '4 Mini Burgers', 5990, 320),
  ('orden-papas', 'orden-papas', '', 'Papas y nachos', 'Orden de papas', 2000, 330),
  ('birrialdosas', 'birrialdosas', '', 'Papas y nachos', 'Birrialdosas', 2900, 340),
  ('nuggets-papas', 'nuggets-papas', '', 'Papas y nachos', 'Nuggets con papas', 3990, 350),
  ('birriafries', 'birriafries', '', 'Papas y nachos', 'Birriafries', 3990, 360),
  ('salchibirria', 'salchibirria', '', 'Papas y nachos', 'Salchibirria o Salchicrispy', 3990, 370),
  ('papas-rancheras', 'papas-rancheras', '', 'Papas y nachos', 'Papas rancheras', 4500, 380),
  ('birriafries-grandes', 'birriafries-grandes', '', 'Papas y nachos', 'Birriafries grandes', 4990, 390),
  ('papas-goat', 'papas-goat', '', 'Papas y nachos', 'Papas GOAT', 6500, 400),
  ('chicken-pizza-fries', 'chicken-pizza-fries', '', 'Papas y nachos', 'Chicken Pizza Fries', 6500, 410),
  ('big-papa-nachos', 'big-papa-nachos', '', 'Papas y nachos', 'Big Papa Nachos', 6500, 420),
  ('combo-personal', 'combo-personal', '', 'Combos personales', 'Combo de personal', 5500, 430),
  ('birriatacos-junior', 'birriatacos-junior', 'Con papas', 'Combos personales', 'Birriatacos Junior', 3500, 440),
  ('birriatacos-junior|Con guacamole', 'birriatacos-junior', 'Con guacamole', 'Combos personales', 'Birriatacos Junior', 3500, 445),
  ('quesas-junior', 'quesas-junior', '', 'Combos personales', 'Quesas Junior', 3500, 450),
  ('taquiza', 'taquiza', '', 'Combos para compartir', 'Taquiza', 10900, 460),
  ('combo-quesas', 'combo-quesas', '', 'Combos para compartir', 'Combo Quesas', 11000, 470),
  ('mini-birriadog', 'mini-birriadog', '', 'Mini menú', '1 Birriadog', 2600, 480),
  ('nuggets-peq', 'nuggets-peq', '', 'Mini menú', 'Nuggets pequeños', 3000, 490),
  ('mini-torta-chivo', 'mini-torta-chivo', '', 'Mini menú', 'Mini Torta Chivo', 3500, 500),
  ('mini-torta-milanesa', 'mini-torta-milanesa', '', 'Mini menú', 'Mini Torta Milanesa', 3700, 510),
  ('dos-mini-burgers', 'dos-mini-burgers', '', 'Mini menú', 'Orden de 2 Mini Burgers', 3800, 520),
  ('nachito-dulces', 'nachito-dulces', '', 'Postres', 'Nachito dulces', 2500, 530),
  ('sweet-quesadillas', 'sweet-quesadillas', '', 'Postres', 'Sweet quesadillas', 2500, 540),
  ('consome', 'consome', '', 'Salsas de la casa', 'Consomé de birria', 400, 550),
  ('mayo-jalapeno', 'mayo-jalapeno', '', 'Salsas de la casa', 'Mayo jalapeño', 400, 560),
  ('mostaza-miel', 'mostaza-miel', '', 'Salsas de la casa', 'Mostaza miel', 400, 570),
  ('mayo-chipotle', 'mayo-chipotle', '', 'Salsas de la casa', 'Mayo chipotle', 400, 580),
  ('mayo-sriracha', 'mayo-sriracha', '', 'Salsas de la casa', 'Mayo sriracha', 400, 590),
  ('spicy-ketchup', 'spicy-ketchup', '', 'Salsas de la casa', 'Spicy ketchup', 400, 600),
  ('bbq', 'bbq', '', 'Salsas de la casa', 'BBQ', 400, 610),
  ('guacamole', 'guacamole', '', 'Adicionales', 'Guacamole', 500, 620),
  ('pico-gallo', 'pico-gallo', '', 'Adicionales', 'Pico de gallo', 500, 630),
  ('ensalada-repollo', 'ensalada-repollo', '', 'Adicionales', 'Ensalada de repollo', 500, 640),
  ('salsa-queso', 'salsa-queso', '', 'Adicionales', 'Salsa de queso', 500, 650),
  ('frijoles', 'frijoles', '', 'Adicionales', 'Frijoles molidos', 500, 660),
  ('refresco|250 ml', 'refresco', '250 ml', 'Refrescos', 'Refresco', 400, 670),
  ('refresco|355 ml', 'refresco', '355 ml', 'Refrescos', 'Refresco', 700, 680),
  ('refresco|600 ml', 'refresco', '600 ml', 'Refrescos', 'Refresco', 1000, 690),
  ('refresco|1,5 L', 'refresco', '1,5 L', 'Refrescos', 'Refresco', 1600, 700),
  ('refresco|2,5 L', 'refresco', '2,5 L', 'Refrescos', 'Refresco', 1800, 710),
  ('coca-cola|250 ml', 'coca-cola', '250 ml', 'Refrescos', 'Coca-Cola', 400, 711),
  ('coca-cola|355 ml', 'coca-cola', '355 ml', 'Refrescos', 'Coca-Cola', 700, 712),
  ('coca-cola|600 ml', 'coca-cola', '600 ml', 'Refrescos', 'Coca-Cola', 1000, 713),
  ('coca-cola|1,5 L', 'coca-cola', '1,5 L', 'Refrescos', 'Coca-Cola', 1600, 714),
  ('coca-cola-sin-azucar|250 ml', 'coca-cola-sin-azucar', '250 ml', 'Refrescos', 'Coca-Cola sin azúcar', 400, 715),
  ('coca-cola-sin-azucar|355 ml', 'coca-cola-sin-azucar', '355 ml', 'Refrescos', 'Coca-Cola sin azúcar', 700, 716),
  ('coca-cola-sin-azucar|600 ml', 'coca-cola-sin-azucar', '600 ml', 'Refrescos', 'Coca-Cola sin azúcar', 1000, 717),
  ('fanta-naranja|355 ml', 'fanta-naranja', '355 ml', 'Refrescos', 'Fanta naranja', 700, 718),
  ('fanta-naranja|600 ml', 'fanta-naranja', '600 ml', 'Refrescos', 'Fanta naranja', 1000, 719),
  ('fanta-uva|355 ml', 'fanta-uva', '355 ml', 'Refrescos', 'Fanta uva', 700, 720),
  ('fanta-uva|600 ml', 'fanta-uva', '600 ml', 'Refrescos', 'Fanta uva', 1000, 721),
  ('fanta-kolita|355 ml', 'fanta-kolita', '355 ml', 'Refrescos', 'Fanta kolita', 700, 722),
  ('fanta-kolita|600 ml', 'fanta-kolita', '600 ml', 'Refrescos', 'Fanta kolita', 1000, 723),
  ('ginger-ale|355 ml', 'ginger-ale', '355 ml', 'Refrescos', 'Canada Dry ginger ale', 700, 724),
  ('ginger-ale|600 ml', 'ginger-ale', '600 ml', 'Refrescos', 'Canada Dry ginger ale', 1000, 725)
on conflict (id) do update set item_id = excluded.item_id, variante = excluded.variante, categoria = excluded.categoria, nombre = excluded.nombre, precio = excluded.precio, orden = excluded.orden;

-- =====================================================================
-- Etapa 2 · Dar acceso al panel
-- 1) Supabase → Authentication → Users → Add user → Create new user
--    (correo + contraseña, marcar "Auto Confirm User").
-- 2) Correr esto cambiando el correo, el nombre y el rol ('admin' o 'cocina'):
--
-- insert into public.perfiles (user_id, nombre, rol)
-- select id, 'Dueño', 'admin' from auth.users where email = 'correo@ejemplo.com'
-- on conflict (user_id) do update set nombre = excluded.nombre, rol = excluded.rol;
-- =====================================================================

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

-- =====================================================================
-- Avisos del Security Advisor
-- 1) Funciones con search_path fijo (evita que alguien cambie a qué tablas apuntan).
-- 2) Las funciones de ayuda no quedan abiertas a visitantes anónimos.
-- =====================================================================
alter function public.tel_cr(text) set search_path = public;
alter function public.ip_cliente() set search_path = public;
alter function public.tocar_actualizado() set search_path = public;

revoke execute on function public.es_personal() from public, anon;
revoke execute on function public.es_admin() from public, anon;
grant execute on function public.es_personal() to authenticated;
grant execute on function public.es_admin() to authenticated;
revoke execute on function public.tel_cr(text) from public, anon, authenticated;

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
