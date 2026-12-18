"""Graba la página real de La Birrieria en un celular (390x844) cuadro por cuadro.

Uso: python3 video/grabar.py   (sirve la carpeta del proyecto en localhost:8790)
Deja JPEG por tramo en video/frames/<tramo>/ y video/frames/toques.json con los toques.
Los cuadros se toman controlando el scroll, así el movimiento sale parejo a 30 fps.
"""
import base64, json, math, os, subprocess, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(HERE, "frames")
FPS, VW, VH = 30, 390, 844
SCALE = 600 / VW                      # la pantalla del teléfono en el video mide 600 px de ancho
PORT = 8790

def b64(n): return base64.b64encode(open(os.path.join(HERE, "fonts", n), "rb").read()).decode()
FONT_CSS = f"""
@font-face{{font-family:'Rye';src:url(data:font/ttf;base64,{b64('Rye-Regular.ttf')})}}
@font-face{{font-family:'Lilita One';src:url(data:font/ttf;base64,{b64('LilitaOne-Regular.ttf')})}}
@font-face{{font-family:'Figtree';src:url(data:font/ttf;base64,{b64('Figtree-VF.ttf')});font-weight:300 900}}
"""
ease = lambda t: 0.5 - 0.5 * math.cos(math.pi * max(0, min(1, t)))

def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT)], cwd=ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    toques = {}
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context(viewport={"width": VW, "height": VH}, device_scale_factor=SCALE,
                                is_mobile=True, has_touch=True, locale="es-CR")
            ctx.route(lambda u: "fonts.googleapis.com" in u, lambda r: r.fulfill(status=200, content_type="text/css", body=FONT_CSS))
            ctx.route(lambda u: "fonts.gstatic.com" in u, lambda r: r.abort())
            ctx.route("**/rest/v1/rpc/crear_pedido_web", lambda r: r.fulfill(
                status=200, content_type="application/json", body='[{"numero":248,"subtotal":9300}]'))
            ctx.route(lambda u: "supabase.co" in u, lambda r: r.abort())       # el menú sale de data.js
            ctx.route(lambda u: u.startswith("https://wa.me"), lambda r: r.fulfill(status=200, body="ok"))
            # La grabación muestra el local abierto: reloj del navegador a las 7:30 p.m. (hora de Costa Rica).
            ctx.add_init_script("""(() => {
              const real = Date.now(), target = Date.UTC(2026, 11, 18, 1, 30);
              const off = target - real, _now = Date.now.bind(Date);
              Date.now = () => _now() + off;
            })();""")
            pg = ctx.new_page()
            pg.goto(f"http://localhost:{PORT}/", wait_until="load")
            pg.add_style_tag(content="html{scroll-behavior:auto!important} ::-webkit-scrollbar{display:none}")
            pg.evaluate("document.fonts.ready")
            pg.wait_for_timeout(1200)

            tramo = {"name": None, "n": 0}
            def start(name):
                d = os.path.join(OUT, name); os.makedirs(d, exist_ok=True)
                for f in os.listdir(d): os.remove(os.path.join(d, f))
                tramo.update(name=name, n=0); toques[name] = []
            def shot(k=1):
                d = os.path.join(OUT, tramo["name"])
                tramo["n"] += 1
                path = os.path.join(d, f"{tramo['n']:04d}.jpg")
                pg.screenshot(path=path, type="jpeg", quality=92)
                for _ in range(k - 1):                       # cuadros repetidos: misma imagen
                    tramo["n"] += 1
                    os.link(path, os.path.join(d, f"{tramo['n']:04d}.jpg"))
            def hold(sec): shot(max(1, round(sec * FPS)))
            def scroll(y_to, sec, el=None):
                getter = f"document.querySelector('{el}').scrollTop" if el else "scrollY"
                y0 = pg.evaluate(getter)
                n = max(1, round(sec * FPS))
                for i in range(1, n + 1):
                    y = y0 + (y_to - y0) * ease(i / n)
                    if el: pg.evaluate(f"document.querySelector('{el}').scrollTop={y}")
                    else: pg.evaluate(f"window.scrollTo(0,{y})")
                    shot()
            def tap(selector, after=0.5):
                box = pg.locator(selector).first.bounding_box()
                cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
                toques[tramo["name"]].append({"frame": tramo["n"], "x": cx * SCALE, "y": cy * SCALE})
                hold(0.18)
                pg.locator(selector).first.click()
                pg.wait_for_timeout(60)
                n = round(after * FPS)
                for _ in range(n): pg.wait_for_timeout(16); shot()
            def top_of(selector, offset=0):
                return pg.evaluate(f"document.querySelector('{selector}').getBoundingClientRect().top + scrollY - {offset}")

            # 1. Entrar a la web: portada y bajar a los favoritos
            start("t1")
            hold(0.9)
            scroll(top_of("#favoritos", 70), 2.2)
            hold(0.4)
            scroll(top_of("#favoritos", 70) + 560, 1.4)
            hold(0.3)

            # 2. Armar el pedido en el menú
            start("t2")
            scroll(top_of("#birriatacos-cat", 175), 1.3)
            hold(0.25)
            tap('#birriatacos-cat .var[data-var="6 ×"]', 0.7)
            scroll(top_of("#antojos", 175), 1.2)
            tap('#antojos [data-add="birriaramen"]', 0.6)
            scroll(top_of("#refrescos", 175), 1.4)
            tap('#refrescos .var[data-var="600 ml"]', 0.8)

            # 3. Revisar el pedido
            start("t3")
            tap("#cartbar", 0.9)
            hold(0.6)

            # 4. Recoger o exprés, datos y privacidad
            start("t4")
            tap('label:has(#e-expres)', 0.4)
            scroll(pg.evaluate("document.querySelector('#f-nombre').getBoundingClientRect().top + document.querySelector('#drawer').scrollTop - 120"), 0.6, "#drawer")
            def typing(sel, text):
                pg.locator(sel).focus()
                for i, ch in enumerate(text):
                    pg.keyboard.type(ch)
                    if i % 2 == 1: shot()
                shot()
            typing("#f-nombre", "Daniela")
            typing("#f-tel", "8888 1234")
            typing("#f-dir", "Barrio El Carmen, casa amarilla")
            pg.locator("#f-dir").blur()
            scroll(pg.evaluate("document.querySelector('#drawer').scrollHeight"), 0.8, "#drawer")
            tap("#f-priv", 0.4)
            hold(0.3)
            mensaje = pg.evaluate("decodeURIComponent(document.querySelector('#send').href.split('text=')[1] || '')")
            # 5. Enviar
            start("t5")
            box = pg.locator("#send").bounding_box()
            toques["t5"].append({"frame": 1, "x": (box["x"] + box["width"] / 2) * SCALE, "y": (box["y"] + box["height"] / 2) * SCALE})
            hold(0.5)
            # el número del pedido lo pone la página al guardarlo; aquí usamos el de la respuesta simulada
            json.dump({"toques": toques, "mensaje": mensaje.replace("quiero hacer este pedido:", "quiero hacer este pedido (pedido #248):")},
                      open(os.path.join(OUT, "toques.json"), "w"), ensure_ascii=False, indent=1)
            b.close()
    finally:
        srv.terminate()
    for t in sorted(toques): print(t, len(os.listdir(os.path.join(OUT, t))), "cuadros")

if __name__ == "__main__":
    main()
