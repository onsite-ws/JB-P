# Seguridad de la tienda JOY BOX

Qué protege cada cosa, qué debes configurar tú (no es código), cómo comprobar que funciona y qué riesgos quedan.

## 1. Qué defiende de qué

| Riesgo | Defensa | Dónde está |
| --- | --- | --- |
| Robots que llenan pedidos falsos | Campo trampa + token firmado (el formulario debe llevar abierto ≥ 2 s y < 2 h) + Turnstile opcional | `api/_seguridad.js`, `api/formulario.js` |
| Inundar la tienda con pedidos | 6 pedidos/10 min y 30/día por IP; 5/hora por teléfono | `LIMITES` en `api/_config.js` |
| Acaparar la existencia sin pagar | Máximo 3 pedidos sin terminar por teléfono | `MAX_PEDIDOS_ABIERTOS` |
| Adivinar códigos de pedido | Código + teléfono, mismo mensaje en todos los fallos, 20 consultas/10 min por IP, bloqueo tras 10 fallos por IP o 5 por código (1 hora) | `api/pedidos.js` |
| Páginas de otros sitios que mandan pedidos desde el navegador de tus clientes | Rechazo si `Origin` / `Sec-Fetch-Site` no es la propia tienda | `api/_http.js` |
| Código ajeno ejecutándose en la página (XSS) | Política de contenido (CSP) sin scripts ni estilos dentro del HTML, `esc()` en todo lo que se pinta | `vercel.json`, `public/` |
| Tu tienda dentro de otra página (clickjacking) | `frame-ancestors 'none'`, `X-Frame-Options: DENY` | `vercel.json` |
| Navegar sin https, adivinar tipos de archivo, permisos del navegador | HSTS, `nosniff`, `Permissions-Policy`, `Referrer-Policy` | `vercel.json` |
| Que un fallo en la tienda exponga las cuentas de Joybox | La tienda usa el rol `tienda_web`: no ve `usuarios`, `sesiones`, nombres ni teléfonos de clientes, ni puede borrar o cambiar precios | `sql/04-rol-tienda.sql` |
| Precios manipulados desde el navegador | El precio sale siempre de la base de datos | `api/_pedido.js` |
| Datos personales en la tabla de límites | Solo se guardan huellas irreversibles (HMAC) | `api/_seguridad.js` |
| Fallar abierto | Si falta la tabla de límites o Cloudflare no responde (con Turnstile activo), la tienda detiene el pedido en vez de saltarse la protección | pruebas |

Todo esto tiene pruebas automáticas que rompen a propósito cada control (se quita el control y la prueba debe fallar). Con el rol `tienda_web` activo se probó que 26 operaciones prohibidas dan «permiso denegado» y que todo lo necesario sigue funcionando.

## 2. Lo que tienes que hacer tú

1. **Neon:** corre `sql/03-seguridad.sql` y sigue `sql/04-rol-tienda.sql`. Después pon en Vercel (proyecto de la tienda) la `DATABASE_URL` con el usuario `tienda_web`. La plataforma de pedidos conserva la suya.
2. **Vercel → proyecto de la tienda:**
   - *Settings → Environment Variables:* marca `DATABASE_URL` y `TURNSTILE_SECRET` como **Sensitive**.
   - *Firewall:* crea una regla de límite de velocidad para la ruta `/api/pedidos` (por ejemplo 30 solicitudes por minuto por IP) si tu plan lo permite. Si sufres un ataque, activa **Attack Challenge Mode**.
   - Deja activa la protección de despliegues de vista previa (*Deployment Protection*).
3. **Cloudflare Turnstile (recomendado):** crea un widget gratis en el panel de Cloudflare con el dominio de tu tienda, y pon `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET` en Vercel. La página muestra la verificación sola.
4. **Cuentas:** activa verificación en dos pasos en GitHub, Vercel y Neon. Es lo que más protege: un atacante con tu cuenta de GitHub o Vercel se salta todo lo demás.
5. **GitHub:** mantén el repositorio privado y activa *Dependabot alerts* y *Secret scanning* (Settings → Code security).

## 3. Cómo comprobarlo después de publicar

- **Cabeceras:** `curl -sI https://TU-TIENDA.vercel.app/` debe mostrar `Content-Security-Policy`, `Strict-Transport-Security`, etc. Abre la tienda con las herramientas del navegador (F12 → Consola): no debe haber errores de «Content Security Policy».
- **IP real (importante):** consulta un seguimiento 21 veces seguidas desde tu celular con datos de prueba (`/api/pedidos?codigo=JB-AAAAAAAA&telefono=6640000000`). La 21ª debe responder 429. Luego prueba desde otra red: debe funcionar normal. Si todos reciben 429 a la vez, la tienda está viendo una sola IP para todos y hay que revisar la configuración del proxy.
- **Rol mínimo:** en Neon, como `tienda_web`, `SELECT * FROM usuarios;` debe dar «permission denied».
- **Pedido de prueba** completo (envío y Pick Up) y revisar que aparece en la plataforma.

## 4. Riesgos que quedan (a propósito o por ahora)

- **Los pedidos no se pagan ni verifican el teléfono.** Cada pedido descuenta existencia. Un mal actor con varios teléfonos puede apartar piezas; el tope de 3 pedidos abiertos por teléfono y los límites por IP lo frenan, pero no lo eliminan. Lo normal es confirmar por WhatsApp y que el equipo cancele los dudosos. Una verificación por SMS o pago en línea sería la solución completa.
- **Compartir IP:** oficinas o redes de celular compartidas cuentan como una sola IP. Los límites son holgados para que no estorben a clientes reales.
- **Bloqueo de un código:** quien conozca un código y falle 5 veces con teléfonos distintos lo bloquea una hora para su dueño. Es el precio de impedir que lo adivinen.
- **Límites de ventana fija:** en el cambio de ventana se puede hacer, como máximo, el doble de lo permitido en un instante.
- **Fotos de cualquier https:** los productos pueden apuntar a imágenes en otros sitios; esos sitios ven la IP de quien visita la tienda. Para evitarlo, sube las fotos a un solo lugar de confianza y cambia `img-src` en `vercel.json` a ese dominio.
- **Turnstile** va apagado hasta que pongas las dos variables.
- **La IP del visitante** se toma de las cabeceras que pone Vercel (las pone el propio Vercel, el visitante no puede falsificarlas). Si algún día pones otro servicio delante de Vercel (por ejemplo Cloudflare proxy), hay que revisar `ipCliente` en `api/_seguridad.js`.

## 5. Si se filtra la cadena de conexión

1. En Neon, cambia la contraseña del rol afectado (`ALTER ROLE tienda_web WITH PASSWORD '...'` o la del rol de la plataforma).
2. Actualiza `DATABASE_URL` en Vercel y vuelve a publicar.
3. Revisa en Neon (*Monitoring / Query history*) qué se ejecutó. Con `tienda_web` el daño posible es mucho menor que con el rol de la plataforma.
