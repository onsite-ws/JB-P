-- ============================================================
-- JOY BOX · Tienda en línea · Rol de base de datos con permisos mínimos
--
-- Por qué: la tienda es la parte expuesta a internet. Si algún día alguien
-- lograra ejecutar SQL desde ella, con el usuario de la plataforma podría leer
-- las cuentas y contraseñas de tus trabajadores y borrar todo. Con este rol la
-- tienda solo puede lo que necesita:
--   · leer el catálogo (productos, categorías, banners, puntos de entrega)
--   · descontar existencia (únicamente la columna "existencia")
--   · crear clientes, pedidos y sus productos, y leer solo lo necesario para
--     el seguimiento
--   · usar la tabla de límites
-- No puede tocar usuarios, sesiones ni intentos de inicio de sesión, no puede
-- leer los datos de contacto de tus clientes, no puede borrar pedidos ni
-- cambiar precios, y no puede crear ni borrar tablas.
--
-- Cómo usarlo (una sola vez, en Neon → SQL Editor, con tu usuario normal):
--   1. Corre SOLO la línea CREATE ROLE de abajo, con una contraseña larga y
--      aleatoria (mínimo 24 caracteres). Fíjate que sea un rol creado con SQL:
--      los roles creados desde el panel de Neon son superusuarios de la base.
--   2. Corre el resto de este archivo (puedes volver a correrlo cuando quieras;
--      hazlo si algún día cambias las tablas).
--   3. En Vercel → Settings → Environment Variables, cambia DATABASE_URL de la
--      TIENDA por la misma cadena de conexión pero con usuario tienda_web y la
--      contraseña de arriba. La plataforma de pedidos sigue usando la suya.
--   4. Vuelve a publicar la tienda y prueba un pedido.
-- ============================================================

-- PASO 1 (descomenta, cambia la contraseña y córrela sola):
-- CREATE ROLE tienda_web WITH LOGIN PASSWORD 'CAMBIA-ESTO-POR-UNA-CLAVE-LARGA-Y-ALEATORIA';

-- PASO 2: todo lo que sigue.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tienda_web') THEN
    RAISE EXCEPTION 'Primero crea el rol tienda_web (paso 1 al inicio de este archivo).';
  END IF;
END
$$;

-- Empezar de cero: quitarle todo y volver a dar solo lo necesario.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM tienda_web;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM tienda_web;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM tienda_web;
REVOKE CREATE ON SCHEMA public FROM tienda_web;
GRANT USAGE ON SCHEMA public TO tienda_web;

-- Catálogo (solo lectura).
GRANT SELECT ON productos, categorias, banners, sucursales TO tienda_web;
-- Descontar existencia al vender. Nada más se puede cambiar de un producto.
GRANT UPDATE (existencia) ON productos TO tienda_web;

-- Clientes: crear uno nuevo y ubicarlo por su teléfono. No puede leer nombres ni teléfonos.
GRANT INSERT (nombre, telefono, telefono_clave) ON clientes TO tienda_web;
GRANT SELECT (id, telefono_clave) ON clientes TO tienda_web;

-- Pedidos: crear, y leer lo que muestra el seguimiento (sin notas del cliente, dirección ni teléfono).
GRANT INSERT (cliente_id, detalle, fecha_entrega, guia, destino, codigo_postal,
              creado_por, creado_por_nombre, origen, codigo, metodo_entrega, direccion)
  ON pedidos TO tienda_web;
GRANT SELECT (id, cliente_id, estado, creado_en, fecha_entrega, destino, guia, metodo_entrega, origen, codigo)
  ON pedidos TO tienda_web;

-- Productos de cada pedido.
GRANT INSERT (pedido_id, producto_id, nombre, cantidad, precio, talla) ON pedido_productos TO tienda_web;
GRANT SELECT (id, pedido_id, nombre, talla, cantidad, precio) ON pedido_productos TO tienda_web;

-- Límites de uso.
GRANT SELECT, INSERT, UPDATE, DELETE ON limites_uso TO tienda_web;

-- Los números automáticos (id) de las tablas donde la tienda inserta.
DO $$
DECLARE
  t text;
  secuencia text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clientes', 'pedidos', 'pedido_productos']
  LOOP
    secuencia := pg_get_serial_sequence('public.' || t, 'id');
    IF secuencia IS NOT NULL THEN
      EXECUTE format('GRANT USAGE ON SEQUENCE %s TO tienda_web', secuencia);
    END IF;
  END LOOP;
END
$$;

-- Topes para que una consulta mal hecha no se quede colgada.
ALTER ROLE tienda_web SET statement_timeout = '8s';
ALTER ROLE tienda_web SET idle_in_transaction_session_timeout = '10s';
ALTER ROLE tienda_web SET search_path = public;
