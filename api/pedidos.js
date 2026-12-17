import { LIMITES, MAX_PEDIDOS_ABIERTOS } from "./_config.js";
import { db } from "./_db.js";
import { campo, crearApi, ErrorDeUsuario } from "./_http.js";
import { exigirDisponible, huella, ipCliente, limitar, limpiarLimites, revisarPersona } from "./_seguridad.js";
import {
  buscarSucursal,
  claveTelefono,
  guardarPedido,
  leerPedido,
  resolverCliente,
  revisarProductos,
} from "./_pedido.js";

const NO_ENCONTRADO = "No encontramos ese pedido. Revisa el código y el teléfono.";

export default crearApi({
  // Seguimiento: GET /api/pedidos?codigo=JB-K7M2P9XQ&telefono=6641234567
  // Se pide el código Y el teléfono; ante cualquier falla se da el mismo mensaje,
  // para que nadie pueda ir probando códigos.
  async GET({ params, req }) {
    const sql = db();
    const ip = huella(ipCliente(req));

    // Límites: consultas por IP, y fallos por IP y por código (para que nadie
    // pueda ir probando códigos o teléfonos).
    await limitar(sql, `consulta:${ip}`, LIMITES.consulta_ip);
    await exigirDisponible(sql, `fallo-ip:${ip}`, LIMITES.fallos_ip);
    const falla = async (codigoTexto) => {
      await limitar(sql, `fallo-ip:${ip}`, { ...LIMITES.fallos_ip, max: Infinity });
      if (codigoTexto) await limitar(sql, `fallo-codigo:${huella(codigoTexto)}`, { ...LIMITES.fallos_codigo, max: Infinity });
      throw new ErrorDeUsuario(NO_ENCONTRADO, 404);
    };

    const codigo = campo(params.get("codigo"), { max: 20, nombre: "El código" }).toUpperCase();
    if (!/^JB-[A-HJ-NP-Z2-9]{8}$/.test(codigo)) return falla("");
    await exigirDisponible(sql, `fallo-codigo:${huella(codigo)}`, LIMITES.fallos_codigo);
    let clave;
    try {
      clave = claveTelefono(params.get("telefono"));
    } catch {
      return falla(codigo);
    }

    const [pedido] = await sql`
      SELECT p.codigo,
             p.estado,
             p.metodo_entrega,
             p.destino,
             p.guia,
             to_char(p.fecha_entrega, 'YYYY-MM-DD') AS fecha_entrega,
             p.creado_en,
             COALESCE((
               SELECT json_agg(
                        json_build_object(
                          'nombre', pp.nombre,
                          'talla', pp.talla,
                          'cantidad', pp.cantidad,
                          'precio', pp.precio::float8
                        )
                        ORDER BY pp.id
                      )
               FROM pedido_productos pp
               WHERE pp.pedido_id = p.id
             ), '[]'::json) AS productos
      FROM pedidos p
      JOIN clientes c ON c.id = p.cliente_id
      WHERE p.codigo = ${codigo} AND p.origen = 'tienda' AND c.telefono_clave = ${clave}
    `;
    if (!pedido) return falla(codigo);

    const total = pedido.productos.reduce((s, i) => s + i.cantidad * (i.precio ?? 0), 0);
    return {
      codigo: pedido.codigo,
      estado: pedido.estado === "terminado" ? "terminado" : "en_proceso",
      metodo: pedido.metodo_entrega,
      destino: pedido.destino,
      guia: pedido.guia,
      fecha: pedido.fecha_entrega,
      creado_en: pedido.creado_en,
      productos: pedido.productos,
      total: Math.round(total * 100) / 100,
    };
  },

  // Hacer un pedido desde la tienda.
  async POST({ cuerpo, req }) {
    const sql = db();

    // 1) ¿Es una persona? (trampa, token del formulario, Turnstile)
    await revisarPersona(cuerpo, req);
    // 2) ¿El pedido está bien armado? (sin tocar la base de datos)
    const p = leerPedido(cuerpo);
    // 3) Límites por IP y por teléfono.
    const ip = huella(ipCliente(req));
    await limitar(sql, `pedido:${ip}`, LIMITES.pedido_ip);
    await limitar(sql, `pedido-dia:${ip}`, LIMITES.pedido_ip_dia);
    await limitar(sql, `pedido-tel:${huella(p.telefonoClave)}`, LIMITES.pedido_tel);
    if (Math.random() < 0.02) await limpiarLimites(sql).catch(() => {});

    // 4) Tope de pedidos sin terminar por teléfono (evita acaparar la existencia).
    const [{ abiertos }] = await sql`
      SELECT count(*)::int AS abiertos
      FROM pedidos p
      JOIN clientes c ON c.id = p.cliente_id
      WHERE c.telefono_clave = ${p.telefonoClave} AND p.origen = 'tienda' AND p.estado <> 'terminado'
    `;
    if (abiertos >= MAX_PEDIDOS_ABIERTOS)
      throw new ErrorDeUsuario(
        "Ya tienes pedidos en proceso con este teléfono. Espera a que el equipo te contacte o escríbenos por WhatsApp.",
        429,
      );

    let entrega;
    if (p.metodo === "pickup") {
      const sucursal = await buscarSucursal(sql, p.sucursalId);
      entrega = { destino: sucursal.nombre, direccion: sucursal.direccion };
    } else {
      entrega = { destino: p.destino, direccion: p.direccion };
    }

    await revisarProductos(sql, p.items);
    const clienteId = await resolverCliente(sql, p);
    const { codigo, total, piezas } = await guardarPedido(sql, p, clienteId, entrega);

    return [201, { ok: true, codigo, total, piezas, metodo: p.metodo, fecha: p.fecha, destino: entrega.destino }];
  },
});
