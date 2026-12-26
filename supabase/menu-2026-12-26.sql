-- La Birrieria · Tacos de pollo por tamaños · 26 de diciembre de 2026
-- Pegar completo en Supabase → SQL Editor → Run. Se puede volver a correr sin duplicar nada.
-- Copia los tamaños y los precios de los Birriatacos. No toca pedidos ni otros productos.
begin;

-- La orden de 4 ya existía: pasa de ₡3.990 al precio de los Birriatacos (₡3.700) y conserva su id.
update public.menu t set nombre = 'Tacos de pollo', variante = b.variante, precio = b.precio, orden = 62
from public.menu b
where t.id = 'tacos-pollo' and b.id = 'birriatacos|4 ×';

-- Los demás tamaños son nuevos.
insert into public.menu (id, item_id, variante, categoria, nombre, precio, orden)
select 'tacos-pollo|' || variante, 'tacos-pollo', variante, categoria, 'Tacos de pollo', precio,
       case variante when '3 ×' then 61 when '6 ×' then 63 when '8 ×' then 64 when '10 ×' then 65 else 66 end
from public.menu
where item_id = 'birriatacos' and variante in ('3 ×', '6 ×', '8 ×', '10 ×', '12 ×')
on conflict (id) do nothing;

commit;

-- Comprobación: tienen que salir 6 filas.
select nombre, variante, precio, disponible from public.menu
where item_id = 'tacos-pollo' order by orden;
