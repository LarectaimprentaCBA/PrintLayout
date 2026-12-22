// Guardado en disco y plantillas compartidas (auditoría v0.1.242, M4.7–M4.9,
// M4.11 lado disco). Cubre:
//   M4.7  templates.json / paper-presets / open-tabs / calibraciones de color:
//         escritura atómica + .bak; un archivo roto NO se toma como lista vacía
//         que la próxima guardada pisa (se usa el .bak, o se aparta el roto).
//   M4.8  el hash de compartir cubre TODO lo que define la plantilla (fitMode,
//         cutId, pages, gridParams...), pero una plantilla sin esos campos da el
//         MISMO hash que antes, y la metadata no cuenta. El pull no re-descarga
//         si el contenido local ya es igual, y reemplaza entera la copia.
//   M4.9  el pull nunca borra una plantilla propia de esta PC por tener el
//         mismo nombre que una compartida: quedan las dos.
//   M4.11 guardar un .pljob es atómico: si falla, el archivo anterior queda.
// Todo en carpetas temporales y con un "repo" falso en memoria: sin red, sin
// tocar el userData real.
// Correr:  node electron/__tests__/templatesGuardado.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-tpl-guardado-'));

const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return { app: { getPath: () => TMP } };
  return origLoad.apply(this, arguments);
};
const templatesStore = require('../templates-store.cjs');
const paperPresetsStore = require('../paper-presets-store.cjs');
const openTabsStore = require('../open-tabs-store.cjs');
const colorStore = require('../color/store.cjs');
const { hashTemplateContent } = require('../templates-sync.cjs');
const { syncPullTemplates } = require('../templates-pull.cjs');
const { escribirTextoAtomico } = require('../json-safe.cjs');

// Los avisos de consola de los resguardos ensucian la salida: se juntan aparte.
const avisos = [];
console.error = (...a) => avisos.push(a.join(' '));
console.warn = (...a) => avisos.push(a.join(' '));

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const enTmp = (n) => path.join(TMP, n);
const apartados = (n) => fs.readdirSync(TMP).filter((f) => f.startsWith(`${n}.roto-`));

async function main() {
// ---------------------------------------------------------------------------
console.log('\nM4.7) templates.json');
{
  templatesStore.save({ id: 'a', name: 'A' });
  templatesStore.save({ id: 'b', name: 'B' });
  ok(!fs.existsSync(enTmp('templates.json.tmp')), 'no queda el .tmp');
  ok(fs.existsSync(enTmp('templates.json.bak')), 'el guardado anterior queda como .bak');

  // Corte de luz / disco: el principal queda roto.
  const roto = '[{"id":"a","name":"A"},{"id":"b","na';
  fs.writeFileSync(enTmp('templates.json'), roto, 'utf-8');
  const lista = templatesStore.list();
  ok(lista.length === 1 && lista[0].id === 'a', `principal roto → se usa el .bak (${lista.map((t) => t.id)})`);
  ok(fs.readFileSync(enTmp('templates.json'), 'utf-8') === roto, 'leer no toca el archivo roto');

  templatesStore.save({ name: 'C' });
  const despues = templatesStore.list().map((t) => t.name).sort().join(',');
  ok(despues === 'A,C', `guardar una nueva NO pisa con vacío: quedan ${despues}`);
  ok(apartados('templates.json').some((f) => fs.readFileSync(enTmp(f), 'utf-8') === roto),
    'el roto se apartó (.roto-<fecha>), no se tiró');

  // Principal y .bak rotos: arranca vacía pero el roto se conserva aparte.
  fs.writeFileSync(enTmp('templates.json'), '{roto1', 'utf-8');
  fs.writeFileSync(enTmp('templates.json.bak'), '{roto2', 'utf-8');
  ok(templatesStore.list().length === 0, 'todo roto → lista vacía (la app sigue andando)');
  templatesStore.save({ id: 'd', name: 'D' });
  ok(apartados('templates.json').some((f) => fs.readFileSync(enTmp(f), 'utf-8') === '{roto1'),
    'y al guardar el roto se aparta antes de escribir encima');
  ok(templatesStore.list().map((t) => t.id).join() === 'd', 'lo nuevo quedó guardado');

  // Falta el principal (corte entre los dos renombres): vuelve del .bak.
  templatesStore.save({ id: 'e', name: 'E' });
  fs.unlinkSync(enTmp('templates.json'));
  ok(templatesStore.list().map((t) => t.id).join() === 'd', 'sin principal → se recupera el .bak');

  // Un JSON sano pero que no es lista cuenta como roto (antes daba [] y se pisaba).
  fs.writeFileSync(enTmp('templates.json'), '{"no":"es lista"}', 'utf-8');
  ok(templatesStore.list().map((t) => t.id).join() === 'd', 'contenido con forma equivocada → .bak');
}

console.log('\nM4.7) paper-presets.json, open-tabs.json, color-calibrations.json');
{
  paperPresetsStore.save({ id: 'p1', label: 'SRA3', w: 320, h: 450 });
  paperPresetsStore.save({ id: 'p2', label: 'A3', w: 297, h: 420 });
  fs.writeFileSync(enTmp('paper-presets.json'), '[{"id":', 'utf-8');
  ok(paperPresetsStore.list().map((p) => p.id).join() === 'p1', 'papeles: roto → .bak');
  paperPresetsStore.save({ id: 'p3', label: 'X', w: 1, h: 1 });
  ok(paperPresetsStore.list().map((p) => p.id).join() === 'p1,p3', 'papeles: guardar no pisa con vacío');

  openTabsStore.save({ activeTabId: 't1', tabs: [{ id: 't1' }] });
  openTabsStore.save({ activeTabId: 't2', tabs: [{ id: 't1' }, { id: 't2' }] });
  fs.writeFileSync(enTmp('open-tabs.json'), '{"tabs":[{"id', 'utf-8');
  const tabs = openTabsStore.load();
  ok(tabs?.tabs?.length === 1 && tabs.activeTabId === 't1', 'pestañas: roto → vuelven las de la copia .bak');
  openTabsStore.save({ activeTabId: null, tabs: [] });
  ok(apartados('open-tabs.json').length === 1, 'pestañas: el roto se apartó antes de guardar la lista nueva');
  openTabsStore.clear();
  ok(openTabsStore.load() === null, 'pestañas: clear borra principal y copia (no resucitan)');

  colorStore.save({ id: 'cal1', nombre: 'Ricoh' });
  colorStore.save({ id: 'cal2', nombre: 'Epson' });
  fs.writeFileSync(enTmp('color-calibrations.json'), '{"version":1,"calib', 'utf-8');
  ok(colorStore.list().map((c) => c.id).join() === 'cal1', 'calibraciones: roto → .bak');
  colorStore.save({ id: 'cal3', nombre: 'Otra' });
  ok(colorStore.list().map((c) => c.id).join() === 'cal1,cal3', 'calibraciones: guardar no pisa con vacío');
}

// ---------------------------------------------------------------------------
console.log('\nM4.8) hash de compartir');
const BASE = {
  id: 'tpl_1', name: 'Tarjetas 9x5', pdfBase64: 'QUJD', pageWidthMm: 320, pageHeightMm: 450,
  pageCount: 3, celdas: [{ x: 1, y: 2, w: 90, h: 50 }], cortes: [[[0, 0], [1, 1]]], markMarginMm: 10,
  doubleSided: false, singlePage: true, categoria: 'Tarjetas', createdAt: '2026-01-01',
  sharedAt: 'x', sharedHash: 'y',
};
{
  // Valor calculado con la función de v0.1.243: una plantilla sin campos extra
  // tiene que seguir dando el mismo hash (nada se ve "cambiado" por el arreglo).
  ok(hashTemplateContent(BASE) === '7f03e2fb2854d30cdc73a4090ed00a16966ca35e2200c9550515a305ba36e4ca',
    'plantilla sin campos nuevos → mismo hash que antes');
  const h = (extra) => hashTemplateContent({ ...BASE, ...extra });
  ok(h({ fitMode: 'fill' }) !== h({ fitMode: 'fit' }), 'fitMode cambia el hash');
  ok(h({ cutId: 'tarjetas' }) !== h({ cutId: 'tarjetas-2' }), 'cutId cambia el hash');
  ok(h({ gridParams: { perforado: true } }) !== h({ gridParams: { perforado: false } }), 'gridParams (perforaciones, forma, agujero…) cambia el hash');
  ok(h({ pages: [{ pdfBase64: 'A' }] }) !== h({ pages: [{ pdfBase64: 'B' }] }), 'pages cambia el hash');
  ok(h({ cutShape: 'contour', cutMarginMm: 2 }) !== h({ cutShape: 'contour', cutMarginMm: 3 }), 'forma/margen de corte cambian el hash');
  ok(h({ gridParams: { a: 1, b: { c: 2, d: 3 } } }) === h({ gridParams: { b: { d: 3, c: 2 }, a: 1 } }), 'el orden de las claves no cambia el hash');
  ok(h({ fitMode: 'fill' }) === h({ fitMode: 'fill', id: 'otro', updatedAt: 'z', sharedAt: 'q', sharedHash: 'w', temporal: true, tabBacked: true, sourceTemplateId: 's' }),
    'fechas, estado de compartido y datos de pestaña NO cambian el hash');
  ok(h({ fitMode: undefined }) === hashTemplateContent(BASE), 'un campo en undefined no cuenta');
}

// ---------------------------------------------------------------------------
// "Repo" compartido falso en memoria.
function repoFalso() {
  const archivos = new Map();
  const manifest = [];
  return {
    pulls: 0,
    subir(tpl) {
      const { temporal, tabBacked, sourceTemplateId, ...limpio } = tpl;
      archivos.set(tpl.id, JSON.parse(JSON.stringify(limpio)));
      const entry = { id: tpl.id, name: tpl.name, hash: hashTemplateContent(tpl), updatedAt: new Date().toISOString() };
      const i = manifest.findIndex((e) => e.id === tpl.id);
      if (i >= 0) manifest[i] = entry; else manifest.push(entry);
      return entry;
    },
    quitar(id) { const i = manifest.findIndex((e) => e.id === id); if (i >= 0) manifest.splice(i, 1); },
    deps() {
      return {
        listRemote: async () => manifest.map((e) => ({ ...e })),
        pullTemplate: async (id) => { this.pulls++; return archivos.has(id) ? JSON.parse(JSON.stringify(archivos.get(id))) : null; },
        store: templatesStore,
        hashTemplateContent,
      };
    },
    manifest,
  };
}
const limpiarPlantillas = () => {
  for (const f of fs.readdirSync(TMP)) if (f.startsWith('templates.json')) fs.unlinkSync(enTmp(f));
};

console.log('\nM4.9) mismo nombre que una compartida');
{
  limpiarPlantillas();
  const repo = repoFalso();
  // Esta PC tiene su propia "Tarjetas" (otro id, nunca compartida).
  templatesStore.save({ id: 'tpl_local', name: 'Tarjetas', celdas: [{ x: 9 }], fitMode: 'fill', cutId: 'tarjetas-loca' });
  // Otra PC compartió una "Tarjetas" distinta.
  repo.subir({ id: 'tpl_remota', name: 'Tarjetas', celdas: [{ x: 1 }], fitMode: 'fit', cutId: 'tarjetas' });
  const r = await syncPullTemplates(repo.deps());
  const ids = templatesStore.list().map((t) => t.id).sort().join(',');
  ok(ids === 'tpl_local,tpl_remota', `quedan las dos (${ids})`);
  const local = templatesStore.list().find((t) => t.id === 'tpl_local');
  ok(local.celdas[0].x === 9 && local.fitMode === 'fill' && local.cutId === 'tarjetas-loca' && !local.sharedAt,
    'la propia de esta PC queda intacta');
  ok(r.added.length === 1 && r.replaced.length === 0 && r.cleaned.length === 0, 'el resumen no informa nada borrado');
  ok(r.sameName.length === 1 && r.sameName[0].id === 'tpl_local', 'se informa el choque de nombres en sameName');
  // Un segundo pull tampoco la borra (antes la "limpieza" borraba toda local con el nombre de una del repo).
  await syncPullTemplates(repo.deps());
  ok(templatesStore.list().some((t) => t.id === 'tpl_local'), 'el segundo pull tampoco la borra');
  // Dos compartidas con el mismo nombre (de dos PCs): quedan las dos.
  repo.subir({ id: 'tpl_remota2', name: 'Tarjetas', celdas: [{ x: 2 }] });
  await syncPullTemplates(repo.deps());
  ok(['tpl_local', 'tpl_remota', 'tpl_remota2'].every((id) => templatesStore.list().some((t) => t.id === id)),
    'dos compartidas con el mismo nombre + la local: no se borra ninguna');
}

console.log('\nM4.8) pull: copia completa, sin re-descargas de más');
{
  limpiarPlantillas();
  const repo = repoFalso();
  const original = {
    id: 'tpl_g', name: 'Grilla 5x5', celdas: [{ x: 1 }], fitMode: 'fit', cutId: 'grilla-5x5',
    gridParams: { forma: 'circle', troquel: { diam: 4 }, linearCut: true }, pages: [{ celdas: [] }],
    sobraVieja: 'esto se saca en la version nueva',
  };
  repo.subir(original);
  await syncPullTemplates(repo.deps());
  const bajada = templatesStore.list().find((t) => t.id === 'tpl_g');
  ok(bajada && bajada.fitMode === 'fit' && bajada.cutId === 'grilla-5x5' && bajada.gridParams.troquel.diam === 4
    && Array.isArray(bajada.pages), 'la copia trae fitMode, cutId, gridParams y pages');

  // La otra PC cambia SOLO el fitMode y quita un campo: antes el hash no cambiaba y no llegaba.
  const { sobraVieja, ...sinSobra } = original;
  repo.subir({ ...sinSobra, fitMode: 'fill', temporal: true, sourceTemplateId: 'tpl_de_la_otra_pc' });
  const r = await syncPullTemplates(repo.deps());
  const nueva = templatesStore.list().find((t) => t.id === 'tpl_g');
  ok(r.updated.length === 1 && nueva.fitMode === 'fill', 'el cambio de fitMode llega a esta PC');
  ok(!('sobraVieja' in nueva), 'se reemplaza entera: un campo quitado no queda colgado');
  ok(!nueva.temporal && !nueva.sourceTemplateId, 'no se copian los datos de pestaña de la otra PC');
  ok(templatesStore.list().filter((t) => t.name === 'Grilla 5x5').length === 1, 'sin duplicados');

  // "Compartir todas" (o un hash calculado distinto) con el MISMO contenido: no se baja nada.
  const entry = repo.manifest.find((e) => e.id === 'tpl_g');
  entry.hash = hashTemplateContent(nueva); // mismo contenido...
  const local = templatesStore.list().find((t) => t.id === 'tpl_g');
  templatesStore.save({ ...local, sharedHash: 'hash-viejo-de-antes' }); // ...pero esta PC guarda otro
  const editadaAntes = JSON.stringify({ ...local, updatedAt: null, sharedHash: null, sharedAt: null });
  repo.pulls = 0;
  const r2 = await syncPullTemplates(repo.deps());
  const despues = templatesStore.list().find((t) => t.id === 'tpl_g');
  ok(repo.pulls === 0, 'contenido igual → no se descarga');
  ok(despues.sharedHash === entry.hash && r2.relinked.length === 1, 'solo se actualiza la marca');
  ok(JSON.stringify({ ...despues, updatedAt: null, sharedHash: null, sharedAt: null }) === editadaAntes, 'y no se pisa nada');
  // Un pull más: nada que hacer.
  repo.pulls = 0;
  const r3 = await syncPullTemplates(repo.deps());
  ok(repo.pulls === 0 && r3.updated.length === 0 && r3.added.length === 0, 'el pull siguiente no hace nada');
}

console.log('\nBorrado "de todas las PCs" (sin cambios)');
{
  limpiarPlantillas();
  const repo = repoFalso();
  repo.subir({ id: 'tpl_x', name: 'X' });
  repo.subir({ id: 'tpl_y', name: 'Y' });
  templatesStore.save({ id: 'tpl_propia', name: 'Propia' });
  await syncPullTemplates(repo.deps());
  repo.quitar('tpl_x');
  const r = await syncPullTemplates(repo.deps());
  const ids = templatesStore.list().map((t) => t.id).sort().join(',');
  ok(r.removed.length === 1 && ids === 'tpl_propia,tpl_y', `la compartida borrada se saca; la propia queda (${ids})`);
  repo.quitar('tpl_y');
  await syncPullTemplates(repo.deps());
  ok(templatesStore.list().some((t) => t.id === 'tpl_y'), 'manifest vacío (o red caída) no borra nada');
}

// ---------------------------------------------------------------------------
console.log('\nM4.11) guardar .pljob atómico');
{
  const dir = path.join(TMP, 'trabajos', 'Pedidos');
  const job = path.join(dir, 'cliente.pljob');
  const n = escribirTextoAtomico(job, '{"v":1}');
  ok(n === 7 && fs.readFileSync(job, 'utf-8') === '{"v":1}', 'crea la carpeta y escribe');
  escribirTextoAtomico(job, '{"v":2,"mas":"datos"}');
  ok(fs.readFileSync(job, 'utf-8') === '{"v":2,"mas":"datos"}', 'reemplaza el anterior');
  ok(fs.readdirSync(dir).join() === 'cliente.pljob', 'no deja temporales');
  // Falla a mitad (acá: el temporal no se puede crear) → el .pljob anterior queda entero.
  fs.mkdirSync(`${job}.guardando.tmp`);
  let fallo = null;
  try { escribirTextoAtomico(job, '{"v":3}'); } catch (err) { fallo = err; }
  ok(!!fallo, 'el error llega a quien guarda');
  ok(fs.readFileSync(job, 'utf-8') === '{"v":2,"mas":"datos"}', 'y el .pljob anterior NO quedó truncado');
}

}

main().catch((err) => { fail++; console.log('  FALLA excepción: ' + (err?.stack || err)); }).finally(() => {
  console.log(`\nGUARDADO + PLANTILLAS COMPARTIDAS: ${pass} OK, ${fail} fallas`);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
});
