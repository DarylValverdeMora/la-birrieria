"""Prepara la foto de un producto y la agrega al menú.

Uso: python3 scripts/foto.py <archivo> <id del producto> [--variante "3 ×"] [--x 0.5] [--y 0.5] [--zoom 1]
--x y --y mueven el recorte cuadrado (0 = izquierda/arriba, 1 = derecha/abajo).
--zoom 1.3 acerca el recorte, para dejar por fuera textos o logos.
--variante pone la foto en un tamaño del producto en lugar del producto entero.
"""
import argparse
import io
import json
import re
from pathlib import Path

from PIL import Image, ImageCms, ImageOps

RAIZ = Path(__file__).resolve().parent.parent
LADO = 480

a = argparse.ArgumentParser()
a.add_argument("archivo")
a.add_argument("id")
a.add_argument("--x", type=float, default=0.5)
a.add_argument("--y", type=float, default=0.5)
a.add_argument("--zoom", type=float, default=1)
a.add_argument("--variante")
o = a.parse_args()

datos = RAIZ / "js" / "data.js"
texto = datos.read_text(encoding="utf-8")
menu = texto.index("  menu: [")
item = re.compile(r'\{ id: "%s", (?:foto: "([^"]*)", )?(?:fotos: (\{[^}]*\}), )?nombre.*' % re.escape(o.id))
hallados = list(item.finditer(texto, menu))
if len(hallados) != 1:
    raise SystemExit(f"No hay un único producto con el id «{o.id}» en js/data.js")
m = hallados[0]
if o.variante and f'["{o.variante}", ' not in texto[m.start():texto.index("] ] }" if "variantes" in m.group() else "}", m.start())+1]:
    raise SystemExit(f"«{o.id}» no tiene la variante «{o.variante}»")

im = ImageOps.exif_transpose(Image.open(o.archivo))
perfil = im.info.get("icc_profile")
if perfil and im.mode == "RGB":
    im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(perfil)), ImageCms.createProfile("sRGB"))
if min(im.size) < LADO:
    print(f"Aviso: la foto es pequeña ({im.width}×{im.height}).")
lado = round(min(im.size) / o.zoom)
x, y = round((im.width - lado) * o.x), round((im.height - lado) * o.y)
im = im.convert("RGB").resize((LADO, LADO), Image.LANCZOS, box=(x, y, x + lado, y + lado))
im.info.clear()  # sin ubicación ni datos de la cámara

nombre = o.id + ("-" + re.sub(r"[^a-z0-9]+", "-", o.variante.lower()).strip("-") if o.variante else "")
ruta = f"assets/menu/{nombre}.webp"
destino = RAIZ / ruta
destino.parent.mkdir(exist_ok=True)
im.save(destino, "WEBP", quality=80, method=6)

foto, fotos = m.group(1), json.loads(m.group(2) or "{}")
if o.variante:
    fotos[o.variante] = ruta
else:
    foto = ruta
campos = (f'foto: "{foto}", ' if foto else "") + (f"fotos: {json.dumps(fotos, ensure_ascii=False)}, " if fotos else "")
fin = m.start() + m.group().index("nombre")
datos.write_text(texto[:m.start()] + f'{{ id: "{o.id}", {campos}' + texto[fin:], encoding="utf-8")
print(f"{ruta}: {destino.stat().st_size // 1024} KB")
