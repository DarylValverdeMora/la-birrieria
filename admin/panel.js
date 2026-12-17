(() => {
  const { url, key } = window.LB.supabase;
  const sb = window.supabase.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const crc = (n) => "₡" + String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  const COLS = [
    { id: "por_confirmar", titulo: "Por confirmar", c: "#2563EB", vacio: "Ningún pedido web esperando confirmación." },
    { id: "nuevo", titulo: "Nuevos", c: "#FF4A03", vacio: "Sin pedidos nuevos." },
    { id: "preparando", titulo: "En preparación", c: "#E3A008", vacio: "Nada en la plancha." },
    { id: "listo", titulo: "Listos", c: "#1E9E4A", vacio: "Nada esperando entrega." },
  ];
  const ORIGEN = {
    web: { t: "🌐 Web", c: "#2563EB" },
    local: { t: "🍽️ Comer aquí", c: "#7C3AED" },
    llevar: { t: "🛍️ Para llevar", c: "#0D9488" },
  };
  const SIGUIENTE = { por_confirmar: "nuevo", nuevo: "preparando", preparando: "listo" };
  const ANTERIOR = { preparando: "nuevo", listo: "preparando" };
  const BOTON = { por_confirmar: "Confirmar", nuevo: "Empezar", preparando: "Listo", listo: "Entregar" };

  const S = { pedidos: [], vista: "nuevo", perfil: null, conocidos: new Set(), primeraCarga: true, sonido: false };

  /* ---------- Sesión ---------- */
  function show(id) { ["#login", "#noaccess", "#app"].forEach((s) => ($(s).hidden = s !== id)); }

  async function arrancar(session) {
    if (!session) { show("#login"); return; }
    const { data: perfil } = await sb.from("perfiles").select("rol, nombre").eq("user_id", session.user.id).maybeSingle();
    if (!perfil) { show("#noaccess"); return; }
    S.perfil = perfil;
    $("#who").textContent = `${perfil.nombre || session.user.email} · ${perfil.rol === "admin" ? "Administrador" : "Cocina"}`;
    show("#app");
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
    if (Date.now() - ultimaLimpieza > 60000) { ultimaLimpieza = Date.now(); await sb.rpc("expirar_sin_confirmar"); }
    const { data, error } = await sb.from("pedidos")
      .select("id, numero, creado, origen, estado, entrega, cliente, telefono, direccion, nota, total, pedido_items(nombre, variante, cantidad, nota)")
      .in("estado", COLS.map((c) => c.id))
      .order("creado", { ascending: true });
    if (error) {
      console.error("Pedidos:", error);
      toast(error.code === "42703" ? "Falta actualizar la base de datos (correr etapa3b.sql)." : "No se pudieron cargar los pedidos. Revisá la conexión.");
      render(); return;
    }
    const nuevos = data.filter((p) => !S.conocidos.has(p.id));
    if (!S.primeraCarga && nuevos.some((p) => p.estado === "por_confirmar" || p.estado === "nuevo")) {
      sonar(); notificar(nuevos[nuevos.length - 1]);
    }
    S.flash = new Set(S.primeraCarga ? [] : nuevos.map((p) => p.id));
    data.forEach((p) => S.conocidos.add(p.id));
    S.primeraCarga = false;
    S.pedidos = data;
    render();
    setTimeout(() => { S.flash = new Set(); }, 3000);
  }

  let canal, tCarga;
  function escuchar() {
    if (canal) return;
    const recargar = () => { clearTimeout(tCarga); tCarga = setTimeout(cargar, 300); };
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
  }

  async function cambiarEstado(id, estado, extra = {}) {
    const card = document.querySelector(`[data-id="${id}"]`);
    card?.classList.add("sending");
    const { error } = await sb.from("pedidos").update({ estado, ...extra }).eq("id", id);
    if (error) { card?.classList.remove("sending"); toast("No se guardó el cambio. Intentá de nuevo."); return; }
    const p = S.pedidos.find((x) => x.id === id);
    if (p) p.estado = estado;
    render();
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
    const txt = p.estado === "por_confirmar"
      ? `Hola${p.cliente ? " " + p.cliente : ""}, te escribimos de La Birrieria. ¿Confirmás tu pedido #${p.numero} por ${crc(p.total)}?`
      : p.estado === "listo"
        ? `Hola${p.cliente ? " " + p.cliente : ""}, tu pedido #${p.numero} de La Birrieria ya está listo.`
        : `Hola${p.cliente ? " " + p.cliente : ""}, te escribimos de La Birrieria sobre tu pedido #${p.numero}.`;
    return `https://wa.me/506${p.telefono}?text=${encodeURIComponent(txt)}`;
  }
  function tarjeta(p) {
    const o = ORIGEN[p.origen] || ORIGEN.web;
    const quien = p.origen === "web"
      ? `${esc(p.cliente || "Sin nombre")}<small>${p.entrega === "expres" ? "🛵 Exprés" + (p.direccion ? " · " + esc(p.direccion) : "") : "Recoge en el local"}</small>`
      : esc(p.cliente || "Sin nombre");
    const items = (p.pedido_items || []).map((i) =>
      `<li><b>${i.cantidad}×</b><span>${esc(i.nombre)}${i.variante ? ` <small>(${esc(i.variante.replace(" ×", " u."))})</small>` : ""}${i.nota ? `<br><small>${esc(i.nota)}</small>` : ""}</span></li>`).join("");
    return `<article class="card${S.flash?.has(p.id) ? " nuevo-flash" : ""}" data-id="${p.id}" style="--o:${o.c}">
      <div class="card-top"><span class="card-num">#${p.numero}</span><span class="chip">${o.t}</span><span class="age" data-t="${p.creado}"></span></div>
      <p class="card-who">${quien}</p>
      <ul class="items">${items || "<li><span>Sin productos</span></li>"}</ul>
      ${p.estado === "por_confirmar" && minutos(p.creado) >= 10 ? `<p class="aviso">⚠️ Sin mensaje de WhatsApp todavía</p>` : ""}
      ${p.telefono ? `<p class="tel">📞 <span>${esc(p.telefono.replace(/(\d{4})(\d{4})/, "$1 $2"))}</span><a class="wa" href="${waCliente(p)}" target="_blank" rel="noopener">Escribirle</a></p>` : ""}
      ${p.nota ? `<p class="note">📝 ${esc(p.nota)}</p>` : ""}
      <div class="card-total"><span>Total</span><strong>${crc(p.total)}</strong></div>
      <div class="card-actions">
        ${ANTERIOR[p.estado] ? `<button class="btn btn-soft" data-back="${p.id}" aria-label="Devolver el pedido ${p.numero} al paso anterior">↩</button>` : ""}
        ${p.estado === "por_confirmar" ? `<button class="btn btn-soft" data-noconf="${p.id}">No confirmado</button>` : ""}
        ${p.estado !== "por_confirmar" ? `<button class="btn btn-add" data-add="${p.id}" aria-label="Agregar productos al pedido ${p.numero}">+ Agregar</button>` : ""}
        <button class="btn ${p.estado === "listo" ? "btn-fire" : "btn-next"}" data-next="${p.id}">${BOTON[p.estado]}</button>
      </div>
    </article>`;
  }

  function render() {
    const grupos = Object.fromEntries(COLS.map((c) => [c.id, []]));
    S.pedidos.forEach((p) => grupos[p.estado]?.push(p));
    $("#tabs").innerHTML = COLS.map((c) =>
      `<button class="tab" type="button" role="tab" data-tab="${c.id}" aria-selected="${S.vista === c.id}" style="--c:${c.c}">${c.titulo}<b>${grupos[c.id].length}</b></button>`).join("");
    $("#board").innerHTML = COLS.map((c) => `
      <section class="col${S.vista === c.id ? " active" : ""}" style="--c:${c.c}" aria-label="${c.titulo}">
        <header class="col-head"><h2>${c.titulo}</h2><span class="col-n">${grupos[c.id].length}</span></header>
        ${grupos[c.id].map(tarjeta).join("") || `<p class="col-empty">${c.vacio}</p>`}
      </section>`).join("");
    $$(".age").forEach(pintarEdad);
    const activos = grupos.por_confirmar.length + grupos.nuevo.length;
    document.title = activos ? `(${activos}) Panel · La Birrieria` : "Panel · La Birrieria";
  }

  $("#tabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) { S.vista = t.dataset.tab; render(); }
  });

  $("#board").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.add) { const pa = S.pedidos.find((x) => x.id === b.dataset.add); if (pa) abrirSheet(pa); return; }
    const id = b.dataset.next || b.dataset.back || b.dataset.noconf;
    const p = S.pedidos.find((x) => x.id === id);
    if (!p) return;
    if (b.dataset.back) return cambiarEstado(id, ANTERIOR[p.estado]);
    if (b.dataset.noconf) return cambiarEstado(id, "no_confirmado");
    if (p.estado === "listo") return abrirPago(p);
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
    else { const n = (Array.isArray(res.data) ? res.data[0] : res.data)?.numero; toast(`Pedido #${n} enviado a cocina`); }
    cargar();
  });

  /* ---------- Entregar y cobrar ---------- */
  let pagando = null;
  function abrirPago(p) {
    pagando = p;
    $("#pay-title").textContent = `Entregar pedido #${p.numero}`;
    $("#pay-total").textContent = `Total a cobrar: ${crc(p.total)}`;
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
  let audio;
  $("#sound").addEventListener("click", () => {
    S.sonido = !S.sonido;
    if (S.sonido) {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      audio.resume(); sonar();
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    }
    $("#sound").setAttribute("aria-pressed", S.sonido);
    $("#sound").textContent = S.sonido ? "🔔 Sonido activo" : "🔔 Sonido";
  });
  function sonar() {
    if (!S.sonido || !audio) return;
    [0, 0.22, 0.44].forEach((t, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "triangle"; o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, audio.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.5, audio.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t + 0.18);
      o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.2);
    });
  }
  function notificar(p) {
    if (!p || !("Notification" in window) || Notification.permission !== "granted" || !document.hidden) return;
    try { new Notification(`Pedido nuevo #${p.numero}`, { body: `${ORIGEN[p.origen]?.t || ""} · ${p.cliente || "Sin nombre"} · ${crc(p.total)}`, icon: "icon-192.png", tag: "pedido-" + p.id }); } catch {}
  }

  let tt;
  function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("show"), 2200); }

  /* ---------- Instalable ---------- */
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

  sb.auth.getSession().then(({ data }) => arrancar(data.session));
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") show("#login"); });
})();
