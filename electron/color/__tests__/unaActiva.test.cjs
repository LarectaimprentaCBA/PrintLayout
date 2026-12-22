// Una sola corrección ACTIVA por impresora, y todas las PC de acuerdo en cuál.
//
// El problema (auditoría G8.1): en la PC A se hace una calibración nueva para la
// Ricoh .198 y se activa. En esa PC la vieja queda apagada, pero ese "apagado"
// nunca se subía. Las demás PC, al bajar, recibían la nueva ACTIVA y se quedaban
// con la vieja también ACTIVA: dos activas para la misma impresora, y al imprimir
// ganaba la primera de la lista = la VIEJA.
//
// Simula varias PC (cada una con su carpeta de datos temporal) contra un "GitHub"
// de mentira en memoria. No toca la red ni los datos reales.
//
// Corre con: npx electron electron/color/__tests__/unaActiva.test.cjs

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-unaactiva-'));
const carpetaDe = (pc) => { const d = path.join(raiz, pc); fs.mkdirSync(d, { recursive: true }); return d; };
// Cada PC tiene su propio color-calibrations.json: el almacén lee la ruta cada vez.
const enPC = (pc) => app.setPath('userData', carpetaDe(pc));
enPC('A');

const store = require('../store.cjs');
const { hashCalibrationContent, toShared } = require('../sync.cjs');
const { cambiarActiva, pullCalibraciones } = require('../sincronizar.cjs');

let pass = 0, fail = 0;
const ok = (c, n, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ── "GitHub" de mentira: manifest + un archivo por calibración ──────────────
const remoto = { manifest: [], files: new Map() };
function hacerSync(conToken) {
  return {
    hasToken: () => conToken,
    async push(cal) {
      const shared = toShared(cal);
      const hash = hashCalibrationContent(shared);
      remoto.files.set(cal.id, JSON.parse(JSON.stringify(shared)));
      const entry = { id: cal.id, correctIp: shared.correctIp, hash, updatedAt: shared.updatedAt, active: shared.active, file: `calibraciones/${cal.id}.json` };
      const i = remoto.manifest.findIndex((e) => e.id === cal.id);
      if (i >= 0) remoto.manifest[i] = entry; else remoto.manifest.push(entry);
      return { ok: true, hash, updatedAt: shared.updatedAt };
    },
    async getRemote() { return { exists: true, calibraciones: JSON.parse(JSON.stringify(remoto.manifest)) }; },
    async pull(id) { const f = remoto.files.get(id); return f ? JSON.parse(JSON.stringify(f)) : null; },
  };
}
const syncConToken = hacerSync(true);
const syncSinToken = hacerSync(false);

const IP_198 = '192.168.100.198';
const IP_127 = '192.168.100.127';
const lut = (S, v) => Array.from({ length: S * S * S * 3 }, () => v);

function nueva(id, ip, v, extra = {}) {
  return {
    id, engineVersion: 1,
    correctPrinter: { ip, queue: 'RICOH MP C8003 PCL 6_1 NVA' },
    referencePrinter: { ip: IP_127, queue: 'RICOH MP C8003 PCL 6' },
    paperName: '90gr', lutSize: 3, lut: lut(3, v), active: false, ...extra,
  };
}
// Lo que hace el asistente: guardar + activar (+ compartir con el botón).
async function crearYActivar(cal, sync) {
  store.save({ ...cal, active: true });
  const { subida } = await cambiarActiva({ store, sync, id: cal.id, active: true });
  await subida;
}
async function compartir(id) {
  const r = await syncConToken.push(store.get(id));
  store.markShared(id, r.updatedAt, r.hash);
}
const activasDe = (ip) => store.list().filter((c) => c.active && c.correctPrinter && c.correctPrinter.ip === ip).map((c) => c.id);
const resuelta = (ip) => (store.getActiveForIp(ip, 'RICOH MP C8003 PCL 6_1 NVA') || {}).id || null;

(async () => {
  // ── 1) Arranque: la PC A calibra la .198 y la comparte; la B la baja ──────
  console.log('\n1) Calibración vieja compartida');
  enPC('A');
  await crearYActivar(nueva('cal-vieja', IP_198, 0.1), syncConToken);
  await compartir('cal-vieja');
  enPC('B');
  await pullCalibraciones({ store, sync: syncSinToken });
  ok(resuelta(IP_198) === 'cal-vieja', 'la PC B usa la vieja', resuelta(IP_198));

  // ── 2) La PC A hace una nueva para la misma impresora ─────────────────────
  console.log('\n2) Nueva calibración para la misma impresora (PC A)');
  await espera(15);
  enPC('A');
  await crearYActivar(nueva('cal-nueva', IP_198, 0.2), syncConToken);
  await compartir('cal-nueva');
  ok(activasDe(IP_198).join() === 'cal-nueva', 'en la PC A queda una sola activa', activasDe(IP_198).join());
  const entVieja = remoto.manifest.find((e) => e.id === 'cal-vieja');
  ok(entVieja && entVieja.active === false, 'el apagado de la vieja se sube a las demás PC', JSON.stringify(entVieja));

  // ── 3) La PC B baja: tiene que quedar UNA activa y ser la nueva ───────────
  console.log('\n3) La PC B baja los cambios');
  enPC('B');
  await pullCalibraciones({ store, sync: syncSinToken });
  ok(activasDe(IP_198).length === 1, 'la PC B tiene UNA sola activa para la .198', activasDe(IP_198).join());
  ok(resuelta(IP_198) === 'cal-nueva', 'y al imprimir usa la NUEVA', resuelta(IP_198));

  // ── 4) Lo que ya quedó mal subido (dos activas en el manifest) se arregla ──
  // Una PC con la versión vieja sube la nueva activa sin apagar la vieja.
  console.log('\n4) Manifest con dos activas para la misma impresora (versión vieja)');
  await espera(15);
  enPC('A');
  store.save({ ...store.get('cal-vieja'), active: true, updatedAt: new Date(Date.now() - 60000).toISOString() });
  await compartir('cal-vieja'); // vieja ACTIVA, con fecha de hace un minuto
  await espera(15);
  store.save({ ...nueva('cal-otra', IP_198, 0.3), active: true });
  await compartir('cal-otra'); // la más nueva, también ACTIVA
  const activasRemoto = remoto.manifest.filter((e) => e.active && e.correctIp === IP_198).map((e) => e.id);
  ok(activasRemoto.length >= 2, '(preparación) el manifest quedó con varias activas', activasRemoto.join());

  enPC('C'); // PC recién instalada
  await pullCalibraciones({ store, sync: syncSinToken });
  ok(activasDe(IP_198).join() === 'cal-otra', 'una PC nueva se queda solo con la más nueva', activasDe(IP_198).join());
  enPC('B');
  await pullCalibraciones({ store, sync: syncSinToken });
  ok(activasDe(IP_198).join() === 'cal-otra', 'la PC B llega a la MISMA', activasDe(IP_198).join());
  ok(resuelta(IP_198) === 'cal-otra', 'y la usa al imprimir', resuelta(IP_198));

  // ── 5) Elección hecha a mano en esta PC: un pull sin novedades no la pisa ─
  console.log('\n5) Lo que eligió el usuario en esta PC se respeta');
  await espera(15);
  enPC('B');
  await cambiarActiva({ store, sync: syncSinToken, id: 'cal-nueva', active: true }); // sin token: solo local
  ok(activasDe(IP_198).join() === 'cal-nueva', 'activar a mano deja una sola', activasDe(IP_198).join());
  await pullCalibraciones({ store, sync: syncSinToken });
  ok(activasDe(IP_198).join() === 'cal-nueva', 'un pull sin novedades no la cambia', activasDe(IP_198).join());

  // ...pero si después llega una más nueva para esa impresora, gana la nueva.
  await espera(15);
  enPC('A');
  await crearYActivar(nueva('cal-ultima', IP_198, 0.4), syncConToken);
  await compartir('cal-ultima');
  for (const pc of ['A', 'B', 'C']) {
    enPC(pc);
    await pullCalibraciones({ store, sync: syncSinToken });
    ok(activasDe(IP_198).join() === 'cal-ultima', `PC ${pc}: queda solo la última`, activasDe(IP_198).join());
  }

  // ── 6) Otras impresoras no se tocan ───────────────────────────────────────
  console.log('\n6) Una activa de OTRA impresora sigue activa');
  enPC('A');
  await crearYActivar({ ...nueva('cal-127', IP_127, 0.5), correctPrinter: { ip: IP_127, queue: 'RICOH MP C8003 PCL 6' } }, syncConToken);
  await compartir('cal-127');
  ok((store.get('cal-ultima') || {}).active === true, 'activar la de la .127 no apaga la de la .198');
  enPC('B');
  await pullCalibraciones({ store, sync: syncSinToken });
  ok(activasDe(IP_127).join() === 'cal-127' && activasDe(IP_198).join() === 'cal-ultima',
    'la PC B tiene una por impresora', `${activasDe(IP_127).join()} / ${activasDe(IP_198).join()}`);

  // ── 7) Misma cola con otra IP (la Epson cambió de IP): es la misma impresora
  console.log('\n7) Misma cola, IP distinta = misma impresora');
  enPC('D');
  const COLA = 'SC-T3100X Series(Network)';
  store.save({ ...nueva('cal-epson-ip-vieja', '192.168.100.25', 0.1), correctPrinter: { ip: '192.168.100.25', queue: COLA } });
  store.setActive('cal-epson-ip-vieja', true);
  await espera(15);
  store.save({ ...nueva('cal-epson-ip-nueva', '192.168.100.106', 0.2), correctPrinter: { ip: '192.168.100.106', queue: COLA } });
  store.setActive('cal-epson-ip-nueva', true);
  const activasCola = store.list().filter((c) => c.active).map((c) => c.id);
  ok(activasCola.join() === 'cal-epson-ip-nueva', 'activar la nueva apaga la de la IP vieja', activasCola.join());

  // ── 8) Datos que ya quedaron con dos activas en disco: se elige igual ────
  console.log('\n8) Archivo con dos activas (de antes del arreglo)');
  enPC('E');
  const vieja = { ...nueva('dup-vieja', IP_198, 0.1), active: true, updatedAt: '2026-01-01T00:00:00.000Z' };
  const nuevaDup = { ...nueva('dup-nueva', IP_198, 0.2), active: true, updatedAt: '2026-06-01T00:00:00.000Z' };
  store.writeAll({ version: 1, calibrations: [vieja, nuevaDup], manualIp: {}, manualPrinter: {}, backups: [] });
  ok(resuelta(IP_198) === 'dup-nueva', 'al imprimir gana la más nueva, no la primera de la lista', resuelta(IP_198));
  store.writeAll({ version: 1, calibrations: [nuevaDup, vieja], manualIp: {}, manualPrinter: {}, backups: [] });
  ok(resuelta(IP_198) === 'dup-nueva', 'y da lo mismo el orden', resuelta(IP_198));

  try { fs.rmSync(raiz, { recursive: true, force: true }); } catch { /* nada */ }
  console.log(`\nunaActiva: ${pass} OK, ${fail} fallas`);
  app.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); app.exit(1); });
