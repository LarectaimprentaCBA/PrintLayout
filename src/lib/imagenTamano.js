// Cuentas de las herramientas "Mejorar imagen" y "Quitar fondo" (sin pantalla
// ni motor): cuánto se agranda de verdad, hasta qué tamaño imprime bien una
// imagen, cuánto va a tardar y cómo se llama el archivo que sale.
// Los topes son los del motor (python/imagen_engine.py), que los manda al cargar.

export const MAX_SALIDA_PX = 40e6;
export const MAX_ENTRADA_PX = { dibujo: 6.0e6, foto: 4.0e6 };
const PPP = 300;                       // "imprime bien" = 300 puntos por pulgada
// Segundos por megapíxel medidos en la PC de referencia (Radeon 760M).
const SEG_POR_MP = { dibujo: 22, foto: 68 };

const fmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

/** Cuánto se agranda de verdad: lo pedido, sin pasar el tope del resultado. */
export function escalaReal(w, h, escala, maxSalida = MAX_SALIDA_PX) {
  const px = Math.max(1, w * h);
  return Math.max(1, Math.min(Number(escala) || 1, Math.sqrt(maxSalida / px)));
}

/** Tamaño en píxeles del resultado de agrandar. */
export function tamanoMejorado(w, h, escala, maxSalida = MAX_SALIDA_PX) {
  const e = escalaReal(w, h, escala, maxSalida);
  return { w: Math.max(1, Math.round(w * e)), h: Math.max(1, Math.round(h * e)), escala: e };
}

/** ¿Vale la pena agrandarla? (una imagen ya grande no). */
export function puedeMejorar(w, h, tipo, maxEntrada = MAX_ENTRADA_PX) {
  const tope = maxEntrada?.[tipo] ?? MAX_ENTRADA_PX[tipo] ?? MAX_ENTRADA_PX.dibujo;
  return w * h <= tope;
}

/** Hasta qué tamaño imprime bien (a 300 ppp), en cm. */
export function tamanoImpresion(w, h) {
  const cm = (px) => Math.round(((px / PPP) * 2.54) * 10) / 10;
  return { w: cm(w), h: cm(h) };
}

/** "27 × 20 cm" (con un decimal solo cuando es chico). */
export function textoImpresion(w, h) {
  const t = tamanoImpresion(w, h);
  const n = (v) => (v >= 20 ? String(Math.round(v)) : fmt(v));
  return `${n(t.w)} × ${n(t.h)} cm`;
}

/** Cuánto va a tardar agrandarla, en palabras (es una estimación). */
export function tiempoEstimado(w, h, tipo) {
  const seg = 3 + ((w * h) / 1e6) * (SEG_POR_MP[tipo] ?? SEG_POR_MP.dibujo);
  if (seg < 12) return 'unos segundos';
  if (seg < 45) return `unos ${Math.round(seg / 10) * 10} segundos`;
  if (seg < 100) return 'cerca de 1 minuto';
  return `unos ${Math.round(seg / 60)} minutos`;
}

/** Nombre del archivo que sale, según lo que se le hizo. */
export function nombreSalida(nombre, { fondo, mejorar, escala } = {}, ext = 'png') {
  const base = String(nombre || 'imagen').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'imagen';
  const que = [];
  if (fondo) que.push('sin fondo');
  if (mejorar) que.push(`mejorada ×${fmt(escala || 4)}`);
  return `${base}${que.length ? ` (${que.join(', ')})` : ''}.${ext}`;
}

/** Los pasos de la sensibilidad del "fondo de un color" (− / +). */
export function pasoTolerancia(actual, sentido) {
  const t = Number(actual) || 14;
  const paso = t >= 20 ? 4 : 2;
  return Math.max(2, Math.min(60, t + (sentido > 0 ? paso : -paso)));
}
