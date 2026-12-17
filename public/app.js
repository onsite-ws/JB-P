"use strict";

/* JOY BOX · Tienda en línea.
   HTML + JavaScript sin framework. Los datos vienen de /api/catalogo y los
   pedidos se envían a /api/pedidos (la misma base de datos que Joybox). */

// Texto que se muestra al hacer un pedido. Cámbialo si tu proceso es otro.
const TEXTO_CONFIRMACION = "El equipo de JOY BOX recibió tu pedido y se pondrá en contacto contigo para confirmarlo.";
const CLAVE_CARRITO = "joybox-tienda-carrito";
const CLAVE_CODIGO = "joybox-tienda-ultimo-codigo";

/* ------------------------------ Estado ------------------------------ */

const estado = {
  tienda: { nombre: "JOY BOX", moneda: "MXN", zona: "America/Tijuana", whatsapp: "", dias_envio: 3, dias_max_pickup: 30, max_por_producto: 100 },
  productos: [],
  categorias: [],
  banners: [],
  sucursales: [],
  categoria: null, // id de la categoría elegida (null = todas)
  busqueda: "",
  orden: "nuevos",
  carrito: [], // [{ id, talla, cantidad }]
};

const $ = (id) => document.getElementById(id);
const porId = (id) => estado.productos.find((p) => p.id === id);

/* ---------------------------- Utilidades ---------------------------- */

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (valor) => String(valor ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const normalizar = (texto) =>
  String(texto ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const fmtPrecio = (n) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: estado.tienda.moneda }).format(n);

/** Precio con el entero grande y los centavos chicos (para tarjetas, detalle y totales). Se lee igual: $1,234.50. */
function precioHTML(n) {
  const partes = new Intl.NumberFormat("es-MX", { style: "currency", currency: estado.tienda.moneda, currencyDisplay: "narrowSymbol" }).formatToParts(n);
  const dar = (tipos) => partes.filter((p) => tipos.includes(p.type)).map((p) => p.value).join("");
  const antes = dar(["currency", "literal"]).trim();
  const entero = dar(["integer", "group"]);
  const centavos = dar(["decimal", "fraction"]);
  return `<span class="px">${antes ? `<span class="px-m">${esc(antes)}</span>` : ""}<span class="px-e">${esc(entero)}</span>${centavos ? `<span class="px-c">${esc(centavos)}</span>` : ""}</span>`;
}

const fmtFecha = (iso) =>
  new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long", year: "numeric" }).format(
    new Date(`${iso}T12:00:00Z`),
  );

/** Hoy (AAAA-MM-DD) en la zona horaria de la tienda, más `dias` días. */
function fechaISO(dias = 0) {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: estado.tienda.zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [a, m, d] = hoy.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

async function api(ruta, { method = "GET", body } = {}) {
  let respuesta;
  try {
    respuesta = await fetch(ruta, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("No se pudo conectar. Revisa tu internet e intenta de nuevo.");
  }
  let datos = null;
  try {
    datos = await respuesta.json();
  } catch {
    /* la respuesta no era JSON */
  }
  if (!respuesta.ok) throw Object.assign(new Error(datos?.error || "Algo salió mal. Intenta de nuevo."), { estado: respuesta.status });
  return datos;
}

/** Lee y guarda en el navegador sin romperse si el almacenamiento no está disponible. */
const guardado = {
  leer(clave) {
    try {
      return window.localStorage.getItem(clave);
    } catch {
      return null;
    }
  },
  poner(clave, valor) {
    try {
      window.localStorage.setItem(clave, valor);
    } catch {
      /* sin almacenamiento: la página funciona igual */
    }
  },
};

let temporizadorAviso;
function avisar(texto) {
  const aviso = $("toast");
  aviso.textContent = texto;
  aviso.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => {
    aviso.hidden = true;
  }, 2600);
}

function mostrarError(id, texto) {
  const caja = $(id);
  caja.textContent = texto;
  caja.hidden = !texto;
}

/* Foto de un producto; si falta o no carga, se muestra un cuadro con la inicial. */
function foto(url, nombre) {
  if (!url) return `<span class="sin-foto" aria-hidden="true">${esc(nombre.trim().charAt(0).toUpperCase())}</span>`;
  return `<img src="${esc(url)}" alt="${esc(nombre)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`;
}

document.addEventListener(
  "error",
  (evento) => {
    const img = evento.target;
    if (img.tagName !== "IMG") return;
    const letra = (img.alt || "?").trim().charAt(0).toUpperCase();
    img.replaceWith(Object.assign(document.createElement("span"), { className: "sin-foto", textContent: letra }));
  },
  true,
);

/* ----------------------------- Diálogos ----------------------------- */

function abrir(dlg) {
  if (!dlg.open) dlg.showModal();
}

document.querySelectorAll("dialog").forEach((dlg) => {
  // Clic en el fondo oscuro o en un botón con data-cerrar.
  dlg.addEventListener("click", (evento) => {
    if (evento.target === dlg || evento.target.closest("[data-cerrar]")) dlg.close();
  });
});

/* ------------------------------ Carga ------------------------------- */

async function cargar({ silencioso = false } = {}) {
  const cuadro = $("estado-catalogo");
  if (!silencioso) {
    cuadro.hidden = false;
    cuadro.textContent = "Cargando productos…";
  }
  try {
    const datos = await api("/api/catalogo");
    Object.assign(estado.tienda, datos.tienda);
    estado.productos = datos.productos;
    estado.categorias = datos.categorias;
    estado.banners = datos.banners;
    estado.sucursales = datos.sucursales;
    if (estado.categoria !== null && !estado.categorias.some((c) => c.id === estado.categoria)) estado.categoria = null;
    sanearCarrito();
    pintarTodo();
  } catch (error) {
    if (silencioso) return;
    $("productos").innerHTML = "";
    $("productos").removeAttribute("aria-busy");
    cuadro.hidden = false;
    cuadro.innerHTML = `${esc(error.message)} <button type="button" class="enlace-boton" id="btn-reintentar">Intentar de nuevo</button>`;
  }
}

function pintarServicios() {
  const t = estado.tienda;
  $("servicios").hidden = false;
  $("serv-envio").textContent = `Sale en aproximadamente ${plural(t.dias_envio, "día", "días")}`;
  const puntos = estado.sucursales.length;
  $("serv-pickup-item").hidden = puntos === 0;
  $("serv-pickup").textContent = puntos ? `${plural(puntos, "punto de entrega", "puntos de entrega")}` : "";
}

function pintarTodo() {
  pintarWhatsapp();
  pintarServicios();
  pintarCategorias();
  pintarBanners();
  pintarProductos();
  pintarCuentaCarrito();
}

function enlaceWhatsapp(texto = "") {
  const numero = estado.tienda.whatsapp;
  if (!numero) return "";
  return `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}

function pintarWhatsapp() {
  const enlace = $("pie-whatsapp");
  const url = enlaceWhatsapp("Hola, tengo una pregunta sobre la tienda.");
  enlace.hidden = !url;
  if (url) enlace.href = url;
}

/* --------------------------- Categorías ----------------------------- */

function pintarCategorias() {
  const nav = $("categorias");
  nav.hidden = estado.categorias.length === 0;
  const boton = (id, texto) =>
    `<button type="button" class="categoria" data-categoria="${id ?? ""}" aria-pressed="${estado.categoria === id}">${esc(texto)}</button>`;
  nav.innerHTML = boton(null, "Todo") + estado.categorias.map((c) => boton(c.id, c.nombre)).join("");
}

$("categorias").addEventListener("click", (evento) => {
  const boton = evento.target.closest("[data-categoria]");
  if (!boton) return;
  estado.categoria = boton.dataset.categoria === "" ? null : Number(boton.dataset.categoria);
  pintarCategorias();
  pintarProductos();
});

/* ----------------------------- Banners ------------------------------ */

let bannerActual = 0;
let temporizadorBanner;
const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");

function pintarBanners() {
  const seccion = $("banners");
  const lista = estado.banners;
  seccion.hidden = lista.length === 0;
  if (lista.length === 0) return;

  $("banners-pista").innerHTML = lista
    .map((b, i) => {
      const imagen = `<img src="${esc(b.imagen)}" alt="" loading="${i === 0 ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer" />`;
      const texto =
        b.titulo || b.subtitulo
          ? `<span class="banner-texto">${b.titulo ? `<strong>${esc(b.titulo)}</strong>` : ""}${b.subtitulo ? `<span>${esc(b.subtitulo)}</span>` : ""}</span>`
          : "";
      const etiqueta = esc([b.titulo, b.subtitulo].filter(Boolean).join(". ") || `Promoción ${i + 1}`);
      const contenido = b.enlace
        ? `<a class="banner" href="${esc(b.enlace)}" aria-label="${etiqueta}">${imagen}${texto}</a>`
        : `<div class="banner" role="group" aria-label="${etiqueta}">${imagen}${texto}</div>`;
      return `<li class="banner-item" aria-roledescription="diapositiva" aria-label="${i + 1} de ${lista.length}">${contenido}</li>`;
    })
    .join("");

  const varios = lista.length > 1;
  $("banner-anterior").hidden = !varios;
  $("banner-siguiente").hidden = !varios;
  $("banner-pausa").hidden = !varios || sinMovimiento.matches;
  $("banners-puntos").innerHTML = varios
    ? lista.map((_, i) => `<button type="button" class="punto" data-banner="${i}" aria-label="Ir a la promoción ${i + 1}"></button>`).join("")
    : "";
  irABanner(Math.min(bannerActual, lista.length - 1));
  programarBanner();
}

function irABanner(i) {
  const total = estado.banners.length;
  if (total === 0) return;
  bannerActual = (i + total) % total;
  $("banners-pista").style.transform = `translateX(-${bannerActual * 100}%)`;
  document.querySelectorAll("#banners-pista .banner-item").forEach((item, n) => {
    item.toggleAttribute("inert", n !== bannerActual);
    item.setAttribute("aria-hidden", String(n !== bannerActual));
  });
  document.querySelectorAll("#banners-puntos .punto").forEach((punto, n) => {
    punto.setAttribute("aria-current", String(n === bannerActual));
  });
}

let carruselPausado = false;

function programarBanner() {
  clearInterval(temporizadorBanner);
  if (estado.banners.length < 2 || sinMovimiento.matches || carruselPausado) return;
  temporizadorBanner = setInterval(() => irABanner(bannerActual + 1), 6000);
}

$("banner-anterior").addEventListener("click", () => {
  irABanner(bannerActual - 1);
  programarBanner();
});
$("banner-siguiente").addEventListener("click", () => {
  irABanner(bannerActual + 1);
  programarBanner();
});
$("banners-puntos").addEventListener("click", (evento) => {
  const punto = evento.target.closest("[data-banner]");
  if (!punto) return;
  irABanner(Number(punto.dataset.banner));
  programarBanner();
});
// Botón para pausar o reanudar el cambio automático.
$("banner-pausa").addEventListener("click", () => {
  carruselPausado = !carruselPausado;
  $("banners").classList.toggle("en-pausa", carruselPausado);
  $("banner-pausa").setAttribute("aria-pressed", String(carruselPausado));
  $("banner-pausa").setAttribute(
    "aria-label",
    carruselPausado ? "Reanudar el cambio automático de promociones" : "Pausar el cambio automático de promociones",
  );
  programarBanner();
});

// El carrusel se detiene mientras la persona lo está usando.
$("banners").addEventListener("pointerenter", () => clearInterval(temporizadorBanner));
$("banners").addEventListener("pointerleave", programarBanner);
$("banners").addEventListener("focusin", () => clearInterval(temporizadorBanner));
$("banners").addEventListener("focusout", programarBanner);

// Deslizar con el dedo.
let inicioToque = null;
$("banners").addEventListener("touchstart", (e) => {
  inicioToque = e.touches[0].clientX;
}, { passive: true });
$("banners").addEventListener("touchend", (e) => {
  if (inicioToque === null) return;
  const diferencia = e.changedTouches[0].clientX - inicioToque;
  inicioToque = null;
  if (Math.abs(diferencia) < 40) return;
  irABanner(bannerActual + (diferencia < 0 ? 1 : -1));
  programarBanner();
}, { passive: true });

/* ----------------------------- Catálogo ----------------------------- */

const ORDENES = {
  nuevos: () => 0, // la base de datos ya los manda del más reciente al más antiguo
  "precio-asc": (a, b) => a.precio - b.precio,
  "precio-desc": (a, b) => b.precio - a.precio,
  nombre: (a, b) => a.nombre.localeCompare(b.nombre, "es"),
};

function productosVisibles() {
  const texto = normalizar(estado.busqueda);
  return estado.productos
    .filter((p) => estado.categoria === null || p.categoria_id === estado.categoria)
    .filter((p) => !texto || normalizar(`${p.nombre} ${p.descripcion} ${p.categoria ?? ""}`).includes(texto))
    .sort(ORDENES[estado.orden]);
}

function avisoProducto(p) {
  if (!p.disponible) return { tono: "agotado", texto: "Agotado" };
  if (p.quedan !== null) return { tono: "pocas", texto: `Quedan ${p.quedan}` };
  return null;
}

function pintarProductos() {
  const lista = productosVisibles();
  const categoria = estado.categorias.find((c) => c.id === estado.categoria);
  $("titulo-catalogo").textContent = categoria ? categoria.nombre : "Todos los productos";
  $("catalogo-cuenta").textContent = plural(lista.length, "producto", "productos");

  const cuadro = $("estado-catalogo");
  if (estado.productos.length === 0) {
    cuadro.hidden = false;
    cuadro.textContent = "Por ahora no hay productos disponibles. Vuelve pronto.";
  } else if (lista.length === 0) {
    cuadro.hidden = false;
    cuadro.innerHTML = `No encontramos productos con esa búsqueda. <button type="button" class="enlace-boton" id="btn-limpiar">Ver todos</button>`;
  } else {
    cuadro.hidden = true;
  }

  $("productos").removeAttribute("aria-busy");
  $("productos").innerHTML = lista
    .map((p) => {
      const aviso = avisoProducto(p);
      const accion = !p.disponible ? "Agotado" : p.con_tallas ? "Elegir talla" : "Agregar";
      const clase = !p.disponible ? "btn btn-contorno btn-ancho" : p.con_tallas ? "btn btn-contorno btn-ancho" : "btn btn-compra btn-ancho";
      return `
        <li class="producto">
          <button type="button" class="producto-abrir" data-abrir="${p.id}" aria-label="Ver ${esc(p.nombre)}, ${esc(fmtPrecio(p.precio))}${aviso ? `, ${esc(aviso.texto)}` : ""}">
            <span class="foto producto-foto">${foto(p.imagen, p.nombre)}${aviso ? `<span class="insignia insignia-${aviso.tono}">${esc(aviso.texto)}</span>` : ""}</span>
            <span class="producto-nombre">${esc(p.nombre)}</span>
            <span class="producto-precio">${precioHTML(p.precio)}</span>
          </button>
          <button type="button" class="${clase}" data-agregar="${p.id}"${p.disponible ? "" : " disabled"}>${accion}</button>
        </li>`;
    })
    .join("");
}

$("productos").addEventListener("click", (evento) => {
  const abrirBoton = evento.target.closest("[data-abrir]");
  if (abrirBoton) return abrirProducto(Number(abrirBoton.dataset.abrir));
  const agregarBoton = evento.target.closest("[data-agregar]");
  if (!agregarBoton) return;
  const p = porId(Number(agregarBoton.dataset.agregar));
  if (!p) return;
  // Los productos con tallas necesitan que se elija la talla primero.
  if (p.con_tallas) return abrirProducto(p.id);
  agregarAlCarrito(p.id, "", 1);
  avisar(`Agregado: ${p.nombre}`);
});

$("estado-catalogo").addEventListener("click", (evento) => {
  if (evento.target.closest("#btn-reintentar")) cargar();
  if (evento.target.closest("#btn-limpiar")) {
    estado.busqueda = "";
    estado.categoria = null;
    $("buscar").value = "";
    pintarCategorias();
    pintarProductos();
  }
});

let temporizadorBusqueda;
$("buscar").addEventListener("input", (evento) => {
  clearTimeout(temporizadorBusqueda);
  temporizadorBusqueda = setTimeout(() => {
    estado.busqueda = evento.target.value;
    pintarProductos();
  }, 150);
});
$("form-buscar").addEventListener("submit", (evento) => {
  evento.preventDefault();
  estado.busqueda = $("buscar").value;
  pintarProductos();
  $("catalogo").scrollIntoView({ behavior: sinMovimiento.matches ? "auto" : "smooth" });
});
$("orden").addEventListener("change", (evento) => {
  estado.orden = evento.target.value;
  pintarProductos();
});

/* --------------------------- Detalle de producto --------------------------- */

const dlgProducto = $("dlg-producto");

/** Cómo se recibe (con datos de la tienda): se muestra bajo el botón de agregar. */
function pintarNotasProducto() {
  const t = estado.tienda;
  const notas = [`Envío a domicilio: sale en aproximadamente ${plural(t.dias_envio, "día", "días")}.`];
  if (estado.sucursales.length) notas.push(`Pick Up en ${plural(estado.sucursales.length, "punto de entrega", "puntos de entrega")}.`);
  $("producto-notas").innerHTML = notas.map((n) => `<li>${esc(n)}</li>`).join("");
}
let productoAbierto = null; // { p, imagenes }

/** Piezas que se pueden pedir de una línea de este producto. */
const topeProducto = (p) => Math.min(estado.tienda.max_por_producto, p.quedan ?? Infinity);

function abrirProducto(id) {
  const p = porId(id);
  if (!p) return;
  productoAbierto = { p };

  const imagenes = [p.imagen, ...p.imagenes].filter(Boolean);
  $("producto-titulo").textContent = p.nombre;
  $("producto-precio").innerHTML = precioHTML(p.precio);
  pintarNotasProducto();
  $("producto-descripcion").textContent = p.descripcion;
  $("producto-descripcion").hidden = !p.descripcion;
  const categoria = $("producto-categoria");
  categoria.textContent = p.categoria ?? "";
  categoria.hidden = !p.categoria;

  const aviso = avisoProducto(p);
  const cajaAviso = $("producto-aviso");
  cajaAviso.textContent = aviso ? (aviso.tono === "agotado" ? "Agotado por ahora" : `Solo quedan ${plural(p.quedan, "pieza", "piezas")}`) : "";
  cajaAviso.hidden = !aviso;
  cajaAviso.dataset.tono = aviso?.tono ?? "";

  // Fotos: la principal y las miniaturas.
  const principal = $("producto-foto");
  principal.innerHTML = foto(imagenes[0], p.nombre);
  $("producto-miniaturas").innerHTML =
    imagenes.length > 1
      ? imagenes
          .map(
            (url, i) =>
              `<li><button type="button" class="miniatura" data-foto="${esc(url)}" aria-label="Ver foto ${i + 1}" aria-current="${i === 0}"><img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" /></button></li>`,
          )
          .join("")
      : "";

  // Tallas (se elige una).
  const campoTallas = $("producto-tallas-campo");
  campoTallas.hidden = !p.con_tallas;
  $("producto-tallas").innerHTML = p.con_tallas
    ? p.tallas
        .map(
          (t) =>
            `<label class="chip"><input type="radio" name="talla" value="${esc(t)}" /><span>${esc(t)}</span></label>`,
        )
        .join("")
    : "";
  if (p.con_tallas && p.tallas.length === 0) {
    $("producto-tallas").innerHTML = `<p class="nota">Por ahora no hay tallas disponibles.</p>`;
  }

  const cantidad = $("producto-cantidad");
  cantidad.max = String(topeProducto(p));
  cantidad.value = "1";
  mostrarError("producto-error", "");

  const sinTallas = p.con_tallas && p.tallas.length === 0;
  $("producto-agregar").disabled = !p.disponible || sinTallas;
  $("producto-agregar").textContent = p.disponible ? "Agregar al carrito" : "Agotado";
  $("producto-menos").disabled = !p.disponible;
  $("producto-mas").disabled = !p.disponible;
  cantidad.disabled = !p.disponible;

  const whatsapp = $("producto-whatsapp");
  const url = enlaceWhatsapp(`Hola, me interesa este producto: ${p.nombre} (${fmtPrecio(p.precio)}).`);
  whatsapp.hidden = !url;
  if (url) whatsapp.href = url;

  abrir(dlgProducto);
  dlgProducto.scrollTop = 0;
}

$("producto-miniaturas").addEventListener("click", (evento) => {
  const miniatura = evento.target.closest("[data-foto]");
  if (!miniatura || !productoAbierto) return;
  $("producto-foto").innerHTML = foto(miniatura.dataset.foto, productoAbierto.p.nombre);
  document.querySelectorAll("#producto-miniaturas .miniatura").forEach((m) => m.setAttribute("aria-current", String(m === miniatura)));
});

function ajustarCantidadProducto(valor) {
  const p = productoAbierto?.p;
  if (!p) return;
  let n = Math.floor(Number(valor));
  if (!Number.isFinite(n) || n < 1) n = 1;
  n = Math.min(n, topeProducto(p));
  $("producto-cantidad").value = String(n);
}
$("producto-menos").addEventListener("click", () => ajustarCantidadProducto(Number($("producto-cantidad").value) - 1));
$("producto-mas").addEventListener("click", () => ajustarCantidadProducto(Number($("producto-cantidad").value) + 1));
$("producto-cantidad").addEventListener("change", (evento) => ajustarCantidadProducto(evento.target.value));
$("producto-tallas").addEventListener("change", () => mostrarError("producto-error", ""));

$("producto-agregar").addEventListener("click", () => {
  const p = productoAbierto?.p;
  if (!p) return;
  const talla = dlgProducto.querySelector('input[name="talla"]:checked')?.value ?? "";
  if (p.con_tallas && !talla) return mostrarError("producto-error", "Elige una talla.");
  ajustarCantidadProducto($("producto-cantidad").value);
  agregarAlCarrito(p.id, talla, Number($("producto-cantidad").value));
  dlgProducto.close();
  avisar(`Agregado: ${p.nombre}${talla ? ` (talla ${talla})` : ""}`);
});

/* ------------------------------ Carrito ------------------------------ */

const claveLinea = (l) => `${l.id}|${l.talla}`;

function guardarCarrito() {
  guardado.poner(CLAVE_CARRITO, JSON.stringify(estado.carrito));
}

function leerCarritoGuardado() {
  try {
    const lista = JSON.parse(guardado.leer(CLAVE_CARRITO) ?? "[]");
    if (!Array.isArray(lista)) return [];
    return lista
      .filter((l) => Number.isInteger(l?.id) && Number.isInteger(l?.cantidad) && l.cantidad > 0)
      .map((l) => ({ id: l.id, talla: typeof l.talla === "string" ? l.talla : "", cantidad: l.cantidad }))
      .slice(0, 60);
  } catch {
    return [];
  }
}

/** Quita del carrito lo que ya no se vende y ajusta las cantidades a lo que hay. */
function sanearCarrito() {
  const antes = JSON.stringify(estado.carrito);
  const nuevo = [];
  for (const l of estado.carrito) {
    const p = porId(l.id);
    if (!p || !p.disponible) continue;
    if (p.con_tallas ? !p.tallas.includes(l.talla) : l.talla !== "") continue;
    nuevo.push({ ...l, cantidad: Math.min(l.cantidad, topeProducto(p)) });
  }
  estado.carrito = nuevo;
  if (JSON.stringify(nuevo) !== antes) {
    guardarCarrito();
    if (antes !== "[]") {
      const aviso = $("carrito-aviso");
      aviso.textContent = "Actualizamos tu carrito: algunos productos cambiaron o se agotaron.";
      aviso.hidden = false;
    }
  }
}

function agregarAlCarrito(id, talla, cantidad) {
  const p = porId(id);
  if (!p) return;
  const existente = estado.carrito.find((l) => l.id === id && l.talla === talla);
  if (existente) existente.cantidad = Math.min(existente.cantidad + cantidad, topeProducto(p));
  else estado.carrito.push({ id, talla, cantidad: Math.min(cantidad, topeProducto(p)) });
  guardarCarrito();
  pintarCuentaCarrito();
}

const totalCarrito = () =>
  Math.round(estado.carrito.reduce((suma, l) => suma + (porId(l.id)?.precio ?? 0) * l.cantidad * 100, 0)) / 100;
const piezasCarrito = () => estado.carrito.reduce((suma, l) => suma + l.cantidad, 0);

let cuentaPrevia = 0;
function pintarCuentaCarrito() {
  const n = piezasCarrito();
  const cuenta = $("carrito-cuenta");
  cuenta.textContent = String(n);
  cuenta.hidden = n === 0;
  if (n > cuentaPrevia) {
    // Pequeño salto cuando se agrega algo: confirma la acción.
    cuenta.classList.remove("salto");
    void cuenta.offsetWidth;
    cuenta.classList.add("salto");
  }
  cuentaPrevia = n;
  $("btn-carrito").setAttribute("aria-label", n ? `Abrir carrito, ${plural(n, "pieza", "piezas")}` : "Abrir carrito");
}

function pintarCarrito() {
  const vacio = estado.carrito.length === 0;
  $("carrito-vacio").hidden = !vacio;
  $("carrito-pie").hidden = vacio;
  $("carrito-lista").innerHTML = estado.carrito
    .map((l) => {
      const p = porId(l.id);
      const clave = esc(claveLinea(l));
      const nombre = `${esc(p.nombre)}${l.talla ? `, talla ${esc(l.talla)}` : ""}`;
      return `
        <li class="linea" data-linea="${clave}">
          <span class="foto linea-foto">${foto(p.imagen, p.nombre)}</span>
          <div class="linea-info">
            <p class="linea-nombre">${esc(p.nombre)}</p>
            ${l.talla ? `<p class="linea-talla">Talla ${esc(l.talla)}</p>` : ""}
            <p class="linea-precio">${precioHTML(p.precio)} c/u</p>
            <div class="stepper">
              <button type="button" class="stepper-btn" data-linea-accion="menos" aria-label="Una pieza menos de ${nombre}">−</button>
              <input type="number" class="linea-cantidad" min="1" max="${topeProducto(p)}" step="1" inputmode="numeric" value="${l.cantidad}" aria-label="Cantidad de ${nombre}" />
              <button type="button" class="stepper-btn" data-linea-accion="mas" aria-label="Una pieza más de ${nombre}">+</button>
            </div>
          </div>
          <div class="linea-lado">
            <strong>${precioHTML(p.precio * l.cantidad)}</strong>
            <button type="button" class="enlace-boton" data-linea-accion="quitar" aria-label="Quitar ${nombre}">Quitar</button>
          </div>
        </li>`;
    })
    .join("");
  $("carrito-total").innerHTML = precioHTML(totalCarrito());
}

function cambiarLinea(clave, cantidad) {
  const i = estado.carrito.findIndex((l) => claveLinea(l) === clave);
  if (i === -1) return;
  const p = porId(estado.carrito[i].id);
  if (cantidad < 1) estado.carrito.splice(i, 1);
  else estado.carrito[i].cantidad = Math.min(Math.floor(cantidad), p ? topeProducto(p) : 1);
  guardarCarrito();
  pintarCuentaCarrito();
  pintarCarrito();
}

$("carrito-lista").addEventListener("click", (evento) => {
  const boton = evento.target.closest("[data-linea-accion]");
  const fila = evento.target.closest("[data-linea]");
  if (!boton || !fila) return;
  const l = estado.carrito.find((x) => claveLinea(x) === fila.dataset.linea);
  if (!l) return;
  const accion = boton.dataset.lineaAccion;
  if (accion === "quitar") return cambiarLinea(fila.dataset.linea, 0);
  cambiarLinea(fila.dataset.linea, l.cantidad + (accion === "mas" ? 1 : -1));
});
$("carrito-lista").addEventListener("change", (evento) => {
  const fila = evento.target.closest("[data-linea]");
  if (!fila || !evento.target.matches(".linea-cantidad")) return;
  const n = Number(evento.target.value);
  cambiarLinea(fila.dataset.linea, Number.isFinite(n) ? n : 1);
});

const dlgCarrito = $("dlg-carrito");
$("btn-carrito").addEventListener("click", () => {
  pintarCarrito();
  abrir(dlgCarrito);
});
dlgCarrito.addEventListener("close", () => {
  $("carrito-aviso").hidden = true;
});

/* ------------------------------ Pedido ------------------------------ */

const dlgPedido = $("dlg-pedido");
const formPedido = $("form-pedido");
const metodoElegido = () => formPedido.querySelector('input[name="metodo"]:checked')?.value ?? "envio";

/** Muestra solo los campos del método elegido; los demás se desactivan para que no se validen ni se envíen. */
function mostrarCamposMetodo() {
  const metodo = metodoElegido();
  const pickup = metodo === "pickup";
  $("campos-pickup").hidden = !pickup;
  $("campos-envio").hidden = pickup;
  $("campos-pickup").querySelectorAll("input, select").forEach((c) => {
    c.disabled = !pickup;
  });
  $("campos-envio").querySelectorAll("input, select").forEach((c) => {
    c.disabled = pickup;
  });
  $("pedido-nota").textContent = pickup
    ? "Elige el punto y el día en que pasarás por tu pedido."
    : `Los envíos salen en aproximadamente ${plural(estado.tienda.dias_envio, "día", "días")}.`;
}

formPedido.addEventListener("change", (evento) => {
  if (evento.target.name === "metodo") mostrarCamposMetodo();
});

function pintarResumenPedido() {
  $("pedido-resumen").innerHTML = estado.carrito
    .map((l) => {
      const p = porId(l.id);
      return `<li><span>${l.cantidad}× ${esc(p.nombre)}${l.talla ? ` · talla ${esc(l.talla)}` : ""}</span><span>${esc(fmtPrecio(p.precio * l.cantidad))}</span></li>`;
    })
    .join("");
  $("pedido-total").innerHTML = precioHTML(totalCarrito());
}

/* ----- Protección contra robots: token del formulario y Turnstile (opcional) ----- */

const esperar = (ms) => new Promise((listo) => setTimeout(listo, ms));
const TOKEN_VIGENCIA_MS = 90 * 60 * 1000; // el servidor lo vence a las 2 horas
let formulario = { token: "", momento: 0 };

/** Pide al servidor el token firmado con la hora a la que se abrió el formulario. */
async function pedirToken() {
  try {
    const { token } = await api("/api/formulario");
    formulario = { token, momento: Date.now() };
  } catch {
    formulario = { token: "", momento: 0 };
  }
}

let turnstileId = null;
let turnstileFicha = "";
let turnstileCargando = null;

function cargarTurnstile() {
  turnstileCargando ??= new Promise((listo, fallo) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => listo(window.turnstile);
    script.onerror = () => {
      turnstileCargando = null;
      fallo(new Error("No se pudo cargar la verificación."));
    };
    document.head.append(script);
  });
  return turnstileCargando;
}

/** Muestra la verificación de Cloudflare si la tienda la tiene activada. */
async function prepararTurnstile() {
  const llave = estado.tienda.turnstile_site_key;
  const contenedor = $("pedido-turnstile");
  contenedor.hidden = !llave;
  turnstileFicha = "";
  if (!llave) return;
  try {
    const turnstile = await cargarTurnstile();
    if (turnstileId === null) {
      turnstileId = turnstile.render(contenedor, {
        sitekey: llave,
        callback: (ficha) => (turnstileFicha = ficha),
        "expired-callback": () => (turnstileFicha = ""),
        "error-callback": () => (turnstileFicha = ""),
      });
    } else {
      turnstile.reset(turnstileId);
    }
  } catch {
    mostrarError("pedido-error", "No se pudo cargar la verificación de seguridad. Revisa tu internet y vuelve a abrir el pedido.");
  }
}

function abrirPedido() {
  if (estado.carrito.length === 0) return;
  formPedido.reset();
  mostrarError("pedido-error", "");
  pedirToken();
  prepararTurnstile();

  // Pick Up solo si hay puntos de entrega.
  const hayPuntos = estado.sucursales.length > 0;
  const radioPickup = formPedido.querySelector('input[name="metodo"][value="pickup"]');
  radioPickup.disabled = !hayPuntos;
  radioPickup.closest(".opcion").classList.toggle("opcion-apagada", !hayPuntos);
  $("pedido-sucursal").innerHTML =
    `<option value="">Elige un punto de entrega</option>` +
    estado.sucursales.map((s) => `<option value="${s.id}">${esc(s.nombre)}${s.direccion ? ` — ${esc(s.direccion)}` : ""}</option>`).join("");
  const fecha = $("pedido-fecha");
  fecha.min = fechaISO(0);
  fecha.max = fechaISO(estado.tienda.dias_max_pickup);

  mostrarCamposMetodo();
  pintarResumenPedido();
  dlgCarrito.close();
  abrir(dlgPedido);
  dlgPedido.scrollTop = 0;
}
$("btn-continuar").addEventListener("click", abrirPedido);

/** Revisa los campos visibles y devuelve el primer mensaje de error (o ""). */
function revisarFormulario() {
  for (const campo of formPedido.querySelectorAll("input, select, textarea")) {
    if (campo.disabled || campo.type === "radio") continue;
    if (!campo.checkValidity()) {
      campo.focus();
      const etiqueta = formPedido.querySelector(`label[for="${campo.id}"]`)?.textContent ?? "Este campo";
      if (campo.validity.valueMissing) return `Completa el campo «${etiqueta}».`;
      if (campo.name === "codigo_postal") return "El código postal debe tener 5 dígitos.";
      return `Revisa el campo «${etiqueta}».`;
    }
  }
  return "";
}

formPedido.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  mostrarError("pedido-error", "");
  const problema = revisarFormulario();
  if (problema) return mostrarError("pedido-error", problema);

  const datos = Object.fromEntries(new FormData(formPedido));
  const cuerpo = {
    ...datos,
    productos: estado.carrito.map((l) => ({ id: l.id, cantidad: l.cantidad, ...(l.talla ? { talla: l.talla } : {}) })),
  };

  if (estado.tienda.turnstile_site_key && !turnstileFicha)
    return mostrarError("pedido-error", "Espera a que termine la verificación de seguridad (o complétala) y vuelve a intentar.");

  const boton = $("pedido-enviar");
  boton.disabled = true;
  boton.textContent = "Enviando…";
  try {
    // Token del formulario: si no hay o ya es muy viejo se pide otro (y se espera
    // los 2 segundos que el servidor exige para saber que no fue un robot).
    if (!formulario.token || Date.now() - formulario.momento > TOKEN_VIGENCIA_MS) {
      await pedirToken();
      await esperar(2200);
    }
    const espera = 2200 - (Date.now() - formulario.momento); // por si se envió muy rápido (autocompletar)
    if (espera > 0) await esperar(espera);
    cuerpo.token = formulario.token;
    if (turnstileFicha) cuerpo.turnstile = turnstileFicha;
    const respuesta = await api("/api/pedidos", { method: "POST", body: cuerpo });
    estado.carrito = [];
    guardarCarrito();
    pintarCuentaCarrito();
    guardado.poner(CLAVE_CODIGO, respuesta.codigo);
    dlgPedido.close();
    mostrarConfirmacion(respuesta);
    cargar({ silencioso: true }); // la existencia cambió
  } catch (error) {
    mostrarError("pedido-error", error.message);
    // Si no alcanzó la existencia o algo cambió, se actualiza el catálogo y el carrito.
    if (error.estado === 400) {
      await cargar({ silencioso: true });
      pintarResumenPedido();
    }
  } finally {
    boton.disabled = false;
    boton.textContent = "Hacer pedido";
    // Un token de verificación sirve una sola vez: se pide otro para el siguiente intento.
    if (turnstileId !== null && window.turnstile) {
      turnstileFicha = "";
      window.turnstile.reset(turnstileId);
    }
  }
});

/* --------------------------- Confirmación --------------------------- */

function filaDato(titulo, valor) {
  return `<div><dt>${esc(titulo)}</dt><dd>${esc(valor)}</dd></div>`;
}

function mostrarConfirmacion(r) {
  $("confirmacion-codigo").textContent = r.codigo;
  $("confirmacion-datos").innerHTML = [
    filaDato("Entrega", r.metodo === "pickup" ? "Pick Up" : "Envío"),
    filaDato(r.metodo === "pickup" ? "Punto de entrega" : "Destino", r.destino),
    filaDato(r.metodo === "pickup" ? "Día para recoger" : "Fecha estimada de salida", fmtFecha(r.fecha)),
    filaDato("Piezas", String(r.piezas)),
    filaDato("Total", fmtPrecio(r.total)),
  ].join("");
  $("confirmacion-nota").textContent = TEXTO_CONFIRMACION;
  const whatsapp = $("confirmacion-whatsapp");
  const url = enlaceWhatsapp(`Hola, acabo de hacer el pedido ${r.codigo} en la tienda.`);
  whatsapp.hidden = !url;
  if (url) whatsapp.href = url;
  $("confirmacion-copiar").textContent = "Copiar código";
  abrir($("dlg-confirmacion"));
}

$("confirmacion-copiar").addEventListener("click", async (evento) => {
  const boton = evento.currentTarget;
  try {
    await navigator.clipboard.writeText($("confirmacion-codigo").textContent);
    boton.textContent = "¡Copiado!";
  } catch {
    boton.textContent = "Selecciona y copia el código";
  }
});

/* --------------------------- Seguimiento --------------------------- */

const dlgSeguimiento = $("dlg-seguimiento");
const formSeguimiento = $("form-seguimiento");

document.querySelectorAll("#btn-seguimiento, #pie-seguimiento").forEach((boton) => boton.addEventListener("click", abrirSeguimiento));
function abrirSeguimiento() {
  mostrarError("seguimiento-error", "");
  $("seguimiento-resultado").hidden = true;
  formSeguimiento.elements.codigo.value = guardado.leer(CLAVE_CODIGO) ?? "";
  formSeguimiento.elements.telefono.value = "";
  abrir(dlgSeguimiento);
}

function pintarSeguimiento(r) {
  const terminado = r.estado === "terminado";
  const lineas = r.productos
    .map((i) => `<li><span>${i.cantidad}× ${esc(i.nombre)}${i.talla ? ` · talla ${esc(i.talla)}` : ""}</span><span>${i.precio == null ? "" : esc(fmtPrecio(i.precio * i.cantidad))}</span></li>`)
    .join("");
  const datos = [
    filaDato("Entrega", r.metodo === "pickup" ? "Pick Up" : "Envío"),
    filaDato(r.metodo === "pickup" ? "Punto de entrega" : "Destino", r.destino),
    filaDato(r.metodo === "pickup" ? "Día para recoger" : "Fecha estimada de salida", fmtFecha(r.fecha)),
    r.guia ? filaDato("Número de guía", r.guia) : "",
  ].join("");
  const caja = $("seguimiento-resultado");
  caja.innerHTML = `
    <p class="estado-pedido" data-estado="${terminado ? "terminado" : "en_proceso"}">${terminado ? "Pedido terminado" : "Pedido en proceso"}</p>
    <p class="codigo codigo-chico">${esc(r.codigo)}</p>
    <dl class="datos">${datos}</dl>
    <ul class="resumen-lista">${lineas}</ul>
    <p class="total"><span>Total</span><strong>${esc(fmtPrecio(r.total))}</strong></p>`;
  caja.hidden = false;
}

formSeguimiento.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  mostrarError("seguimiento-error", "");
  $("seguimiento-resultado").hidden = true;
  const codigo = formSeguimiento.elements.codigo.value.trim();
  const telefono = formSeguimiento.elements.telefono.value.trim();
  if (!codigo || !telefono) return mostrarError("seguimiento-error", "Escribe el código y el teléfono con el que hiciste tu pedido.");

  const boton = $("seguimiento-enviar");
  boton.disabled = true;
  boton.textContent = "Consultando…";
  try {
    pintarSeguimiento(await api(`/api/pedidos?codigo=${encodeURIComponent(codigo)}&telefono=${encodeURIComponent(telefono)}`));
  } catch (error) {
    mostrarError("seguimiento-error", error.message);
  } finally {
    boton.disabled = false;
    boton.textContent = "Consultar";
  }
});

/* ------------------------------ Inicio ------------------------------ */

estado.carrito = leerCarritoGuardado();
pintarCuentaCarrito();
cargar();
