# La Birrieria — landing (prototipo frontend)

Sitio estático: HTML + CSS + JS vanilla. Sin build.

- `index.html` — estructura
- `css/styles.css` — tokens de marca arriba (colores y fuentes)
- `js/data.js` — TODO el contenido editable: contacto, horario, menú y precios
- `js/app.js` — menú interactivo, pedido por WhatsApp, estado abierto/cerrado
- `assets/` — logo y fotos (WebP). Las del menú van en `assets/menu/` y se agregan con `python3 scripts/foto.py <archivo> <id> [--variante "3 ×"]`

Buscá `[PLACEHOLDER]` para ver lo que falta confirmar con el dueño.

## Correr local
    python3 -m http.server 8080   # o: npx serve .

## Publicar
Subilo a su repo de GitHub e importalo en Vercel (framework: Other, sin build command).

## Base de datos (Supabase)
`supabase/schema.sql` crea el menú, los pedidos y el personal, con sus reglas de seguridad.
Pegalo completo en Supabase → SQL Editor → Run. Se puede volver a correr: actualiza menú y funciones sin borrar pedidos.
Si cambiás precios en `js/data.js`, regenerá el bloque del menú y corré el script otra vez.
La página guarda cada pedido con `crear_pedido_web` (recalcula precios en el servidor) y después abre WhatsApp con el número. Para recoger con SINPE no abre WhatsApp: el pedido queda en el panel y el personal le confirma al cliente con el botón "Confirmarle por WhatsApp".

## Panel (/admin)
- Cocina: tablero de pedidos en tiempo real, crear pedidos de comer aquí / para llevar, verificar comprobantes de SINPE (sección Comprobantes, con todos los de los últimos 90 días), cobrar.
- Alerta: si un pedido web pasa 3 minutos sin atender, el panel muestra un aviso rojo y suena cada 10 segundos. El panel tiene que estar abierto y haber recibido al menos un toque desde que cargó. Mientras está a la vista, el panel evita que la pantalla se apague sola.
- Administrador: además resumen del día, historial, pausar pedidos web y usuarios.
- Cuentas con `edita_menu = true` (limboh): editor de precios y agotados. La página lee el menú desde Supabase; `js/data.js` queda como respaldo y para descripciones.
- Usuarios: Edge Function `smooth-worker` en Supabase (código en `supabase/functions/usuarios`) (crear, cambiar rol o contraseña, quitar). Necesita `supabase/permisos-usuarios.sql`: sin ese permiso responde "Solo el administrador puede manejar usuarios" aunque la cuenta sea administradora.

## Seguridad
- `supabase/seguridad.sql`: permisos mínimos, límite antispam, envío sin negativos y borrado de teléfono/dirección a los 90 días.
- `supabase/comprobante.sql`: comprobante obligatorio al pagar con SINPE para recoger en el local (en exprés se paga después de confirmar el total por WhatsApp). Archivos en la bodega privada `comprobantes` (2 MB máx.), visibles solo para el personal y borrados a los 90 días.
- `supabase/horario.sql`: la base rechaza pedidos web fuera de horario (11 a.m. a 11 p.m., hora de Costa Rica). Los pedidos del panel no se bloquean. Si cambia el horario, cambiarlo ahí y en `js/data.js`.
- `tests/pruebas_seguridad.py`: pruebas por rol (anónimo, cuenta sin permiso, cocina, admin) contra un Postgres local con el esquema.
- Cabeceras (CSP, HSTS, etc.) en `vercel.json`. La librería de Supabase se carga con verificación de integridad (SRI).
- En Supabase: Authentication → desactivar "Allow new users to sign up" (las cuentas se crean desde el panel).

## Respaldos
La base se copia todos los días, cifrada, en el repositorio privado `la-birrieria-respaldos`. Ahí están los pasos para activarlo y para restaurar.
Si cambiás las reglas de los comprobantes en `supabase/comprobante.sql`, o los datos personales que guarda un pedido, actualizá también los scripts de ese repositorio.
