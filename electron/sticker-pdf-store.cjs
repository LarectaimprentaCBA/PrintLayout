const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// PDF de stickers del cliente: el archivo (pueden ser 50 MB o más) se guarda
// APARTE, en userData/sticker-pdfs/<id>.pdf, y la plantilla del trabajo solo
// lleva `stickers.pdfId`. Si viajara adentro de la plantilla, cada guardado de
// las pestañas abiertas reescribiría decenas de MB y la app se arrastraría.
//
// Los .pljob que se guardan a un archivo (para llevar a otra PC) sí llevan el
// PDF adentro (`stickers.pdfBase64`): se mete al guardar y se saca al abrir.

const DIRNAME = 'sticker-pdfs';
const ID_OK = /^[a-f0-9]{40}$/;
const PURGA_DIAS = 7;

function getDir() {
  const dir = path.join(app.getPath('userData'), DIRNAME);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function pathOf(id) {
  if (!ID_OK.test(String(id || ''))) return null;
  return path.join(getDir(), `${id}.pdf`);
}

function has(id) {
  const p = pathOf(id);
  return !!p && fs.existsSync(p);
}

/** Guarda el PDF (si ya estaba, no lo reescribe). Devuelve su id. */
function store(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const id = crypto.createHash('sha1').update(buf).digest('hex');
  const p = pathOf(id);
  if (!fs.existsSync(p) || fs.statSync(p).size !== buf.length) {
    const tmp = `${p}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, p);
  } else {
    // "Se usó hoy": corre la fecha para que la limpieza no lo toque.
    try { const ahora = new Date(); fs.utimesSync(p, ahora, ahora); } catch {}
  }
  return id;
}

function read(id) {
  const p = pathOf(id);
  if (!p || !fs.existsSync(p)) return null;
  return fs.readFileSync(p);
}

/** Para guardar a un archivo: devuelve el trabajo con el PDF adentro. */
function embedInJob(payload) {
  const st = payload?.template?.stickers;
  if (!st || !st.pdfId || st.pdfBase64) return payload;
  const buf = read(st.pdfId);
  if (!buf) throw new Error('No se encuentra el PDF de stickers de este trabajo.');
  return {
    ...payload,
    template: { ...payload.template, stickers: { ...st, pdfBase64: buf.toString('base64') } },
  };
}

/** Al abrir un archivo: saca el PDF de adentro del trabajo y deja solo el id. */
function extractFromJob(job) {
  const st = job?.template?.stickers;
  if (!st || typeof st.pdfBase64 !== 'string') return job;
  const id = store(Buffer.from(st.pdfBase64, 'base64'));
  const { pdfBase64, ...resto } = st;
  return { ...job, template: { ...job.template, stickers: { ...resto, pdfId: id } } };
}

/**
 * Limpieza: borra los PDF que ya no usa ninguna pestaña abierta ni ningún
 * trabajo guardado, si además llevan más de PURGA_DIAS sin usarse.
 * `archivosConReferencias`: rutas de JSON donde buscar ids en uso.
 */
function purge(archivosConReferencias = []) {
  try {
    const dir = getDir();
    const enUso = new Set();
    for (const f of archivosConReferencias) {
      try {
        const raw = fs.readFileSync(f, 'utf-8');
        for (const m of raw.matchAll(/"pdfId"\s*:\s*"([a-f0-9]{40})"/g)) enUso.add(m[1]);
      } catch {}
    }
    const limite = Date.now() - PURGA_DIAS * 24 * 3600 * 1000;
    let borrados = 0;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const id = name.replace(/\.pdf(\.tmp)?$/, '');
      if (enUso.has(id)) continue;
      try {
        if (fs.statSync(full).mtimeMs < limite) { fs.unlinkSync(full); borrados++; }
      } catch {}
    }
    return borrados;
  } catch {
    return 0;
  }
}

module.exports = { getDir, pathOf, has, store, read, embedInJob, extractFromJob, purge };
