// MOTOR DE TARJETAS — punto de entrada para "dibujar una tarjeta" desde un pedido web.
//
// Lo usa PrintLayout (cola `tarjetas`, contrato WEB-CRM §12) con una COPIA de este
// motor (ver scripts/copiar-motor.mjs). Sin React, sin DOM y sin disco: corre igual en
// Node y en el browser. Todo lo que necesita lo recibe como datos o bytes:
//   - la plantilla (client_template del pedido, o la base que corresponde a template_id),
//   - values, palette_id, background_override,
//   - los bytes del logo, de las fuentes y de los fondos.
//
// Devuelve PDFs VECTORIALES de una tarjeta a medida final con sangrado (hoy 85×50 + 2 mm
// por lado = 89×54): el frente y, si la plantilla lo trae, el dorso.
//
// Nunca cae a Helvetica ni a un fondo liso en silencio, nunca borra un carácter que la
// fuente no tiene y nunca cambia de paleta: tira un ErrorMotor con `code` (PLANTILLA,
// FUENTE, FONDO, IMAGEN, CARACTER, PALETA — ver errores.js), un mensaje legible y un
// `detalle`. Para saber qué conseguir ANTES de llamar, usar recursosNecesarios().
//
// Uso típico (PrintLayout):
//   const plantilla = pedido.client_template ?? plantillasPublicas[pedido.template_id];
//   const { fuentes, fondos } = recursosNecesarios(plantilla, {
//     backgroundOverride: pedido.background_override, fontCatalog });
//   // ...leer los .ttf (fuentes[i].archivo) y los fondos (fondos[i]) a bytes...
//   const { frente, dorso, medidas } = await dibujarTarjeta({
//     plantilla, values: pedido.values, paletteId: pedido.palette_id,
//     backgroundOverride: pedido.background_override, logoBytes,
//     fuentes: { 'Manrope-Regular': bytes, ... }, fondos: { 'backgrounds/x.jpg': bytes } });

import { PDFDocument } from 'pdf-lib';
import { generatePdf } from './pdfExport.js';
import { ErrorMotor, CODIGOS } from './errores.js';

export { ErrorMotor, CODIGOS };

const TEXT_TYPES = new Set(['text', 'textBlock']);

function esDataUrl(s) {
  return typeof s === 'string' && s.startsWith('data:');
}

function camposDe(seccion) {
  return seccion && Array.isArray(seccion.fields) ? seccion.fields : [];
}

// Fondo efectivo del frente: el override del cliente se mezcla sobre el de la
// plantilla (mismo criterio que el editor y generatePdf).
function fondoFrente(plantilla, backgroundOverride) {
  return backgroundOverride
    ? { ...(plantilla.background || {}), ...backgroundOverride }
    : plantilla.background;
}

function srcDeFondoImagen(bg) {
  return bg && bg.type === 'image' && typeof bg.src === 'string' && bg.src ? bg.src : null;
}

function validarPlantilla(plantilla) {
  if (!plantilla || typeof plantilla !== 'object') {
    throw new ErrorMotor(CODIGOS.PLANTILLA, 'Falta la plantilla (client_template o la plantilla base de template_id).');
  }
  const s = plantilla.size;
  if (!s || !(s.width > 0) || !(s.height > 0) || !(s.bleed >= 0)) {
    throw new ErrorMotor(CODIGOS.PLANTILLA, 'La plantilla no tiene una medida válida (size.width/height/bleed).');
  }
  if (!Array.isArray(plantilla.palettes) || plantilla.palettes.length === 0) {
    throw new ErrorMotor(CODIGOS.PLANTILLA, 'La plantilla no tiene paletas.');
  }
}

/**
 * Qué recursos hay que conseguir para dibujar esta plantilla (frente + dorso).
 * @returns {{ fuentes: Array<{ id: string, archivo: string|null }>, fondos: string[] }}
 *   - fuentes: ids del catálogo; `archivo` es el .ttf del catálogo si se pasó
 *     fontCatalog (null si el catálogo no la tiene: eso ya es un error a reportar).
 *   - fondos: rutas `src` relativas a shared-assets (ej. "backgrounds/x.jpg"). Los
 *     fondos embebidos como data URL no se listan (ya vienen en la plantilla).
 */
export function recursosNecesarios(plantilla, { backgroundOverride = null, fontOverrides = {}, fontCatalog = null } = {}) {
  validarPlantilla(plantilla);
  const ids = new Set();
  for (const f of [...camposDe(plantilla), ...camposDe(plantilla.back)]) {
    if (!TEXT_TYPES.has(f.type)) continue;
    const id = (fontOverrides && fontOverrides[f.id]) || f.defaultFont;
    if (id) ids.add(id);
  }
  const fuentes = [...ids].map((id) => {
    const meta = fontCatalog && Array.isArray(fontCatalog.fonts)
      ? fontCatalog.fonts.find((x) => x.id === id)
      : null;
    return { id, archivo: meta && meta.file ? meta.file : null };
  });

  const fondos = [];
  for (const src of [
    srcDeFondoImagen(fondoFrente(plantilla, backgroundOverride)),
    srcDeFondoImagen(plantilla.back && plantilla.back.background),
  ]) {
    if (src && !esDataUrl(src) && !fondos.includes(src)) fondos.push(src);
  }
  return { fuentes, fondos };
}

function aBytes(x) {
  if (!x) return null;
  if (x instanceof Uint8Array) return x;
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  return null;
}

function bytesDeDataUrl(dataUrl) {
  const m = /^data:[^;]+;base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(m[1], 'base64'));
  const bin = atob(m[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Bytes de un fondo: embebido (data URL) o del mapa `fondos` por su src.
function bytesDeFondo(src, fondos) {
  if (!src) return null;
  if (esDataUrl(src)) {
    const b = bytesDeDataUrl(src);
    if (!b) throw new ErrorMotor(CODIGOS.FONDO, 'Un fondo embebido en la plantilla no es un data URL base64 válido.');
    return b;
  }
  const b = aBytes(fondos && fondos[src]);
  if (!b || b.length === 0) throw new ErrorMotor(CODIGOS.FONDO, `Falta el fondo "${src}".`, { fondo: src });
  return b;
}

// Separa un PDF de N páginas en PDFs de 1 página (vectorial: copia las páginas tal cual).
async function separarPaginas(pdfBytes) {
  const doc = await PDFDocument.load(pdfBytes);
  const out = [];
  for (let i = 0; i < doc.getPageCount(); i++) {
    const uno = await PDFDocument.create();
    const [p] = await uno.copyPages(doc, [i]);
    uno.addPage(p);
    out.push(await uno.save());
  }
  return out;
}

function medidasDe(size) {
  return {
    anchoMm: size.width,
    altoMm: size.height,
    sangradoMm: size.bleed,
    anchoTotalMm: size.width + 2 * size.bleed,
    altoTotalMm: size.height + 2 * size.bleed,
  };
}

/**
 * Dibuja la tarjeta de un pedido web en vectores.
 * @param {object} p
 * @param {object} p.plantilla          client_template del pedido, o la plantilla base de template_id.
 * @param {object} [p.values]           values del pedido (lo que el cliente escribió).
 * @param {string} [p.paletteId]        palette_id del pedido. Sin él, la primera paleta; si
 *                                      no existe en la plantilla → ErrorMotor PALETA.
 * @param {object} [p.backgroundOverride] background_override del pedido.
 * @param {Uint8Array} [p.logoBytes]    bytes del logo subido (PNG/JPG). Va a todos los
 *                                      campos logo que no traen su propia imagen embebida
 *                                      (igual que la vista del editor).
 * @param {Object<string,Uint8Array>} p.fuentes  { [fontId]: bytes del .ttf }.
 * @param {Object<string,Uint8Array>} [p.fondos] { [src]: bytes } para fondos imagen.
 * @param {object} [p.fontOverrides] [p.colorOverrides] [p.logoOverrides]  overrides opcionales.
 * @returns {Promise<{ pdf: Uint8Array, frente: Uint8Array, dorso: Uint8Array|null, medidas: object }>}
 *   pdf = frente (+ dorso como pág. 2); frente/dorso = un PDF de una página cada uno.
 */
export async function dibujarTarjeta({
  plantilla,
  values = {},
  paletteId,
  backgroundOverride = null,
  logoBytes = null,
  fuentes = {},
  fondos = {},
  fontOverrides = {},
  colorOverrides = {},
  logoOverrides = {},
} = {}) {
  validarPlantilla(plantilla);

  // 1) Fuentes: todas presentes antes de empezar (error con la lista completa).
  const { fuentes: necesarias } = recursosNecesarios(plantilla, { backgroundOverride, fontOverrides });
  const faltan = necesarias.map((f) => f.id).filter((id) => !(aBytes(fuentes[id])?.length > 0));
  if (faltan.length) {
    throw new ErrorMotor(CODIGOS.FUENTE, `Faltan fuentes: ${faltan.join(', ')}.`, { faltan });
  }
  const fontBytesMap = {};
  for (const { id } of necesarias) fontBytesMap[id] = aBytes(fuentes[id]);

  // 2) Fondos (frente con override + dorso).
  const bgFrente = fondoFrente(plantilla, backgroundOverride);
  const backgroundImageBytes = bytesDeFondo(srcDeFondoImagen(bgFrente), fondos);
  const backBackgroundImageBytes = bytesDeFondo(srcDeFondoImagen(plantilla.back && plantilla.back.background), fondos);

  // 3) Logo: a cada campo logo sin imagen propia (data URL), como hace la vista.
  const vals = { ...(values || {}) };
  const logo = aBytes(logoBytes);
  if (logo && logo.length > 0) {
    for (const f of [...camposDe(plantilla), ...camposDe(plantilla.back)]) {
      if (f.type === 'logo' && !esDataUrl(f.src)) vals[f.id] = logo;
    }
  }

  const pdf = await generatePdf({
    template: plantilla,
    values: vals,
    activePaletteId: paletteId,
    fontOverrides,
    colorOverrides,
    logoOverrides,
    fontBytesMap,
    fontCatalog: null,
    backgroundImageBytes,
    backBackgroundImageBytes,
    backgroundOverride,
    estricto: true,
  });

  const [frente, dorso = null] = await separarPaginas(pdf);
  return { pdf, frente, dorso, medidas: medidasDe(plantilla.size) };
}

// Medida de las tarjetas de la web (85×50 + 2 mm de sangrado por lado).
export const MEDIDA_TARJETA_WEB = Object.freeze({ width: 85, height: 50, bleed: 2 });

/**
 * "Ya tengo mi diseño": la imagen del cliente (PNG/JPG a 300 dpi, con el sangrado ya
 * horneado) a sangre completa, como un PDF de una página. Sin fuentes ni plantilla.
 * @param {object} p
 * @param {Uint8Array} p.imagenBytes   bytes de la imagen (bucket `disenos`).
 * @param {object} [p.size]           diseno_size del pedido (default 85×50+2).
 * @returns {Promise<{ pdf, frente, dorso: null, medidas }>}
 */
export async function dibujarDisenoPropio({ imagenBytes, size = MEDIDA_TARJETA_WEB } = {}) {
  const bytes = aBytes(imagenBytes);
  if (!bytes || bytes.length === 0) throw new ErrorMotor(CODIGOS.IMAGEN, 'Falta la imagen del diseño propio.');
  const plantilla = {
    id: 'diseno-propio', name: 'Mi diseño', schemaVersion: 1,
    size: { width: size.width, height: size.height, bleed: size.bleed ?? 0 },
    background: { type: 'image', src: 'diseno-propio' },
    palettes: [{ id: 'base', background: '#ffffff', text: '#111111', subtext: '#666666', accent: '#111111' }],
    decorations: [],
    fields: [],
  };
  return dibujarTarjeta({ plantilla, fuentes: {}, fondos: { 'diseno-propio': bytes } });
}
