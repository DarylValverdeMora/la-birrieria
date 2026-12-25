-- La Birrieria · Cambios del menú confirmados el 24 de diciembre de 2026
-- Pegar completo en Supabase → SQL Editor → Run. Se puede volver a correr sin duplicar nada.
-- No toca pedidos ni los precios de los demás productos.
begin;

-- Taquiza: ₡10.900
update public.menu set precio = 10900 where id = 'taquiza';

-- Tacos de pollo x4: producto nuevo, ₡3.990
insert into public.menu (id, item_id, variante, categoria, nombre, precio, orden)
values ('tacos-pollo', 'tacos-pollo', '', 'Birriatacos', 'Tacos de pollo x4', 3990, 65)
on conflict (id) do nothing;

-- Quesacrispys (pollo) aparte de Quesabirrias (birria), con los mismos precios
insert into public.menu (id, item_id, variante, categoria, nombre, precio, disponible, orden)
select 'quesacrispys|' || variante, 'quesacrispys', variante, categoria, 'Quesacrispys', precio, disponible,
       case variante when '4 ×' then 112 when '6 ×' then 114 when '8 ×' then 116 else 118 end
from public.menu where item_id = 'quesabirrias'
on conflict (id) do nothing;
update public.menu set nombre = 'Quesabirrias' where item_id = 'quesabirrias';

-- Birriatacos Junior: con papas o con guacamole, al mismo precio
update public.menu set variante = 'Con papas' where id = 'birriatacos-junior';
insert into public.menu (id, item_id, variante, categoria, nombre, precio, disponible, orden)
select 'birriatacos-junior|Con guacamole', 'birriatacos-junior', 'Con guacamole', categoria, nombre, precio, disponible, 445
from public.menu where id = 'birriatacos-junior'
on conflict (id) do nothing;

commit;

-- Comprobación: tienen que salir 12 filas.
select nombre, variante, precio, disponible from public.menu
where item_id in ('taquiza', 'tacos-pollo', 'quesabirrias', 'quesacrispys', 'birriatacos-junior')
order by orden;
