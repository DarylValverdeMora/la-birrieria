(() => {
  const { negocio: N, favoritos, menu, supabase: SB } = window.LB;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const crc = (n) => "₡" + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const waLink = (text) => `https://wa.me/${N.whatsapp}?text=${encodeURIComponent(text)}`;
  const FLAME = '<svg class="flame" viewBox="0 0 18 22" aria-hidden="true"><path d="M9 0c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9Z"/></svg>';

  /* ---------- Datos fijos en la página ---------- */
  $$(".js-wa").forEach((a) => (a.href = waLink(`Hola ${N.nombre}, quiero hacer un pedido.`)));
  $$(".js-ig").forEach((a) => (a.href = `https://www.instagram.com/${N.instagram}/`));
  $$(".js-map, #map").forEach((a) => (a.href = N.mapsUrl));
  $$("[data-tel]").forEach((el) => (el.textContent = N.telefonoVisible));
  $$("[data-dir]").forEach((el) => (el.textContent = N.direccion));
  $$("[data-pagos]").forEach((el) => (el.textContent = N.pagos));
  $("#yr").textContent = new Date().getFullYear();

  /* ---------- Abierto / cerrado (hora de Costa Rica, UTC-6) ---------- */
  const crNow = () => { const d = new Date(Date.now() + (new Date().getTimezoneOffset() - 360) * 60000); return d; };
  const enHorario = (d = crNow()) => { const h = d.getHours() + d.getMinutes() / 60; return h >= N.horario.abre && h < N.horario.cierra; };
  function updateStatus() {
    const d = crNow();
    const open = enHorario(d);
    $("#status").classList.toggle("is-open", open);
    $("#status-txt").textContent = open ? "Abierto ahora · cerramos a las 11 p.m." : "Cerrado ahora · abrimos a las 11 a.m.";
    const dias = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
    const orden = [1, 2, 3, 4, 5, 6, 0];
    $("#week").innerHTML = orden.map((i) =>
      `<li class="${i === d.getDay() ? "today" : ""}"${i === d.getDay() ? ' aria-current="date"' : ""}><b>${dias[i]}</b>11–11</li>`).join("");
  }
  updateStatus();

  /* ---------- Cinta ---------- */
  const words = ["BIRRIATACOS", "QUESABIRRIAS", "BIRRIARAMEN", "BURRIPIZZA", "PAPAS GOAT", "CONSOMÉ", "MINI BURGERS", "BIRRIAFRIES"];
  const half = words.map((w) => `<span>${w}${FLAME}</span>`).join("");
  $("#marquee").innerHTML = half + half;

  /* ---------- Gotas de consomé ---------- */
  (function drips() {
    const ds = [[40, 22, 30], [150, 16, 44], [250, 26, 24], [380, 18, 50], [470, 30, 28], [600, 16, 40], [700, 24, 52], [820, 20, 30], [930, 28, 46], [1050, 18, 26], [1130, 22, 42]];
    let p = "M0 0 H1200 V8";
    for (const [x, w, L] of ds.slice().reverse()) {
      p += ` L${x + w} 8 C${x + w} 18 ${x + w} ${L} ${x + w / 2} ${L} C${x} ${L} ${x} 18 ${x} 8`;
    }
    p += " L0 8 Z";
    $$("[data-drip] path").forEach((el) => el.setAttribute("d", p));
  })();

  /* ---------- Menú (precios y agotados vienen de la base; data.js es el respaldo) ---------- */
  const index = {};
  menu.forEach((c) => c.items.forEach((it) => (index[it.id] = it)));
  const AGOTADO = new Set();                       // ids del menú: item o item|variante
  // Estas variantes usan el id que ya tenía el producto, para no perder su historial de pedidos.
  const MISMO_ID = { "birriatacos-junior|Con papas": "birriatacos-junior", "tacos-pollo|4 ×": "tacos-pollo" };
  const mid = (id, v) => (v ? MISMO_ID[`${id}|${v}`] || `${id}|${v}` : id);
  let PAUSA = null;                                // mensaje si los pedidos web están pausados

  // Foto del producto (opcional): el nombre va al lado, por eso no se repite en el alt.
  const claseFoto = (it) => (it.foto ? " con-foto" : "");
  const foto = (it) => (it.foto ? `<img class="it-foto" src="${esc(it.foto)}" alt="" width="480" height="480" loading="lazy" decoding="async">` : "");

  const fotoVar = (it, v) => (it.fotos && it.fotos[v] ? `<img class="var-foto" src="${esc(it.fotos[v])}" alt="" width="480" height="480" loading="lazy" decoding="async">` : "");

  function pintarMenu() {
    $("#favs").innerHTML = favoritos.map((f, i) => {
      const it = index[f.id];
      const precio = it ? (it.variantes ? (it.variantes.find(([v]) => v === f.variante) || it.variantes[0])[1] : it.precio) : f.desde;
      const off = AGOTADO.has(mid(f.id, f.variante));
      return `
    <article class="fav">
      ${i === 0 ? '<span class="fav-badge">El clásico</span>' : ""}
      <div class="fav-img"><img src="${f.img}" alt="${esc(f.nombre)}" width="${f.w}" height="${f.h}" loading="${i ? "lazy" : "eager"}"></div>
      <div class="fav-body">
        <div class="fav-top"><h3>${esc(f.nombre)}</h3><span class="fav-price">${f.variante ? "<small>desde</small>" : ""}${crc(precio)}</span></div>
        <p>${esc(f.texto)}</p>
        <button class="btn btn-fire" type="button" data-add="${f.id}" ${f.variante ? `data-var="${esc(f.variante)}"` : ""} ${off ? 'disabled aria-disabled="true"' : ""}>${off ? "Agotado hoy" : "Agregar" + (f.boton ? " " + esc(f.boton) : "")}</button>
      </div>
    </article>`;
    }).join("");

    $("#cats").innerHTML = menu.map((c) => `<button class="cat" type="button" role="tab" data-cat="${c.id}" aria-controls="${c.id}">${esc(c.titulo)}</button>`).join("");
    $("#board").innerHTML = menu.map((c, i) => `
    <section class="block" id="${c.id}" role="tabpanel" aria-labelledby="${c.id}-t">
      <div class="block-head">${FLAME}<h3 id="${c.id}-t">${esc(c.titulo)}</h3></div>
      ${c.nota ? `<p class="block-note">${esc(c.nota)}</p>` : ""}
      <ul class="items">
        ${c.items.map((it) => it.variantes ? `
          <li class="it${claseFoto(it)}" data-txt="${esc((it.nombre + " " + c.titulo).toLowerCase())}">
            ${foto(it)}
            <div class="it-body">
            <div class="it-row"><span class="it-name">${esc(it.nombre)}</span></div>
            ${it.desc ? `<p class="it-desc">${esc(it.desc)}</p>` : ""}
            </div>
            <div class="vars${it.fotos ? " con-fotos" : ""}">
              ${it.variantes.map(([v, p]) => AGOTADO.has(mid(it.id, v))
                ? `<button class="var off" type="button" disabled aria-label="${esc(it.nombre)} ${esc(v)}: agotado">${fotoVar(it, v)}<b>${esc(v)}</b><span>Agotado</span></button>`
                : `<button class="var" type="button" data-add="${it.id}" data-var="${esc(v)}" aria-label="Agregar ${esc(it.nombre)} ${esc(v)} por ${crc(p)}">${fotoVar(it, v)}<b>${esc(v)}</b><span>${crc(p)}</span><i class="var-mas" aria-hidden="true">+</i></button>`).join("")}
            </div>
          </li>` : `
          <li class="it${claseFoto(it)}${AGOTADO.has(it.id) ? " off" : ""}" data-txt="${esc((it.nombre + " " + c.titulo + " " + (it.desc || "")).toLowerCase())}">
            ${foto(it)}
            <div class="it-body">
            <div class="it-row">
              <span class="it-name">${esc(it.nombre)}</span><span class="dots"></span>
              <span class="it-price">${AGOTADO.has(it.id) ? "Agotado" : crc(it.precio)}</span>
              ${AGOTADO.has(it.id) ? `<span class="add add-off" aria-hidden="true">–</span>` : `<button class="add" type="button" data-add="${it.id}" aria-label="Agregar ${esc(it.nombre)}">+</button>`}
            </div>
            ${it.desc ? `<p class="it-desc">${esc(it.desc)}</p>` : ""}
            </div>
          </li>`).join("")}
      </ul>
      ${menu[i + 1] ? `<button class="next-cat" type="button" data-cat="${menu[i + 1].id}">Seguir con ${esc(menu[i + 1].titulo)} →</button>` : ""}
    </section>`).join("") + `<p class="no-hay" id="no-hay" hidden>No encontramos eso en el menú. Probá con otra palabra.</p>`;
    aplicarVista();
  }

  async function menuDesdeBase() {
    if (!SB || !SB.url) return;
    const H = { apikey: SB.key };
    try {
      const [rows, aj] = await Promise.all([
        fetch(`${SB.url}/rest/v1/menu?select=id,item_id,variante,precio,disponible`, { headers: H }).then((r) => (r.ok ? r.json() : null)),
        fetch(`${SB.url}/rest/v1/ajustes?select=pedidos_web,mensaje_pausa`, { headers: H }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (Array.isArray(rows) && rows.length) {
        const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
        AGOTADO.clear();
        Object.values(index).forEach((it) => {
          if (it.variantes) it.variantes.forEach((pair) => {
            const r = byId[mid(it.id, pair[0])];
            if (r) { pair[1] = r.precio; if (!r.disponible) AGOTADO.add(r.id); }
          });
          else { const r = byId[it.id]; if (r) { it.precio = r.precio; if (!r.disponible) AGOTADO.add(r.id); } }
        });
        // El carrito guardado se pone al día: precios nuevos y fuera lo agotado o lo que ya no está en el menú.
        Object.entries(cart).forEach(([k, l]) => {
          const r = byId[mid(l.id, l.variante)];
          if (!r || !r.disponible || !index[l.id]) delete cart[k]; else l.precio = r.precio;
        });
        save(); pintarMenu(); render();
      }
      if (Array.isArray(aj) && aj[0] && aj[0].pedidos_web === false) { PAUSA = aj[0].mensaje_pausa; render(); }
    } catch {}
  }

  // Fuera de horario se puede armar el pedido, pero no enviarlo ni pagarlo. La base también lo revisa (horario.sql).
  const bloqueado = () => !!PAUSA || !enHorario();
  function pintarBloqueo() {
    const el = $("#pausa");
    const html = PAUSA ? esc(PAUSA)
      : enHorario() ? ""
      : `Ahora estamos cerrados. Tu pedido queda guardado en este dispositivo y lo podés enviar cuando abramos, a las 11 a.m.${metodoPago() === "sinpe" ? ` No hagás el SINPE todavía. ¿Ya lo hiciste? <a href="${waLink(message())}" target="_blank" rel="noopener">Escribinos por WhatsApp</a>.` : ""}`;
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
    el.hidden = !html;
  }

  // Menú por pestañas: se ve una categoría a la vez; la búsqueda mira todo el menú.
  let CAT = menu[0].id;
  const quitarTildes = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function aplicarVista() {
    const q = quitarTildes($("#menu-q").value.trim());
    let hay = 0;
    $$(".block").forEach((b) => {
      if (!q) {
        b.hidden = b.id !== CAT;
        b.querySelectorAll(".it").forEach((li) => (li.hidden = false));
        const nx = b.querySelector(".next-cat"); if (nx) nx.hidden = false;
        return;
      }
      let n = 0;
      b.querySelectorAll(".it").forEach((li) => { const ok = quitarTildes(li.dataset.txt || "").includes(q); li.hidden = !ok; n += ok; });
      b.hidden = n === 0; hay += n;
      const nx = b.querySelector(".next-cat"); if (nx) nx.hidden = true;
    });
    $("#no-hay").hidden = !q || hay > 0;
    $$(".cat").forEach((c) => c.setAttribute("aria-selected", !q && c.dataset.cat === CAT ? "true" : "false"));
    const cur = $(`.cat[data-cat="${CAT}"]`), row = $("#cats");
    if (cur && !q) row.scrollTo({ left: cur.offsetLeft - row.clientWidth / 2 + cur.clientWidth / 2, behavior: "smooth" });
  }
  function irACategoria(id) {
    CAT = id; $("#menu-q").value = ""; aplicarVista();
    // si el comienzo del menú quedó arriba de la pantalla, volver a él
    const top = $("#board").getBoundingClientRect().top + scrollY - $(".cats").offsetHeight - $(".top").offsetHeight - 12;
    if (scrollY > top) window.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (b) irACategoria(b.dataset.cat);
  });
  let tBuscar;
  $("#menu-q").addEventListener("input", () => { clearTimeout(tBuscar); tBuscar = setTimeout(aplicarVista, 120); });

  /* ---------- Pedido ---------- */
  const KEY = "lb-pedido-v1";
  let cart = {};
  try { cart = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { cart = {}; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch {} };

  function add(id, variante) {
    const it = index[id];
    if (!it) return;
    let precio = it.precio;
    if (it.variantes) {
      const v = it.variantes.find(([n]) => n === variante) || it.variantes[0];
      variante = v[0]; precio = v[1];
    }
    const k = id + "|" + (variante || "");
    cart[k] = cart[k] || { id, nombre: it.nombre, variante: variante || "", precio, qty: 0 };
    cart[k].qty++;
    save(); render();
    toast(`Agregado: ${it.nombre}${variante ? " " + variante : ""}`);
    $("#cartbar").classList.remove("bump"); void $("#cartbar").offsetWidth; $("#cartbar").classList.add("bump");
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-add]");
    if (!b) return;
    add(b.dataset.add, b.dataset.var);
    b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
  });

  const lines = () => Object.entries(cart).filter(([, l]) => l.qty > 0);
  const total = () => lines().reduce((s, [, l]) => s + l.precio * l.qty, 0);
  const count = () => lines().reduce((s, [, l]) => s + l.qty, 0);

  // El comprobante se pide solo al recoger: en exprés el total se confirma antes por WhatsApp.
  const pideComprobante = () => metodoPago() === "sinpe" && !$("#e-expres").checked;
  let enviando = false;
  const PAGO_TXT = { efectivo: "Efectivo", sinpe: "SINPE Móvil", tarjeta: "Tarjeta" };
  const metodoPago = () => ($('input[name="pago"]:checked') || {}).value || "";
  // Solo se pregunta en exprés: es para que el repartidor lleve el vuelto.
  const montoEfectivo = () => { if (!$("#e-expres").checked) return null; const v = Math.round(+$("#f-paga-con").value || 0); return v > 0 ? v : null; };
  function message(numero) {
    const expres = $("#e-expres").checked;
    const out = [`Hola ${N.nombre}, quiero hacer este pedido${numero ? ` (pedido #${numero})` : ""}:`, ""];
    lines().forEach(([, l]) => {
      const name = l.variante ? `${l.nombre} (${l.variante.replace(" ×", " unidades")})` : l.nombre;
      out.push(`• ${l.qty} × ${name} — ${crc(l.precio * l.qty)}`);
    });
    out.push("", `Total aproximado: ${crc(total())}`, `Entrega: ${expres ? "Servicio exprés" : "Recojo en el local"}`);
    const nombre = $("#f-nombre").value.trim();
    const dir = $("#f-dir").value.trim();
    const nota = $("#f-nota").value.trim();
    if (nombre) out.push(`Nombre: ${nombre}`);
    const tel = $("#f-tel").value.trim();
    if (tel) out.push(`Teléfono: ${tel}`);
    if (expres && dir) out.push(`Dirección: ${dir}`);
    if (expres && UBIC) out.push(`Ubicación: ${mapsLink(UBIC)}`);
    const pago = metodoPago();
    if (pago) {
      const pagaCon = pago === "efectivo" ? montoEfectivo() : null;
      const conComp = pago === "sinpe" && expres ? " (pago cuando me confirmen el total)" : "";
      out.push(`Pago: ${PAGO_TXT[pago]}${pagaCon ? ` (pago con ${crc(pagaCon)})` : ""}${conComp}`);
    }
    if (nota) out.push(`Nota: ${nota}`);
    return out.join("\n");
  }

  function render() {
    const n = count();
    $("#cartbar").hidden = n === 0;
    $("#wafab").hidden = n > 0;
    $("#cartbar-n").textContent = n;
    $("#cartbar-p").textContent = crc(total());
    $("#lines").innerHTML = lines().map(([k, l]) => `
      <li class="line">
        <span class="line-name">${esc(l.nombre)}${l.variante ? `<small>${esc(l.variante)}</small>` : ""}</span>
        <span class="line-sub">${crc(l.precio * l.qty)}</span>
        <div class="qty">
          <button type="button" data-q="-1" data-k="${esc(k)}" aria-label="Quitar uno de ${esc(l.nombre)}">−</button>
          <output>${l.qty}</output>
          <button type="button" data-q="1" data-k="${esc(k)}" aria-label="Agregar otro ${esc(l.nombre)}">+</button>
        </div>
      </li>`).join("");
    $("#empty").hidden = n > 0;
    $("#total").textContent = crc(total());
    pintarDatosSinpe();
    pintarBloqueo();
    const cerrado = bloqueado();
    $("#comp-field").hidden = !pideComprobante() || cerrado;   // cerrado no se piden pagos
    const send = $("#send");
    const directo = pideComprobante();                   // para recoger con SINPE: no pasa por WhatsApp
    if (!enviando) send.textContent = cerrado && !PAUSA ? "Abrimos a las 11 a.m." : directo ? "Enviar pedido" : "Enviar pedido por WhatsApp";
    $("#nota-directo").hidden = !directo || cerrado; $("#nota-wa").hidden = directo || cerrado;
    if (n > 0 && !cerrado) { send.href = directo ? "#" : waLink(message()); send.removeAttribute("aria-disabled"); send.tabIndex = 0; }
    else { send.href = "#"; send.setAttribute("aria-disabled", "true"); send.tabIndex = -1; }
  }

  $("#lines").addEventListener("click", (e) => {
    const b = e.target.closest("[data-q]");
    if (!b) return;
    const l = cart[b.dataset.k];
    if (!l) return;
    l.qty += Number(b.dataset.q);
    if (l.qty <= 0) delete cart[b.dataset.k];
    save(); render();
  });

  /* ---------- Comprobante de SINPE Móvil ---------- */
  const COMP_MAX = 2 * 1024 * 1024;                      // mismo tope que la bodega en Supabase
  const COMP_AYUDA = "Foto, captura de pantalla o PDF. Solo lo ve el personal del local.";
  const COMP_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
  let COMP = null;                                       // { blob, ext, subido, pedido }
  let leyendoComp = 0;                                   // descarta lecturas viejas si cambian el archivo rápido

  function pintarDatosSinpe() {
    const { numero, titular } = N.sinpe || {};
    const monto = `<strong>${crc(total())}</strong>`;
    $("#comp-datos").innerHTML = (numero
      ? `Hacé el SINPE por ${monto} al <strong>${esc(numero)}</strong>${titular ? `, a nombre de ${esc(titular)},` : ""} y adjuntá el comprobante.`
      : `Hacé el SINPE por ${monto} y adjuntá el comprobante. ¿No tenés el número? <a href="${waLink(`Hola ${N.nombre}, ¿a qué número les hago el SINPE?`)}" target="_blank" rel="noopener">Pedilo por WhatsApp</a>.`);
  }
  function errorComp(msg) {
    $("#comp-field").classList.toggle("falta", !!msg);
    $("#f-comp").toggleAttribute("aria-invalid", !!msg);
    $("#comp-msg").textContent = msg || COMP_AYUDA;
  }
  function limpiarComp() {
    leyendoComp++; COMP = null; $("#f-comp").value = "";
    $("#comp-ok").hidden = true; $("#comp-btn").hidden = false;
    $("#comp-img").hidden = true; $("#comp-img").removeAttribute("src");
    errorComp("");
  }
  // Las fotos se achican antes de subirlas: gastan menos datos y pierden la ubicación que guarda la cámara.
  async function achicar(file) {
    const bmp = await createImageBitmap(file);
    const lienzo = (max, fondo) => {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const x = c.getContext("2d"); x.fillStyle = fondo; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
      return c;
    };
    const blob = await new Promise((ok) => lienzo(2000, "#fff").toBlob(ok, "image/jpeg", 0.85));
    const mini = lienzo(240, "#fff").toDataURL("image/jpeg", 0.8);
    bmp.close();
    if (!blob) throw new Error("imagen");
    return { blob, mini };
  }
  $("#f-comp").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;                                   // canceló: se queda el que ya tenía
    limpiarComp();
    const turno = leyendoComp;
    let blob = file, mini = "";
    if (file.type !== "application/pdf") {
      $("#comp-msg").textContent = "Preparando la imagen…";
      try { ({ blob, mini } = await achicar(file)); }
      catch { if (turno === leyendoComp) errorComp("No pudimos leer ese archivo. Adjuntá una captura de pantalla o un PDF."); return; }
      if (turno !== leyendoComp) return;
    }
    if (blob.size > COMP_MAX) { errorComp("Ese archivo pesa más de 2 MB. Adjuntá una captura de pantalla del comprobante."); return; }
    COMP = { blob, ext: COMP_EXT[blob.type] };
    if (mini) { $("#comp-img").src = mini; $("#comp-img").hidden = false; }
    $("#comp-nombre").textContent = file.name;
    $("#comp-ok").hidden = false; $("#comp-btn").hidden = true;
    errorComp("");
    $("#send-error").hidden = true;
  });
  const uuid = () => {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + x.toString(16).padStart(2, "0")).join("");
  };
  // Devuelve el nombre del archivo. Si reintentan el mismo pedido, no se sube otra vez.
  async function subirComprobante() {
    const pedido = JSON.stringify(cart);
    if (COMP.subido && COMP.pedido === pedido) return COMP.subido;
    const nombre = `${uuid()}.${COMP.ext}`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 45000);
    try {
      const res = await fetch(`${SB.url}/storage/v1/object/comprobantes/${nombre}`, {
        method: "POST", signal: ctrl.signal, body: COMP.blob,
        headers: { apikey: SB.key, Authorization: `Bearer ${SB.key}`, "Content-Type": COMP.blob.type, "x-upsert": "false" },
      });
      if (!res.ok) throw new Error("subida " + res.status);
    } finally { clearTimeout(t); }
    COMP.subido = nombre; COMP.pedido = pedido;
    return nombre;
  }

  /* ---------- Enviar: guardar en la base y abrir WhatsApp ---------- */
  let motivoRechazo = "";                                // lo que respondió la base si no aceptó el pedido
  let rechazoCerrado = false;                            // no lo aceptó por horario o por pausa: no se sigue por WhatsApp
  async function guardarPedido(comprobante = null) {
    motivoRechazo = ""; rechazoCerrado = false;
    if (!SB || !SB.url || !SB.key) return null;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    try {
      const expres = $("#e-expres").checked;
      const res = await fetch(`${SB.url}/rest/v1/rpc/crear_pedido_web`, {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", apikey: SB.key },
        body: JSON.stringify({
          p_items: lines().map(([, l]) => ({ id: mid(l.id, l.variante), cantidad: l.qty })),
          p_cliente: $("#f-nombre").value.trim(),
          p_entrega: expres ? "expres" : "recojo",
          p_direccion: expres ? $("#f-dir").value.trim() : "",
          p_nota: $("#f-nota").value.trim(),
          p_telefono: $("#f-tel").value.trim(),
          p_pago: metodoPago(),
          p_paga_con: metodoPago() === "efectivo" ? montoEfectivo() : null,
          p_lat: expres && UBIC ? UBIC.lat : null,
          p_lng: expres && UBIC ? UBIC.lng : null,
          ...(comprobante ? { p_comprobante: comprobante } : {}),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.code === "P0001") {                      // mensajes escritos por nosotros en la base
          motivoRechazo = err.message;
          rechazoCerrado = err.hint === "cerrado" || /pausados/.test(err.message);
        }
        return null;
      }
      const data = await res.json();
      return (Array.isArray(data) ? data[0] : data)?.numero ?? null;
    } catch { return null; } finally { clearTimeout(t); }
  }

  $("#send").addEventListener("click", async (e) => {
    e.preventDefault();
    if (PAUSA) { toast("Los pedidos por la página están pausados"); return; }
    if (!enHorario()) { updateStatus(); render(); $("#pausa").scrollIntoView({ block: "center" }); toast("Ahora estamos cerrados"); return; }
    if ($("#f-web").value) { cart = {}; save(); render(); drawer.close(); return; }   // trampa para bots
    if (!count() || enviando) return;
    const telOk = /^(\+?506)?\d{8}$/.test($("#f-tel").value.replace(/[\s-]/g, ""));
    if (!telOk) {
      $("#f-tel").setAttribute("aria-invalid", "true"); $("#f-tel").focus();
      toast("Escribí tu número de WhatsApp (8 dígitos)"); return;
    }
    $("#f-tel").removeAttribute("aria-invalid");
    if ($("#e-expres").checked && !UBIC) {
      $("#ubic-field").classList.add("falta"); $("#ubic-field").scrollIntoView({ block: "center" });
      toast("Marcá tu ubicación de entrega"); return;
    }
    if (!metodoPago()) {
      $("#pago").classList.add("falta"); $("#pago").scrollIntoView({ block: "center" });
      toast("Elegí cómo vas a pagar"); return;
    }
    const sinpe = pideComprobante();
    if (sinpe && !COMP) {
      errorComp("Adjuntá el comprobante del SINPE para enviar el pedido."); $("#comp-field").scrollIntoView({ block: "center" });
      $("#f-comp").focus({ preventScroll: true });
      toast("Falta el comprobante del SINPE"); return;
    }
    if (!$("#f-priv").checked) {
      $("#f-priv").closest(".check").classList.add("falta"); $("#f-priv").focus();
      toast("Marcá que aceptás el aviso de privacidad"); return;
    }
    $("#f-priv").closest(".check").classList.remove("falta");
    try { localStorage.setItem("lb-cliente", JSON.stringify({ n: $("#f-nombre").value.trim(), t: $("#f-tel").value.trim() })); } catch {}
    enviando = true;
    $("#send-error").hidden = true;
    const send = $("#send"); const txt = send.textContent;
    send.textContent = "Registrando pedido…"; send.setAttribute("aria-busy", "true");
    // La ventana se abre dentro del clic para que el navegador no la bloquee.
    let w = null; if (!sinpe) try { w = window.open("", "_blank"); } catch {}
    let numero = null;
    if (sinpe) {
      let subido = false;
      try { const nombre = await subirComprobante(); subido = true; numero = await guardarPedido(nombre); } catch {}
      // Con SINPE no se sigue sin registrar el pedido: el local no vería el comprobante.
      if (!numero) {
        send.textContent = txt; send.removeAttribute("aria-busy"); enviando = false;
        if (COMP && /comprobante/i.test(motivoRechazo)) COMP.subido = null;
        const err = $("#send-error");
        err.innerHTML = `${esc(motivoRechazo || `${subido ? "No pudimos registrar tu pedido." : "No pudimos subir tu comprobante."} Revisá tu conexión e intentá de nuevo.`)} Si ya pagaste y sigue sin funcionar, <a href="${waLink(message(null))}" target="_blank" rel="noopener">mandanos el pedido por WhatsApp</a> y adjuntá ahí el comprobante.`;
        err.hidden = false; err.scrollIntoView({ block: "center" });
        return;
      }
      send.textContent = txt; send.removeAttribute("aria-busy"); enviando = false;
      mostrarRecibido(numero);
      return;
    }
    numero = await guardarPedido();
    if (rechazoCerrado) {
      if (w) w.close();
      send.textContent = txt; send.removeAttribute("aria-busy"); enviando = false;
      const err = $("#send-error");
      err.textContent = `${motivoRechazo} Tu pedido queda guardado en este dispositivo.`;
      err.hidden = false; err.scrollIntoView({ block: "center" });
      return;
    }
    const url = waLink(message(numero));
    if (w && !w.closed) { try { w.opener = null; w.location.href = url; } catch { location.href = url; } }
    else location.href = url;
    send.textContent = txt; send.removeAttribute("aria-busy"); enviando = false;
    if (numero) {
      cart = {}; save(); limpiarComp(); render(); drawer.close();
      toast(`Pedido #${numero} registrado`);
    }
  });

  // El pedido ya está en el panel: el local revisa el SINPE y le escribe al cliente.
  const recibido = $("#recibido");
  function mostrarRecibido(numero) {
    const tel = $("#f-tel").value.replace(/\D/g, "").slice(-8).replace(/(\d{4})(\d{4})/, "$1 $2");
    $("#rec-num").textContent = `#${numero}`;
    $("#rec-txt").textContent = `Vamos a revisar tu SINPE de ${crc(total())} y te confirmamos por WhatsApp al ${tel}.`;
    $("#rec-wa").href = waLink(`Hola ${N.nombre}, tengo una consulta sobre mi pedido #${numero}.`);
    cart = {}; save(); limpiarComp(); render(); drawer.close();
    if (typeof recibido.showModal === "function") recibido.showModal(); else recibido.setAttribute("open", "");
    $("#rec-t").focus();
  }
  $("#rec-ok").addEventListener("click", () => recibido.close());

  const form = $("#order-form");
  form.addEventListener("input", () => {
    const expres = $("#e-expres").checked;
    $("#dir-field").hidden = !expres;
    $("#ubic-field").hidden = !expres;
    $("#expres-note").hidden = !expres;
    // En exprés no hay tarjeta: el repartidor no lleva datáfono.
    $("#p-tarjeta-l").hidden = expres;
    $("#p-tarjeta-nota").hidden = !expres;
    if (expres && $("#p-tarjeta").checked) $("#p-tarjeta").checked = false;
    $("#paga-con-field").hidden = !(expres && metodoPago() === "efectivo");
    $("#sinpe-expres").hidden = !(expres && metodoPago() === "sinpe");
    if (metodoPago()) $("#pago").classList.remove("falta");
    render();
  });
  $("#expres-note").textContent = N.expres;
  try { const c = JSON.parse(localStorage.getItem("lb-cliente") || "null"); if (c) { $("#f-nombre").value = c.n || ""; $("#f-tel").value = c.t || ""; } } catch {}
  $("#clear").addEventListener("click", () => { cart = {}; save(); render(); });

  const drawer = $("#drawer");
  $("#cartbar").addEventListener("click", () => {
    if (typeof drawer.showModal === "function") drawer.showModal(); else drawer.setAttribute("open", "");
  });
  drawer.addEventListener("click", (e) => { if (e.target === drawer) drawer.close(); });

  /* ---------- Ubicación de entrega (exprés) ---------- */
  let UBIC = null;                                       // { lat, lng }
  const enCR = (lat, lng) => lat >= 8 && lat <= 11.3 && lng >= -86 && lng <= -82.5;
  const mapsLink = (u) => `https://www.google.com/maps?q=${u.lat.toFixed(6)},${u.lng.toFixed(6)}`;
  function ponerUbicacion(lat, lng, aviso = "") {
    UBIC = { lat, lng };
    $("#ubic-btns").hidden = true; $("#ubic-ok").hidden = false;
    $("#ubic-ver").href = mapsLink(UBIC);
    $("#ubic-msg").textContent = aviso;
    $("#ubic-field").classList.remove("falta");
    render();
  }
  $("#ubic-cambiar").addEventListener("click", () => { $("#ubic-btns").hidden = false; $("#ubic-ok").hidden = true; $("#ubic-msg").textContent = ""; });
  function pedirGPS() {
    return new Promise((ok, mal) => {
      if (!("geolocation" in navigator)) return mal(new Error("sin-gps"));
      navigator.geolocation.getCurrentPosition(ok, mal, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    });
  }
  $("#ubic-gps").addEventListener("click", async () => {
    const b = $("#ubic-gps"); b.disabled = true; $("#ubic-msg").textContent = "Buscando tu ubicación…";
    try {
      const { coords: c } = await pedirGPS();
      if (!enCR(c.latitude, c.longitude)) { $("#ubic-msg").textContent = "Tu ubicación no parece estar en Costa Rica. Elegí el punto en el mapa."; return; }
      ponerUbicacion(c.latitude, c.longitude, c.accuracy > 150
        ? `La ubicación es aproximada (±${Math.round(c.accuracy)} m). Si no es exacta, tocá "Cambiar" y elegí el punto en el mapa.`
        : "Si no estás en el lugar de entrega, tocá \"Cambiar\" y elegí el punto en el mapa.");
    } catch (e) {
      $("#ubic-msg").textContent = e && e.code === 1
        ? "No diste permiso para usar tu ubicación. Elegí el punto en el mapa."
        : "No pudimos obtener tu ubicación. Elegí el punto en el mapa.";
    } finally { b.disabled = false; }
  });

  // Mapa (Leaflet + OpenStreetMap). Se carga solo cuando alguien lo abre.
  const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
  let cargaLeaflet = null, MAPA = null;
  function cargarLeaflet() {
    if (window.L) return Promise.resolve();
    if (cargaLeaflet) return cargaLeaflet;
    cargaLeaflet = new Promise((ok, mal) => {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = LEAFLET + "leaflet.min.css"; css.crossOrigin = "anonymous";
      css.integrity = "sha384-c6Rcwz4e4CITMbu/NBmnNS8yN2sC3cUElMEMfP3vqqKFp7GOYaaBBCqmaWBjmkjb";
      document.head.appendChild(css);
      const js = document.createElement("script");
      js.src = LEAFLET + "leaflet.min.js"; js.crossOrigin = "anonymous";
      js.integrity = "sha384-NElt3Op+9NBMCYaef5HxeJmU4Xeard/Lku8ek6hoPTvYkQPh3zLIrJP7KiRocsxO";
      js.onload = ok; js.onerror = () => { cargaLeaflet = null; mal(new Error("leaflet")); };
      document.head.appendChild(js);
    });
    return cargaLeaflet;
  }
  const mapa = $("#mapa");
  $("#ubic-mapa").addEventListener("click", async () => {
    mapa.showModal(); $("#mapa-cargando").hidden = false; $("#mapa-cargando").textContent = "Cargando el mapa…";
    try { await cargarLeaflet(); } catch { $("#mapa-cargando").textContent = "No se pudo cargar el mapa. Revisá tu conexión e intentá de nuevo."; return; }
    $("#mapa-cargando").hidden = true;
    const centro = UBIC ? [UBIC.lat, UBIC.lng] : [N.coords.lat, N.coords.lng];
    if (!MAPA) {
      MAPA = L.map("mapa-div", { zoomControl: true, attributionControl: true }).setView(centro, 17);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(MAPA);
    } else MAPA.setView(centro, Math.max(MAPA.getZoom(), 16));
    setTimeout(() => MAPA.invalidateSize(), 60);
  });
  $("#mapa-cerrar").addEventListener("click", () => mapa.close());
  $("#mapa-gps").addEventListener("click", async () => {
    try { const { coords: c } = await pedirGPS(); if (MAPA && enCR(c.latitude, c.longitude)) MAPA.setView([c.latitude, c.longitude], 18); }
    catch { toast("No pudimos obtener tu ubicación. Mové el mapa a mano."); }
  });
  $("#mapa-ok").addEventListener("click", () => {
    if (!MAPA) return;
    const c = MAPA.getCenter();
    if (!enCR(c.lat, c.lng)) { toast("Ese punto está fuera de Costa Rica"); return; }
    ponerUbicacion(c.lat, c.lng, "");
    mapa.close();
  });

  /* ---------- Copiar número ---------- */
  $$("[data-copy]").forEach((b) => b.addEventListener("click", () => {
    const done = () => { b.textContent = "Copiado"; setTimeout(() => (b.textContent = "Copiar"), 1600); };
    const fallback = () => {
      const t = b.previousElementSibling; const r = document.createRange(); r.selectNodeContents(t);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = "Seleccionado";
    };
    try { navigator.clipboard.writeText(N.telefonoVisible).then(done, fallback); } catch { fallback(); }
  }));

  /* ---------- Aviso ---------- */
  let tt;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove("show"), 1600);
  }

  pintarMenu();
  render();
  menuDesdeBase();
  // El estado se revisa cada minuto y al volver a la pestaña: en el celular los relojes se detienen en segundo plano.
  const alDia = () => { updateStatus(); if (!enviando) render(); };
  setInterval(alDia, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) alDia(); });
})();
