// Corte BASE por plancha (pedidos de la web): asegura que exista
// <cortesDir>/<planchaId>.plt en la carpeta del server QR. Si ya está y se armó
// con los mismos parámetros, NO lo regenera (el plotter puede estar sirviéndolo).
// Si falta o cambió algo, lo genera desde los `cortes` de la plancha.
//
// CANDADO por plancha: dos pedidos de la misma vuelta (p. ej. dos pedidos de
// tarjetas, misma plancha "tarjetas-web") llamaban a la vez y los dos
// regeneraban el mismo .plt al mismo tiempo (uno podía leer un archivo a medio
// escribir). Ahora hay UNA promesa en curso por plancha: el que llega segundo
// espera al primero y después mira la firma (normalmente ya está → `existed`).
// Planchas distintas no se esperan entre sí.
//
// Todo lo de afuera viene inyectado (config, python, fs) → se prueba en node.

const path = require('node:path');
const crypto = require('node:crypto');

function crearEnsureBaseCut({ getConfig, runPython, fs = require('node:fs') }) {
  const enCurso = new Map(); // planchaId → promesa

  async function generar(planchaId, payload) {
    if (!Array.isArray(payload?.cortes) || payload.cortes.length === 0) {
      return { ok: false, error: 'La plancha no tiene cortes.' };
    }
    const cfg = getConfig();
    const dir = (cfg && cfg.cortesDir ? String(cfg.cortesDir) : '').trim();
    if (!dir) return { ok: false, error: 'No hay carpeta de cortes configurada.' };
    const outPath = path.join(dir, `${planchaId}.plt`);
    // Firma de los parámetros que definen el corte. Si el .plt ya existe pero se
    // generó con OTROS parámetros (típico: cambió el margen de marcas de 10 a 25),
    // hay que REGENERARLO, sino el corte servido por QR no coincide con las marcas
    // impresas. El nombre del .plt es fijo (= texto del QR) y no se puede versionar,
    // así que la firma va en un sidecar <planchaId>.plt.json (el server QR
    // resuelve por nombre exacto, nunca pide el .json → es inofensivo).
    const sigPath = `${outPath}.json`;
    const sig = crypto.createHash('md5').update(JSON.stringify({
      m: payload.markMarginMm,
      w: payload.pageWidthMm,
      h: payload.pageHeightMm,
      b: payload.bladeOffsetMm,
      // Tipo de marca (L/círculo): si cambia, hay que REGENERAR el .plt para que
      // coincida con lo impreso (sino el cabezal busca el tipo equivocado).
      mt: payload.markType,
      c: payload.cortes,
    })).digest('hex');
    if (fs.existsSync(outPath)) {
      let prevSig = null;
      try { prevSig = JSON.parse(fs.readFileSync(sigPath, 'utf8')).sig; } catch { /* sin sidecar → regenerar */ }
      if (prevSig === sig) return { ok: true, existed: true, path: outPath };
    }
    const stdin = JSON.stringify({
      cortes: payload.cortes,
      pageWidthMm: payload.pageWidthMm,
      pageHeightMm: payload.pageHeightMm,
      markMarginMm: payload.markMarginMm,
      bladeOffsetMm: payload.bladeOffsetMm,
      markType: payload.markType,
      outPath,
    });
    const { stdout } = await runPython('send_to_plotter.py', { stdin });
    let result;
    try {
      result = JSON.parse(String(stdout).trim());
    } catch (e) {
      return { ok: false, error: `Salida inválida del sender: ${e.message}` };
    }
    if (result && result.ok) {
      try { fs.writeFileSync(sigPath, JSON.stringify({ sig, markMarginMm: payload.markMarginMm })); } catch { /* best-effort */ }
    }
    return { ...result, existed: false };
  }

  return async function ensureBaseCut(payload) {
    const planchaId = String(payload?.planchaId || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!planchaId) return { ok: false, error: 'planchaId inválido.' };
    const previa = enCurso.get(planchaId) || Promise.resolve();
    const esta = previa.catch(() => {}).then(() => generar(planchaId, payload))
      .catch((err) => ({ ok: false, error: err.message }));
    enCurso.set(planchaId, esta);
    try {
      return await esta;
    } finally {
      if (enCurso.get(planchaId) === esta) enCurso.delete(planchaId);
    }
  };
}

module.exports = { crearEnsureBaseCut };
