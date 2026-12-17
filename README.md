# JOY BOX · Tienda en línea

Tienda en línea de Joybox. Es un proyecto aparte (su propio repositorio de GitHub y su propio proyecto de Vercel) que usa **la misma base de datos de Neon** que la plataforma de pedidos:

- Los productos que das de alta en el **Inventario** de la plataforma son los que aparecen en la tienda.
- Los pedidos que hace la gente en la tienda caen en **Pedidos en proceso** de la plataforma, marcados "por Tienda en línea", y sus clientes entran a la **Cartera de clientes**.

## Avance por partes

| Parte | Contenido | Estado |
| --- | --- | --- |
| 1 | Estructura base: base de datos, API de catálogo y pedidos, configuración | ✅ entregada |
| 2 | Estructura de la página (catálogo, detalle, carrito, entrega, seguimiento) y ajustes en la plataforma | ✅ entregada |
| 3 | Seguridad: límites, protección anti-bots, cabeceras, base de datos con permisos mínimos | ✅ entregada |
| 4 | Diseño: estilo tipo Amazon/Apple, modo claro y oscuro | ✅ esta entrega |

## Estructura

```
api/
  _config.js    nombre de la tienda, zona horaria, límites de un pedido
  _db.js        conexión a Neon (no crea tablas)
  _http.js      lectura segura de la solicitud y respuestas de error
  _pedido.js    validación y guardado de pedidos
  _seguridad.js límites de uso, token del formulario, Turnstile, IP del visitante
  formulario.js GET  /api/formulario → token firmado que exige el pedido
  catalogo.js   GET  /api/catalogo   → productos, categorías, banners, puntos de recolección
  pedidos.js    POST /api/pedidos    → hacer un pedido
                GET  /api/pedidos?codigo=…&telefono=…  → seguimiento
public/
  index.html    la página (sin scripts ni estilos dentro del HTML)
  app.js        catálogo, carrito, pedido, seguimiento
  styles.css    todo el diseño; los colores, tipos y formas están en las variables de arriba (`:root`)
  fonts.css     tipografías locales (Bricolage Grotesque y Atkinson Hyperlegible Next)
  fonts/        archivos de las fuentes y sus licencias (OFL)
  favicon.svg   ícono de la pestaña (y logo provisional)
sql/
  01-tienda.sql           tablas y columnas nuevas (se corre una vez)
  02-datos-iniciales.sql  categorías y ejemplos de banners, sucursales y fotos
  03-seguridad.sql        tabla de límites de uso (obligatoria)
  04-rol-tienda.sql       rol de base de datos con permisos mínimos (muy recomendado)
SEGURIDAD.md    qué protege qué, cómo comprobarlo y qué riesgos quedan
```

## Puesta en marcha

1. **Neon.** Abre la plataforma de pedidos al menos una vez (ella crea las tablas base). Luego, en Neon → SQL Editor, corre `sql/01-tienda.sql`, `sql/03-seguridad.sql` y `sql/02-datos-iniciales.sql` (edítalo con tus datos). Se pueden volver a correr sin problema. **Sin la tabla de `03` la tienda no recibe pedidos** (se detiene a propósito en vez de quedar sin protección).
   Después, sigue los pasos de `sql/04-rol-tienda.sql` para que la tienda use un usuario de base de datos con permisos mínimos.
2. **GitHub.** Sube esta carpeta a un repositorio nuevo.
3. **Vercel.** Importa ese repositorio como proyecto nuevo y captura en *Settings → Environment Variables*:
   - `DATABASE_URL`: la misma cadena de conexión de Neon que usa la plataforma.
   - `WHATSAPP`: tu número con lada de país, sin signos (opcional).
   - `DIAS_ENVIO`: días que tarda en salir un envío (opcional, por defecto 3).
   - `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET`: activan la verificación anti-robots de Cloudflare (opcional, ver `SEGURIDAD.md`).
   - `SECRETO_TIENDA`: clave para firmar el token del formulario (opcional).
4. Deploy.

## Qué productos salen en la tienda

Salen todos los del inventario que estén **publicados** (por defecto, todos) y que **tengan precio**. Los que no tienen precio no se pueden vender, así que no aparecen. Los agotados sí aparecen, marcados como agotados. La existencia exacta nunca se publica: solo "disponible" o "quedan N" cuando quedan 5 o menos.

Con los cambios de la plataforma (carpeta `joybox-cambios`), el formulario de productos tiene una sección **Tienda en línea**: casilla *Mostrar en la tienda*, categoría, foto principal y fotos extra (enlaces https). Las categorías, banners y puntos de recolección se capturan con SQL; hay ejemplos en `sql/02-datos-iniciales.sql`.

## Cómo se guarda un pedido

- El cliente elige **Pick Up** (punto de recolección y día) o **Envío** (calle, número, colonia, ciudad y estado, código postal, referencias).
- El precio y el total salen siempre de la base de datos, nunca de la página.
- Se descuenta la existencia en la misma operación; si otra persona acaba de comprar la última pieza, el pedido se rechaza completo.
- Crocs: la talla es obligatoria y debe estar entre las disponibles del producto (igual que en la plataforma, la existencia se comparte entre tallas).
- Si el teléfono ya existe en la cartera, el pedido se liga a ese cliente sin cambiarle el nombre.
- El cliente recibe un código (`JB-XXXXXXXX`); con ese código y su teléfono puede consultar el estado de su pedido.
- En envíos, la fecha estimada es hoy + `DIAS_ENVIO`; la guía la captura el equipo en la plataforma.

## Cambios en la plataforma (Joybox)

Reemplaza en tu proyecto de Joybox los archivos de `joybox-cambios/` y publica. Al abrir la plataforma se crean solas las tablas y columnas de la tienda (los archivos `sql/` siguen sirviendo, pero ya no son obligatorios). Qué cambia:

- Productos: casilla *Mostrar en la tienda*, categoría y fotos. Los que no salen en la tienda llevan la etiqueta "Fuera de la tienda".
- Pedidos de la tienda: se ven con "Tienda en línea", y muestran Entrega (Pick Up / Envío) y dirección. Un pedido **Pick Up** ya no exige guía; **Envío** sí.
- Detalles del cliente: muestran método de entrega y dirección.

## Ajustes sencillos

- Texto que ve el cliente al confirmar su pedido: constante `TEXTO_CONFIRMACION` al inicio de `public/app.js`.
- Nombre, WhatsApp, zona horaria, límites: `api/_config.js` y variables de Vercel.
- Tallas: salen del propio producto (`tallas_tipo` y `tallas`), igual que en la plataforma.

## Seguridad (Parte 3)

Resumen; el detalle y cómo comprobarlo está en `SEGURIDAD.md`.

- **Límites de uso** guardados en Neon (`limites_uso`, sin IPs ni teléfonos en claro): pedidos por IP (6 cada 10 min, 30 al día) y por teléfono (5 por hora); seguimiento por IP (20 cada 10 min), y bloqueo tras fallos por IP (10 por hora) y por código (5 por hora).
- **Máximo 3 pedidos sin terminar por teléfono**, para que nadie acapare la existencia.
- **Anti-bots:** campo trampa, token firmado que prueba que el formulario estuvo abierto al menos 2 segundos, y Cloudflare Turnstile opcional.
- **Solo desde la propia página:** las escrituras con `Origin` de otro sitio se rechazan (403).
- **Cabeceras** en `vercel.json`: política de contenido (CSP) estricta, HSTS, sin iframes, sin sniffing, permisos del navegador apagados.
- **Base de datos:** rol `tienda_web` que no puede leer usuarios, contraseñas, datos de contacto ni borrar o cambiar precios.
- Los ajustes de límites están en `api/_config.js` (`LIMITES`, `MAX_PEDIDOS_ABIERTOS`).

## Diseño (Parte 4)

- Fondo gris claro para que luzcan los productos; el **amarillo (#ffd21f) solo se usa para comprar** y para el logo.
- Títulos y precios en Bricolage Grotesque; texto en Atkinson Hyperlegible Next (las mismas de la plataforma). Van incluidas en `public/fonts/`, así que no se carga nada de internet.
- Precio estilo Amazon: símbolo y centavos chicos, entero grande.
- Modo claro y oscuro automático (según el teléfono o la PC). Con "reducir movimiento" activado no hay animaciones.
- En el celular, el detalle y el pedido suben desde abajo como en una app.
- **Cambiar colores:** edita las variables al inicio de `styles.css` (`--joy`, `--bg`, `--ink`…). El modo oscuro está justo debajo.
- **Cambiar fuentes:** reemplaza los `.woff2` de `public/fonts/` y ajusta `fonts.css` y `--f-titulo` / `--f-texto`.
- **Logo propio:** hoy es un nombre con un ícono sencillo (`.marca` en `index.html` y `favicon.svg`). Cuando tengas el logo, cámbialo ahí.
- Los estilos no usan atributos `style=` ni scripts dentro del HTML, para no aflojar la política de seguridad (CSP).

## Pendiente

Nada de las 4 partes. Falta solo desplegar y probar en tu Vercel con tus datos reales.
