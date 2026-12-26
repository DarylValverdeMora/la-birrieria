# Pruebas de seguridad por rol. Uso: python3 tests/pruebas_seguridad.py <socket_dir> <port>
# Antes, en un Postgres vacío: tests/base_local.sql y luego los scripts de supabase/ en orden
# (schema, etapa3, etapa3b, etapa4, seguridad, advisor, pago, ubicacion, comprobante, horario).
import subprocess, sys
D, PORT = sys.argv[1], sys.argv[2]
ADMIN, COCINA, INTRUSO = ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000003')
def run(role, uid, sql):
    pre = f"set role {role};" + (f"set request.jwt.claim.sub='{uid}';" if uid else "")
    r = subprocess.run(["psql","-h",D,"-p",PORT,"-U","postgres","-v","ON_ERROR_STOP=1","-qtAc",pre+sql],capture_output=True,text=True)
    return r.returncode==0, (r.stdout.strip() or " ".join(r.stderr.split()))
ITEM='[{"id":"taquiza","cantidad":1}]'
COMP1, COMP2, COMP3 = (f"{n}1111111-1111-4111-8111-111111111111.jpg" for n in "123")
def sinpe(comp, tel="88881234"):
    return f"select numero from crear_pedido_web('{ITEM}','Ana','recojo','','','{tel}','sinpe',null,null,null,{comp})"
def sube(nombre, bodega="comprobantes"):
    return f"insert into storage.objects(bucket_id,name) values('{bodega}','{nombre}')"
def en_horario(momento):
    return f"select 1/(case when web_en_horario('{momento}') then 1 else 0 end)"
def horario_fijo(abierto):
    return f"create or replace function web_en_horario(p_momento timestamptz default now()) returns boolean language sql stable as 'select {abierto}'"
T = [
 # Horario (hora de Costa Rica, UTC-6)
 ("Cerrado a las 10:59 a.m.", "postgres", None, en_horario("2026-12-26 10:59:59-06"), "deny"),
 ("Abierto a las 11 a.m.", "postgres", None, en_horario("2026-12-26 11:00-06"), "ok"),
 ("Abierto a las 10:59 p.m.", "postgres", None, en_horario("2026-12-26 22:59-06"), "ok"),
 ("Abierto en los 5 minutos de gracia", "postgres", None, en_horario("2026-12-26 23:04-06"), "ok"),
 ("Cerrado a las 11:05 p.m.", "postgres", None, en_horario("2026-12-26 23:05-06"), "deny"),
 ("Cerrado a las 3 a.m.", "postgres", None, en_horario("2026-12-26 03:00-06"), "deny"),
 ("(Se simula cerrado)", "postgres", None, horario_fijo("false"), "ok"),
 ("Anónimo NO pide con el local cerrado", "anon", None, f"select numero from crear_pedido_web('{ITEM}','Ana','recojo','','','88881234')", "cerrado"),
 ("Cocina crea pedido de local con el local cerrado", "authenticated", COCINA, f"select numero from crear_pedido_local('local','Carlos','{ITEM}','','')", "ok"),
 ("(Se simula abierto para el resto de las pruebas)", "postgres", None, horario_fijo("true"), "ok"),
 # (descripción, rol, uid, sql, esperado)  esperado: "ok" | "deny" | "vacio"
 ("Anónimo lee el menú", "anon", None, "select count(*) from menu", "ok"),
 ("Anónimo NO lee pedidos", "anon", None, "select count(*) from pedidos", "deny"),
 ("Anónimo NO lee productos de pedidos", "anon", None, "select count(*) from pedido_items", "deny"),
 ("Anónimo NO lee personal", "anon", None, "select count(*) from perfiles", "deny"),
 ("Anónimo NO inserta pedidos directo", "anon", None, "insert into pedidos(origen) values('web')", "deny"),
 ("Anónimo NO cambia precios", "anon", None, "update menu set precio=1", "deny"),
 ("Anónimo NO se da permisos", "anon", None, f"insert into perfiles values('{INTRUSO}','x','admin')", "deny"),
 ("Anónimo crea pedido web válido", "anon", None, f"select numero from crear_pedido_web('{ITEM}','Ana','recojo','','','88881234')", "ok"),
 ("Anónimo NO crea pedido web sin teléfono", "anon", None, f"select numero from crear_pedido_web('{ITEM}','Ana','recojo','','','')", "deny"),
 ("Anónimo NO pide cantidad 999", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":999}]','A','recojo','','','88881234')", "deny"),
 ("Anónimo NO pide producto inventado", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"gratis\",\"cantidad\":1}]','A','recojo','','','88881234')", "deny"),
 ("Anónimo NO manda precio propio (se ignora)", "anon", None, "select subtotal from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1,\"precio\":1}]','A','recojo','','','88881234')", "ok"),
 ("Anónimo NO crea pedido de local", "anon", None, f"select * from crear_pedido_local('local','X','{ITEM}','','')", "deny"),
 ("Anónimo NO agrega a pedidos", "anon", None, f"select agregar_a_pedido(gen_random_uuid(),'{ITEM}')", "deny"),
 ("Anónimo NO usa función interna", "anon", None, f"select agregar_items_interno(gen_random_uuid(),'{ITEM}')", "deny"),
 ("Anónimo NO pausa pedidos", "anon", None, "select pausar_pedidos_web(false)", "deny"),
 ("Anónimo NO ve resumen", "anon", None, "select resumen_dia()", "deny"),
 ("Anónimo NO edita menú", "anon", None, "select actualizar_menu('taquiza',1,true)", "deny"),
 ("Anónimo NO expira pedidos", "anon", None, "select expirar_sin_confirmar()", "deny"),
 # Cuenta registrada sin permiso (alguien que se registre por su cuenta en Supabase Auth)
 ("Intruso registrado NO ve pedidos", "authenticated", INTRUSO, "select count(*) from pedidos", "vacio"),
 ("Intruso registrado NO cambia pedidos", "authenticated", INTRUSO, "update pedidos set estado='entregado' returning 1", "vacio"),
 ("Intruso registrado NO crea pedido de local", "authenticated", INTRUSO, f"select * from crear_pedido_local('local','X','{ITEM}','','')", "deny"),
 ("Intruso registrado NO se da rol", "authenticated", INTRUSO, f"insert into perfiles values('{INTRUSO}','x','admin')", "deny"),
 ("Intruso registrado NO ve resumen", "authenticated", INTRUSO, "select resumen_dia()", "deny"),
 # Cocina
 ("Cocina ve pedidos", "authenticated", COCINA, "select count(*) > 0 from pedidos", "ok"),
 ("Cocina cambia estado", "authenticated", COCINA, "update pedidos set estado='nuevo' where estado='por_confirmar' returning 1", "ok"),
 ("Cocina NO cambia el subtotal", "authenticated", COCINA, "update pedidos set subtotal=1 returning 1", "deny"),
 ("Cocina NO cambia cliente/teléfono", "authenticated", COCINA, "update pedidos set telefono='0' returning 1", "deny"),
 ("Cocina NO borra pedidos", "authenticated", COCINA, "delete from pedidos returning 1", "deny"),
 ("Cocina NO se sube a admin", "authenticated", COCINA, f"update perfiles set rol='admin' where user_id='{COCINA}' returning 1", "deny"),
 ("Cocina NO pausa pedidos web", "authenticated", COCINA, "select pausar_pedidos_web(false)", "deny"),
 ("Cocina NO ve resumen", "authenticated", COCINA, "select resumen_dia()", "deny"),
 ("Cocina NO edita menú", "authenticated", COCINA, "select actualizar_menu('taquiza',1,true)", "deny"),
 ("Cocina NO cambia precios directo", "authenticated", COCINA, "update menu set precio=1 returning 1", "deny"),
 ("Cocina crea pedido de local", "authenticated", COCINA, f"select numero from crear_pedido_local('local','Carlos','{ITEM}','','')", "ok"),
 # Admin
 ("Admin ve resumen", "authenticated", ADMIN, "select resumen_dia() is not null", "ok"),
 ("Admin NO se da el editor de menú", "authenticated", ADMIN, "update perfiles set edita_menu=true", "deny"),
 ("Admin pausa y reabre", "authenticated", ADMIN, "select pausar_pedidos_web(false); select pausar_pedidos_web(true)", "ok"),
 ("Cocina NO pone envío negativo", "authenticated", COCINA, "update pedidos set ajuste=-5000 returning 1", "deny"),
 ("Cocina pone envío y cobra", "authenticated", COCINA, "update pedidos set ajuste=1000, metodo_pago='sinpe', pagado=true where estado='nuevo' returning 1", "ok"),
 ("Cocina usa expirar (permitido)", "authenticated", COCINA, "select expirar_sin_confirmar()", "ok"),
 ("Anónimo NO lee la IP de nadie", "anon", None, "select ip_cliente()", "deny"),
 ("Anónimo paga en efectivo con monto (exprés)", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','x','','88881234','efectivo',20000,9.91,-83.69)", "ok"),
 ("Anónimo NO pide exprés con tarjeta", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','x','','88881234','tarjeta',null)", "deny"),
 ("Anónimo NO inventa método de pago", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','recojo','','','88881234','bitcoin',null)", "deny"),
 ("Anónimo NO pone monto sin efectivo", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','recojo','','','88881234','sinpe',5000)", "deny"),
 ("Anónimo pide exprés con ubicación", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','Casa azul','','88881234','efectivo',null,9.9107,-83.6896)", "ok"),
 ("Anónimo NO pide exprés sin ubicación", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','Casa azul','','88881234','efectivo',null,null,null)", "deny"),
 ("Anónimo NO manda ubicación fuera de Costa Rica", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','x','','88881234','efectivo',null,40.7,-74.0)", "deny"),
 ("Anónimo NO pide vuelto al recoger", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','recojo','','','88881234','efectivo',20000)", "deny"),
 ("Admin sin edita_menu NO edita menú", "authenticated", ADMIN, "select actualizar_menu('taquiza',1,true)", "deny"),
 # Comprobante de SINPE
 ("Anónimo NO paga con SINPE sin comprobante", "anon", None, sinpe("null"), "deny"),
 ("Pasan 11 minutos (para no topar con el límite de 5 pedidos)", "postgres", None, "update pedidos set creado=creado-interval '11 minutes'", "ok"),
 ("Anónimo pide exprés con SINPE sin comprobante", "anon", None, f"select numero from crear_pedido_web('{ITEM}','Ana','expres','x','','88881234','sinpe',null,9.91,-83.69)", "ok"),
 ("Exprés con SINPE queda sin comprobante", "authenticated", COCINA, "select 1/count(*) from pedidos where entrega='expres' and metodo_pago='sinpe' and comprobante is null and comprobante_estado is null", "ok"),
 ("Anónimo NO usa un comprobante que no subió", "anon", None, sinpe(f"'{COMP3}'"), "deny"),
 ("Anónimo sube su comprobante", "anon", None, sube(COMP1), "ok"),
 ("Anónimo NO sube con nombre inventado", "anon", None, sube("../hola.jpg"), "deny"),
 ("Anónimo NO sube a otra bodega", "anon", None, sube(COMP3, "otra"), "deny"),
 ("Anónimo NO ve comprobantes", "anon", None, "select count(*) from storage.objects", "vacio"),
 ("Anónimo NO borra comprobantes", "anon", None, "delete from storage.objects returning 1", "vacio"),
 ("Anónimo paga con SINPE y comprobante", "anon", None, sinpe(f"'{COMP1}'"), "ok"),
 ("Reintento del mismo pedido devuelve el mismo número", "anon", None, sinpe(f"'{COMP1}'"), "ok"),
 ("Anónimo NO reusa el comprobante de otro", "anon", None, sinpe(f"'{COMP1}'", "87654321"), "deny"),
 ("Anónimo NO manda comprobante pagando en efectivo", "anon", None, sinpe(f"'{COMP1}'").replace("'sinpe'","'efectivo'"), "deny"),
 ("Anónimo NO verifica comprobantes", "anon", None, f"select revisar_comprobante((select '{INTRUSO}'::uuid), true)", "deny"),
 ("Anónimo NO lista vencidos", "anon", None, "select comprobantes_vencidos()", "deny"),
 ("Intruso registrado NO ve comprobantes", "authenticated", INTRUSO, "select count(*) from storage.objects", "vacio"),
 ("Intruso registrado NO verifica", "authenticated", INTRUSO, f"select revisar_comprobante('{INTRUSO}', true)", "deny"),
 ("Cocina ve el comprobante", "authenticated", COCINA, f"select 1/count(*) from storage.objects where name='{COMP1}'", "ok"),
 ("Cocina NO cambia el estado directo (queda registro de quién)", "authenticated", COCINA, "update pedidos set comprobante_estado='verificado' returning 1", "deny"),
 ("Cocina NO borra un comprobante en uso", "authenticated", COCINA, f"delete from storage.objects where name='{COMP1}' returning 1", "vacio"),
 ("El pedido guarda monto, y hay uno solo", "authenticated", COCINA, f"select 1/(case when count(*)=1 and min(comprobante_monto)=10900 and min(comprobante_estado)='pendiente' then 1 else 0 end) from pedidos where comprobante='{COMP1}'", "ok"),
 ("Cocina verifica el comprobante", "authenticated", COCINA, f"select revisar_comprobante((select id from pedidos where comprobante='{COMP1}'), true)", "ok"),
 ("Queda quién lo verificó", "authenticated", COCINA, f"select 1/count(*) from pedidos where comprobante_estado='verificado' and comprobante_por='{COCINA}' and comprobante_revisado is not null", "ok"),
 # Limpieza (el dueño de la base envejece los datos)
 ("Preparar datos viejos", "postgres", None, f"insert into storage.objects(bucket_id,name,created_at) values('comprobantes','{COMP2}',now()-interval '2 days'); update pedidos set creado=now()-interval '40 minutes', estado='por_confirmar' where comprobante='{COMP1}'", "ok"),
 ("Un pedido con comprobante no se archiva solo", "authenticated", COCINA, f"select expirar_sin_confirmar(); select 1/count(*) from pedidos where comprobante='{COMP1}' and estado='por_confirmar'", "ok"),
 ("Cocina borra un comprobante sin pedido", "authenticated", COCINA, "select 1/count(*) from comprobantes_vencidos(); delete from storage.objects where name in (select comprobantes_vencidos())", "ok"),
 ("Pasar 91 días", "postgres", None, f"update pedidos set creado=now()-interval '91 days' where comprobante='{COMP1}'; update storage.objects set created_at=now()-interval '91 days'", "ok"),
 ("A los 90 días el comprobante queda para borrar", "authenticated", COCINA, "select expirar_sin_confirmar(); select 1/count(*) from comprobantes_vencidos()", "ok"),
]
fallos=0
for desc, role, uid, sql, exp in T:
    ok, out = run(role, uid, sql)
    if exp=="ok": good = ok
    elif exp=="deny": good = not ok
    elif exp=="cerrado": good = not ok and "cerrado" in out
    else: good = ok and out in ("", "0")
    if desc.startswith("Anónimo NO manda precio") and ok: good = out.endswith("10900")
    fallos += not good
    print(("✅" if good else "❌"), desc, "" if good else f"  -> {out[:110]}")
print(f"\n{len(T)-fallos}/{len(T)} pruebas bien")
