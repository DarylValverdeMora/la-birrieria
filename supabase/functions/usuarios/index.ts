// Edge Function "usuarios": el administrador crea, cambia y quita cuentas del personal desde el panel.
// La clave secreta solo vive aquí, en el servidor de Supabase; nunca llega al navegador.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Quién llama: tiene que tener sesión y rol de administrador.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(token);
  const yo = auth?.user;
  if (!yo) return json({ error: "Tu sesión venció. Volvé a iniciar sesión." }, 401);
  const { data: mio } = await admin.from("perfiles").select("rol").eq("user_id", yo.id).maybeSingle();
  if (mio?.rol !== "admin") return json({ error: "Solo el administrador puede manejar usuarios." }, 403);

  let body: Record<string, string>;
  try { body = await req.json(); } catch { return json({ error: "Solicitud no válida." }, 400); }
  const rolOk = (r: string) => r === "admin" || r === "cocina";
  // Igual que la política de Supabase: mínimo 10 caracteres, con letras y números.
  const claveOk = (p: string) => p.length >= 10 && /[a-zA-Z]/.test(p) && /\d/.test(p);
  const CLAVE_MSG = "La contraseña necesita al menos 10 caracteres, con letras y números.";
  // La cuenta de soporte (la que edita el menú) solo se cambia desde Supabase.
  const esSoporte = async (id: string) =>
    !!(await admin.from("perfiles").select("edita_menu").eq("user_id", id).maybeSingle()).data?.edita_menu;

  try {
    switch (body.accion) {
      case "listar": {
        const { data: perfiles } = await admin.from("perfiles").select("user_id, nombre, rol, edita_menu, creado").order("creado");
        const { data: lista } = await admin.auth.admin.listUsers({ perPage: 200 });
        const correo = new Map((lista?.users ?? []).map((u) => [u.id, u.email]));
        return json({
          yo: yo.id,
          usuarios: (perfiles ?? []).map((p) => ({ ...p, email: correo.get(p.user_id) ?? "" })),
        });
      }
      case "crear": {
        const email = String(body.email ?? "").trim().toLowerCase();
        const nombre = String(body.nombre ?? "").trim().slice(0, 60);
        const password = String(body.password ?? "");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "El correo no es válido." }, 400);
        if (!claveOk(password)) return json({ error: CLAVE_MSG }, 400);
        if (!rolOk(body.rol)) return json({ error: "Elegí un rol: administrador o cocina." }, 400);
        const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
        if (error) {
          const ya = /already|registered|exists/i.test(error.message);
          return json({ error: ya ? "Ya existe una cuenta con ese correo." : "No se pudo crear la cuenta." }, 400);
        }
        await admin.from("perfiles").insert({ user_id: data.user.id, nombre: nombre || email, rol: body.rol });
        return json({ ok: true });
      }
      case "rol": {
        if (body.user_id !== yo.id && await esSoporte(body.user_id)) return json({ error: "Esa es la cuenta de soporte de limboh; se administra aparte." }, 400);
        if (body.user_id === yo.id) return json({ error: "No podés cambiar tu propio rol." }, 400);
        if (!rolOk(body.rol)) return json({ error: "Rol no válido." }, 400);
        await admin.from("perfiles").update({ rol: body.rol }).eq("user_id", body.user_id);
        return json({ ok: true });
      }
      case "clave": {
        if (body.user_id !== yo.id && await esSoporte(body.user_id)) return json({ error: "Esa es la cuenta de soporte de limboh; se administra aparte." }, 400);
        if (!claveOk(String(body.password ?? ""))) return json({ error: CLAVE_MSG }, 400);
        const { error } = await admin.auth.admin.updateUserById(body.user_id, { password: body.password });
        return error ? json({ error: "No se pudo cambiar la contraseña." }, 400) : json({ ok: true });
      }
      case "quitar": {
        if (body.user_id !== yo.id && await esSoporte(body.user_id)) return json({ error: "Esa es la cuenta de soporte de limboh; se administra aparte." }, 400);
        if (body.user_id === yo.id) return json({ error: "No podés quitar tu propia cuenta." }, 400);
        await admin.from("perfiles").delete().eq("user_id", body.user_id);
        await admin.auth.admin.deleteUser(body.user_id);
        return json({ ok: true });
      }
      default:
        return json({ error: "Acción desconocida." }, 400);
    }
  } catch {
    return json({ error: "Error inesperado. Intentá de nuevo." }, 500);
  }
});
