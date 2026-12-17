import { SinBaseDeDatos } from "./_db.js";

/** Error con un mensaje que sí se le puede mostrar a la persona. */
export class ErrorDeUsuario extends Error {
  constructor(mensaje, estado = 400, reintentarEn = 0) {
    super(mensaje);
    this.estado = estado;
    this.reintentarEn = reintentarEn; // segundos (cabecera Retry-After en los 429)
  }
}

const TAMANO_MAXIMO_CUERPO = 20_000; // bytes

export function responder(res, estado, datos, cache = "no-store") {
  res.statusCode = estado;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", estado === 200 ? cache : "no-store");
  res.end(JSON.stringify(datos));
}

/**
 * Limpia un texto del formulario: quita caracteres de control, junta espacios
 * y revisa que no venga vacío (si `falta` se indica) ni pase de `max`.
 * Con `multilinea` conserva los saltos de línea (por ejemplo, en las notas).
 */
export function campo(valor, { max, nombre, falta = null, multilinea = false }) {
  const permitido = typeof valor === "string" || typeof valor === "number";
  let texto = permitido ? String(valor) : "";
  texto = texto.replace(/\r/g, "");
  texto = texto.replace(multilinea ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ");
  texto = multilinea
    ? texto.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
    : texto.replace(/\s+/g, " ").trim();
  if (!texto && falta) throw new ErrorDeUsuario(falta);
  if (texto.length > max) throw new ErrorDeUsuario(`${nombre} no puede pasar de ${max} caracteres.`);
  return texto;
}

/** Valida un identificador numérico. */
export function idValido(valor) {
  const id = Number(valor);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorDeUsuario("Uno de los datos no es válido.");
  return id;
}

function leerCuerpo(req) {
  const tipo = String(req.headers?.["content-type"] ?? "");
  if (!tipo.toLowerCase().startsWith("application/json"))
    throw new ErrorDeUsuario("Formato de solicitud no permitido.", 415);

  const largo = Number(req.headers?.["content-length"] ?? 0);
  if (largo > TAMANO_MAXIMO_CUERPO) throw new ErrorDeUsuario("La solicitud es demasiado grande.", 413);

  let cuerpo = req.body;
  if (typeof cuerpo === "string") {
    try {
      cuerpo = JSON.parse(cuerpo);
    } catch {
      throw new ErrorDeUsuario("La solicitud no se pudo leer.");
    }
  }
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo))
    throw new ErrorDeUsuario("La solicitud no se pudo leer.");
  if (JSON.stringify(cuerpo).length > TAMANO_MAXIMO_CUERPO)
    throw new ErrorDeUsuario("La solicitud es demasiado grande.", 413);
  return cuerpo;
}

/**
 * ¿La solicitud viene de esta misma página? Los navegadores mandan Origin (y
 * Sec-Fetch-Site) en las escrituras; si dicen que vienen de otro sitio, se rechaza.
 * Quien no manda Origin (curl, un robot) no se frena aquí: de eso se encargan
 * el token del formulario y los límites de uso.
 */
export function origenPermitido(req) {
  const h = req.headers ?? {};
  if (h["sec-fetch-site"] === "cross-site" || h["sec-fetch-site"] === "same-site") return false;
  if (h.origin === undefined) return true;
  const mio = String(h["x-forwarded-host"] ?? h.host ?? "").split(",")[0].trim().toLowerCase();
  try {
    return mio !== "" && new URL(h.origin).host.toLowerCase() === mio;
  } catch {
    return false;
  }
}

// Códigos de Postgres cuando faltan las tablas o columnas de la tienda.
const ESQUEMA_INCOMPLETO = new Set(["42P01", "42703"]);

/**
 * Crea una función de Vercel a partir de un objeto { GET, POST }.
 * Cada método recibe { params, cuerpo, req, res } y devuelve un objeto
 * (respuesta 200) o [estado, objeto], por ejemplo [201, { ok: true }].
 * `cache` define el Cache-Control de las respuestas 200 por método.
 */
export function crearApi(metodos, { cache = {} } = {}) {
  return async function handler(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const funcion = metodos[req.method];
      if (!funcion) {
        res.setHeader("Allow", Object.keys(metodos).join(", "));
        return responder(res, 405, { error: "Método no permitido." });
      }
      // Las escrituras solo se aceptan desde la propia página (no desde otros sitios).
      if (req.method !== "GET" && !origenPermitido(req)) return responder(res, 403, { error: "Solicitud no permitida." });
      const url = new URL(req.url, "http://localhost");
      const cuerpo = req.method === "GET" ? {} : leerCuerpo(req);
      const resultado = await funcion({ params: url.searchParams, cuerpo, req, res });
      const [estado, datos] = Array.isArray(resultado) ? resultado : [200, resultado ?? { ok: true }];
      return responder(res, estado, datos, cache[req.method]);
    } catch (error) {
      if (error instanceof ErrorDeUsuario) {
        if (error.reintentarEn > 0) res.setHeader("Retry-After", String(error.reintentarEn));
        return responder(res, error.estado, { error: error.message });
      }
      if (error instanceof SinBaseDeDatos) {
        console.error(error.message);
        return responder(res, 503, { error: "La tienda no está disponible por ahora." });
      }
      if (ESQUEMA_INCOMPLETO.has(error?.code)) {
        console.error("Faltan tablas o columnas de la tienda: corre sql/01-tienda.sql y sql/03-seguridad.sql en Neon.", error);
        return responder(res, 503, { error: "La tienda no está disponible por ahora." });
      }
      console.error(error);
      return responder(res, 500, { error: "No se pudo completar la operación. Intenta de nuevo." });
    }
  };
}
