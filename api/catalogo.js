import {
  DIAS_ENVIO,
  DIAS_MAX_PICKUP,
  MAX_POR_LINEA,
  MONEDA,
  NOMBRE_TIENDA,
  POCAS_PIEZAS,
  turnstile,
  WHATSAPP,
  ZONA_HORARIA,
} from "./_config.js";
import { db } from "./_db.js";
import { crearApi } from "./_http.js";

/** Solo se aceptan imágenes con https o rutas propias del sitio. */
function urlSegura(valor) {
  const url = typeof valor === "string" ? valor.trim() : "";
  if (url.length > 2000) return "";
  if (/^https:\/\/[^\s"'<>]+$/i.test(url)) return url;
  if (/^\/(?!\/)[^\s"'<>]*$/.test(url)) return url;
  return "";
}

export default crearApi(
  {
    // Todo lo que necesita la portada en una sola llamada: productos, categorías,
    // banners, puntos de recolección y datos de la tienda.
    async GET() {
      const sql = db();

      const [filas, categorias, banners, sucursales] = await Promise.all([
        // Solo salen los productos publicados y con precio.
        sql`
          SELECT p.id::int AS id,
                 p.nombre,
                 p.descripcion,
                 p.precio::float8 AS precio,
                 p.tipo,
                 p.tallas_tipo,
                 p.tallas,
                 p.imagen_url,
                 p.imagenes,
                 p.existencia,
                 c.id::int AS categoria_id,
                 c.nombre AS categoria
          FROM productos p
          LEFT JOIN categorias c ON c.id = p.categoria_id AND c.visible
          WHERE p.publicado AND p.precio IS NOT NULL
          ORDER BY p.creado_en DESC, p.id DESC
          LIMIT 500
        `,
        sql`
          SELECT id::int AS id, nombre, icono
          FROM categorias
          WHERE visible
          ORDER BY orden, id
        `,
        sql`
          SELECT id::int AS id, titulo, subtitulo, imagen_url, enlace
          FROM banners
          WHERE visible
          ORDER BY orden, id
          LIMIT 20
        `,
        sql`
          SELECT id::int AS id, nombre, direccion
          FROM sucursales
          WHERE visible
          ORDER BY orden, id
        `,
      ]);

      const productos = filas.map((p) => {
        const existencia = p.existencia; // null = sin límite de piezas
        const imagenes = (Array.isArray(p.imagenes) ? p.imagenes : []).map(urlSegura).filter(Boolean);
        const conTallas = p.tipo === "crocs" || p.tallas.length > 0;
        return {
          id: p.id,
          nombre: p.nombre,
          descripcion: p.descripcion,
          precio: p.precio,
          categoria_id: p.categoria_id,
          categoria: p.categoria,
          imagen: urlSegura(p.imagen_url),
          imagenes,
          con_tallas: conTallas,
          tallas_tipo: conTallas ? p.tallas_tipo : null,
          tallas: conTallas ? p.tallas : [],
          // Nunca se publica la existencia exacta: solo si hay y, si quedan
          // pocas, cuántas.
          disponible: existencia === null || existencia > 0,
          quedan: existencia !== null && existencia > 0 && existencia <= POCAS_PIEZAS ? existencia : null,
        };
      });

      return {
        tienda: {
          nombre: NOMBRE_TIENDA,
          moneda: MONEDA,
          zona: ZONA_HORARIA,
          whatsapp: WHATSAPP,
          dias_envio: DIAS_ENVIO,
          dias_max_pickup: DIAS_MAX_PICKUP,
          max_por_producto: MAX_POR_LINEA,
          turnstile_site_key: turnstile().secreto ? turnstile().sitio : "",
        },
        productos,
        categorias: categorias.map((c) => ({ id: c.id, nombre: c.nombre, icono: c.icono })),
        banners: banners
          .map((b) => ({
            id: b.id,
            titulo: b.titulo,
            subtitulo: b.subtitulo,
            imagen: urlSegura(b.imagen_url),
            enlace: urlSegura(b.enlace),
          }))
          .filter((b) => b.imagen),
        sucursales,
      };
    },
  },
  // La portada se guarda 30 s en la red de Vercel y se refresca sola.
  { cache: { GET: "public, s-maxage=30, stale-while-revalidate=120" } },
);
