# Pruebas de seguridad por rol. Uso: python3 sectest.py <socket_dir> <port>
import subprocess, sys
D, PORT = sys.argv[1], sys.argv[2]
ADMIN, COCINA, INTRUSO = ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000003')
def run(role, uid, sql):
    pre = f"set role {role};" + (f"set request.jwt.claim.sub='{uid}';" if uid else "")
    r = subprocess.run(["psql","-h",D,"-p",PORT,"-U","postgres","-v","ON_ERROR_STOP=1","-qtAc",pre+sql],capture_output=True,text=True)
    return r.returncode==0, (r.stdout.strip() or r.stderr.strip().splitlines()[-1] if (r.stdout.strip() or r.stderr.strip()) else "")
ITEM='[{"id":"taquiza","cantidad":1}]'
T = [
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
 ("Anónimo pide exprés con ubicación", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','Casa azul','','88881234','sinpe',null,9.9107,-83.6896)", "ok"),
 ("Anónimo NO pide exprés sin ubicación", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','Casa azul','','88881234','sinpe',null,null,null)", "deny"),
 ("Anónimo NO manda ubicación fuera de Costa Rica", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','expres','x','','88881234','sinpe',null,40.7,-74.0)", "deny"),
 ("Anónimo NO pide vuelto al recoger", "anon", None, "select numero from crear_pedido_web('[{\"id\":\"taquiza\",\"cantidad\":1}]','A','recojo','','','88881234','efectivo',20000)", "deny"),
 ("Admin sin edita_menu NO edita menú", "authenticated", ADMIN, "select actualizar_menu('taquiza',1,true)", "deny"),
]
fallos=0
for desc, role, uid, sql, exp in T:
    ok, out = run(role, uid, sql)
    if exp=="ok": good = ok
    elif exp=="deny": good = not ok
    else: good = ok and out in ("", "0")
    if desc.startswith("Anónimo NO manda precio") and ok: good = out.endswith("11000")
    fallos += not good
    print(("✅" if good else "❌"), desc, "" if good else f"  -> {out[:110]}")
print(f"\n{len(T)-fallos}/{len(T)} pruebas bien")
