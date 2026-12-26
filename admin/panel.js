(() => {
  if (!window.supabase?.createClient) {
    document.body.innerHTML = '<main class="login"><div class="login-card"><h1>Sin conexión</h1><p class="muted">No se pudo cargar el panel. Revisá el internet y recargá la página.</p><button class="btn btn-fire" id="recargar">Recargar</button></div></main>';
    document.getElementById("recargar").addEventListener("click", () => location.reload());
    return;
  }
  const { url, key } = window.LB.supabase;
  const LOCAL = window.LB.negocio.coords;
  const sb = window.supabase.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const crc = (n) => "₡" + String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  const COLS = [
    { id: "por_confirmar", titulo: "Por confirmar", c: "#2563EB", vacio: "Ningún pedido web esperando confirmación." },
    { id: "preparando", titulo: "En preparación", c: "#FF4A03", vacio: "Nada en la plancha." },
    { id: "listo", titulo: "Listos", c: "#1E9E4A", vacio: "Nada esperando entrega." },
  ];
  const ORIGEN = {
    web: { t: "🌐 Web", c: "#2563EB" },
    local: { t: "🍽️ Comer aquí", c: "#7C3AED" },
    llevar: { t: "🛍️ Para llevar", c: "#0D9488" },
  };
  // "nuevo" (pedidos viejos o creados en el local) se trata igual que "en preparación".
  const SIGUIENTE = { por_confirmar: "preparando", nuevo: "listo", preparando: "listo" };
  const ANTERIOR = { listo: "preparando" };
  const BOTON = { por_confirmar: "Pasar a cocina", nuevo: "Listo", preparando: "Listo", listo: "Entregar" };
  const columna = (estado) => (estado === "nuevo" ? "preparando" : estado);

  const S = { pedidos: [], vista: "preparando", perfil: null, conocidos: new Map(), primeraCarga: true, sonido: true };

  /* ---------- Sesión ---------- */
  function show(id) { ["#login", "#noaccess", "#app"].forEach((s) => ($(s).hidden = s !== id)); }

  async function arrancar(session) {
    if (!session) { show("#login"); return; }
    let { data: perfil, error } = await sb.from("perfiles").select("rol, nombre, edita_menu").eq("user_id", session.user.id).maybeSingle();
    if (error) {
      // Base sin actualizar (falta etapa4.sql): se entra igual, sin las herramientas nuevas.
      ({ data: perfil, error } = await sb.from("perfiles").select("rol, nombre").eq("user_id", session.user.id).maybeSingle());
    }
    if (error) {
      console.error("Perfil:", error);
      $("#na-email").textContent = `No se pudo revisar el permiso de ${session.user.email}. Revisá la conexión y volvé a intentar.`;
      show("#noaccess"); return;
    }
    if (!perfil) { $("#na-email").textContent = `Sesión iniciada como ${session.user.email}`; show("#noaccess"); return; }
    S.perfil = perfil;
    $("#who").textContent = `${perfil.nombre || session.user.email} · ${perfil.rol === "admin" ? "Administrador" : "Cocina"}`;
    show("#app");
    iniciarVistas();
    activarAudio(); pintarSonido(); mantenerPantalla();
    cargarMenu();
    await cargar();
    escuchar();
  }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#l-email").value.trim(), password = $("#l-pass").value;
    const err = $("#l-error");
    if (!email || !password) { err.textContent = "Escribí tu correo y tu contraseña."; err.hidden = false; return; }
    $("#l-btn").disabled = true; err.hidden = true;
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    $("#l-btn").disabled = false;
    if (error) { err.textContent = "El correo o la contraseña no coinciden. Revisalos e intentá de nuevo."; err.hidden = false; return; }
    $("#l-pass").value = "";
    arrancar(data.session);
  });
  $$("[data-logout]").forEach((b) => b.addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); }));

  /* ---------- Datos ---------- */
  let ultimaLimpieza = 0;
  async function cargar() {
    if (Date.now() - ultimaLimpieza > 60000) { ultimaLimpieza = Date.now(); await sb.rpc("expirar_sin_confirmar"); borrarComprobantesVencidos(); }
    const { data, error } = await sb.from("pedidos")
      .select("id, numero, creado, origen, estado, entrega, cliente, telefono, direccion, nota, subtotal, ajuste, total, metodo_pago, paga_con, lat, lng, comprobante, comprobante_estado, comprobante_monto, comprobante_revisado, pedido_items(nombre, variante, cantidad, nota, precio)")
      .in("estado", ["por_confirmar", "nuevo", "preparando", "listo"])
      .order("creado", { ascending: true });
    if (error) {
      console.error("Pedidos:", error);
      toast(error.code === "42703" ? "Falta actualizar la base de datos (correr comprobante.sql)." : "No se pudieron cargar los pedidos. Revisá la conexión.");
      render(); return;
    }
    const nuevos = data.filter((p) => !S.conocidos.has(p.id));
    if (!S.primeraCarga && nuevos.some((p) => p.estado === "por_confirmar" || p.estado === "nuevo")) {
      sonar(); notificar(nuevos[nuevos.length - 1]);
    }
    S.flash = new Set(S.primeraCarga ? [] : nuevos.map((p) => p.id));
    data.forEach((p) => { if (!S.conocidos.has(p.id)) S.conocidos.set(p.id, Date.now()); });   // cuándo lo vio este dispositivo
    S.primeraCarga = false;
    S.pedidos = data;
    render();
    if (imprimirAlCargar) { const pn = data.find((x) => x.numero === imprimirAlCargar); imprimirAlCargar = null; if (pn) imprimir(pn); }
    setTimeout(() => { S.flash = new Set(); }, 3000);
  }

  let canal, tCarga;
  function escuchar() {
    if (canal) return;
    const recargar = () => { clearTimeout(tCarga); tCarga = setTimeout(() => { cargar(); if (vista === "comprobantes") verComprobantes(); }, 300); };
    canal = sb.channel("pedidos-cocina")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, recargar)
      .on("postgres_changes", { event: "*", schema: "public", table: "pedido_items" }, recargar)
      .subscribe((st) => {
        const live = $("#live");
        live.classList.toggle("on", st === "SUBSCRIBED");
        live.classList.toggle("off", st === "CHANNEL_ERROR" || st === "TIMED_OUT" || st === "CLOSED");
        $("#live-txt").textContent = st === "SUBSCRIBED" ? "En vivo" : st === "CHANNEL_ERROR" || st === "TIMED_OUT" ? "Sin conexión" : "Conectando…";
        if (st === "SUBSCRIBED") cargar();
      });
    setInterval(cargar, 60000);                // respaldo por si se cae el tiempo real
    setInterval(render, 30000);
    setInterval(insistir, 10000);
  }

  async function cambiarEstado(id, estado, extra = {}) {
    const card = document.querySelector(`[data-id="${id}"]`);
    card?.classList.add("sending");
    const { error } = await sb.from("pedidos").update({ estado, ...extra }).eq("id", id);
    if (error) { card?.classList.remove("sending"); toast("No se guardó el cambio. Intentá de nuevo."); return false; }
    const p = S.pedidos.find((x) => x.id === id);
    if (p) { p.estado = estado; Object.assign(p, extra); if ("ajuste" in extra) p.total = (p.subtotal || 0) + extra.ajuste; }
    render();
    return true;
  }

  /* ---------- Pintar ---------- */
  function minutos(iso) { return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000)); }
  function pintarEdad(el) {
    const m = minutos(el.dataset.t);
    el.textContent = m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
    el.classList.toggle("warn", m >= 15 && m < 25);
    el.classList.toggle("late", m >= 25);
  }

  function waCliente(p) {
    const txt = p.comprobante_estado === "rechazado"
      ? `Hola${p.cliente ? " " + p.cliente : ""}, te escribimos de La Birrieria. No pudimos verificar el SINPE de tu pedido #${p.numero} por ${crc(p.comprobante_monto)}. ¿Nos mandás el comprobante por acá?`
      : p.estado === "por_confirmar" && !p.comprobante   // con comprobante el cliente ya confirmó en la página
      ? `Hola${p.cliente ? " " + p.cliente : ""}, te escribimos de La Birrieria. ¿Confirmás tu pedido #${p.numero} por ${crc(p.total)}?`
      : p.estado === "listo"
        ? `Hola${p.cliente ? " " + p.cliente : ""}, tu pedido #${p.numero} de La Birrieria ya está listo.`
        : `Hola${p.cliente ? " " + p.cliente : ""}, te escribimos de La Birrieria sobre tu pedido #${p.numero}.`;
    return `https://wa.me/506${p.telefono}?text=${encodeURIComponent(txt)}`;
  }
  /* Confirmarle el pedido al cliente: abre su WhatsApp con el mensaje escrito.
     En exprés aparece cuando ya se puso el costo de envío, para mandar el total correcto. */
  const AVISADOS = new Set();
  try { JSON.parse(localStorage.getItem("lb-avisados") || "[]").forEach((id) => AVISADOS.add(id)); } catch {}
  const guardarAvisados = () => { try { localStorage.setItem("lb-avisados", JSON.stringify([...AVISADOS].slice(-300))); } catch {} };
  function waConfirmacion(p) {
    const sinpe = window.LB.negocio.sinpe || {};
    const hola = `Hola${p.cliente ? " " + p.cliente : ""}, te escribimos de La Birrieria. Recibimos tu pedido #${p.numero}`;
    const txt = p.entrega === "expres"
      ? `${hola}. El total con envío es ${crc(p.total)}.${p.metodo_pago === "sinpe" && sinpe.numero ? ` Podés hacer el SINPE al ${sinpe.numero}, a nombre de ${sinpe.titular}, y mandarnos el comprobante por acá.` : ""}`
      : `${hola} por ${crc(p.total)}${p.comprobante_estado === "verificado" ? " y tu SINPE ya está verificado" : ""}. Te avisamos por acá cuando esté listo para recoger.`;
    return `https://wa.me/506${p.telefono}?text=${encodeURIComponent(txt)}`;
  }
  function botonConfirmarle(p) {
    if (p.origen !== "web" || !p.telefono || p.estado === "listo") return "";
    if (p.entrega === "expres" && p.estado === "por_confirmar") return "";
    const ya = AVISADOS.has(p.id);
    return `<a class="btn btn-wa${ya ? " ya" : ""}" data-confirmarle="${p.id}" href="${waConfirmacion(p)}" target="_blank" rel="noopener" aria-label="Confirmarle el pedido ${p.numero} al cliente por WhatsApp">${ya ? "Abrir otra vez la confirmación" : "Confirmarle por WhatsApp"}</a>`;
  }
  const COMP_TXT = { pendiente: "Comprobante sin revisar", verificado: "SINPE verificado", rechazado: "SINPE rechazado" };
  const faltaVerificar = (p) => !!p.comprobante && p.comprobante_estado !== "verificado";
  function bloqueComprobante(p) {
    if (!p.comprobante) return p.origen === "web" && p.entrega === "expres" && p.metodo_pago === "sinpe" && p.estado === "por_confirmar"
      ? `<p class="aviso espera">Confirmale el total con el envío por WhatsApp para que haga el SINPE</p>` : "";
    return `<div class="comp-l comp-${p.comprobante_estado}"><span>${COMP_TXT[p.comprobante_estado] || ""}</span>
      <button class="btn-comp" type="button" data-comp="${p.id}" aria-label="${p.comprobante_estado === "pendiente" ? "Revisar" : "Ver"} el comprobante del pedido ${p.numero}">${p.comprobante_estado === "pendiente" ? "Revisar" : "Ver"}</button></div>`;
  }
  function tarjeta(p) {
    const o = ORIGEN[p.origen] || ORIGEN.web;
    const quien = p.origen === "web"
      ? `${esc(p.cliente || "Sin nombre")}<small>${p.entrega === "expres" ? "🛵 Exprés" + (p.direccion ? " · " + esc(p.direccion) : "") : "Recoge en el local"}</small>${
          p.entrega === "expres" ? (p.lat != null
            ? `<a class="mapa-l" href="https://www.google.com/maps/dir/?api=1&origin=${LOCAL.lat},${LOCAL.lng}&destination=${(+p.lat).toFixed(6)},${(+p.lng).toFixed(6)}" target="_blank" rel="noopener">🗺️ Cómo llegar</a>`
            : `<small class="sin-ubic">📍 Sin ubicación: pedila por WhatsApp</small>`) : ""}`
      : esc(p.cliente || "Sin nombre");
    const items = (p.pedido_items || []).map((i) =>
      `<li><b>${i.cantidad}×</b><span>${esc(i.nombre)}${i.variante ? ` <small>(${esc(i.variante.replace(" ×", " u."))})</small>` : ""}${i.nota ? `<br><small>${esc(i.nota)}</small>` : ""}</span></li>`).join("");
    return `<article class="card${S.flash?.has(p.id) ? " nuevo-flash" : ""}${necesitaAtencion(p) ? " sin-atender" : ""}" data-id="${p.id}" style="--o:${o.c}">
      <div class="card-top"><span class="card-num">#${p.numero}</span><span class="chip">${o.t}</span><span class="age" data-t="${p.creado}"></span></div>
      <p class="card-who">${quien}</p>
      <ul class="items">${items || "<li><span>Sin productos</span></li>"}</ul>
      ${p.estado === "por_confirmar" && !(p.comprobante && p.comprobante_estado !== "rechazado") ? (minutos(p.creado) >= 10
        ? `<p class="aviso">⚠️ Sin mensaje de WhatsApp todavía · se archiva sola a los 30 min</p>`
        : `<p class="aviso espera">⏳ Esperando el mensaje de WhatsApp</p>`) : ""}
      ${p.telefono
        ? `<p class="tel">📞 <span>${esc(p.telefono.replace(/(\d{4})(\d{4})/, "$1 $2"))}</span><a class="wa" href="${waCliente(p)}" target="_blank" rel="noopener" aria-label="Escribirle por WhatsApp al ${esc(p.telefono)}">Escribirle</a></p>`
        : p.origen === "web" ? `<p class="tel sin">📞 <span>Sin teléfono</span></p>` : ""}
      ${p.metodo_pago ? `<p class="pago-l">${{ efectivo: "💵 Efectivo", sinpe: "📱 SINPE", tarjeta: "💳 Tarjeta" }[p.metodo_pago] || ""}${p.metodo_pago === "efectivo" && p.paga_con ? ` · paga con ${crc(p.paga_con)}${p.paga_con >= p.total ? ` · vuelto <b>${crc(p.paga_con - p.total)}</b>` : ` · <b>no alcanza</b>`}` : ""}</p>` : ""}
      ${bloqueComprobante(p)}
      ${p.nota ? `<p class="note">📝 ${esc(p.nota)}</p>` : ""}
      <div class="card-total"><span>Total</span><strong>${crc(p.total)}</strong></div>
      ${botonConfirmarle(p)}
      <div class="card-actions">
        ${ANTERIOR[p.estado] ? `<button class="btn btn-soft" data-back="${p.id}" aria-label="Devolver el pedido ${p.numero} al paso anterior">↩</button>` : ""}
        ${p.estado === "por_confirmar" ? `<button class="btn btn-soft" data-noconf="${p.id}">No confirmado</button>` : ""}
        ${p.estado !== "por_confirmar" ? `<button class="btn btn-add" data-add="${p.id}" aria-label="Agregar productos al pedido ${p.numero}">+ Agregar</button>` : ""}
        ${p.estado !== "por_confirmar" ? `<button class="btn btn-add" data-print="${p.id}" aria-label="Imprimir el ticket del pedido ${p.numero}">🖨️</button>` : ""}
        <button class="btn ${p.estado === "listo" ? "btn-fire" : "btn-next"}" data-next="${p.id}">${BOTON[p.estado]}</button>
      </div>
    </article>`;
  }

  function render() {
    const grupos = Object.fromEntries(COLS.map((c) => [c.id, []]));
    S.pedidos.forEach((p) => grupos[columna(p.estado)]?.push(p));
    $("#tabs").innerHTML = COLS.map((c) =>
      `<button class="tab" type="button" role="tab" data-tab="${c.id}" aria-selected="${S.vista === c.id}" style="--c:${c.c}">${c.titulo}<b>${grupos[c.id].length}</b></button>`).join("");
    $("#board").innerHTML = COLS.map((c) => `
      <section class="col${S.vista === c.id ? " active" : ""}" style="--c:${c.c}" aria-label="${c.titulo}">
        <header class="col-head"><h2>${c.titulo}</h2><span class="col-n">${grupos[c.id].length}</span></header>
        ${grupos[c.id].map(tarjeta).join("") || `<p class="col-empty">${c.vacio}</p>`}
      </section>`).join("");
    $$(".age").forEach(pintarEdad);
    const activos = grupos.por_confirmar.length;
    document.title = activos ? `(${activos}) Panel · La Birrieria` : "Panel · La Birrieria";
    pintarAlerta();
  }

  $("#tabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) { S.vista = t.dataset.tab; render(); }
  });

  $("#board").addEventListener("click", (e) => {
    const c = e.target.closest("[data-confirmarle]");
    if (c) {
      const p = S.pedidos.find((x) => x.id === c.dataset.confirmarle);
      // No se le confirma a nadie un SINPE que no se ha verificado.
      if (p && faltaVerificar(p)) { e.preventDefault(); toast("Verificá el SINPE antes de confirmarle"); abrirComprobante(p); return; }
      if (p) { AVISADOS.add(p.id); guardarAvisados(); setTimeout(render, 0); }
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.add) { const pa = S.pedidos.find((x) => x.id === b.dataset.add); if (pa) abrirSheet(pa); return; }
    if (b.dataset.print) { const pp = S.pedidos.find((x) => x.id === b.dataset.print); if (pp) imprimir(pp); return; }
    if (b.dataset.comp) { const pc = S.pedidos.find((x) => x.id === b.dataset.comp); if (pc) abrirComprobante(pc); return; }
    const id = b.dataset.next || b.dataset.back || b.dataset.noconf;
    const p = S.pedidos.find((x) => x.id === id);
    if (!p) return;
    if (b.dataset.back) return cambiarEstado(id, ANTERIOR[p.estado]);
    if (b.dataset.noconf) return cambiarEstado(id, "no_confirmado");
    // Un pedido con SINPE no pasa a cocina ni se entrega sin verificar el pago.
    if (faltaVerificar(p) && (p.estado === "por_confirmar" || p.estado === "listo")) {
      toast("Verificá el SINPE antes de seguir"); return abrirComprobante(p);
    }
    if (p.estado === "listo") return abrirPago(p);
    if (p.estado === "por_confirmar" && p.entrega === "expres") return abrirEnvio(p);
    // Se imprime en el mismo toque (antes de esperar a la base): Safari y iPhone bloquean
    // la impresión si no sale directo de un toque del usuario.
    if (p.estado === "por_confirmar" && IMP.auto) imprimir(p);
    cambiarEstado(id, SIGUIENTE[p.estado]);
  });

  /* ---------- Tomar pedido en el local ---------- */
  let MENU = [];
  async function cargarMenu() {
    const { data, error } = await sb.from("menu").select("id, variante, categoria, nombre, precio, orden").eq("disponible", true).order("orden");
    if (!error) MENU = data;
  }
  const T = { pedido: null, items: new Map(), cat: "", q: "" };
  const etiqueta = (m) => m.nombre + (m.variante ? " " + m.variante.replace(" ×", " u.") : "");

  function abrirSheet(pedido = null) {
    if (!MENU.length) { cargarMenu().then(() => MENU.length ? abrirSheet(pedido) : toast("No se pudo cargar el menú. Revisá la conexión.")); return; }
    T.pedido = pedido; T.items = new Map(); T.cat = ""; T.q = "";
    $("#sh-title").textContent = pedido ? `Agregar al pedido #${pedido.numero} · ${pedido.cliente || ""}` : "Nuevo pedido";
    $("#sh-who").hidden = !!pedido;
    $("#sh-cliente").value = ""; $("#sh-tel").value = ""; $("#sh-nota").value = ""; $("#sh-search").value = "";
    $("#sh-nota").closest(".field").hidden = !!pedido;
    $("#sh-error").hidden = true;
    pintarSheet();
    $("#sheet").showModal();
    if (!pedido) $("#sh-cliente").focus();
  }
  function pintarSheet() {
    const cats = [...new Set(MENU.map((m) => m.categoria))];
    $("#sh-cats").innerHTML = [`<button type="button" data-cat="" aria-pressed="${!T.cat}">Todo</button>`]
      .concat(cats.map((c) => `<button type="button" data-cat="${esc(c)}" aria-pressed="${T.cat === c}">${esc(c)}</button>`)).join("");
    const q = T.q.toLowerCase();
    const lista = MENU.filter((m) => (!T.cat || m.categoria === T.cat) && (!q || etiqueta(m).toLowerCase().includes(q)));
    $("#sh-grid").innerHTML = lista.map((m) =>
      `<button type="button" class="prod${T.items.has(m.id) ? " in" : ""}" data-prod="${esc(m.id)}"><b>${esc(etiqueta(m))}</b><span>${crc(m.precio)}</span></button>`).join("")
      || `<p class="tk-empty">Nada coincide con la búsqueda.</p>`;
    let total = 0;
    const filas = [...T.items.values()].map(({ m, qty }) => {
      total += m.precio * qty;
      return `<li><span class="n">${esc(etiqueta(m))}</span><span class="p">${crc(m.precio * qty)}</span>
        <div class="q"><button type="button" data-q="-1" data-id="${esc(m.id)}" aria-label="Quitar uno">−</button><output>${qty}</output><button type="button" data-q="1" data-id="${esc(m.id)}" aria-label="Agregar uno">+</button></div></li>`;
    });
    $("#sh-tk").innerHTML = filas.join("") || `<li class="tk-empty">Tocá un producto para agregarlo.</li>`;
    $("#sh-total").textContent = crc(total);
  }
  $("#nuevo").addEventListener("click", () => abrirSheet());
  $("#sh-close").addEventListener("click", () => $("#sheet").close());
  $("#sh-search").addEventListener("input", (e) => { T.q = e.target.value; pintarSheet(); });
  $("#sh-cats").addEventListener("click", (e) => { const b = e.target.closest("[data-cat]"); if (b) { T.cat = b.dataset.cat; pintarSheet(); } });
  $("#sh-grid").addEventListener("click", (e) => {
    const b = e.target.closest("[data-prod]"); if (!b) return;
    const m = MENU.find((x) => x.id === b.dataset.prod); if (!m) return;
    const it = T.items.get(m.id) || { m, qty: 0 }; it.qty++; T.items.set(m.id, it); pintarSheet();
  });
  $("#sh-tk").addEventListener("click", (e) => {
    const b = e.target.closest("[data-q]"); if (!b) return;
    const it = T.items.get(b.dataset.id); if (!it) return;
    it.qty += Number(b.dataset.q); if (it.qty <= 0) T.items.delete(b.dataset.id); pintarSheet();
  });
  $("#sh-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#sh-error"); err.hidden = true;
    const items = [...T.items.values()].map(({ m, qty }) => ({ id: m.id, cantidad: qty }));
    const cliente = $("#sh-cliente").value.trim();
    if (!T.pedido && !cliente) { err.textContent = "Escribí el nombre del cliente."; err.hidden = false; $("#sh-cliente").focus(); return; }
    if (!items.length) { err.textContent = "Agregá al menos un producto."; err.hidden = false; return; }
    const btn = $("#sh-send"); btn.disabled = true;
    const res = T.pedido
      ? await sb.rpc("agregar_a_pedido", { p_pedido: T.pedido.id, p_items: items })
      : await sb.rpc("crear_pedido_local", { p_origen: new FormData($("#sh-form")).get("origen"), p_cliente: cliente, p_items: items, p_nota: $("#sh-nota").value.trim(), p_telefono: $("#sh-tel").value.trim() });
    btn.disabled = false;
    if (res.error) { err.textContent = "No se pudo guardar: " + (res.error.message || "revisá la conexión."); err.hidden = false; return; }
    $("#sheet").close();
    if (T.pedido) toast(`Productos agregados al pedido #${T.pedido.numero}`);
    else { const n = (Array.isArray(res.data) ? res.data[0] : res.data)?.numero; toast(`Pedido #${n} enviado a cocina`); imprimirAlCargar = IMP.auto ? n : null; }
    cargar();
  });

  /* ---------- Comprobante de SINPE ---------- */
  let revisando = null;
  async function abrirComprobante(p) {
    revisando = p;
    const abierto = p.comprobante_estado === "pendiente" || ["por_confirmar", "nuevo", "preparando", "listo"].includes(p.estado);
    $("#comp-title").textContent = `Comprobante del pedido #${p.numero}`;
    $("#comp-monto").textContent = crc(p.comprobante_monto);
    $("#comp-estado").textContent = p.comprobante_estado === "pendiente" ? "" : `${COMP_TXT[p.comprobante_estado]}${p.comprobante_revisado
      ? " · " + new Date(p.comprobante_revisado).toLocaleString("es-CR", { timeZone: "America/Costa_Rica", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""}`;
    $("#comp-error").hidden = true;
    $("#comp-acc").hidden = !abierto; $("#comp-ayuda").hidden = !abierto;
    $("#comp-si").hidden = p.comprobante_estado === "verificado";
    $("#comp-no").hidden = p.comprobante_estado === "rechazado";
    const ver = $("#comp-ver");
    ver.innerHTML = `<p class="muted">Cargando el comprobante…</p>`;
    if (!$("#comp").open) $("#comp").showModal();
    // Enlace temporal: el archivo es privado y el enlace deja de servir a los 5 minutos.
    const { data, error } = await sb.storage.from("comprobantes").createSignedUrl(p.comprobante, 300);
    if (revisando !== p) return;                         // ya abrieron otro
    if (error || !data?.signedUrl) {
      console.error("Comprobante:", error);
      ver.innerHTML = `<p class="error">No se pudo abrir el comprobante. Revisá la conexión y volvé a abrirlo.</p>`; return;
    }
    const url = esc(data.signedUrl);
    ver.innerHTML = p.comprobante.endsWith(".pdf")
      ? `<a class="btn btn-ghost" href="${url}" target="_blank" rel="noopener">Abrir el PDF</a>`
      : `<a href="${url}" target="_blank" rel="noopener" aria-label="Abrir el comprobante en grande"><img src="${url}" alt="Comprobante de SINPE del pedido ${p.numero}"></a>`;
  }
  async function revisarComprobante(ok) {
    const p = revisando; if (!p) return;
    const botones = [$("#comp-si"), $("#comp-no")];
    botones.forEach((b) => (b.disabled = true));
    const { error } = await sb.rpc("revisar_comprobante", { p_pedido: p.id, p_ok: ok });
    botones.forEach((b) => (b.disabled = false));
    if (error) { $("#comp-error").textContent = "No se guardó la revisión. Revisá la conexión e intentá de nuevo."; $("#comp-error").hidden = false; return; }
    const cambios = { comprobante_estado: ok ? "verificado" : "rechazado", comprobante_revisado: new Date().toISOString() };
    Object.assign(p, cambios);
    const vivo = S.pedidos.find((x) => x.id === p.id); if (vivo) Object.assign(vivo, cambios);
    $("#comp").close(); render();
    if (vista === "comprobantes") verComprobantes();
    toast(ok ? `SINPE del pedido #${p.numero} verificado. Ya podés confirmarle al cliente.` : `SINPE del pedido #${p.numero} rechazado. Escribile al cliente.`);
  }
  $("#comp-si").addEventListener("click", () => revisarComprobante(true));
  $("#comp-no").addEventListener("click", () => revisarComprobante(false));
  $("#comp-cerrar").addEventListener("click", () => $("#comp").close());
  $("#comp").addEventListener("close", () => { revisando = null; $("#comp-ver").innerHTML = ""; });

  // Archivos sin pedido (más de un día) o de pedidos con más de 90 días.
  async function borrarComprobantesVencidos() {
    const { data, error } = await sb.rpc("comprobantes_vencidos");
    if (error || !data?.length) return;
    const r = await sb.storage.from("comprobantes").remove(data);
    if (r.error) console.error("Limpieza de comprobantes:", r.error);
  }

  /* ---------- Entregar y cobrar ---------- */
  let pagando = null;
  function abrirPago(p) {
    pagando = p;
    $("#pay-title").textContent = `Entregar pedido #${p.numero}`;
    const pagado = p.comprobante_estado === "verificado" ? p.comprobante_monto || 0 : 0;
    const falta = p.total - pagado;
    $("#pay-total").textContent = !pagado ? `Total a cobrar: ${crc(p.total)}`
      : falta > 0 ? `Ya pagó ${crc(pagado)} por SINPE. Falta cobrar ${crc(falta)}.`
      : `Ya pagó ${crc(pagado)} por SINPE. No hay que cobrar nada más.`;
    const m = $(`#pay-form input[value="${p.metodo_pago || "efectivo"}"]`); if (m) m.checked = true;
    $("#pay").showModal();
  }
  $("#pay").addEventListener("close", () => {
    if ($("#pay").returnValue === "ok" && pagando) {
      const metodo = new FormData($("#pay-form")).get("pago");
      cambiarEstado(pagando.id, "entregado", { pagado: true, metodo_pago: metodo });
      toast(`Pedido #${pagando.numero} entregado`);
    }
    pagando = null;
  });

  /* ---------- Sonido y avisos ---------- */
  // El sonido arranca activo en cada carga, pero el navegador no deja sonar nada hasta el primer toque.
  let audio;
  const suena = () => S.sonido && audio?.state === "running";
  function activarAudio() {
    if (!audio) {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      audio.onstatechange = pintarSonido;                // iPhone lo corta al recibir una llamada o cambiar de app
    }
    if (audio.state !== "running") audio.resume().catch(() => {});
  }
  function pintarSonido() {
    const b = $("#sound"), falta = S.sonido && !suena();
    b.setAttribute("aria-pressed", suena());
    b.classList.toggle("falta", falta);
    b.textContent = falta ? "🔇 Activar sonido" : S.sonido ? "🔔 Sonido activo" : "🔇 Sonido apagado";
    pintarAlerta();
  }
  function pedirAvisos() {
    if (!$("#app").hidden && "Notification" in window && Notification.permission === "default") Notification.requestPermission();
  }
  $("#sound").addEventListener("click", async () => {
    if (S.sonido && suena()) { S.sonido = false; pintarSonido(); return; }
    S.sonido = true; activarAudio(); pedirAvisos();
    await audio.resume().catch(() => {});
    pintarSonido(); sonar();
  });
  // Cualquier toque en el panel activa el sonido (el botón se maneja aparte, para que también pueda apagarlo).
  ["click", "keydown"].forEach((ev) => document.addEventListener(ev, (e) => {
    if (e.target.closest?.("#sound") || !S.sonido || suena()) return;
    activarAudio(); pedirAvisos();
  }, true));

  /* Pantalla encendida mientras el panel esté a la vista: con el aparato bloqueado la alerta no suena.
     El navegador la suelta al cambiar de app o con la batería baja; se vuelve a pedir al regresar o al tocar el panel. */
  let pantalla = null, pidiendoPantalla = false;
  async function mantenerPantalla() {
    if (!("wakeLock" in navigator) || pidiendoPantalla || document.hidden || $("#app").hidden || (pantalla && !pantalla.released)) return;
    pidiendoPantalla = true;
    try { pantalla = await navigator.wakeLock.request("screen"); } catch {} finally { pidiendoPantalla = false; }
  }
  document.addEventListener("visibilitychange", mantenerPantalla);
  document.addEventListener("click", mantenerPantalla);

  // notas: [[segundo, frecuencia], …]
  function tocar(notas, tipo, volumen, dura) {
    if (!suena()) return;
    notas.forEach(([t, f]) => {
      const o = audio.createOscillator(), g = audio.createGain(), ini = audio.currentTime + t;
      o.type = tipo; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ini);
      g.gain.exponentialRampToValueAtTime(volumen, ini + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ini + dura - 0.02);
      o.connect(g).connect(audio.destination); o.start(ini); o.stop(ini + dura);
    });
  }
  const sonar = () => tocar([[0, 880], [0.22, 880], [0.44, 1175]], "triangle", 0.5, 0.2);
  const sonarAlarma = () => tocar([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i * 0.25, i % 2 ? 740 : 1109]), "square", 0.8, 0.24);

  /* ---------- Alerta: pedido web sin atender ----------
     Insiste cada 10 segundos hasta que el pedido salga de "Por confirmar" o alguien toque "Ya lo vi".
     Si el cliente ya pagó con SINPE, "Ya lo vi" solo lo calla 5 minutos: ese pedido no se puede perder. */
  const ALERTA_MIN = 3, CALLAR_PAGADO_MIN = 5;
  const VISTOS = new Map();                              // id del pedido -> hora en que tocaron "Ya lo vi"
  try { Object.entries(JSON.parse(localStorage.getItem("lb-vistos") || "{}")).forEach(([id, t]) => VISTOS.set(id, t)); } catch {}
  // Se cuenta también desde que llegó a este dispositivo, por si tiene la hora mal puesta.
  const espera = (p) => Math.max(minutos(p.creado), Math.floor((Date.now() - (S.conocidos.get(p.id) || Date.now())) / 60000));
  function necesitaAtencion(p) {
    if (p.origen !== "web" || p.estado !== "por_confirmar" || espera(p) < ALERTA_MIN) return false;
    if (p.comprobante_estado === "rechazado") return false;   // ya lo revisaron: se espera al cliente
    const visto = VISTOS.get(p.id);
    if (p.comprobante) return !visto || Date.now() - visto >= CALLAR_PAGADO_MIN * 60000;
    return !visto && !AVISADOS.has(p.id);
  }
  const pendientes = () => S.pedidos.filter(necesitaAtencion);
  let alertaPintada = "";
  function pintarAlerta() {
    const lista = pendientes(), caja = $("#alerta");
    document.body.classList.toggle("con-alerta", lista.length > 0);
    if (!lista.length) { caja.hidden = true; alertaPintada = ""; return; }
    document.title = `¡Atender! ${lista.map((p) => "#" + p.numero).join(" ")} · La Birrieria`;
    const html = `
      <div class="alerta-txt">
        <strong>${lista.length === 1 ? "Hay un pedido sin atender" : `Hay ${lista.length} pedidos sin atender`}</strong>
        <ul>${lista.slice(0, 3).map((p) => `<li>#${p.numero} · ${esc(p.cliente || "Sin nombre")} · hace ${espera(p)} min${p.comprobante ? " · <b>mandó SINPE</b>" : ""}</li>`).join("")}${lista.length > 3 ? `<li>y ${lista.length - 3} más</li>` : ""}</ul>
        ${S.sonido && !suena() ? "<p>El sonido está bloqueado. Tocá cualquier parte del panel para activarlo.</p>" : ""}
      </div>
      <div class="alerta-acc">
        <button class="btn" type="button" data-alerta="visto">Ya lo vi</button>
        <button class="btn btn-ver" type="button" data-alerta="ver">Ver pedido</button>
      </div>`;
    if (html !== alertaPintada) { alertaPintada = html; caja.innerHTML = html; }
    caja.hidden = false;
  }
  function insistir() {
    if ($("#app").hidden) return;
    const lista = pendientes();
    pintarAlerta();
    if (!lista.length) return;
    sonarAlarma();
    if (S.sonido) navigator.vibrate?.([300, 150, 300]);
    notificar(lista[0], `Pedido #${lista[0].numero} sin atender`);
  }
  $("#alerta").addEventListener("click", (e) => {
    const b = e.target.closest("[data-alerta]"); if (!b) return;
    const lista = pendientes();
    if (b.dataset.alerta === "visto") {
      lista.forEach((p) => VISTOS.set(p.id, Date.now()));
      try { localStorage.setItem("lb-vistos", JSON.stringify(Object.fromEntries([...VISTOS].slice(-300)))); } catch {}
      render();
      if (lista.some((p) => p.comprobante)) toast(`Si sigue sin atender, avisa otra vez en ${CALLAR_PAGADO_MIN} min`);
      return;
    }
    if (!lista.length) return;
    if (vista !== "pedidos") $('#views [data-view="pedidos"]').click();
    S.vista = "por_confirmar"; render();
    document.querySelector(`[data-id="${lista[0].id}"]`)?.scrollIntoView({ block: "center" });
  });

  function notificar(p, titulo = `Pedido nuevo #${p?.numero}`) {
    if (!p || !("Notification" in window) || Notification.permission !== "granted" || !document.hidden) return;
    try { new Notification(titulo, { body: `${ORIGEN[p.origen]?.t || ""} · ${p.cliente || "Sin nombre"} · ${crc(p.total)}`, icon: "icon-192.png", tag: "pedido-" + p.id }); } catch {}
  }

  let tt;
  function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("show"), 2200); }

  /* ---------- Confirmar exprés con costo de envío ---------- */
  let confirmando = null;
  function abrirEnvio(p) {
    confirmando = p;
    $("#env-title").textContent = `Confirmar pedido #${p.numero}`;
    $("#env-sub").textContent = `Exprés a: ${p.direccion || "sin dirección"}. Poné el costo de envío que acordaron por WhatsApp.`;
    $("#env-monto").value = p.ajuste || 0;
    const tot = () => ($("#env-total").textContent = `Total con envío: ${crc((p.subtotal || 0) + (+$("#env-monto").value || 0))}`);
    $("#env-monto").oninput = tot; tot();
    $("#envio").showModal();
  }
  // Imprimir en el mismo toque de "Confirmar" (ver arriba), con el envío ya sumado.
  $("#envio form").addEventListener("submit", (e) => {
    if (!IMP.auto || !confirmando || (e.submitter && e.submitter.value !== "ok")) return;
    const monto = Math.max(0, Math.round(+$("#env-monto").value || 0));
    imprimir({ ...confirmando, ajuste: monto, total: (confirmando.subtotal || 0) + monto });
  });
  $("#envio").addEventListener("close", () => {
    if ($("#envio").returnValue === "ok" && confirmando) {
      const monto = Math.max(0, Math.round(+$("#env-monto").value || 0));
      const pc = confirmando;
      cambiarEstado(pc.id, "preparando", { ajuste: monto });
    }
    confirmando = null;
  });

  /* ---------- Vistas del dueño ---------- */
  const hoyCR = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);
  const ESTADO_TXT = { por_confirmar: "Por confirmar", nuevo: "En preparación", preparando: "En preparación", listo: "Listo", entregado: "Entregado", no_confirmado: "No confirmado", cancelado: "Cancelado" };
  const PAGO_TXT = { efectivo: "Efectivo", sinpe: "SINPE", tarjeta: "Tarjeta", sin_marcar: "Sin marcar" };
  let vista = "pedidos";

  // Cocina ve Pedidos y Comprobantes; el resto depende del permiso.
  function iniciarVistas() {
    const admin = S.perfil.rol === "admin";
    $("#views").hidden = false;
    $$('[data-view="resumen"], [data-view="historial"], [data-view="usuarios"]').forEach((b) => (b.hidden = !admin));
    $('[data-view="menu"]').hidden = !S.perfil.edita_menu;
    if (admin) { $("#pausa-web").hidden = false; leerPausa(); }
    $("#r-dia").value = hoyCR(); $("#h-desde").value = hoyCR(); $("#h-hasta").value = hoyCR();
  }
  $("#views").addEventListener("click", (e) => {
    const b = e.target.closest("[data-view]"); if (!b) return;
    vista = b.dataset.view;
    $$("#views [data-view]").forEach((x) => x.toggleAttribute("aria-current", x === b));
    ["pedidos", "comprobantes", "resumen", "historial", "menu", "usuarios"].forEach((v) => ($("#v-" + v).hidden = v !== vista));
    if (vista === "comprobantes") { compLimite = COMP_PAGINA; verComprobantes(); }
    if (vista === "resumen") verResumen();
    if (vista === "historial") verHistorial();
    if (vista === "menu") verMenu();
    if (vista === "usuarios") verUsuarios();
  });

  // Pausar pedidos web
  let webAbierto = true;
  async function leerPausa() {
    const { data } = await sb.from("ajustes").select("pedidos_web").eq("id", 1).maybeSingle();
    webAbierto = data ? data.pedidos_web : true; pintarPausa();
  }
  function pintarPausa() {
    const b = $("#pausa-web");
    b.textContent = webAbierto ? "🟢 Pedidos web abiertos" : "⏸️ Pedidos web pausados";
    b.classList.toggle("pausado", !webAbierto);
    b.title = webAbierto ? "Tocá para pausar los pedidos por la página" : "Tocá para volver a recibir pedidos por la página";
  }
  $("#pausa-web").addEventListener("click", async () => {
    const { error } = await sb.rpc("pausar_pedidos_web", { p_abierto: !webAbierto });
    if (error) return toast("No se pudo cambiar. Intentá de nuevo.");
    webAbierto = !webAbierto; pintarPausa();
    toast(webAbierto ? "La página vuelve a recibir pedidos" : "Pedidos web pausados: la página avisa al cliente");
  });

  // Resumen del día
  async function verResumen() {
    const body = $("#r-body"); body.innerHTML = `<p class="muted">Cargando…</p>`;
    const { data: r, error } = await sb.rpc("resumen_dia", { p_dia: $("#r-dia").value || null });
    if (error) { body.innerHTML = `<p class="error">No se pudo cargar el resumen. ${esc(error.message)}</p>`; return; }
    const metodos = Object.entries(r.por_metodo || {});
    const maxM = Math.max(1, ...metodos.map(([, v]) => v));
    const origen = r.por_origen || {};
    body.innerHTML = `
      <div class="kpis">
        <div class="kpi big"><span>Vendido</span><b>${crc(r.ventas)}</b><small>pedidos entregados</small></div>
        <div class="kpi"><span>Entregados</span><b>${r.entregados}</b><small>ticket promedio ${crc(r.ticket_promedio)}</small></div>
        <div class="kpi"><span>Abiertos</span><b>${r.abiertos}</b><small>todavía en el tablero</small></div>
        <div class="kpi"><span>No confirmados</span><b>${r.no_confirmados}</b><small>pedidos web sin mensaje</small></div>
      </div>
      <div class="r-grid">
        <section class="r-box"><h3>Por método de pago</h3>
          ${metodos.length ? metodos.sort((a, b) => b[1] - a[1]).map(([m, v]) => `
            <div class="bar-row"><span>${PAGO_TXT[m] || esc(m)}</span><div class="mbar"><i style="width:${(v / maxM) * 100}%"></i></div><b>${crc(v)}</b></div>`).join("") : `<p class="muted">Sin ventas este día.</p>`}
        </section>
        <section class="r-box"><h3>Por tipo de pedido</h3>
          <div class="chips3">
            <div><span>🌐 Web</span><b>${origen.web || 0}</b></div>
            <div><span>🍽️ Comer aquí</span><b>${origen.local || 0}</b></div>
            <div><span>🛍️ Para llevar</span><b>${origen.llevar || 0}</b></div>
          </div>
        </section>
        <section class="r-box wide"><h3>Lo más vendido</h3>
          ${(r.top || []).length ? `<ol class="top">${r.top.map((t) => `<li><span>${esc(t.nombre)}</span><b>${t.cant}</b><em>${crc(t.monto)}</em></li>`).join("")}</ol>` : `<p class="muted">Todavía no hay productos entregados.</p>`}
        </section>
      </div>`;
  }
  $("#r-ref").addEventListener("click", verResumen);
  $("#r-dia").addEventListener("change", verResumen);

  // Comprobantes de SINPE
  const COMP_PAGINA = 40;
  let compLimite = COMP_PAGINA, COMPS = [], tComp, pedidaComp = 0;
  async function verComprobantes() {
    const turno = ++pedidaComp;
    if (!COMPS.length) $("#c-list").innerHTML = `<p class="muted">Cargando…</p>`;
    let q = sb.from("pedidos")
      .select("id, numero, creado, estado, cliente, telefono, total, comprobante, comprobante_estado, comprobante_monto, comprobante_revisado")
      .not("comprobante", "is", null).order("creado", { ascending: false }).limit(compLimite + 1);
    const est = $("#c-estado").value, dia = $("#c-dia").value;
    const t = $("#c-q").value.replace(/[^\p{L}\p{N} ]/gu, "").trim();       // sin signos: van dentro del filtro
    if (est) q = q.eq("comprobante_estado", est);
    if (dia) {
      const desde = new Date(dia + "T00:00:00-06:00");
      q = q.gte("creado", desde.toISOString()).lt("creado", new Date(desde.getTime() + 864e5).toISOString());
    }
    if (t) {
      const filtros = [`cliente.ilike.*${t}*`], num = t.replace(/\s/g, "");
      if (/^\d+$/.test(num)) { filtros.push(`telefono.ilike.*${num}*`); if (num.length < 10) filtros.push(`numero.eq.${num}`); }
      q = q.or(filtros.join(","));
    }
    const { data, error } = await q;
    if (turno !== pedidaComp) return;
    $("#c-mas").hidden = true;
    if (error) {
      console.error("Comprobantes:", error);
      COMPS = []; $("#c-list").innerHTML = `<p class="error">No se pudieron cargar los comprobantes. Revisá la conexión y volvé a entrar a esta sección.</p>`; return;
    }
    COMPS = data.slice(0, compLimite);
    // Miniaturas con enlaces temporales; los PDF no llevan.
    const fotos = COMPS.filter((p) => !p.comprobante.endsWith(".pdf")).map((p) => p.comprobante);
    const enlaces = {};
    if (fotos.length) {
      const r = await sb.storage.from("comprobantes").createSignedUrls(fotos, 600);
      (r.data || []).forEach((x) => { if (x.signedUrl) enlaces[x.path] = x.signedUrl; });
      if (turno !== pedidaComp) return;
    }
    $("#c-mas").hidden = data.length <= compLimite;
    const hora = (iso) => new Date(iso).toLocaleString("es-CR", { timeZone: "America/Costa_Rica", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    $("#c-list").innerHTML = COMPS.map((p) => `
      <button class="c-row" type="button" data-comp="${p.id}" aria-label="Ver el comprobante del pedido ${p.numero}, ${esc(p.cliente || "sin nombre")}">
        <span class="c-mini">${enlaces[p.comprobante] ? `<img src="${esc(enlaces[p.comprobante])}" alt="" loading="lazy">` : p.comprobante.endsWith(".pdf") ? "PDF" : "—"}</span>
        <span class="c-quien"><b>#${p.numero} · ${esc(p.cliente || "Sin nombre")}</b><small>${hora(p.creado)}${p.telefono ? " · " + esc(p.telefono.replace(/(\d{4})(\d{4})/, "$1 $2")) : ""}</small></span>
        <span class="c-monto">${crc(p.comprobante_monto)}</span>
        <span class="c-est comp-${p.comprobante_estado}">${{ pendiente: "Sin revisar", verificado: "Verificado", rechazado: "Rechazado" }[p.comprobante_estado] || ""}</span>
      </button>`).join("") || (est || dia || t
        ? `<div class="c-vacio"><h3>Ningún comprobante coincide</h3><p class="muted">Probá con otro nombre, número o día.</p><button class="btn btn-ghost" type="button" id="c-limpiar">Quitar filtros</button></div>`
        : `<div class="c-vacio"><h3>Todavía no hay comprobantes</h3><p class="muted">Cuando alguien pague con SINPE Móvil en la página, su comprobante aparece acá para revisarlo.</p><button class="btn btn-ghost" type="button" id="c-pedidos">Ver pedidos</button></div>`);
  }
  $("#c-list").addEventListener("click", (e) => {
    if (e.target.closest("#c-limpiar")) { $("#c-estado").value = ""; $("#c-dia").value = ""; $("#c-q").value = ""; compLimite = COMP_PAGINA; verComprobantes(); return; }
    if (e.target.closest("#c-pedidos")) { $('#views [data-view="pedidos"]').click(); return; }
    const b = e.target.closest("[data-comp]"); if (!b) return;
    const p = COMPS.find((x) => x.id === b.dataset.comp); if (p) abrirComprobante(p);
  });
  ["#c-estado", "#c-dia"].forEach((s) => $(s).addEventListener("change", () => { compLimite = COMP_PAGINA; verComprobantes(); }));
  $("#c-q").addEventListener("input", () => { clearTimeout(tComp); tComp = setTimeout(() => { compLimite = COMP_PAGINA; verComprobantes(); }, 250); });
  $("#c-mas").addEventListener("click", () => { compLimite += COMP_PAGINA; verComprobantes(); });

  // Historial
  let tHist, HIST = [];
  $("#h-rows").addEventListener("click", (e) => {
    const b = e.target.closest("[data-comp]"); if (!b) return;
    const p = HIST.find((x) => x.id === b.dataset.comp); if (p) abrirComprobante(p);
  });
  async function verHistorial() {
    const desde = new Date(($("#h-desde").value || hoyCR()) + "T00:00:00-06:00").toISOString();
    const hasta = new Date(new Date(($("#h-hasta").value || hoyCR()) + "T00:00:00-06:00").getTime() + 864e5).toISOString();
    let q = sb.from("pedidos")
      .select("id, numero, creado, origen, estado, cliente, telefono, metodo_pago, total, comprobante, comprobante_estado, comprobante_monto, comprobante_revisado, pedido_items(nombre, variante, cantidad)")
      .gte("creado", desde).lt("creado", hasta).order("creado", { ascending: false }).limit(300);
    const est = $("#h-estado").value;
    if (est === "abiertos") q = q.in("estado", ["por_confirmar", "nuevo", "preparando", "listo"]);
    else if (est) q = q.eq("estado", est);
    const { data, error } = await q;
    if (error) { $("#h-rows").innerHTML = `<tr><td colspan="8" class="error">No se pudo cargar el historial.</td></tr>`; return; }
    const t = $("#h-q").value.trim().toLowerCase().replace(/\s/g, "");
    const filas = data.filter((p) => !t || String(p.numero).includes(t) || (p.cliente || "").toLowerCase().replace(/\s/g, "").includes(t) || (p.telefono || "").includes(t));
    const hora = (iso) => new Date(iso).toLocaleString("es-CR", { timeZone: "America/Costa_Rica", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    HIST = filas;
    $("#h-rows").innerHTML = filas.map((p) => `<tr>
      <td class="num">#${p.numero}</td><td>${hora(p.creado)}</td><td>${(ORIGEN[p.origen] || ORIGEN.web).t}</td>
      <td>${esc(p.cliente || "—")}${p.telefono ? `<br><small>${esc(p.telefono)}</small>` : ""}</td>
      <td><small>${(p.pedido_items || []).map((i) => `${i.cantidad}× ${esc(i.nombre)}${i.variante ? " " + esc(i.variante) : ""}`).join(", ")}</small></td>
      <td><span class="st st-${p.estado}">${ESTADO_TXT[p.estado] || p.estado}</span></td>
      <td>${p.metodo_pago ? PAGO_TXT[p.metodo_pago] : "—"}${p.comprobante ? `<br><button class="btn-comp-h" type="button" data-comp="${p.id}" aria-label="Ver el comprobante del pedido ${p.numero}">Ver comprobante</button>` : ""}</td><td class="r num">${crc(p.total)}</td></tr>`).join("")
      || `<tr><td colspan="8" class="muted">No hay pedidos con esos filtros.</td></tr>`;
    const entregados = filas.filter((p) => p.estado === "entregado");
    $("#h-info").textContent = `${filas.length} pedidos · entregados: ${entregados.length} · total entregado ${crc(entregados.reduce((a, p) => a + p.total, 0))}${data.length === 300 ? " · se muestran los 300 más recientes" : ""}`;
  }
  ["#h-desde", "#h-hasta", "#h-estado"].forEach((s) => $(s).addEventListener("change", verHistorial));
  $("#h-q").addEventListener("input", () => { clearTimeout(tHist); tHist = setTimeout(verHistorial, 250); });

  // Menú (solo cuentas con edita_menu)
  let MENU_ED = [];
  async function verMenu() {
    const { data, error } = await sb.from("menu").select("id, categoria, nombre, variante, precio, disponible, orden").order("orden");
    if (error) { $("#m-body").innerHTML = `<p class="error">No se pudo cargar el menú.</p>`; return; }
    MENU_ED = data; pintarMenuEd();
  }
  function pintarMenuEd() {
    const q = $("#m-q").value.trim().toLowerCase();
    const grupos = {};
    MENU_ED.filter((m) => !q || `${m.nombre} ${m.variante} ${m.categoria}`.toLowerCase().includes(q))
      .forEach((m) => (grupos[m.categoria] ||= []).push(m));
    $("#m-body").innerHTML = Object.entries(grupos).map(([c, items]) => `
      <section class="m-cat"><h3>${esc(c)}</h3>
        ${items.map((m) => `<div class="m-row${m.disponible ? "" : " off"}" data-mid="${esc(m.id)}">
          <span class="m-name">${esc(m.nombre)}${m.variante ? ` <small>${esc(m.variante)}</small>` : ""}</span>
          <label class="m-price">₡<input type="number" min="0" step="10" inputmode="numeric" value="${m.precio}" aria-label="Precio de ${esc(m.nombre)} ${esc(m.variante)}"></label>
          <label class="m-av"><input type="checkbox" ${m.disponible ? "checked" : ""}> Disponible</label>
          <button class="btn btn-ghost m-save" type="button" hidden>Guardar</button>
        </div>`).join("")}
      </section>`).join("") || `<p class="muted">Nada coincide.</p>`;
  }
  $("#m-q").addEventListener("input", pintarMenuEd);
  $("#m-body").addEventListener("input", (e) => { const row = e.target.closest(".m-row"); if (row) row.querySelector(".m-save").hidden = false; });
  $("#m-body").addEventListener("click", async (e) => {
    const b = e.target.closest(".m-save"); if (!b) return;
    const row = b.closest(".m-row"); const id = row.dataset.mid;
    const precio = Math.round(+row.querySelector('input[type="number"]').value);
    const disp = row.querySelector('input[type="checkbox"]').checked;
    b.disabled = true;
    const { error } = await sb.rpc("actualizar_menu", { p_id: id, p_precio: precio, p_disponible: disp });
    b.disabled = false;
    if (error) return toast(error.message || "No se pudo guardar.");
    const m = MENU_ED.find((x) => x.id === id); if (m) { m.precio = precio; m.disponible = disp; }
    b.hidden = true; row.classList.toggle("off", !disp); toast("Menú actualizado"); cargarMenu();
  });

  // Usuarios (Edge Function "usuarios")
  async function fn(body) {
    const { data, error } = await sb.functions.invoke("smooth-worker", { body });
    if (error) {
      let msg = "No se pudo conectar con el servicio de usuarios.";
      try { msg = (await error.context.json()).error || msg; } catch {}
      return { error: msg };
    }
    return data;
  }
  async function verUsuarios() {
    $("#u-list").innerHTML = `<p class="muted">Cargando…</p>`;
    const r = await fn({ accion: "listar" });
    if (r.error) { $("#u-list").innerHTML = `<p class="error">${esc(r.error)}</p>`; return; }
    $("#u-list").innerHTML = `<div class="u-rows">${r.usuarios.map((u) => `
      <div class="u-row" data-uid="${u.user_id}">
        <div class="u-who"><b>${esc(u.nombre)}</b><small>${esc(u.email)}</small></div>
        ${u.user_id === r.yo ? `<span class="u-me">Tu cuenta · ${u.rol === "admin" ? "Administrador" : "Cocina"}</span>` : `
        <select class="u-rol" aria-label="Rol de ${esc(u.nombre)}"><option value="cocina" ${u.rol === "cocina" ? "selected" : ""}>Cocina</option><option value="admin" ${u.rol === "admin" ? "selected" : ""}>Administrador</option></select>
        <button class="btn btn-ghost" type="button" data-u="clave">Cambiar contraseña</button>
        <button class="btn btn-ghost danger" type="button" data-u="quitar">Quitar acceso</button>`}
      </div>`).join("")}</div>`;
  }
  $("#u-list").addEventListener("change", async (e) => {
    const sel = e.target.closest(".u-rol"); if (!sel) return;
    const r = await fn({ accion: "rol", user_id: sel.closest(".u-row").dataset.uid, rol: sel.value });
    toast(r.error || "Rol actualizado");
  });
  $("#u-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-u]"); if (!b) return;
    const row = b.closest(".u-row"); const uid = row.dataset.uid;
    if (b.dataset.u === "clave") {
      if (row.querySelector(".u-inline")) return;
      row.insertAdjacentHTML("beforeend", `<form class="u-inline"><input type="text" minlength="10" placeholder="Contraseña nueva (mín. 10, letras y números)" aria-label="Contraseña nueva"><button class="btn btn-fire">Guardar</button></form>`);
      row.querySelector(".u-inline").addEventListener("submit", async (ev) => {
        ev.preventDefault(); const pw = ev.target.querySelector("input").value;
        const r = await fn({ accion: "clave", user_id: uid, password: pw });
        toast(r.error || "Contraseña cambiada"); if (!r.error) ev.target.remove();
      });
      row.querySelector(".u-inline input").focus();
    }
    if (b.dataset.u === "quitar") {
      if (!b.dataset.seguro) { b.dataset.seguro = "1"; b.textContent = "¿Seguro? Tocá otra vez"; setTimeout(() => { delete b.dataset.seguro; b.textContent = "Quitar acceso"; }, 4000); return; }
      const r = await fn({ accion: "quitar", user_id: uid });
      toast(r.error || "Cuenta eliminada"); if (!r.error) verUsuarios();
    }
  });
  $("#u-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#u-error"); err.hidden = true;
    const r = await fn({ accion: "crear", nombre: $("#u-nombre").value, email: $("#u-email").value, password: $("#u-pass").value, rol: $("#u-rol").value });
    if (r.error) { err.textContent = r.error; err.hidden = false; return; }
    e.target.reset(); toast("Cuenta creada. Ya puede iniciar sesión."); verUsuarios();
  });

  /* ---------- Tickets ---------- */
  let imprimirAlCargar = null;
  const IMP = { auto: false, papel: "80" };
  // El QR se carga desde el inicio para que imprimir no tenga que esperar (ver imprimir).
  setTimeout(() => cargarQR().catch(() => {}), 1500);
  try { Object.assign(IMP, JSON.parse(localStorage.getItem("lb-imp") || "{}")); } catch {}
  const guardarImp = () => { try { localStorage.setItem("lb-imp", JSON.stringify(IMP)); } catch {} };
  $("#imp-cfg").addEventListener("click", () => {
    $("#imp-auto").checked = IMP.auto;
    const r = $(`#imp input[name="papel"][value="${IMP.papel}"]`); if (r) r.checked = true;
    $("#imp").showModal();
  });
  $("#imp").addEventListener("change", () => {
    IMP.auto = $("#imp-auto").checked;
    IMP.papel = ($('#imp input[name="papel"]:checked') || {}).value || "80";
    guardarImp();
  });
  $("#imp-prueba").addEventListener("click", () => {
    imprimir({ numero: 0, creado: new Date().toISOString(), origen: "local", cliente: "Prueba de impresión", total: 2900, subtotal: 2900, ajuste: 0,
      pedido_items: [{ nombre: "Birriatacos", variante: "3 ×", cantidad: 1, precio: 2900, nota: "" }], nota: "Ticket de prueba" });
  });

  let cargaQR = null;
  function cargarQR() {
    if (window.qrcode) return Promise.resolve();
    if (cargaQR) return cargaQR;
    cargaQR = new Promise((ok, mal) => {
      const js = document.createElement("script");
      js.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
      js.integrity = "sha384-mZT2gIty7ZDdOGkxfP6joZcYdMW1Jvj9dRlfpTmaJAKKXTqzygtB22k7FLe+KZC1"; js.crossOrigin = "anonymous";
      js.onload = ok; js.onerror = () => { cargaQR = null; mal(); };
      document.head.appendChild(js);
    });
    return cargaQR;
  }
  const TIPO = { web: "Pedido web", local: "Comer aquí", llevar: "Para llevar" };
  const PAGO = { efectivo: "Efectivo", sinpe: "SINPE Móvil", tarjeta: "Tarjeta" };

  function imprimir(p) {
    const fecha = new Date(p.creado || Date.now()).toLocaleString("es-CR", { timeZone: "America/Costa_Rica", day: "2-digit", month: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" });
    const ruta = p.entrega === "expres" && p.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${(+p.lat).toFixed(6)},${(+p.lng).toFixed(6)}` : "";
    let qr = "";
    if (ruta && !window.qrcode) cargarQR().catch(() => {});
    if (ruta && window.qrcode) { try { const q = qrcode(0, "M"); q.addData(ruta); q.make(); qr = q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); } catch {} }
    const items = (p.pedido_items || []).map((i) => `
      <tr><td class="q">${i.cantidad}×</td><td>${esc(i.nombre)}${i.variante ? ` (${esc(i.variante.replace(" ×", " u."))})` : ""}${i.nota ? `<div class="in">${esc(i.nota)}</div>` : ""}</td>
      <td class="m">${i.precio != null ? crc(i.precio * i.cantidad) : ""}</td></tr>`).join("");
    const vuelto = p.metodo_pago === "efectivo" && p.paga_con && p.paga_con >= p.total ? p.paga_con - p.total : null;
    $("#ticket").innerHTML = `
      <div class="t-c t-marca">LA BIRRIERIA</div>
      <div class="t-c t-sub">Lo mejor de la birria · Turrialba</div>
      <div class="t-c t-sub">WhatsApp 7151-2453</div>
      <hr>
      <div class="t-c t-num">PEDIDO #${p.numero}</div>
      <div class="t-c">${esc(fecha)}</div>
      <div class="t-c t-tipo">${TIPO[p.origen] || ""}${p.origen === "web" ? (p.entrega === "expres" ? " · EXPRÉS" : " · RECOGE") : ""}</div>
      <hr>
      ${p.cliente ? `<div><b>Cliente:</b> ${esc(p.cliente)}</div>` : ""}
      ${p.telefono ? `<div><b>Tel:</b> ${esc(p.telefono.replace(/(\d{4})(\d{4})/, "$1 $2"))}</div>` : ""}
      ${p.entrega === "expres" && p.direccion ? `<div><b>Dirección:</b> ${esc(p.direccion)}</div>` : ""}
      <hr>
      <table>${items}</table>
      <hr>
      ${p.ajuste ? `<div class="t-r"><span>Subtotal</span><span>${crc(p.subtotal)}</span></div><div class="t-r"><span>Envío</span><span>${crc(p.ajuste)}</span></div>` : ""}
      <div class="t-r t-total"><span>TOTAL</span><span>${crc(p.total)}</span></div>
      ${p.metodo_pago ? `<div class="t-r"><span>Pago</span><span>${PAGO[p.metodo_pago] || ""}</span></div>` : ""}
      ${p.comprobante_estado === "verificado" ? `<div class="t-r"><span>SINPE verificado</span><span>${crc(p.comprobante_monto)}</span></div>` : ""}
      ${p.comprobante_estado === "verificado" && p.total > p.comprobante_monto ? `<div class="t-r"><span>Falta cobrar</span><span>${crc(p.total - p.comprobante_monto)}</span></div>` : ""}
      ${p.paga_con ? `<div class="t-r"><span>Paga con</span><span>${crc(p.paga_con)}</span></div>` : ""}
      ${vuelto != null ? `<div class="t-r"><span>Vuelto</span><span>${crc(vuelto)}</span></div>` : ""}
      ${p.nota ? `<hr><div class="t-nota"><b>NOTA:</b> ${esc(p.nota)}</div>` : ""}
      ${qr ? `<hr><div class="t-c t-qr">${qr}<div>Escaneá para la ruta</div></div>` : ""}
      <hr>
      <div class="t-c">¡Gracias por su compra!</div>`;
    const tam = IMP.papel === "carta" ? "auto" : `${IMP.papel}mm auto`;
    let pg = document.getElementById("imp-page");
    if (!pg) { pg = document.createElement("style"); pg.id = "imp-page"; document.head.appendChild(pg); }
    pg.textContent = `@page { size: ${tam}; margin: ${IMP.papel === "carta" ? "12mm" : "0"}; }`;
    document.body.dataset.papel = IMP.papel;
    document.body.classList.add("imprimiendo");
    window.print(); // directo, sin esperas: si no, Safari lo toma como impresión automática y la bloquea
  }
  window.addEventListener("afterprint", () => document.body.classList.remove("imprimiendo"));

  /* ---------- Instalable ---------- */
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const yaInstalada = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let promptInstalar = null;
  if (!yaInstalada && esIOS) $("#instalar").hidden = false;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); promptInstalar = e; if (!yaInstalada) $("#instalar").hidden = false; });
  window.addEventListener("appinstalled", () => { $("#instalar").hidden = true; toast("Panel instalado como app"); });
  $("#instalar").addEventListener("click", async () => {
    if (promptInstalar) {
      promptInstalar.prompt();
      const { outcome } = await promptInstalar.userChoice;
      if (outcome === "accepted") $("#instalar").hidden = true;
      promptInstalar = null;
    } else if (esIOS) $("#ios").showModal();
  });

  sb.auth.getSession().then(({ data }) => arrancar(data.session));
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") show("#login"); });
})();
