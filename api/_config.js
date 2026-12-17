// Ajustes de la tienda. Cambia aquí lo que haga falta.
export const NOMBRE_TIENDA = "JOY BOX";
export const ZONA_HORARIA = "America/Tijuana";
export const MONEDA = "MXN";

// Variables de entorno (Vercel → Settings → Environment Variables).
export const WHATSAPP = (process.env.WHATSAPP ?? "").replace(/\D/g, "");
export const DIAS_ENVIO = Math.min(30, Math.max(0, Number(process.env.DIAS_ENVIO) || 3));

// Límites de un pedido hecho desde la tienda.
export const DIAS_MAX_PICKUP = 30; // hasta cuántos días adelante se puede elegir recoger
export const MAX_LINEAS = 30; // productos distintos por pedido
export const MAX_POR_LINEA = 100; // piezas de un mismo producto y talla
export const MAX_PIEZAS = 300; // piezas en total
export const POCAS_PIEZAS = 5; // desde aquí se avisa "quedan N" (por debajo o igual)

// Protección contra abuso (ver README, sección Seguridad).
export const MAX_PEDIDOS_ABIERTOS = 3; // pedidos de la tienda sin terminar por teléfono
export const TOKEN_MIN_SEGUNDOS = 2; // un formulario enviado antes de esto es de un robot
export const TOKEN_MAX_SEGUNDOS = 2 * 60 * 60; // y uno más viejo ya venció
// Cuántas veces se puede hacer algo en una ventana de tiempo (segundos).
export const LIMITES = {
  pedido_ip: { ventana: 600, max: 6, nombre: "pedidos" }, // por IP, 10 minutos
  pedido_ip_dia: { ventana: 86400, max: 30, nombre: "pedidos" }, // por IP, un día
  pedido_tel: { ventana: 3600, max: 5, nombre: "pedidos" }, // por teléfono, una hora
  consulta_ip: { ventana: 600, max: 20, nombre: "consultas" }, // seguimientos por IP
  fallos_ip: { ventana: 3600, max: 10, nombre: "consultas" }, // seguimientos fallidos por IP
  fallos_codigo: { ventana: 3600, max: 5, nombre: "consultas" }, // fallidos por código
};

// Cloudflare Turnstile (opcional). Se activa si existen las dos variables.
export const turnstile = () => ({
  sitio: process.env.TURNSTILE_SITE_KEY ?? "",
  secreto: process.env.TURNSTILE_SECRET ?? "",
});

/** Fecha de hoy (AAAA-MM-DD) en la zona horaria de la empresa. */
export function hoyISO() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_HORARIA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Suma (o resta) días a una fecha AAAA-MM-DD. */
export function sumarDias(iso, dias) {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}
