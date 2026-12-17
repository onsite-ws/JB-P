-- ============================================================
-- JOY BOX · Tienda en línea · Datos iniciales (opcional)
-- Edítalo con tus datos antes de correrlo. Puedes volver a correrlo.
-- ============================================================

-- Categorías
INSERT INTO categorias (nombre, orden) VALUES ('Crocs', 1), ('Accesorios', 2)
ON CONFLICT DO NOTHING;

-- Pon en "Crocs" todos los productos tipo Crocs que aún no tengan categoría,
-- y en "Accesorios" el resto.
UPDATE productos SET categoria_id = (SELECT id FROM categorias WHERE lower(nombre) = 'crocs')
WHERE tipo = 'crocs' AND categoria_id IS NULL;
UPDATE productos SET categoria_id = (SELECT id FROM categorias WHERE lower(nombre) = 'accesorios')
WHERE tipo = 'otro' AND categoria_id IS NULL;

-- Puntos de recolección (cambia nombre y dirección por los reales)
-- INSERT INTO sucursales (nombre, direccion, orden)
-- VALUES ('Sucursal Centro', 'Calle y número, colonia, ciudad', 1);

-- Banners de la portada (imagen_url: enlace https a la imagen, de preferencia 1350x400)
-- INSERT INTO banners (titulo, subtitulo, imagen_url, orden)
-- VALUES ('Nueva colección', 'Crocs para toda la familia', 'https://tu-imagen.jpg', 1);

-- Foto de un producto (cambia el id y el enlace)
-- UPDATE productos SET imagen_url = 'https://tu-foto.jpg',
--        imagenes = '["https://foto-2.jpg", "https://foto-3.jpg"]'::jsonb
-- WHERE id = 1;

-- Ocultar un producto de la tienda (sigue en el inventario)
-- UPDATE productos SET publicado = false WHERE id = 1;
