-- ============================================================
-- JOY BOX · Tienda en línea · Seguridad (límites de uso)
-- Córrelo UNA vez en Neon (SQL Editor), después de 01-tienda.sql.
-- Se puede volver a correr sin problema.
-- ============================================================

-- Contadores para frenar abusos (demasiados pedidos o consultas desde la misma
-- IP o teléfono). La "clave" guarda una huella irreversible, nunca la IP ni el
-- teléfono tal cual. La tienda borra sola los registros de más de 2 días.
CREATE TABLE IF NOT EXISTS limites_uso (
  clave   text        NOT NULL,
  ventana timestamptz NOT NULL,
  cuenta  integer     NOT NULL DEFAULT 0,
  PRIMARY KEY (clave, ventana)
);
CREATE INDEX IF NOT EXISTS limites_uso_ventana_idx ON limites_uso (ventana);
