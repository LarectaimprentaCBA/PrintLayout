// PDF protegido al IMPORTARLO (a una plantilla, a la hoja en blanco, a "Editar
// PDF", stickers...).
//
// - Contraseña de DUEÑO (se abre sin pedir clave pero trae restricciones, típico
//   de Canva o de un PDF "no imprimir"): se ve bien, pero pdf-lib no lo puede
//   usar y al imprimir la hoja saldría sin el diseño. Se lo destraba UNA vez
//   (MuPDF, ver python/unlock_pdf.py) y la app trabaja con esa copia: después
//   se imprime, se edita y sale en vectores como cualquier otro. El archivo del
//   cliente en el disco no se toca.
// - Contraseña para ABRIRLO: no se puede usar; se avisa claro (código
//   PDF_CON_CLAVE) en vez de fallar más adelante con un mensaje raro.
// - Sin protección: los bytes vuelven tal cual (sin llamar a nada).
// Si no se puede destrabar (sin Python, error), quedan los bytes de siempre: al
// imprimir avisa PDF_ILEGIBLE como hasta ahora.

const ENCRYPT = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74]; // "/Encrypt"

/** ¿El PDF trae la marca de protección (/Encrypt en el trailer)? Rápido, sin abrirlo. */
export function looksEncrypted(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const n = ENCRYPT.length;
  outer: for (let i = 0; i + n <= b.length; i++) {
    if (b[i] !== 0x2f) continue;
    for (let k = 1; k < n; k++) if (b[i + k] !== ENCRYPT[k]) continue outer;
    // "/EncryptMetadata" (dentro del diccionario de cifrado) también empieza
    // así; cuenta igual: si está, el PDF está cifrado.
    return true;
  }
  return false;
}

function errorConClave(nombre) {
  const quien = nombre ? `"${nombre}"` : 'El PDF';
  const err = new Error(`${quien} pide contraseña para abrirse: así no se puede usar. Pedí el PDF sin contraseña (o abrilo con la clave y guardalo de nuevo sin ella).`);
  err.code = 'PDF_CON_CLAVE';
  return err;
}

/**
 * Los bytes listos para usar en la app.
 *   → { bytes, unlocked }   unlocked = true si se usó la copia destrabada.
 * Tira un error con code 'PDF_CON_CLAVE' si el PDF pide contraseña para abrirse.
 * `unlock` = (bytes) => respuesta de 'pdf:unlock' (por defecto, la de Electron).
 */
export async function usablePdfBytes(bytes, { name = '', unlock = null } = {}) {
  const original = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!looksEncrypted(original)) return { bytes: original, unlocked: false };
  const destrabar = unlock
    ?? (typeof window !== 'undefined' && window.printlayout?.pdf?.unlock ? window.printlayout.pdf.unlock : null);
  if (!destrabar) return { bytes: original, unlocked: false };
  let res;
  try {
    res = await destrabar(original);
  } catch (err) {
    console.warn('No se pudo destrabar el PDF:', err);
    return { bytes: original, unlocked: false };
  }
  if (res?.code === 'NEEDS_PASSWORD') throw errorConClave(name);
  if (res?.ok && res.unlocked && res.bytes) {
    const copia = new Uint8Array(res.bytes);
    if (copia.length > 0) return { bytes: copia, unlocked: true };
  }
  if (!res?.ok) console.warn('No se pudo destrabar el PDF:', res?.error);
  return { bytes: original, unlocked: false };
}

// El mismo archivo elegido se lee y destraba UNA sola vez aunque lo pidan varias
// partes (la hoja en blanco primero busca las piezas y después lee las páginas).
const porArchivo = new WeakMap();

/** Bytes de un archivo PDF elegido (File / Blob), ya destrabado si hacía falta. */
export function pdfFileBytes(file, opts = {}) {
  if (file && typeof file === 'object' && porArchivo.has(file)) return porArchivo.get(file);
  const p = (async () => {
    const leidos = new Uint8Array(await file.arrayBuffer());
    const { bytes } = await usablePdfBytes(leidos, { name: file?.name || '', ...opts });
    return bytes;
  })();
  if (file && typeof file === 'object') porArchivo.set(file, p);
  return p;
}
