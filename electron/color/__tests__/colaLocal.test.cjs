// Corrección de color: la cola de ESTA PC y la identificación de la impresora.
//
//  A) Sincronizar no tiene que borrar la cola/puerto de esta PC (auditoría,
//     extra del grupo 8): al bajar un cambio hecho en otra PC, la calibración
//     quedaba solo con la IP y se perdía cómo reconocer la impresora cuando le
//     cambia la IP (Epson) o cuál de sus colas es.
//  B) m8.12: asignar a mano una cola (WSD) de la Ricoh apagaba la corrección en
//     la OTRA cola de la misma Ricoh (la de IP).
//  C) M8.5: identificar la impresora tenía 900 ms y PowerShell tarda 600-700 en
//     arrancar: a veces salía sin corrección o avisaba un fallo que no era.
//
// No toca la red, ni impresoras, ni los datos reales (carpeta temporal).
// Corre con: npx electron electron/color/__tests__/colaLocal.test.cjs
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-colalocal-'));
app.setPath('userData', tmp);

const store = require('../store.cjs');
const printers = require('../printers.cjs');
const { hashCalibrationContent, toShared } = require('../sync.cjs');
const { pullCalibraciones } = require('../sincronizar.cjs');
const { calibracionParaImpresora, resolveColorApplier } = require('../../print-core.cjs');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const lut = (S) => Array.from({ length: S * S * S * 3 }, () => 0);

const IP = '192.168.100.198';
const COLA_IP = 'RICOH MP C8003 PCL 6_1 NVA';
const PUERTO_IP = 'IP_192.168.100.198';
const COLA_WSD = 'RICOH MP C8003 (WSD)';
const PUERTO_WSD = 'WSD-3f2a';

// "GitHub" de mentira, como en unaActiva.test.cjs.
const remoto = { manifest: [], files: new Map() };
const sync = {
  hasToken: () => false,
  async getRemote() { return { exists: true, calibraciones: JSON.parse(JSON.stringify(remoto.manifest)) }; },
  async pull(id) { const f = remoto.files.get(id); return f ? JSON.parse(JSON.stringify(f)) : null; },
};
function subir(cal) {
  const shared = toShared(cal);
  const hash = hashCalibrationContent(shared);
  remoto.files.set(cal.id, shared);
  const entry = { id: cal.id, correctIp: shared.correctIp, hash, updatedAt: shared.updatedAt, active: shared.active };
  const i = remoto.manifest.findIndex((e) => e.id === cal.id);
  if (i >= 0) remoto.manifest[i] = entry; else remoto.manifest.push(entry);
  return { hash, updatedAt: shared.updatedAt };
}

(async () => {
  console.log('\nA) Bajar un cambio de otra PC conserva la cola de esta PC');
  {
    store.save({
      id: 'cal-ricoh', engineVersion: 1,
      correctPrinter: { ip: IP, queue: COLA_IP, port: PUERTO_IP },
      referencePrinter: { ip: '192.168.100.127', queue: 'RICOH .127', port: 'IP_192.168.100.127' },
      paperName: '90gr', lutSize: 3, lut: lut(3), active: true,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const r = subir(store.get('cal-ricoh'));
    store.markShared('cal-ricoh', r.updatedAt, r.hash);
    // Otra PC la apaga (cambia la fecha y el contenido).
    subir({ ...store.get('cal-ricoh'), active: false, updatedAt: '2026-12-02T10:00:00.000Z' });
    const res = await pullCalibraciones({ store, sync });
    const cal = store.get('cal-ricoh');
    check('(preparación) el cambio de la otra PC entró', res.updated === 1 && cal.active === false, JSON.stringify(res));
    check('la IP es la que vino', cal.correctPrinter.ip === IP);
    check('conserva la cola de esta PC', cal.correctPrinter.queue === COLA_IP, JSON.stringify(cal.correctPrinter));
    check('conserva el puerto de esta PC', cal.correctPrinter.port === PUERTO_IP, JSON.stringify(cal.correctPrinter));
    check('y los de la impresora de referencia', cal.referencePrinter.queue === 'RICOH .127' && cal.referencePrinter.port === 'IP_192.168.100.127', JSON.stringify(cal.referencePrinter));
    check('no sube la cola (sigue siendo dato de esta PC)', !('queue' in remoto.files.get('cal-ricoh')) && !JSON.stringify(remoto.files.get('cal-ricoh')).includes(COLA_IP));

    // Una que es nueva en esta PC entra solo con la IP, como antes.
    subir({ id: 'cal-nueva', engineVersion: 1, correctPrinter: { ip: '192.168.100.50', queue: 'cola de otra PC' }, lutSize: 3, lut: lut(3), active: false, updatedAt: '2026-12-03T10:00:00.000Z' });
    await pullCalibraciones({ store, sync });
    const nueva = store.get('cal-nueva');
    check('una calibración nueva entra solo con la IP', nueva && nueva.correctPrinter.ip === '192.168.100.50' && !nueva.correctPrinter.queue, JSON.stringify(nueva && nueva.correctPrinter));

    // Con la cola conservada, la asignación manual por cola sigue encontrándola
    // aunque la IP guardada ya no coincida.
    store.setActive('cal-ricoh', true);
    store.setManualPrinter(COLA_IP, { ip: '192.168.100.9', queue: COLA_IP, port: PUERTO_IP });
    check('la cola asignada la encuentra por nombre de cola', (store.getActiveForQueue(COLA_IP) || {}).id === 'cal-ricoh');
    store.setManualPrinter(COLA_IP, null);
  }

  console.log('\nB) Ricoh con dos colas: asignar a mano la WSD no apaga la de IP');
  {
    store.setManualPrinter(COLA_WSD, { ip: IP, queue: COLA_WSD, port: PUERTO_WSD });
    check('la cola WSD (asignada a mano) corrige', (store.getActiveForQueue(COLA_WSD) || {}).id === 'cal-ricoh');
    check('la cola por IP (con la que se calibró) también',
      (store.getActiveForIp(IP, COLA_IP, PUERTO_IP) || {}).id === 'cal-ricoh');
    check('sin saber el puerto, igual (la calibración se hizo por esa cola)',
      (store.getActiveForIp(IP, COLA_IP) || {}).id === 'cal-ricoh');
    check('otra cola que sale por el mismo puerto que la asignada, también',
      (store.getActiveForIp(IP, 'RICOH PS', PUERTO_WSD) || {}).id === 'cal-ricoh');
    // Lo que el guardia sigue cuidando: otra máquina que tomó esa IP.
    check('una cola cualquiera con esa IP NO (puede ser otra máquina)',
      store.getActiveForIp(IP, 'Impresora del vecino', 'IP_192.168.100.198_vecino') === null);
    check('ni sin puerto', store.getActiveForIp(IP, 'Impresora del vecino') === null);
    store.setManualPrinter(COLA_WSD, null);
    check('sin asignación manual, la de IP corrige como siempre', (store.getActiveForIp(IP, 'Impresora del vecino') || {}).id === 'cal-ricoh');
  }

  console.log('\nC) Identificar la impresora a tiempo');
  {
    const original = printers.resolveOneQueue;
    let llamadas = [];
    const simular = (respuestas) => {
      llamadas = [];
      printers.resolveOneQueue = async (dev, manual, tope) => {
        llamadas.push(tope);
        return respuestas[Math.min(llamadas.length - 1, respuestas.length - 1)];
      };
    };
    printers._setCache(null);

    check('el tope ya no es 900 ms (deja margen a PowerShell)', printers.TOPE_UNA_COLA_MS >= 2000, String(printers.TOPE_UNA_COLA_MS));

    simular([{ ip: null, timedOut: true }, { ip: IP, timedOut: false }]);
    let r = await calibracionParaImpresora(COLA_IP);
    check('si la primera vez se pasa de tiempo, reintenta', llamadas.length === 2, String(llamadas.length));
    check('y con la segunda corrige', r.cal && r.cal.id === 'cal-ricoh' && !r.timedOut, JSON.stringify({ id: r.cal && r.cal.id, t: r.timedOut }));
    check('cada intento con el tope nuevo', llamadas.every((t) => t === printers.TOPE_UNA_COLA_MS), llamadas.join());

    simular([{ ip: null, timedOut: true }]);
    const a = await resolveColorApplier({ deviceName: COLA_IP, showDialog: false });
    check('si nunca contesta: no aplica', !a.applier);
    check('y lo dice como fallo (se avisa al imprimir)', a.colorStatus.state === 'fallo' && /identificar/.test(a.colorStatus.reason), JSON.stringify(a.colorStatus));
    check('no reintenta para siempre', llamadas.length === 2, String(llamadas.length));

    // Cola que el listado ya conoce sin IP (USB / Imprimir en PDF): ni pregunta.
    printers._setCache({ ok: true, printers: [{ name: 'Microsoft Print to PDF', ip: null, port: 'PORTPROMPT:' }, { name: COLA_IP, ip: IP, port: PUERTO_IP }] });
    simular([{ ip: null, timedOut: true }]);
    const b = await resolveColorApplier({ deviceName: 'Microsoft Print to PDF', showDialog: false });
    check('cola conocida sin IP: no lanza PowerShell', llamadas.length === 0, String(llamadas.length));
    check('y no avisa un fallo falso', b.colorStatus.state === 'no-corresponde', JSON.stringify(b.colorStatus));

    const c = await calibracionParaImpresora(COLA_IP);
    check('cola conocida con IP: sale de la caché', llamadas.length === 0 && c.cal && c.cal.id === 'cal-ricoh');

    printers.resolveOneQueue = original;
    printers._setCache(null);
  }

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
  console.log(`\ncolaLocal: ${pass} OK, ${fail} fallas`);
  app.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); app.exit(1); });
