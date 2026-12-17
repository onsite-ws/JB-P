import { randomInt } from "node:crypto";
import {
  DIAS_ENVIO,
  DIAS_MAX_PICKUP,
  hoyISO,
  MAX_LINEAS,
  MAX_PIEZAS,
  MAX_POR_LINEA,
  sumarDias,
} from "./_config.js";
import { campo, ErrorDeUsuario, idValido } from "./_http.js";

export const NOMBRE_ORIGEN = "Tienda en línea";

const piezas = (n) => `${n} ${n === 1 ? "pieza" : "piezas"}`;

/** Código que ve el cliente, por ejemplo JB-K7M2P9XQ (sin letras confundibles). */
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generarCodigo() {
  let codigo = "";
  for (let i = 0; i < 8; i++) codigo += ALFABETO[randomInt(ALFABETO.length)];
  return `JB-${codigo}`;
}

/** Del teléfono que escribe la persona saca la clave de 10 dígitos (igual que Joybox). */
export function claveTelefono(texto) {
  const digitos = String(texto ?? "").replace(/\D/g, "");
  if (digitos.length < 10 || digitos.length > 15)
    throw new ErrorDeUsuario("Escribe tu teléfono completo, con 10 dígitos.");
  return digitos.slice(-10);
}

function fechaValida(texto) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [a, m, d] = texto.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

/** Revisa y limpia los datos que manda la tienda al hacer un pedido. */
export function leerPedido(cuerpo) {
  const nombre = campo(cuerpo.nombre, { max: 120, nombre: "El nombre", falta: "Escribe tu nombre." });
  const telefono = campo(cuerpo.telefono, { max: 25, nombre: "El teléfono", falta: "Escribe tu teléfono." });
  if (!/^[\d\s()+\-.]+$/.test(telefono)) throw new ErrorDeUsuario("El teléfono solo puede llevar números.");
  const telefonoClave = claveTelefono(telefono);
  const notas = campo(cuerpo.notas, { max: 500, nombre: "Las notas", multilinea: true });

  // Productos: [{ id, cantidad, talla? }]. Si vienen repetidos, se suman.
  const lista = Array.isArray(cuerpo.productos) ? cuerpo.productos : [];
  if (lista.length === 0) throw new ErrorDeUsuario("Tu carrito está vacío.");
  if (lista.length > MAX_LINEAS * 2) throw new ErrorDeUsuario("Tu carrito tiene demasiados productos.");
  const unicos = new Map();
  for (const item of lista) {
    const id = idValido(item?.id);
    const cantidad = Number(item?.cantidad);
    const talla = campo(item?.talla, { max: 20, nombre: "La talla" });
    if (!Number.isInteger(cantidad) || cantidad < 1)
      throw new ErrorDeUsuario("La cantidad de cada producto debe ser un número entero desde 1.");
    const clave = `${id}|${talla}`;
    const antes = unicos.get(clave);
    const total = (antes?.cantidad ?? 0) + cantidad;
    if (total > MAX_POR_LINEA)
      throw new ErrorDeUsuario(`Puedes pedir hasta ${MAX_POR_LINEA} piezas del mismo producto.`);
    unicos.set(clave, { id, talla, cantidad: total });
  }
  const items = [...unicos.values()];
  if (items.length > MAX_LINEAS) throw new ErrorDeUsuario("Tu carrito tiene demasiados productos.");
  if (items.reduce((suma, i) => suma + i.cantidad, 0) > MAX_PIEZAS)
    throw new ErrorDeUsuario(`Un pedido puede llevar hasta ${MAX_PIEZAS} piezas.`);

  const metodo = cuerpo.metodo;
  const base = { nombre, telefono, telefonoClave, notas, items, metodo };

  if (metodo === "pickup") {
    const sucursalId = idValido(cuerpo.sucursal_id);
    const fecha = campo(cuerpo.fecha, { max: 10, nombre: "La fecha", falta: "Elige el día para recoger." });
    if (!fechaValida(fecha)) throw new ErrorDeUsuario("El día para recoger no es una fecha válida.");
    const hoy = hoyISO();
    if (fecha < hoy) throw new ErrorDeUsuario("El día para recoger no puede ser anterior a hoy.");
    if (fecha > sumarDias(hoy, DIAS_MAX_PICKUP))
      throw new ErrorDeUsuario(`Elige un día dentro de los próximos ${DIAS_MAX_PICKUP} días.`);
    return { ...base, sucursalId, fecha, codigoPostal: "" };
  }

  if (metodo === "envio") {
    const calle = campo(cuerpo.calle, { max: 120, nombre: "La calle", falta: "Escribe la calle." });
    const numero = campo(cuerpo.numero, { max: 20, nombre: "El número", falta: "Escribe el número." });
    const colonia = campo(cuerpo.colonia, { max: 120, nombre: "La colonia", falta: "Escribe la colonia." });
    const ciudad = campo(cuerpo.ciudad, {
      max: 120,
      nombre: "La ciudad",
      falta: "Escribe la ciudad y el estado.",
    });
    const codigoPostal = campo(cuerpo.codigo_postal, {
      max: 5,
      nombre: "El código postal",
      falta: "Escribe el código postal.",
    });
    if (!/^\d{5}$/.test(codigoPostal)) throw new ErrorDeUsuario("El código postal debe tener 5 dígitos.");
    const referencias = campo(cuerpo.referencias, { max: 200, nombre: "Las referencias" });
    const direccion = `${calle} ${numero}, Col. ${colonia}${referencias ? ` (Ref: ${referencias})` : ""}`;
    return {
      ...base,
      destino: ciudad,
      direccion,
      codigoPostal,
      fecha: sumarDias(hoyISO(), DIAS_ENVIO),
    };
  }

  throw new ErrorDeUsuario("Elige cómo quieres recibir tu pedido.");
}

/** Busca el punto de recolección elegido (solo los visibles). */
export async function buscarSucursal(sql, id) {
  const [sucursal] = await sql`
    SELECT nombre, direccion FROM sucursales WHERE id = ${id} AND visible
  `;
  if (!sucursal) throw new ErrorDeUsuario("Elige un punto de recolección de la lista.");
  return sucursal;
}

/**
 * Revisa que los productos se puedan vender, que las tallas existan y que
 * alcance la existencia.
 */
export async function revisarProductos(sql, items) {
  const ids = JSON.stringify([...new Set(items.map((i) => i.id))]);
  const encontrados = await sql`
    SELECT id::int AS id, nombre, existencia, tipo, tallas, publicado, precio
    FROM productos
    WHERE id IN (SELECT e::bigint FROM jsonb_array_elements_text(${ids}::jsonb) AS e)
  `;
  const porId = new Map(encontrados.map((p) => [p.id, p]));

  const totales = new Map();
  for (const item of items) {
    const producto = porId.get(item.id);
    if (!producto || !producto.publicado || producto.precio === null)
      throw new ErrorDeUsuario(
        "Uno de los productos ya no está disponible. Actualiza la página y revisa tu carrito.",
      );

    const conTallas = producto.tipo === "crocs" || producto.tallas.length > 0;
    if (conTallas) {
      if (!item.talla) throw new ErrorDeUsuario(`Elige la talla de «${producto.nombre}».`);
      if (!producto.tallas.includes(item.talla))
        throw new ErrorDeUsuario(`La talla ${item.talla} de «${producto.nombre}» ya no está disponible.`);
    } else if (item.talla) {
      throw new ErrorDeUsuario(`«${producto.nombre}» no maneja tallas. Revisa tu carrito.`);
    }
    totales.set(item.id, (totales.get(item.id) ?? 0) + item.cantidad);
  }

  for (const [id, total] of totales) {
    const producto = porId.get(id);
    if (producto.existencia === null) continue; // sin límite de piezas
    if (total > producto.existencia)
      throw new ErrorDeUsuario(
        producto.existencia === 0
          ? `«${producto.nombre}» está agotado.`
          : `Solo quedan ${piezas(producto.existencia)} de «${producto.nombre}».`,
      );
  }
}

/**
 * Busca al cliente por su teléfono o lo crea, y devuelve su id. Si ya existía,
 * se respeta su nombre: quien hace un pedido desde la tienda no puede cambiar
 * los datos de un cliente guardado.
 */
export async function resolverCliente(sql, p) {
  const [nuevo] = await sql`
    INSERT INTO clientes (nombre, telefono, telefono_clave)
    VALUES (${p.nombre}, ${p.telefono}, ${p.telefonoClave})
    ON CONFLICT (telefono_clave) DO NOTHING
    RETURNING id::int AS id
  `;
  if (nuevo) return nuevo.id;
  const [existente] = await sql`SELECT id::int AS id FROM clientes WHERE telefono_clave = ${p.telefonoClave}`;
  if (!existente) throw new Error("No se pudo ubicar al cliente.");
  return existente.id;
}

const errorSinExistencia = () =>
  new ErrorDeUsuario("Ya no alcanza la existencia de algún producto. Actualiza la página y revisa tu carrito.");

/**
 * Guarda el pedido, descuenta las piezas y copia los productos con su precio
 * actual, todo en una sola instrucción: si la existencia ya no alcanza (otra
 * persona acaba de comprar), la base de datos rechaza todo y no queda nada a
 * medias. El precio SIEMPRE sale de la base de datos, nunca de la página.
 */
export async function guardarPedido(sql, p, clienteId, entrega) {
  const items = JSON.stringify(p.items);

  for (let intento = 0; intento < 3; intento++) {
    const codigo = generarCodigo();
    try {
      const [fila] = await sql`
        WITH nuevo AS (
          INSERT INTO pedidos (cliente_id, detalle, fecha_entrega, guia, destino, codigo_postal,
                               creado_por, creado_por_nombre, origen, codigo, metodo_entrega, direccion)
          VALUES (${clienteId}, ${p.notas}, ${p.fecha}, '', ${entrega.destino}, ${p.codigoPostal},
                  NULL, ${NOMBRE_ORIGEN}, 'tienda', ${codigo}, ${p.metodo}, ${entrega.direccion})
          RETURNING id
        ),
        items AS (
          SELECT (e->>'id')::bigint AS producto_id,
                 NULLIF(e->>'talla', '') AS talla, -- sin talla = NULL, igual que en Joybox
                 (e->>'cantidad')::int AS cantidad,
                 orden
          FROM jsonb_array_elements(${items}::jsonb) WITH ORDINALITY AS t(e, orden)
        ),
        descuento AS (
          UPDATE productos pr
          SET existencia = pr.existencia - t.total
          FROM (SELECT producto_id, sum(cantidad)::int AS total FROM items GROUP BY producto_id) t
          WHERE pr.id = t.producto_id AND pr.existencia IS NOT NULL
          RETURNING pr.id
        ),
        lineas AS (
          INSERT INTO pedido_productos (pedido_id, producto_id, nombre, cantidad, precio, talla)
          SELECT nuevo.id, pr.id, pr.nombre, i.cantidad, pr.precio, i.talla
          FROM nuevo
          CROSS JOIN items i
          JOIN productos pr ON pr.id = i.producto_id
          ORDER BY i.orden
          RETURNING cantidad, precio
        )
        SELECT COALESCE(sum(cantidad * precio), 0)::float8 AS total,
               COALESCE(sum(cantidad), 0)::int AS piezas
        FROM lineas
      `;
      return { codigo, total: fila.total, piezas: fila.piezas };
    } catch (error) {
      if (error?.code === "23514") throw errorSinExistencia(); // se rompió CHECK (existencia >= 0)
      if (error?.code === "23505" && intento < 2) continue; // código repetido: se genera otro
      throw error;
    }
  }
  throw new Error("No se pudo generar un código de pedido único.");
}
