-- La Birrieria · Cambios del menú · 24 de diciembre de 2026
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

-- Refrescos por sabor, con el precio que ya tiene cada tamaño.
-- Los refrescos sin sabor se quedan, porque la página actual los usa hasta que se publique la nueva.
insert into public.menu (id, item_id, variante, categoria, nombre, precio, orden)
select s.item || '|' || r.variante, s.item, r.variante, r.categoria, s.nombre, r.precio, s.orden
from (values
  ('coca-cola', 'Coca-Cola', '250 ml', 711),
  ('coca-cola', 'Coca-Cola', '355 ml', 712),
  ('coca-cola', 'Coca-Cola', '600 ml', 713),
  ('coca-cola', 'Coca-Cola', '1,5 L', 714),
  ('coca-cola-sin-azucar', 'Coca-Cola sin azúcar', '250 ml', 715),
  ('coca-cola-sin-azucar', 'Coca-Cola sin azúcar', '355 ml', 716),
  ('coca-cola-sin-azucar', 'Coca-Cola sin azúcar', '600 ml', 717),
  ('fanta-naranja', 'Fanta naranja', '355 ml', 718),
  ('fanta-naranja', 'Fanta naranja', '600 ml', 719),
  ('fanta-uva', 'Fanta uva', '355 ml', 720),
  ('fanta-uva', 'Fanta uva', '600 ml', 721),
  ('fanta-kolita', 'Fanta kolita', '355 ml', 722),
  ('fanta-kolita', 'Fanta kolita', '600 ml', 723),
  ('ginger-ale', 'Canada Dry ginger ale', '355 ml', 724),
  ('ginger-ale', 'Canada Dry ginger ale', '600 ml', 725)
) as s (item, nombre, variante, orden)
join public.menu r on r.id = 'refresco|' || s.variante
on conflict (id) do nothing;

commit;

-- Comprobación: tienen que salir 27 filas.
select nombre, variante, precio, disponible from public.menu
where item_id in ('taquiza', 'tacos-pollo', 'quesabirrias', 'quesacrispys', 'birriatacos-junior',
  'coca-cola', 'coca-cola-sin-azucar', 'fanta-naranja', 'fanta-uva', 'fanta-kolita', 'ginger-ale')
order by orden;
