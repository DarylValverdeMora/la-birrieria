-- Permiso para que la sección Usuarios del panel funcione.
-- La Edge Function smooth-worker revisa quién es administrador con el rol service_role del servidor.
-- Sin este permiso no puede leer `perfiles` y responde "Solo el administrador puede manejar usuarios".
-- No cambia quién puede agregar usuarios: sigue siendo solo el administrador.
-- Pegar en Supabase → SQL Editor → Run. Se puede correr varias veces.

grant usage on schema public to service_role;
grant select, insert, update, delete on public.perfiles to service_role;

-- Muestra las cuentas del panel: la tuya tiene que decir "admin".
select u.email, p.nombre, p.rol
from public.perfiles p join auth.users u on u.id = p.user_id
order by p.creado;
