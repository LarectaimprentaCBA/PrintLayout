// PEDIDOS WEB DE TARJETAS (tabla `pedidos`, contrato WEB-CRM §12): las reglas
// del pedido, en UN solo lugar (el main). La pantalla usa lo que el main manda
// en el evento (hojas, papel, laminar), nunca lo recalcula.
//
// Puro (sin electron) → se testea en node.

const path = require('node:path');
const { writePdfSilent, sufijoPedido, borrarVersionesViejas } = require('./save-pdf.cjs');

// Error con código fijo de motivo (el texto puede cambiar; el código no).
function fallo(code, message) {
  return Object.assign(new Error(message), { code });
}

// Tarjetas por hoja de la plancha oficial "Tarjetas web" (5 × 5).
const TARJETAS_POR_HOJA = 25;
// Tope de cordura: un pedido de más de esto es un error de datos, no un pedido.
const TARJETAS_MAX = 20000;
// Medida de las tarjetas de la web: 85 × 50 + 2 mm de sangrado por lado = 89 × 54.
const MEDIDA_WEB = Object.freeze({ width: 85, height: 50, bleed: 2 });

/**
 * Cantidad de tarjetas (columna `cantidad`). Entero de 1 a 20000; cualquier
 * otra cosa es inválida (no se arma: nunca se adivina una cantidad).
 */
function validarCantidadTarjetas(v) {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= TARJETAS_MAX) {
    return { ok: true, cantidad: v };
  }
  const mostrado = v === null || v === undefined ? 'vacía'
    : typeof v === 'string' ? `"${v}"` : String(v);
  return { ok: false, valor: mostrado, error: `cantidad de tarjetas inválida (${mostrado})` };
}

/** Hojas = ceil(cantidad / 25). Si no es múltiplo de 25, la última va completa. */
function hojasDeTarjetas(cantidad) {
  return Math.ceil(cantidad / TARJETAS_POR_HOJA);
}

/**
 * Papel del pedido según el CATÁLOGO (`tarjetas_web`), nunca según el texto del
 * pedido. Primero por el id del precio del CRM que guardó el pedido
 * (`producto_crm.catPrecioId` = `tarjetas_web.crm_precio_id`): es la FILA exacta
 * (único por fila, no cambia al renombrar) y trae la faz. Si no está, por
 * `papel_id` (el mismo slug existe en simple y en doble faz: la faz sale solo si
 * todas esas filas coinciden). Si no aparece, null: el pedido no se arma.
 *
 * Faz: 'simple' | 'doble' | null (no se pudo saber).
 *
 * Laminado: lo dice la columna `tarjetas_web.laminado` (la crea un SQL de la web
 * y la publica el CRM). Mientras esa columna no exista (o venga vacía), se
 * decide por el NOMBRE del papel ("Laminado brillo", "OPP mate"…) y se devuelve
 * `laminadoPorNombre: true` para que el servicio lo avise en el log.
 *   → { id, nombre, etiqueta, laminado, laminadoPorNombre, faz } | null
 */
function papelDelPedido(order, catalogo) {
  const filas = Array.isArray(catalogo) ? catalogo : [];
  let pc = order && order.producto_crm;
  if (typeof pc === 'string') { try { pc = JSON.parse(pc); } catch (_) { pc = null; } }
  const precio = pc && pc.catPrecioId != null ? Number(pc.catPrecioId) : NaN;
  let fila = Number.isFinite(precio) ? filas.find((t) => Number(t.crm_precio_id) === precio) || null : null;
  let faz = fila ? normalizarFaz(fila.faz) : null;
  if (!fila && order && order.papel_id) {
    const mismas = filas.filter((t) => t.papel_id === order.papel_id);
    fila = mismas[0] || null;
    const fazes = new Set(mismas.map((t) => normalizarFaz(t.faz)));
    faz = fazes.size === 1 ? [...fazes][0] : null;
  }
  if (!fila) return null;
  const nombre = String(fila.papel || fila.papel_label || fila.papel_id || '').trim();
  const etiqueta = String(fila.papel_label || nombre).trim();
  const porColumna = typeof fila.laminado === 'boolean';
  const laminado = porColumna ? fila.laminado : laminadoPorNombre(fila);
  return { id: fila.papel_id, nombre, etiqueta, laminado, laminadoPorNombre: !porColumna, faz };
}

// Respaldo SOLO mientras el catálogo no tenga la columna `laminado`.
function laminadoPorNombre(fila) {
  return /lamin|\bopp\b/i.test(`${fila.papel || ''} ${fila.papel_label || ''} ${fila.papel_id || ''}`);
}

function normalizarFaz(f) {
  const t = String(f || '').trim().toLowerCase();
  return t === 'simple' || t === 'doble' ? t : null;
}

/**
 * "Ya tengo mi diseño": la imagen tiene que ser de la medida de la web
 * (85 × 50 + 2 = 89 × 54 mm). Si no coincide, no se arma (saldría deformada o
 * corrida respecto del corte).
 */
function validarMedidaDiseno(size) {
  let s = size;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch (_) { s = null; } }
  const w = Number(s && s.width); const h = Number(s && s.height); const b = Number(s && s.bleed);
  const cerca = (a, x) => Math.abs(a - x) < 0.01;
  const totalW = w + 2 * (Number.isFinite(b) ? b : 0);
  const totalH = h + 2 * (Number.isFinite(b) ? b : 0);
  const esperado = MEDIDA_WEB.width + 2 * MEDIDA_WEB.bleed; // 89
  const esperadoH = MEDIDA_WEB.height + 2 * MEDIDA_WEB.bleed; // 54
  if (Number.isFinite(w) && Number.isFinite(h) && cerca(totalW, esperado) && cerca(totalH, esperadoH)) {
    return { ok: true, size: { width: w, height: h, bleed: Number.isFinite(b) ? b : 0 } };
  }
  const mostrado = Number.isFinite(w) && Number.isFinite(h)
    ? `${w} × ${h} + ${Number.isFinite(b) ? b : 0} mm de sangrado (${totalW} × ${totalH})`
    : 'sin medida';
  return { ok: false, valor: mostrado, error: `la medida del diseño propio no es 89 × 54 mm (vino ${mostrado})` };
}

const INVALID_WIN = /[<>:"/\\|?*]/g;
const limpio = (s, fallback) => {
  const t = String(s == null ? '' : s).replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
  return t || fallback;
};

/**
 * "PR-1954 - Tarjetas 100u Ilustracion (pedido 2001).pdf" — con " - LAMINAR"
 * si el papel del catálogo es laminado
 * ("PR-1960 - Tarjetas 100u Laminado brillo - LAMINAR (pedido 2002).pdf").
 * El id del pedido va siempre (ver sufijoPedido): dos pedidos del mismo
 * presupuesto con la misma cantidad y papel daban el mismo nombre y el segundo
 * pisaba al primero.
 */
function tarjetasPdfFileName(numeroPresupuesto, cantidad, papelNombre, laminado, pedidoId) {
  const pr = limpio(numeroPresupuesto, 'sin-presupuesto');
  const papel = limpio(papelNombre, 'sin papel');
  const fin = laminado ? ' - LAMINAR' : '';
  return `PR-${pr} - Tarjetas ${cantidad}u ${papel}`.slice(0, 170) + `${fin}${sufijoPedido(pedidoId)}.pdf`;
}

/** Guarda el PDF sin diálogo. Nunca lanza: { ok, path, fileName } o { ok:false, error, code }. */
function saveTarjetasPdf(dir, numeroPresupuesto, cantidad, papelNombre, laminado, bytes, pedidoId) {
  try {
    if (!dir) return { ok: false, error: 'Falta la carpeta de salida de tarjetas (elegila en Pedidos).', code: 'SIN_CARPETA' };
    const fileName = tarjetasPdfFileName(numeroPresupuesto, cantidad, papelNombre, laminado, pedidoId);
    const filePath = path.join(dir, fileName);
    writePdfSilent(filePath, bytes);
    // "Volver a armar" con otra cantidad (o papel): el PDF viejo de ESTE pedido
    // se reemplaza. Solo los "PR-<n> - Tarjetas <cant>u … (pedido <id>).pdf".
    let reemplazados = [];
    const suf = sufijoPedido(pedidoId);
    if (suf) {
      const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`^${esc(`PR-${limpio(numeroPresupuesto, 'sin-presupuesto')} - Tarjetas `)}\\d+u .+${esc(suf)}\\.pdf$`);
      reemplazados = borrarVersionesViejas(dir, fileName, (f) => re.test(f));
    }
    return { ok: true, path: filePath, fileName, reemplazados };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code && /^[A-Z_]+$/.test(err.code) ? err.code : 'GUARDAR' };
  }
}

/**
 * Prepara lo que la pantalla necesita para armar el pedido (sin red: los bytes
 * del diseño propio y del logo ya están bajados). Lanza un error CON CÓDIGO si
 * el pedido trae datos que no sirven (no se reintenta a ciegas: hay que
 * corregirlos en la web).
 *   catalogo   filas de `tarjetas_web`
 *   → { cantidad, hojas, papel, disenoPropio, disenoSize }
 */
function prepararPedidoTarjetas(order, catalogo) {
  const cant = validarCantidadTarjetas(order && order.cantidad);
  if (!cant.ok) throw fallo('CANTIDAD', cant.error);
  const papel = papelDelPedido(order, catalogo);
  if (!papel) {
    throw fallo('PAPEL', `el papel del pedido no está en el catálogo de tarjetas (${order && order.papel_id ? `"${order.papel_id}"` : 'sin papel_id'})`);
  }
  // Doble faz: la web no manda diseño de dorso (sus plantillas no tienen dorso y
  // el diseño propio es una sola imagen). No se adivina qué va atrás: se avisa y
  // se arma a mano. Si no se sabe la faz, tampoco se arma.
  if (papel.faz === 'doble') {
    throw fallo('DOBLE_FAZ', 'es un pedido DOBLE FAZ y la web no manda diseño de dorso: armalo a mano');
  }
  if (papel.faz !== 'simple') {
    throw fallo('FAZ', 'no se pudo saber si el pedido es simple o doble faz (no trae el precio del CRM)');
  }
  const disenoPropio = !!(order && (order.diseno_propio || order.template_id === 'diseno-propio'));
  let disenoSize = null;
  if (disenoPropio) {
    if (!order.diseno_path) throw fallo('DISENO_FALTA', 'el pedido es "ya tengo mi diseño" pero no trae la imagen (diseno_path)');
    const m = validarMedidaDiseno(order.diseno_size);
    if (!m.ok) throw fallo('MEDIDA_DISENO', m.error);
    disenoSize = m.size;
  } else if (!order.template_id && !order.client_template) {
    throw fallo('PLANTILLA', 'el pedido no trae plantilla (template_id ni client_template)');
  }
  return { cantidad: cant.cantidad, hojas: hojasDeTarjetas(cant.cantidad), papel, disenoPropio, disenoSize };
}

/** "disenos/<id>.png" → { bucket: 'disenos', path: '<id>.png' } (diseno_path trae el bucket). */
function partirRutaBucket(ruta, bucketPorDefecto) {
  const r = String(ruta || '').replace(/^\/+/, '');
  const i = r.indexOf('/');
  if (bucketPorDefecto) {
    // logo_path viene SIN el bucket: es todo ruta dentro del bucket.
    return { bucket: bucketPorDefecto, path: r };
  }
  if (i <= 0) return { bucket: null, path: r };
  return { bucket: r.slice(0, i), path: r.slice(i + 1) };
}

module.exports = {
  TARJETAS_POR_HOJA,
  TARJETAS_MAX,
  MEDIDA_WEB,
  validarCantidadTarjetas,
  hojasDeTarjetas,
  papelDelPedido,
  validarMedidaDiseno,
  tarjetasPdfFileName,
  saveTarjetasPdf,
  prepararPedidoTarjetas,
  partirRutaBucket,
  fallo,
};
