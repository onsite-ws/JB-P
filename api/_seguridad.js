import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { LIMITES, TOKEN_MAX_SEGUNDOS, TOKEN_MIN_SEGUNDOS, turnstile } from "./_config.js";
import { ErrorDeUsuario } from "./_http.js";

/* ---------------------------- Identidad ---------------------------- */

/**
 * Clave para firmar tokens y para anonimizar IPs y teléfonos en la tabla de
 * límites. Si defines SECRETO_TIENDA se usa esa; si no, se deriva de
 * DATABASE_URL (que ya es secreta), así no hay que configurar nada más.
 */
function clave() {
  const propia = process.env.SECRETO_TIENDA;
  if (propia && propia.length >= 16) return propia;
  return createHash("sha256").update(`joybox-tienda|${process.env.DATABASE_URL ?? ""}`).digest();
}

/** Huella corta e irreversible de un dato (IP, teléfono, código). */
export function huella(texto) {
  return createHmac("sha256", clave()).update(String(texto)).digest("base64url").slice(0, 22);
}

/**
 * IP de quien hace la solicitud. En Vercel, x-real-ip y x-forwarded-for los
 * pone Vercel (reemplaza lo que mande el cliente), por eso se pueden creer.
 */
export function ipCliente(req) {
  const h = req.headers ?? {};
  const candidatas = [h["x-real-ip"], String(h["x-forwarded-for"] ?? "").split(",")[0], req.socket?.remoteAddress];
  for (const c of candidatas) {
    const ip = String(c ?? "").trim();
    if (isIP(ip)) return ip;
  }
  return "desconocida";
}

/* ----------------------------- Límites ----------------------------- */

function mensajeLimite(nombre) {
  return `Has hecho demasiados ${nombre} en poco tiempo. Espera unos minutos e intenta de nuevo.`;
}

/**
 * Cuenta un uso en la ventana actual y, si ya se pasó del máximo, lanza un 429.
 * El conteo es atómico (un solo INSERT … ON CONFLICT), así que varias
 * solicitudes a la vez no se cuelan.
 */
export async function limitar(sql, clave, limite) {
  const { ventana, max, nombre } = limite;
  const [fila] = await sql`
    INSERT INTO limites_uso (clave, ventana, cuenta)
    VALUES (${clave}, to_timestamp(floor(extract(epoch FROM now()) / ${ventana}::int) * ${ventana}::int), 1)
    ON CONFLICT (clave, ventana) DO UPDATE SET cuenta = limites_uso.cuenta + 1
    RETURNING cuenta::int AS cuenta,
              ceil(extract(epoch FROM (ventana + make_interval(secs => ${ventana}::int) - now())))::int AS faltan
  `;
  if (fila.cuenta > max) throw new ErrorDeUsuario(mensajeLimite(nombre), 429, Math.max(1, fila.faltan));
}

/** Cuántos usos lleva una clave en la ventana actual (sin sumar uno). */
export async function usos(sql, clave, limite) {
  const { ventana } = limite;
  const [fila] = await sql`
    SELECT COALESCE(sum(cuenta), 0)::int AS n
    FROM limites_uso
    WHERE clave = ${clave}
      AND ventana = to_timestamp(floor(extract(epoch FROM now()) / ${ventana}::int) * ${ventana}::int)
  `;
  return fila.n;
}

/** Lanza 429 si la clave ya llegó al máximo (sin sumar uno). */
export async function exigirDisponible(sql, clave, limite) {
  if ((await usos(sql, clave, limite)) >= limite.max)
    throw new ErrorDeUsuario(mensajeLimite(limite.nombre), 429, 60);
}

/** Registros viejos fuera (se llama de vez en cuando, no en cada solicitud). */
export async function limpiarLimites(sql) {
  await sql`DELETE FROM limites_uso WHERE ventana < now() - interval '2 days'`;
}

/* ---------------------- Token del formulario ---------------------- */

const firmar = (t) => createHmac("sha256", clave()).update(`formulario|${t}`).digest("base64url");

/** Token firmado con la hora en que se abrió el formulario. */
export function emitirToken(ahora = Date.now()) {
  const t = Math.floor(ahora / 1000).toString(36);
  return `${t}.${firmar(t)}`;
}

function revisarToken(token, ahora = Date.now()) {
  const invalido = () => new ErrorDeUsuario("No se pudo enviar el pedido. Recarga la página e intenta de nuevo.");
  if (typeof token !== "string" || token.length > 100) throw invalido();
  const [t, firma, ...resto] = token.split(".");
  if (!t || !firma || resto.length) throw invalido();
  const esperada = Buffer.from(firmar(t));
  const recibida = Buffer.from(firma);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) throw invalido();
  const edad = ahora / 1000 - parseInt(t, 36);
  if (!(edad >= TOKEN_MIN_SEGUNDOS)) throw invalido(); // demasiado rápido: un robot
  if (edad > TOKEN_MAX_SEGUNDOS) throw invalido(); // vencido
}

/* --------------------------- Turnstile --------------------------- */

async function revisarTurnstile(respuesta, ip) {
  const { secreto } = turnstile();
  if (!secreto) return; // no está activado
  const fallo = (estado) => new ErrorDeUsuario("No pudimos verificar que no eres un robot. Intenta de nuevo.", estado);
  if (typeof respuesta !== "string" || !respuesta || respuesta.length > 2048) throw fallo(400);
  let datos;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: secreto, response: respuesta, ...(ip !== "desconocida" ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(5000),
    });
    datos = await r.json();
  } catch {
    throw fallo(503);
  }
  if (datos?.success !== true) throw fallo(400);
}

/**
 * ¿Quien envía el pedido parece una persona? Revisa: la trampa para robots
 * (campo oculto que una persona deja vacío), el token con la hora del
 * formulario y, si está activado, Cloudflare Turnstile.
 */
export async function revisarPersona(cuerpo, req) {
  if (cuerpo.sitio_web !== undefined && cuerpo.sitio_web !== "")
    throw new ErrorDeUsuario("No se pudo enviar el pedido. Recarga la página e intenta de nuevo.");
  revisarToken(cuerpo.token);
  await revisarTurnstile(cuerpo.turnstile, ipCliente(req));
}

export { LIMITES };
