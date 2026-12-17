-- ============================================================
-- JOY BOX · Tienda en línea · Esquema
-- Córrelo UNA vez en Neon (SQL Editor) sobre la MISMA base de datos
-- que usa la plataforma de pedidos de Joybox. Se puede correr otra vez
-- sin problema: no borra ni cambia datos.
-- Requisito: haber abierto la plataforma de pedidos al menos una vez
-- (ella crea las tablas productos, clientes, pedidos y pedido_productos).
-- ============================================================

-- Categorías de la tienda (los botones de arriba del catálogo).
CREATE TABLE IF NOT EXISTS categorias (
  id      bigserial PRIMARY KEY,
  nombre  text NOT NULL,
  icono   text NOT NULL DEFAULT '',     -- nombre de un ícono, opcional
  orden   integer NOT NULL DEFAULT 0,   -- menor = sale primero
  visible boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS categorias_nombre_idx ON categorias (lower(nombre));

-- Banners del carrusel de la portada.
CREATE TABLE IF NOT EXISTS banners (
  id         bigserial PRIMARY KEY,
  titulo     text NOT NULL DEFAULT '',
  subtitulo  text NOT NULL DEFAULT '',
  imagen_url text NOT NULL,
  enlace     text NOT NULL DEFAULT '',  -- opcional: a dónde lleva al tocarlo
  orden      integer NOT NULL DEFAULT 0,
  visible    boolean NOT NULL DEFAULT true
);

-- Puntos de recolección (pick up).
CREATE TABLE IF NOT EXISTS sucursales (
  id        bigserial PRIMARY KEY,
  nombre    text NOT NULL,
  direccion text NOT NULL DEFAULT '',
  orden     integer NOT NULL DEFAULT 0,
  visible   boolean NOT NULL DEFAULT true
);

-- Lo que la tienda necesita saber de cada producto del inventario.
--   publicado    = true  → sale en la tienda (los que no tienen precio nunca salen)
--   imagen_url   = foto principal (enlace https)
--   imagenes     = fotos extra, por ejemplo ["https://...", "https://..."]
--   categoria_id = categoría de la tienda (opcional)
ALTER TABLE productos
  ADD COLUMN IF NOT EXISTS categoria_id bigint REFERENCES categorias (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS imagen_url   text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS imagenes     jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS publicado    boolean NOT NULL DEFAULT true;

-- Pedidos hechos desde la tienda se guardan en la misma tabla de pedidos,
-- así aparecen solos en la plataforma ("por Tienda en línea").
--   origen         = 'admin' (plataforma) o 'tienda'
--   codigo         = código para que el cliente consulte su pedido (JB-XXXXXXXX)
--   metodo_entrega = 'pickup' o 'envio' ('' en los pedidos de la plataforma)
--   direccion      = dirección de entrega o del punto de recolección
ALTER TABLE pedidos
  ADD COLUMN IF NOT EXISTS origen         text NOT NULL DEFAULT 'admin' CHECK (origen IN ('admin', 'tienda')),
  ADD COLUMN IF NOT EXISTS codigo         text,
  ADD COLUMN IF NOT EXISTS metodo_entrega text NOT NULL DEFAULT '' CHECK (metodo_entrega IN ('', 'pickup', 'envio')),
  ADD COLUMN IF NOT EXISTS direccion      text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS pedidos_codigo_idx ON pedidos (codigo) WHERE codigo IS NOT NULL;
