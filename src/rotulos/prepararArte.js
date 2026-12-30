// Prepara el arte de UN tamaño de un rótulo al cargarlo (a mano o desde
// "Cargar carpeta") y le busca el recuadro del nombre. Parte de lienzo (solo
// corre en la pantalla); la matemática está en detectarRecuadro.js.
//
// Qué arregla al cargar, sin tocar cómo se arma ni cómo se imprime después:
//   - Arte VERTICAL (más alto que ancho): se gira para que entre en el rótulo, y
//     el recuadro del nombre queda girado igual (el rótulo se lee parado).
//   - Arte SIN SANGRADO (mide justo el corte): la app lo agrandaba para tapar el
//     milímetro de sangrado — en el chico, 29 % más grande y se perdía el 18 %
//     del ancho. Ahora queda a tamaño real y el sangrado se arma espejando el
//     borde.
// Si no hace falta tocarlo, el archivo queda tal cual (los mismos bytes).

import {
  PPM, SANGRADO_MM, TAMANOS, medidaDeTrabajo, formaDeImagen, detectarRecuadro, firmaDeArte, mapaDeArte,
} from './detectarRecuadro.js';
import { medirPlaca } from './placa.js';

function cargarImagen(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('no se pudo leer la imagen'));
    img.src = dataUrl;
  });
}

function lienzo(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// Gira la imagen `giro` grados (0/90/180/270, sentido de las agujas del reloj),
// píxel por píxel (sin suavizar). Devuelve un lienzo, o la imagen si giro = 0.
function girar(img, w, h, giro) {
  if (!giro) return img;
  const c = (giro === 180) ? lienzo(w, h) : lienzo(h, w);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  if (giro === 90) { ctx.translate(h, 0); ctx.rotate(Math.PI / 2); }
  else if (giro === 270) { ctx.translate(0, w); ctx.rotate(-Math.PI / 2); }
  else { ctx.translate(w, h); ctx.rotate(Math.PI); }
  ctx.drawImage(img, 0, 0);
  return c;
}

// Le agrega `bx`/`by` píxeles de sangrado por lado, espejando el borde.
function conSangradoEspejado(src, w, h, bx, by) {
  const c = lienzo(w + 2 * bx, h + 2 * by);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  // 3×3 copias: las de los costados van espejadas; la del medio, al final.
  for (const fila of [-1, 1, 0]) {
    for (const col of [-1, 1, 0]) {
      ctx.save();
      ctx.translate(bx + (col === 1 ? 2 * w : 0), by + (fila === 1 ? 2 * h : 0));
      ctx.scale(col === 0 ? 1 : -1, fila === 0 ? 1 : -1);
      ctx.drawImage(src, 0, 0);
      ctx.restore();
    }
  }
  return c;
}

// Imagen de trabajo: el arte como lo encuadra la app (cubre corte + sangrado,
// centrado), a PPM px por mm, sobre blanco (lo transparente sale blanco papel).
function imagenDeTrabajo(src, w, h, key) {
  const { W, H } = medidaDeTrabajo(key);
  const c = lienzo(W, H);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const k = Math.max(W / w, H / h);
  ctx.drawImage(src, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
  return { canvas: c, W, H, rgba: ctx.getImageData(0, 0, W, H).data };
}

function miniatura(canvas, ancho = 260) {
  const k = Math.min(1, ancho / canvas.width);
  const c = lienzo(canvas.width * k, canvas.height * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  try { return c.toDataURL('image/jpeg', 0.82); } catch { return null; }
}

// Prepara el arte de un tamaño.
//   dataUrl: la imagen tal como la eligió el operador
//   giro: 'auto' (gira sola la que viene vertical) | 0 | 90 | 180 | 270
//   ext: extensión del archivo original ('png' | 'jpg')
//   vertical: 'izq' | 'der' | null para decir cómo se lee (si no, se deduce)
//   sangrado: false = no agregarle sangrado (mirar un arte ya guardado tal cual)
//   conMapa: true = devolver también `mapa` (mapaDeArte), para comparar con otro
//            arte si el recuadro sigue cayendo en el mismo lugar
//   medirEn: una caja del nombre: devuelve también `placaEn`, la placa pintada que
//            hay debajo de ella (placa.js → medirPlaca), o null
// Devuelve:
//   { dataUrl, ext, wPx, hPx }  el arte que se guarda (el original si no se tocó)
//   giro, vertical              cómo quedó girado ('izq' | 'der' | null)
//   textBox, tipo, confianza, incluyeRecuadro   lo que encontró el buscador
//   cajaBuscador, placa         la caja sin llenar la placa, y la placa medida (o null)
//   notas: { girada, sangrado, rara }
//   thumb, firma
export async function prepararArte(dataUrl, key, { giro = 'auto', ext = 'png', vertical: verticalDado, sangrado: agregarSangrado = true, conMapa = false, medirEn = null } = {}) {
  const t = TAMANOS[key];
  if (!t) throw new Error(`tamaño desconocido: ${key}`);
  const img = await cargarImagen(dataUrl);
  const w0 = img.naturalWidth; const h0 = img.naturalHeight;
  const eraVertical = h0 > w0;
  const g = giro === 'auto' ? (eraVertical ? 270 : 0) : (((Number(giro) || 0) % 360) + 360) % 360;
  let src = girar(img, w0, h0, g);
  let w = (g === 90 || g === 270) ? h0 : w0;
  let h = (g === 90 || g === 270) ? w0 : h0;
  // El arte vertical girado se lee "parado": el nombre va girado con él.
  // (`verticalDado`: para volver a buscar el recuadro en un arte que ya se
  // guardó girado, donde ya no se sabe que era vertical.)
  const vertical = verticalDado !== undefined
    ? (verticalDado || null)
    : (eraVertical && g === 270 ? 'izq' : (eraVertical && g === 90 ? 'der' : null));

  const forma = formaDeImagen(w, h, key);
  let sangrado = false;
  if (agregarSangrado && forma.sinSangrado && !forma.rara) {
    const bx = Math.max(1, Math.round((w / t.cutW) * SANGRADO_MM));
    const by = Math.max(1, Math.round((h / t.cutH) * SANGRADO_MM));
    src = conSangradoEspejado(src, w, h, bx, by);
    w += 2 * bx; h += 2 * by;
    sangrado = true;
  }

  const tocado = g !== 0 || sangrado;
  const trabajo = imagenDeTrabajo(src, w, h, key);
  const hallado = detectarRecuadro(trabajo.rgba, trabajo.W, trabajo.H, key, { vertical });
  return {
    dataUrl: tocado ? src.toDataURL('image/png') : dataUrl,
    ext: tocado ? 'png' : String(ext || 'png').toLowerCase(),
    wPx: w,
    hPx: h,
    giro: g,
    vertical,
    textBox: hallado.textBox,
    tipo: hallado.tipo,
    confianza: hallado.confianza,
    incluyeRecuadro: hallado.incluyeRecuadro,
    cajaBuscador: hallado.cajaBuscador,
    placa: hallado.placa,
    placaEn: medirEn ? medirPlaca(trabajo.rgba, trabajo.W, trabajo.H, key, medirEn) : null,
    notas: { girada: g !== 0, sangrado, rara: forma.rara },
    thumb: miniatura(trabajo.canvas),
    firma: firmaDeArte(trabajo.rgba, trabajo.W, trabajo.H),
    mapa: conMapa ? mapaDeArte(trabajo.rgba, trabajo.W, trabajo.H) : null,
  };
}

export { PPM };
