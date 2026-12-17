import { crearApi } from "./_http.js";
import { emitirToken } from "./_seguridad.js";

// GET /api/formulario → { token }. La página lo pide al abrir el formulario de
// pedido; el servidor lo exige al recibir el pedido (ver _seguridad.js).
export default crearApi({
  async GET() {
    return { token: emitirToken() };
  },
});
