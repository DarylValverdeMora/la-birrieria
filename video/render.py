"""Promo vertical (~30 s) de La Birrieria: pedidos desde la web.

Uso: python3 video/grabar.py && python3 video/render.py
Genera video/la-birrieria-promo.mp4 (1080x1920, 30 fps, con ritmo sintetizado).
"""
import json, math, os, subprocess, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FR = os.path.join(HERE, "frames")
OUT = os.path.join(HERE, "la-birrieria-promo.mp4")
W, H, FPS = 1080, 1920, 30

CREMA = (255, 233, 184); PAPEL = (255, 244, 218); FUEGO = (255, 74, 3); BRASA = (184, 52, 10)
CONSOME = (126, 31, 11); TINTA = (42, 26, 18); MOSTAZA = (227, 176, 75); WHITE = (255, 255, 255)
VERDE = (30, 158, 74); CREMA_OSC = (246, 214, 150)

F = lambda n, s: ImageFont.truetype(os.path.join(HERE, "fonts", n), s)
RYE = lambda s: F("Rye-Regular.ttf", s)
LILITA = lambda s: F("LilitaOne-Regular.ttf", s)
FIG = lambda s: F("Figtree-800.ttf", s)
FIG6 = lambda s: F("Figtree-600.ttf", s)
SIMBOLOS = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"   # ₡ y ✓ no vienen en Figtree

def draw_fb(d, xy, txt, font, fill):
    """Escribe texto usando DejaVu solo para ₡ y ✓."""
    x, y = xy
    alt = ImageFont.truetype(SIMBOLOS, int(font.size * 0.92))
    for ch in txt:
        f = alt if ch in "₡✓" else font
        d.text((x, y + (2 if f is alt else 0)), ch, font=f, fill=fill)
        x += f.getlength(ch)

DATA = json.load(open(os.path.join(FR, "toques.json")))
SITE_URL = "la-birrieria.vercel.app"

# ---------------------------------------------------------------- utilidades
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def ease_out(t): t = clamp(t); return 1 - (1 - t) ** 3
def back_out(t, s=2.0):
    t = clamp(t) - 1
    return t * t * ((s + 1) * t + s) + 1

def text_layer(txt, font, fill=TINTA, shadow=0, shadow_fill=TINTA, stroke=0, stroke_fill=TINTA):
    box = font.getbbox(txt, stroke_width=stroke)
    w, h = box[2] - box[0] + shadow + 8, box[3] - box[1] + shadow + 8
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if shadow:
        d.text((-box[0] + shadow + 4, -box[1] + shadow + 4), txt, font=font, fill=shadow_fill, stroke_width=stroke, stroke_fill=shadow_fill)
    d.text((-box[0] + 4, -box[1] + 4), txt, font=font, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)
    return im

def fit(txt, maker, max_w, start, minimum=40):
    s = start
    while s > minimum and maker(s).getlength(txt) > max_w: s -= 4
    return maker(s)

def paste_c(base, im, cx, cy, scale=1.0, rot=0.0, alpha=1.0):
    if scale <= 0.01 or alpha <= 0: return
    if scale != 1: im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.BILINEAR)
    if rot: im = im.rotate(rot, resample=Image.BICUBIC, expand=True)
    if alpha < 1:
        im = im.copy(); im.putalpha(im.getchannel("A").point(lambda v: int(v * alpha)))
    base.alpha_composite(im, (int(cx - im.width / 2), int(cy - im.height / 2)))

def pill(txt, font, bg, fg, pad=(34, 18), shadow=8):
    b = font.getbbox(txt)
    w, h = b[2] - b[0] + pad[0] * 2, b[3] - b[1] + pad[1] * 2
    im = Image.new("RGBA", (w + shadow + 8, h + shadow + 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([shadow + 4, shadow + 4, w + shadow + 3, h + shadow + 3], radius=h // 2, fill=TINTA)
    d.rounded_rectangle([4, 4, w + 3, h + 3], radius=h // 2, fill=bg, outline=TINTA, width=5)
    d.text((4 + pad[0] - b[0], 4 + pad[1] - b[1]), txt, font=font, fill=fg)
    return im

LOGO_IM = Image.open(os.path.join(ROOT, "assets", "logo.webp")).convert("RGBA")
def round_logo(size, ring=TINTA):
    im = LOGO_IM.resize((size, size), Image.LANCZOS)
    m = Image.new("L", (size, size), 0); ImageDraw.Draw(m).ellipse([0, 0, size - 1, size - 1], fill=255)
    out = Image.new("RGBA", (size + 22, size + 22), (0, 0, 0, 0)); d = ImageDraw.Draw(out)
    d.ellipse([10, 10, size + 21, size + 21], fill=TINTA)            # sombra dura
    d.ellipse([0, 0, size + 11, size + 11], fill=ring)
    out.paste(im, (6, 6), m)
    return out
LOGO_SM = round_logo(190)
LOGO_BIG = round_logo(520)

def drips_band(width, height, color, flip=False):
    """Franja de consomé que gotea, como los divisores de la página."""
    im = Image.new("RGBA", (width, height + 70), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, width, height], fill=color)
    rng = np.random.default_rng(3)
    x = 20
    while x < width:
        w = int(rng.integers(26, 46)); L = int(rng.integers(22, 66))
        d.rounded_rectangle([x, height - 10, x + w, height + L], radius=w // 2, fill=color)
        x += w + int(rng.integers(40, 110))
    return im.transpose(Image.FLIP_TOP_BOTTOM) if flip else im
TOP_BAND = drips_band(W, 46, CONSOME)
BOT_BAND = drips_band(W, 46, CONSOME, flip=True)

# franja de palabras de fondo
MARQ_FONT = LILITA(150)
MARQ_TXT = "BIRRIATACOS • QUESABIRRIAS • BIRRIARAMEN • BURRIPIZZA • PAPAS GOAT • "
def marquee_strip():
    l = text_layer(MARQ_TXT, MARQ_FONT, fill=CREMA_OSC)
    s = Image.new("RGBA", (l.width * 2, l.height), (0, 0, 0, 0)); s.alpha_composite(l, (0, 0)); s.alpha_composite(l, (l.width, 0))
    return s, l.width
MARQ, MARQ_W = marquee_strip()

SUN = Image.new("RGBA", (980, 980), (0, 0, 0, 0)); ImageDraw.Draw(SUN).ellipse([0, 0, 979, 979], fill=FUEGO)

def background(t, sun=True):
    im = Image.new("RGBA", (W, H), CREMA + (255,))
    for i, y in enumerate((380, 1010, 1600)):
        off = int((t * 140 * (1 if i % 2 == 0 else -1)) % MARQ_W)
        im.alpha_composite(MARQ.crop((off, 0, off + W, MARQ.height)), (0, y))
    if sun:
        im.alpha_composite(SUN, (int(W / 2 - 490 + 230), int(560 + 18 * math.sin(t * 1.4))))
    im.alpha_composite(TOP_BAND, (0, 0))
    im.alpha_composite(BOT_BAND, (0, H - BOT_BAND.height))
    return im

# ---------------------------------------------------------------- teléfono y textos
SW, SH = 600, 1298
SCREEN_MASK = Image.new("L", (SW, SH), 0)
ImageDraw.Draw(SCREEN_MASK).rounded_rectangle([0, 0, SW - 1, SH - 1], radius=46, fill=255)
BZ = 18
def phone(frame_img):
    ph = Image.new("RGBA", (SW + BZ * 2 + 26, SH + BZ * 2 + 26), (0, 0, 0, 0)); d = ImageDraw.Draw(ph)
    d.rounded_rectangle([26, 26, SW + BZ * 2 + 25, SH + BZ * 2 + 25], radius=66, fill=CONSOME)
    d.rounded_rectangle([0, 0, SW + BZ * 2 - 1, SH + BZ * 2 - 1], radius=66, fill=TINTA, outline=TINTA, width=6)
    ph.paste(frame_img, (BZ, BZ), SCREEN_MASK)
    return ph
PHONE_CX, PHONE_CY = W / 2, 440 + (SH + BZ * 2) / 2

def sticker(lines, color=MOSTAZA):
    S = 290
    im = Image.new("RGBA", (S + 20, S + 20), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    pts = []
    for i in range(32):                                  # sello con puntas, como un sol
        r = S / 2 if i % 2 == 0 else S / 2 * 0.84
        a = math.pi * 2 * i / 32
        pts.append((S / 2 + r * math.cos(a), S / 2 + r * math.sin(a)))
    d.polygon([(x + 12, y + 12) for x, y in pts], fill=TINTA)
    d.polygon(pts, fill=color, outline=TINTA)
    f = LILITA(54 if lines[1] else 64)
    d.multiline_text((S / 2, S / 2), "\n".join(l for l in lines if l), font=f, fill=TINTA, anchor="mm", align="center", spacing=0)
    return im

cap_cache = {}
def caption(step, title):
    if title not in cap_cache:
        big = text_layer(title, fit(title, LILITA, 960, 132), fill=FUEGO, shadow=8, shadow_fill=TINTA, stroke=3, stroke_fill=TINTA)
        lab = pill(step, FIG(34), TINTA, CREMA, pad=(24, 12), shadow=0)
        cap_cache[title] = (lab, big)
    return cap_cache[title]

def tap_ring(base, x, y, k):
    """Toque del dedo: un círculo que se abre y se apaga."""
    if not 0 <= k <= 1: return
    r = 26 + 70 * ease_out(k); a = int(230 * (1 - k))
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    d.ellipse([x - r, y - r, x + r, y + r], outline=FUEGO + (a,), width=10)
    d.ellipse([x - 24, y - 24, x + 24, y + 24], fill=WHITE + (int(170 * (1 - k)),), outline=TINTA + (a,), width=4)
    base.alpha_composite(lay)

# ---------------------------------------------------------------- pantalla de chat (envío)
def chat_screen(t):
    """Chat del local con el mensaje del pedido. Genérico: sin logos de terceros."""
    im = Image.new("RGB", (SW, SH), (239, 230, 216)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, SW, 128], fill=TINTA)
    av = LOGO_IM.resize((74, 74), Image.LANCZOS); m = Image.new("L", (74, 74), 0); ImageDraw.Draw(m).ellipse([0, 0, 73, 73], fill=255)
    im.paste(av, (30, 36), m)
    d.text((122, 44), "La Birrieria", font=FIG(30), fill=CREMA)
    d.text((122, 82), "7151-2453", font=FIG6(22), fill=(220, 200, 170))
    # barra para escribir
    d.rounded_rectangle([20, SH - 96, SW - 100, SH - 30], radius=33, fill=WHITE)
    d.ellipse([SW - 86, SH - 96, SW - 20, SH - 30], fill=FUEGO)
    d.polygon([(SW - 64, SH - 80), (SW - 38, SH - 63), (SW - 64, SH - 46)], fill=WHITE)
    lines = []
    f = FIG6(23)
    for raw in DATA["mensaje"].split("\n"):
        if not raw: lines.append(""); continue
        cur = ""
        for w in raw.split(" "):
            test = (cur + " " + w).strip()
            if f.getlength(test) > 420: lines.append(cur); cur = w
            else: cur = test
        lines.append(cur)
    lh = 31
    bw, bh = 470, lh * len(lines) + 56
    k = back_out((t - 0.25) / 0.35)
    if t < 0.25:
        d.text((44, SH - 77), "Hola La Birrieria, quiero hacer…", font=FIG6(22), fill=(110, 95, 85))
    if k > 0.01:
        bub = Image.new("RGBA", (bw, bh), (0, 0, 0, 0)); bd = ImageDraw.Draw(bub)
        bd.rounded_rectangle([0, 0, bw - 1, bh - 1], radius=22, fill=(255, 246, 214), outline=(226, 205, 160), width=2)
        y = 22
        for ln in lines:
            draw_fb(bd, (24, y), ln, f, TINTA); y += lh
        draw_fb(bd, (bw - 104, bh - 34), "19:31 ✓✓", FIG6(19), (120, 140, 160))
        bub = bub.resize((max(1, int(bw * k)), max(1, int(bh * k))), Image.BILINEAR)
        x0 = SW - 24 - bub.width; y0 = SH - 120 - bub.height
        im.paste(bub, (x0, y0), bub)
    return im

# ---------------------------------------------------------------- escenas
TRAMOS = [  # (carpeta, paso, título, sticker)
    ("t1", "PASO 1", "ENTRÁ A LA WEB", ("ABIERTO", "11AM–11PM")),
    ("t2", "PASO 2", "ARMÁ TU PEDIDO", ("MENÚ", "COMPLETO")),
    ("t3", "PASO 3", "REVISÁ TU PEDIDO", ("SIN", "LLAMAR")),
    ("t4", "PASO 4", "RECOGER O EXPRÉS", ("A TU", "CASA")),
    ("t5", "PASO 5", "ENVIALO POR WHATSAPP", ("¡LISTO!", "")),
]
INTRO, CHAT, OUTRO = 3.0, 2.6, 6.0

def intro_frame(t):
    im = background(t, sun=False)
    if t < 1.35:
        k = ease_out((t - 0.06) / 0.25)
        sun_s = back_out(t / 0.5) * 1.0
        paste_c(im, SUN, W / 2, H / 2 - 40, scale=0.85 * sun_s)
        l1 = text_layer("¿ANTOJO", RYE(190), fill=CREMA, shadow=10, shadow_fill=TINTA, stroke=4, stroke_fill=TINTA)
        l2 = text_layer("DE BIRRIA?", fit("DE BIRRIA?", RYE, 1000, 170), fill=CREMA, shadow=10, shadow_fill=TINTA, stroke=4, stroke_fill=TINTA)
        shake = math.sin(t * 90) * 16 * clamp(1 - (t - 0.35) / 0.25) if t > 0.35 else 0
        if t > 0.06:
            paste_c(im, l1, W / 2 + shake, H / 2 - 170, scale=2.2 - 1.2 * k, rot=-3)
            paste_c(im, l2, W / 2 - shake, H / 2 + 40, scale=2.2 - 1.2 * ease_out((t - 0.14) / 0.25), rot=-3)
        sub = text_layer("LO MEJOR DE LA BIRRIA", FIG(46), fill=TINTA)
        paste_c(im, sub, W / 2, H / 2 + 260, alpha=ease_out((t - 0.6) / 0.3))
    else:
        tt = t - 1.35
        rows = [("YA PODÉS", TINTA, None, 150), ("PEDIR", FUEGO, None, 260), ("EN NUESTRA WEB", CREMA, CONSOME, 130)]
        y = 470
        for i, (txt, col, bg, size) in enumerate(rows):
            f = fit(txt, LILITA, 940, size)
            l = text_layer(txt, f, fill=col, shadow=0 if bg else 9, shadow_fill=TINTA, stroke=0 if bg else 3, stroke_fill=TINTA)
            if bg:
                box = Image.new("RGBA", (l.width + 70, l.height + 54), bg + (255,)); box.alpha_composite(l, (35, 27)); l = box
            k = back_out((tt - i * 0.1) / 0.35)
            paste_c(im, l, W / 2 + (1 - k) * W * (1 if i % 2 else -1), y + l.height / 2, rot=-2 if bg else 0)
            y += l.height + 34
        paste_c(im, LOGO_SM, W / 2, 1520, scale=back_out((tt - 0.35) / 0.4) * 1.15, rot=-(tt * 40))
    if t < 0.05 or 1.33 < t < 1.39: im = Image.new("RGBA", (W, H), CREMA + (255,))
    return im

def frames_of(folder):
    d = os.path.join(FR, folder)
    return [os.path.join(d, f) for f in sorted(os.listdir(d))]

def clip_frame(spec, idx, screen, t_global, first, last_shot=None):
    folder, step, title, st = spec
    t = idx / FPS
    im = background(t_global)
    y_off = (1 - ease_out(t / 0.45)) * 1300 if first else 0
    sc = 1.0 if first else 1.0 + 0.04 * (1 - ease_out(t / 0.25))
    paste_c(im, phone(screen), PHONE_CX + 13, PHONE_CY + 13 + y_off, scale=sc)
    lab, big = caption(step, title)
    paste_c(im, lab, W / 2 - (1 - back_out(t / 0.35)) * W, 150)
    paste_c(im, big, W / 2 + (1 - back_out((t - 0.06) / 0.35)) * W, 150 + 48 + big.height / 2)
    paste_c(im, sticker(st), W - 150, PHONE_CY - SH / 2 + 70 + y_off,
            scale=back_out((t - 0.2) / 0.35) * (1 + 0.04 * math.sin(t * 6)), rot=12 + 7 * math.sin(t * 3))
    paste_c(im, LOGO_SM, 150, PHONE_CY + SH / 2 - 30 + y_off, scale=0.9, rot=-t_global * 30)
    # toques sobre la pantalla
    ox, oy = PHONE_CX - SW / 2, PHONE_CY - SH / 2
    for tq in DATA["toques"].get(folder, []):
        k = (idx + 1 - tq["frame"]) / 14
        tap_ring(im, ox + tq["x"], oy + tq["y"] + y_off, k)
    if idx < 2: im.alpha_composite(Image.new("RGBA", (W, H), WHITE + (int(190 - idx * 85),)))
    return im

def outro_frame(t):
    im = background(t + 30, sun=False)
    paste_c(im, SUN, W / 2, 560, scale=0.78 * back_out(t / 0.5))
    paste_c(im, LOGO_BIG, W / 2, 560, scale=back_out((t - 0.1) / 0.5), rot=(1 - ease_out((t - 0.1) / 0.6)) * 160)
    big = text_layer("¡PEDÍ YA!", RYE(200), fill=FUEGO, shadow=12, shadow_fill=TINTA, stroke=4, stroke_fill=TINTA)
    if t > 0.5:
        k = ease_out((t - 0.5) / 0.2)
        shake = math.sin(t * 80) * 12 * clamp(1 - (t - 0.7) / 0.2) if t > 0.7 else 0
        paste_c(im, big, W / 2 + shake, 1030, scale=2.1 - 1.1 * k, rot=-3)
    items = [
        (pill(SITE_URL, fit(SITE_URL, FIG, 860, 46), FUEGO, WHITE), 1235, 0.9),
        (text_layer("@labirrieria__", FIG(62), fill=TINTA), 1370, 1.1),
        (pill("WHATSAPP 7151-2453", FIG(48), VERDE, WHITE), 1500, 1.3),
        (text_layer("RECOGER EN EL LOCAL  ·  SERVICIO EXPRÉS", fit("RECOGER EN EL LOCAL  ·  SERVICIO EXPRÉS", FIG, 960, 38), fill=BRASA), 1645, 1.5),
        (text_layer("TODOS LOS DÍAS 11 A.M.–11 P.M.  ·  TURRIALBA", fit("TODOS LOS DÍAS 11 A.M.–11 P.M.  ·  TURRIALBA", FIG, 960, 38), fill=TINTA), 1715, 1.6),
    ]
    for l, y, dl in items:
        kk = back_out((t - dl) / 0.35)
        paste_c(im, l, W / 2, y + (1 - kk) * 120, alpha=clamp((t - dl) / 0.15))
    if t < 0.05: im = Image.new("RGBA", (W, H), CREMA + (255,))
    return im

# ---------------------------------------------------------------- audio (mismo ritmo que la promo de KTR, más latino)
def make_beat(total, path, bpm=112, sr=44100, hits=()):
    n = int(total * sr); out = np.zeros(n); beat = 60 / bpm
    rng = np.random.default_rng(11)
    def add(sig, at):
        i = int(at * sr); j = min(n, i + len(sig))
        if i < n: out[i:j] += sig[: j - i]
    tk = np.arange(int(0.35 * sr)) / sr
    kick = np.sin(2 * np.pi * (45 * tk + 90 * (1 - np.exp(-tk * 30)) / 30)) * np.exp(-tk * 9) * 0.9
    th = np.arange(int(0.05 * sr)) / sr
    hat = np.diff(np.concatenate([[0], rng.standard_normal(len(th)) * np.exp(-th * 90) * 0.18]))
    tc = np.arange(int(0.08 * sr)) / sr
    clave = np.sin(2 * np.pi * 2500 * tc) * np.exp(-tc * 60) * 0.25        # clave de madera
    tcl = np.arange(int(0.25 * sr)) / sr
    clap = rng.standard_normal(len(tcl)) * np.exp(-tcl * 22) * 0.4
    bass = [55.0, 55.0, 73.42, 65.41]
    t = 0.0; k = 0
    while t < total - 0.3:
        add(kick, t)
        if k % 2 == 1: add(clap, t)
        add(hat, t + beat / 2)
        if k % 4 in (0, 2): add(clave, t + beat * 0.75)                      # patrón tipo cumbia
        if k % 4 == 3: add(clave, t + beat * 0.25)
        f = bass[(k // 4) % 4]; tb = np.arange(int(beat * 0.45 * sr)) / sr
        add(np.tanh(np.sin(2 * np.pi * f * tb) * 3) * np.exp(-tb * 5) * 0.28, t + beat / 2)
        t += beat; k += 1
    for at in hits:
        tw = np.arange(int(0.4 * sr)) / sr
        add(rng.standard_normal(len(tw)) * np.sin(np.pi * tw / 0.4) ** 2 * 0.22, max(0, at - 0.3))
        tb = np.arange(int(0.6 * sr)) / sr
        add(np.sin(2 * np.pi * (40 + 60 * np.exp(-tb * 15)) * tb) * np.exp(-tb * 5) * 0.8, at)
    fade = int(1.2 * sr); out[-fade:] *= np.linspace(1, 0, fade)
    pcm = (np.tanh(out * 1.2) * 0.85 * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())

# ---------------------------------------------------------------- render: un archivo por escena
def encoder(path):
    return subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                             "-pix_fmt", "yuv420p", "-r", str(FPS), path], stdin=subprocess.PIPE)

def scene(name, frames_iter):
    tmp = os.path.join(FR, f"_{name}.tmp.mp4"); dst = os.path.join(FR, f"{name}.mp4")
    p = encoder(tmp); n = 0
    for im in frames_iter:
        p.stdin.write(im.convert("RGB").tobytes()); n += 1
    p.stdin.close()
    if p.wait() != 0: raise SystemExit(f"ffmpeg falló en {name}")
    os.replace(tmp, dst)
    print(name, n, "cuadros", flush=True)
    return dst, n

def main(only=None):
    parts, t0 = [], 0.0
    hits = [0.06, 1.35, INTRO]
    def run(name, gen, n):
        nonlocal t0
        if only and name not in only:
            parts.append(os.path.join(FR, f"{name}.mp4")); t0 += n / FPS; return
        parts.append(scene(name, gen)[0]); t0 += n / FPS
    run("s0_intro", (intro_frame(i / FPS) for i in range(int(INTRO * FPS))), int(INTRO * FPS))
    for i, spec in enumerate(TRAMOS):
        fs = frames_of(spec[0]); start = t0
        def gen(fs=fs, spec=spec, start=start, first=(i == 0)):
            for j, f in enumerate(fs):
                yield clip_frame(spec, j, Image.open(f).convert("RGB"), start + j / FPS, first)
            if spec[0] == "t5":                                                   # pantalla del chat al final
                for j in range(int(CHAT * FPS)):
                    k = len(fs) + j
                    yield clip_frame(spec, k, chat_screen(j / FPS), start + k / FPS, False)
        n = len(fs) + (int(CHAT * FPS) if spec[0] == "t5" else 0)
        run(f"s{i + 1}_{spec[0]}", gen(), n)
        hits.append(t0)
    run("s9_outro", (outro_frame(i / FPS) for i in range(int(OUTRO * FPS))), int(OUTRO * FPS))
    total = t0
    hits[-1] = total - OUTRO + 0.5
    wav = os.path.join(FR, "beat.wav"); make_beat(total, wav, hits=hits)
    lst = os.path.join(FR, "lista.txt")
    open(lst, "w").write("".join(f"file '{p}'\n" for p in parts))
    tmp = OUT.replace(".mp4", ".tmp.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-i", wav,
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", tmp], check=True)
    os.replace(tmp, OUT)
    print("listo:", OUT, round(total, 2), "s")

if __name__ == "__main__":
    import sys
    main(set(sys.argv[1:]) or None)
