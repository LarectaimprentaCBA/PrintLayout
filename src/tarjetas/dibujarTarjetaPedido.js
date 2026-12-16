// Dibuja la TARJETA de un pedido web (una sola, a medida final con sangrado:
// 89 × 54 mm) con el MOTOR DE TARJETASAPP copiado en src/vendor/tarjetas-motor
// (el mismo que usa el editor de la web). Sale en VECTORES.
//
// Recursos: los MISMOS que vio el cliente, bajados de la web
// (larectaimprenta.com.ar/shared-assets) por el main, con caché (ver
// electron/intake/tarjetas-assets.cjs):
//   - plantilla: client_template del pedido (si el cliente la cambió) o
//     templates/public/<template_id>.json;
//   - fuentes: fonts/catalog.json → fonts/<archivo>.ttf;
//   - fondos: backgrounds/<…>.jpg (los que nombra la plantilla o el override);
//   - logo: el que subió el cliente (lo baja el main del bucket `logos`).
// "Ya tengo mi diseño": el PNG de 300 ppp del bucket `disenos`, como imagen a
// sangre completa.
//
// Si falta algo NO se dibuja nada: error con un CÓDIGO fijo de motivo
// (PLANTILLA, FUENTE, FONDO, LOGO, DISENO, MEDIDA_DISENO, MEDIDA_TARJETA, DORSO,
// CARACTER, PALETA, MOTOR). Nunca cae a una fuente o un fondo de reemplazo.
// DORSO: la plantilla trae dorso (`back`) y la web todavía no vende doble faz:
// no se tira el dorso en silencio, el pedido se frena hasta decidir qué hacer.
//
// Sin React ni `window`: todo lo de afuera llega por `deps` → se prueba en node.
//   deps.asset(rel)        → Promise<{ ok, bytes?, error? }>   (recursos de la web)
//   deps.readFile(path)    → Promise<Uint8Array|null>          (lo que bajó el main)
//   deps.aPng(bytes, mime) → Promise<Uint8Array>   opcional: convierte WEBP/GIF a PNG

import {
  recursosNecesarios, dibujarTarjeta, dibujarDisenoPropio,
} from '../vendor/tarjetas-motor/pdf/dibujarTarjeta.js';

export const fallo = (code, message) => Object.assign(new Error(message), { code });

const MEDIDA_TOTAL = { w: 89, h: 54 };

/** Tipo de imagen por sus primeros bytes. */
export function tipoDeImagen(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
    && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  return null;
}

/** Ancho y alto en píxeles de un PNG (cabecera IHDR), o null. */
export function medidaPng(b) {
  if (tipoDeImagen(b) !== 'png' || b.length < 24) return null;
  const n = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  return { w: n(16), h: n(20) };
}

const texto = (bytes) => new TextDecoder('utf-8').decode(bytes);

async function jsonDeLaWeb(deps, rel, code, queEs) {
  const r = await deps.asset(rel);
  if (!r || !r.ok) throw fallo(code, `no se pudo conseguir ${queEs} (${r?.error || rel})`);
  try {
    return JSON.parse(texto(r.bytes));
  } catch (_) {
    throw fallo(code, `${queEs} de la web no es un JSON válido (${rel})`);
  }
}

// Códigos que el motor de TarjetasApp ya trae en err.code (versiones nuevas):
// se usan tal cual. CARACTER = un texto tiene letras que la fuente no tiene;
// PALETA = la paleta del pedido no está en la plantilla; IMAGEN = un logo o
// imagen que no es PNG/JPG o viene rota (pdf/errores.js del motor, 5a0eb73).
const CODIGOS_DEL_MOTOR = new Set(['FUENTE', 'FONDO', 'LOGO', 'IMAGEN', 'PLANTILLA', 'CARACTER', 'PALETA']);

// Error del motor → código de motivo (el suyo si lo trae; si no, por el texto).
function codigoDelMotor(err) {
  if (err && typeof err.code === 'string' && CODIGOS_DEL_MOTOR.has(err.code)) return err.code;
  const m = String(err?.message || err || '');
  if (/car[aá]cter|glyph|no puede (dibujar|codificar)|cannot encode|WinAnsi/i.test(m)) return 'CARACTER';
  if (/paleta|palette/i.test(m)) return 'PALETA';
  if (/fuente|font/i.test(m)) return 'FUENTE';
  if (/fondo/i.test(m)) return 'FONDO';
  if (/logo|imagen del campo/i.test(m)) return 'LOGO';
  if (/plantilla|medida válida/i.test(m)) return 'PLANTILLA';
  return 'MOTOR';
}

/**
 * @param order  el evento `intake:tarjeta-order-ready` del main
 * @returns {Promise<{ frente: Uint8Array, medidas: object, origen: string }>}
 */
export async function dibujarTarjetaPedido(order, deps) {
  // ---- "Ya tengo mi diseño" ----
  if (order.disenoPropio) {
    const bytes = order.disenoLocalPath ? await deps.readFile(order.disenoLocalPath) : null;
    if (!bytes || !bytes.length) throw fallo('DISENO', 'no se pudo leer la imagen del diseño propio');
    let img = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const tipo = tipoDeImagen(img);
    if (tipo !== 'png' && tipo !== 'jpg') {
      if (!deps.aPng || !tipo) throw fallo('DISENO', `la imagen del diseño propio no es PNG ni JPG (${tipo || 'formato desconocido'})`);
      img = await deps.aPng(img, `image/${tipo}`);
    }
    // La imagen tiene que tener la proporción de 89 × 54 (si no, saldría deformada).
    const px = medidaPng(img);
    if (px) {
      const esperada = MEDIDA_TOTAL.w / MEDIDA_TOTAL.h;
      const real = px.w / px.h;
      if (Math.abs(real - esperada) / esperada > 0.02) {
        throw fallo('MEDIDA_DISENO', `la imagen del diseño propio mide ${px.w} × ${px.h} px: no tiene la proporción de 89 × 54 mm`);
      }
    }
    let r;
    try {
      r = await dibujarDisenoPropio({ imagenBytes: img, size: order.disenoSize });
    } catch (err) {
      throw fallo('DISENO', `el motor no pudo poner el diseño propio: ${err.message}`);
    }
    revisarMedida(r.medidas);
    return { frente: r.frente, medidas: r.medidas, origen: 'diseno-propio' };
  }

  // ---- Con plantilla ----
  let plantilla = order.client_template;
  if (typeof plantilla === 'string') {
    try { plantilla = JSON.parse(plantilla); } catch (_) { throw fallo('PLANTILLA', 'client_template del pedido no es un JSON válido'); }
  }
  if (!plantilla || typeof plantilla !== 'object') {
    const tid = String(order.template_id || '');
    if (!/^[A-Za-z0-9_-]+$/.test(tid)) throw fallo('PLANTILLA', `el pedido no trae una plantilla válida (template_id "${tid}")`);
    plantilla = await jsonDeLaWeb(deps, `templates/public/${tid}.json`, 'PLANTILLA', `la plantilla "${tid}"`);
  }
  let bgOverride = order.background_override;
  if (typeof bgOverride === 'string') { try { bgOverride = JSON.parse(bgOverride); } catch (_) { bgOverride = null; } }
  let values = order.values;
  if (typeof values === 'string') { try { values = JSON.parse(values); } catch (_) { values = {}; } }

  const fontCatalog = await jsonDeLaWeb(deps, 'fonts/catalog.json', 'FUENTE', 'el catálogo de fuentes');
  // Dorso: la web todavía no vende doble faz; si la plantilla trae uno, no se
  // imprime solo el frente sin avisar.
  if (plantilla.back) {
    throw fallo('DORSO', 'la plantilla del pedido trae DORSO y la web todavía no vende doble faz: armalo a mano');
  }

  let necesarios;
  try {
    necesarios = recursosNecesarios(plantilla, { backgroundOverride: bgOverride, fontCatalog });
  } catch (err) {
    throw fallo('PLANTILLA', err.message);
  }

  const fuentes = {};
  for (const f of necesarios.fuentes) {
    if (!f.archivo) throw fallo('FUENTE', `la fuente "${f.id}" no está en el catálogo de fuentes de la web`);
    const r = await deps.asset(`fonts/${f.archivo}`);
    if (!r || !r.ok) throw fallo('FUENTE', `falta la fuente "${f.id}" (${r?.error || f.archivo})`);
    fuentes[f.id] = r.bytes;
  }
  const fondos = {};
  for (const src of necesarios.fondos) {
    const r = await deps.asset(src);
    if (!r || !r.ok) throw fallo('FONDO', `falta el fondo "${src}" (${r?.error || 'sin detalle'})`);
    fondos[src] = r.bytes;
  }

  let logoBytes = null;
  if (order.logoLocalPath) {
    const b = await deps.readFile(order.logoLocalPath);
    if (!b || !b.length) throw fallo('LOGO', 'no se pudo leer el logo del cliente');
    logoBytes = b instanceof Uint8Array ? b : new Uint8Array(b);
    const tipo = tipoDeImagen(logoBytes);
    if (tipo !== 'png' && tipo !== 'jpg') {
      if (!deps.aPng || !tipo) throw fallo('LOGO', `el logo no es PNG ni JPG (${tipo || 'formato desconocido'})`);
      logoBytes = await deps.aPng(logoBytes, `image/${tipo}`);
    }
  }

  let r;
  try {
    r = await dibujarTarjeta({
      plantilla,
      values: values || {},
      paletteId: order.palette_id || undefined,
      backgroundOverride: bgOverride || null,
      logoBytes,
      fuentes,
      fondos,
    });
  } catch (err) {
    throw fallo(codigoDelMotor(err), err.message);
  }
  if (r.dorso) {
    throw fallo('DORSO', 'el motor dibujó un DORSO y la web todavía no vende doble faz: armalo a mano');
  }
  revisarMedida(r.medidas);
  return { frente: r.frente, medidas: r.medidas, origen: plantilla.id || order.template_id || 'plantilla' };
}

// La plancha oficial es para tarjetas de 89 × 54 con sangrado: otra medida no
// entra en sus celdas (saldría corrida respecto del corte).
function revisarMedida(m) {
  const w = Number(m?.anchoTotalMm); const h = Number(m?.altoTotalMm);
  if (Math.abs(w - MEDIDA_TOTAL.w) > 0.01 || Math.abs(h - MEDIDA_TOTAL.h) > 0.01) {
    throw fallo('MEDIDA_TARJETA', `la tarjeta mide ${w} × ${h} mm con sangrado; la plancha es para 89 × 54`);
  }
}
