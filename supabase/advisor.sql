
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
