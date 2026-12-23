// Ventanas de elegir archivo con CARPETA INICIAL (pedido de Mariano,
// 2026-12-23): carga fotos desde Descargas y guarda en otra carpeta casi al
// mismo tiempo, y como todas las ventanas compartían la "última carpeta" de
// Windows tenía que buscar la ruta cada vez.
//
// Las <input type="file"> no aceptan carpeta inicial. En vez de cambiar las ~26
// que hay en la pantalla, se intercepta su clic (también el .click() que hacen
// los botones "+ Cargar", etc.): se abre la ventana del main (files:pick), que
// recuerda la última carpeta de cada tipo, se arman objetos File iguales a los
// de siempre (nombre, tipo, fecha, bytes) leyendo de a UN archivo por mensaje,
// se ponen en la misma <input> y se dispara su "change": el MISMO manejador de
// siempre los recibe sin enterarse. Arrastrar y soltar no pasa por acá.
//
// Cada <input> puede decir qué memoria de carpeta usa con data-carpeta="..."
// (sin eso: "cargar"). data-ventana-nativa deja la ventana de siempre.
// Sin el puente de Electron (navegador, pruebas) no se instala nada.

const EXT_IMAGEN = ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg', 'avif', 'ico', 'heic', 'heif'];
const EXT_JPEG = ['jpg', 'jpeg', 'jpe', 'jfif'];
const EXT_POR_MIME = {
  'image/jpeg': EXT_JPEG,
  'image/jpg': EXT_JPEG,
  'image/pjpeg': EXT_JPEG,
  'image/png': ['png'],
  'image/apng': ['apng'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'image/avif': ['avif'],
  'image/bmp': ['bmp'],
  'image/tiff': ['tif', 'tiff'],
  'image/svg+xml': ['svg'],
  'image/heic': ['heic'],
  'image/heif': ['heif'],
  'image/heic-sequence': ['heic'],
  'image/heif-sequence': ['heif'],
  'application/pdf': ['pdf'],
  'text/plain': ['txt'],
  'application/json': ['json'],
};

// accept="image/jpeg,.heic,application/pdf" → [{ name, extensions }] para la
// ventana de Windows (el main le agrega "Todos los archivos" al final, como la
// ventana de Chromium). Sin accept (o algo que no se reconoce) → [] = todos.
export function filtrosDeAccept(accept) {
  const exts = [];
  const sumar = (lista) => { for (const e of lista) if (!exts.includes(e)) exts.push(e); };
  for (const crudo of String(accept || '').split(',')) {
    const t = crudo.trim().toLowerCase();
    if (!t) continue;
    if (t.startsWith('.')) {
      const e = t.slice(1);
      if (/^[a-z0-9]{1,10}$/.test(e)) sumar([e]);
    } else if (t === 'image/*') {
      sumar(EXT_IMAGEN);
    } else if (EXT_POR_MIME[t]) {
      sumar(EXT_POR_MIME[t]);
    }
  }
  if (!exts.length) return [];
  const hayPdf = exts.includes('pdf');
  const hayImg = exts.some((e) => EXT_IMAGEN.includes(e));
  const otros = exts.filter((e) => e !== 'pdf' && !EXT_IMAGEN.includes(e));
  let name;
  if (otros.length) name = `Archivos ${exts.map((e) => `.${e}`).join(' ')}`;
  else if (hayImg && hayPdf) name = 'Imágenes y PDF';
  else if (hayPdf) name = 'PDF';
  else name = 'Imágenes';
  return [{ name, extensions: exts }];
}

// File igual al que daba la <input>: mismo nombre, tipo, fecha y bytes.
export function armarFile(info, bytes) {
  return new File([bytes], info.name, { type: info.type || '', lastModified: info.lastModified });
}

// Lee los archivos elegidos de a `tanda` por vez (un mensaje por archivo: 50
// fotos de 10 MB no viajan en un solo mensaje gigante). Conserva el orden.
export async function leerArchivos(archivos, leer, { tanda = 2 } = {}) {
  const files = new Array(archivos.length).fill(null);
  const fallidos = [];
  for (let i = 0; i < archivos.length; i += tanda) {
    const grupo = archivos.slice(i, i + tanda);
    await Promise.all(grupo.map(async (info, j) => {
      try {
        const bytes = await leer(info.path);
        files[i + j] = armarFile(info, bytes);
      } catch (err) {
        fallidos.push({ name: info.name, motivo: (err && err.message) || 'no se pudo leer' });
      }
    }));
  }
  return { files: files.filter(Boolean), fallidos };
}

function ponerArchivosConDataTransfer(input, files) {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
}

function esInputArchivo(el) {
  return !!el && String(el.tagName || '').toUpperCase() === 'INPUT'
    && String(el.type || '').toLowerCase() === 'file';
}

/**
 * Elige con la ventana del main y entrega los File a la <input> (dispara
 * "input" y "change" como la ventana de siempre). Exportada para las pruebas.
 * @returns {Promise<'cancelado'|'entregado'|'error'>}
 */
export async function elegirParaInput(input, {
  api, ponerArchivos = ponerArchivosConDataTransfer, avisar = () => {}, crearEvento = (tipo) => new Event(tipo, { bubbles: true }),
  ocupar = () => () => {},
} = {}) {
  let r;
  try {
    r = await api.pick({
      kind: (input.dataset && input.dataset.carpeta) || 'cargar',
      filtros: filtrosDeAccept(input.accept),
      multiple: !!input.multiple,
    });
  } catch (err) {
    r = { ok: false, error: (err && err.message) || String(err) };
  }
  if (!r || r.canceled) return 'cancelado';
  if (!r.ok || !Array.isArray(r.archivos)) {
    avisar(`No se pudo abrir la ventana para elegir archivos: ${(r && r.error) || 'error'}`);
    return 'error';
  }
  const listo = ocupar();
  let leidos;
  try {
    leidos = await leerArchivos(r.archivos, api.read);
  } finally {
    listo();
  }
  if (leidos.fallidos.length) {
    const lista = leidos.fallidos.slice(0, 8).map((f) => `• ${f.name}: ${f.motivo}`).join('\n');
    const mas = leidos.fallidos.length > 8 ? `\n… y ${leidos.fallidos.length - 8} más` : '';
    avisar(`No se ${leidos.fallidos.length === 1 ? 'pudo' : 'pudieron'} leer ${leidos.fallidos.length} archivo${leidos.fallidos.length === 1 ? '' : 's'}:\n${lista}${mas}`);
  }
  if (!leidos.files.length) return 'error';
  ponerArchivos(input, leidos.files);
  input.dispatchEvent(crearEvento('input'));
  input.dispatchEvent(crearEvento('change'));
  return 'entregado';
}

/**
 * Instala la intercepción en el documento. Devuelve la función para sacarla.
 * Sin window.printlayout.files (navegador, pruebas) no hace nada.
 */
export function instalarVentanasDeArchivos({
  doc = typeof document !== 'undefined' ? document : null,
  api = typeof window !== 'undefined' ? window.printlayout?.files : null,
  avisar = (msg) => { try { window.alert(msg); } catch (_) { console.error(msg); } },
  ...resto
} = {}) {
  if (!doc || !api || typeof api.pick !== 'function' || typeof api.read !== 'function') return () => {};
  let ocupado = false;
  const ocupar = () => {
    const raiz = doc.documentElement;
    const antes = raiz ? raiz.style.cursor : '';
    if (raiz) raiz.style.cursor = 'progress';
    return () => { if (raiz) raiz.style.cursor = antes; };
  };
  const alClic = (ev) => {
    const input = ev.target;
    if (!esInputArchivo(input)) return;
    if (input.disabled || input.webkitdirectory || input.hasAttribute('data-ventana-nativa')) return;
    // Sin esto se abriría también la ventana de siempre.
    ev.preventDefault();
    if (ocupado) return; // ya hay una ventana abierta
    ocupado = true;
    elegirParaInput(input, { api, avisar, ocupar, ...resto })
      .catch((err) => avisar(`No se pudieron cargar los archivos: ${(err && err.message) || err}`))
      .finally(() => { ocupado = false; });
  };
  doc.addEventListener('click', alClic, true);
  return () => doc.removeEventListener('click', alClic, true);
}
