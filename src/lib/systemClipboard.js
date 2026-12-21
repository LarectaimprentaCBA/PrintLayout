// Puente con el portapapeles de Windows (ver electron/clipboard.cjs).
//   · Ctrl+C en la app  → la imagen también queda para pegar en otro programa.
//   · Ctrl+V            → entra una foto o un archivo copiado en otro lado.

const LADO_MAX = 5000;
let escribiendo = Promise.resolve();

const api = () => (typeof window !== 'undefined' ? window.printlayout?.clipboard : null);

/** PURO. ¿Es un archivo que la app sabe abrir (imagen, HEIC o PDF)? */
export function esImagenOPdf(file) {
  const tipo = String(file?.type || '').toLowerCase();
  return tipo.startsWith('image/') || tipo === 'application/pdf'
    || /\.(jpe?g|png|webp|gif|bmp|tiff?|heic|heif|pdf)$/i.test(file?.name || '');
}

/** Imágenes y PDF que trae un evento 'paste'. Hay que llamarla ENSEGUIDA (después se vacía). */
export function pastedFiles(e) {
  return Array.from(e?.clipboardData?.files || []).filter(esImagenOPdf).map((f) => (
    // Lo copiado de una página o una captura llega siempre como "image.png".
    /^image\.\w+$/i.test(f.name) ? new File([f], f.name.replace(/^image/i, 'Imagen pegada'), { type: f.type }) : f
  ));
}

/**
 * PURO. Tamaño en píxeles y lugar de cada parte al juntar lo copiado en una sola
 * imagen. partes = [{ image, box: { x, y, w, h, rot } | null }] (mm). Se usa la
 * resolución de la parte más fina, sin pasar de `max` px de lado.
 */
export function compositePlan(partes, max = LADO_MAX) {
  const cajas = partes.map(({ image, box }) => {
    const W = Math.max(1, Number(image?.width) || 1);
    const H = Math.max(1, Number(image?.height) || 1);
    return box ? { x: box.x || 0, y: box.y || 0, w: box.w, h: box.h, rot: box.rot || 0, W, H }
      : { x: 0, y: 0, w: W, h: H, rot: 0, W, H };
  });
  const x0 = Math.min(...cajas.map((c) => c.x));
  const y0 = Math.min(...cajas.map((c) => c.y));
  const ancho = Math.max(...cajas.map((c) => c.x + c.w)) - x0;
  const alto = Math.max(...cajas.map((c) => c.y + c.h)) - y0;
  const fino = Math.max(...cajas.map((c) => {
    const deLado = c.rot === 90 || c.rot === 270;
    return Math.max((deLado ? c.H : c.W) / c.w, (deLado ? c.W : c.H) / c.h);
  }));
  const k = Math.min(fino, max / Math.max(ancho, alto));
  return {
    width: Math.max(1, Math.round(ancho * k)),
    height: Math.max(1, Math.round(alto * k)),
    partes: cajas.map((c) => ({ x: (c.x - x0) * k, y: (c.y - y0) * k, w: c.w * k, h: c.h * k, rot: c.rot })),
  };
}

function cargar(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('no se pudo leer la imagen'));
    im.src = src;
  });
}

async function escribir(partes) {
  const plan = compositePlan(partes);
  const c = document.createElement('canvas');
  c.width = plan.width; c.height = plan.height;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  // Fondo blanco: varios programas pegan lo transparente como NEGRO.
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < partes.length; i++) {
    const p = plan.partes[i];
    const im = await cargar(partes[i].image.dataUrl);
    const deLado = p.rot === 90 || p.rot === 270;
    g.save();
    g.translate(p.x + p.w / 2, p.y + p.h / 2);
    g.rotate((p.rot * Math.PI) / 180);
    const w = deLado ? p.h : p.w;
    const h = deLado ? p.w : p.h;
    g.drawImage(im, -w / 2, -h / 2, w, h);
    g.restore();
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('no se pudo armar la imagen');
  const r = await api().writeImage(new Uint8Array(await blob.arrayBuffer()));
  if (!r?.ok) throw new Error(r?.error || 'Windows no aceptó la imagen');
}

/** Deja lo copiado también en Windows. Devuelve si pudo (nunca tira error). */
export function copyToSystem(partes) {
  if (!api() || !partes?.length) return Promise.resolve(false);
  const p = escribir(partes).then(() => true, (err) => { console.warn('No se pudo copiar a Windows:', err); return false; });
  escribiendo = p;
  return p;
}

/** ¿Lo que hay ahora en Windows es lo último que se copió desde la app? */
export async function isOwnClipboard() {
  if (!api()) return false;
  await escribiendo; // copiar y pegar muy seguido
  try { return !!(await api().isOwn()); } catch { return false; }
}

/** Pegar desde un botón: hace lo mismo que Ctrl+V. */
export function pasteFromButton() {
  api()?.paste();
}
