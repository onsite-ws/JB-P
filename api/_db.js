import { neon } from "@neondatabase/serverless";

/** Se lanza cuando todavía no se ha configurado DATABASE_URL. */
export class SinBaseDeDatos extends Error {
  constructor() {
    super("Falta la variable de entorno DATABASE_URL (cadena de conexión de Neon).");
  }
}

let cliente;

/**
 * Cliente SQL de Neon. La tienda NO crea ni modifica tablas: el esquema se
 * prepara una sola vez corriendo sql/01-tienda.sql en Neon (ver README).
 */
export function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new SinBaseDeDatos();
  cliente ??= neon(url);
  return cliente;
}
