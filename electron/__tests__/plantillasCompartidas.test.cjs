// Plantillas compartidas y catálogo de rótulos (auditoría v0.1.242, tanda 3):
//   5) el pull NO pisa una compartida que esta PC cambió y no compartió: queda
//      la local y se informa en `keptLocal`.
//   6) una plantilla PROPIA con el mismo nombre de corte (QR / .plt) que una
//      compartida pasa a uno propio y estable (`cutIdRenamed`); la compartida no
//      se toca.
//   7) los índices de rótulos (tipografías y modelos, a veces en una carpeta de
//      red) se escriben atómicos con copia .bak (json-safe.cjs).
// Todo en carpetas temporales y con un "repo" falso en memoria: sin red, sin
// tocar el userData real.
// Correr:  node electron/__tests__/plantillasCompartidas.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-tpl-compartidas-'));

const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return { app: { getPath: () => TMP } };
  return origLoad.apply(this, arguments);
};
const templatesStore = require('../templates-store.cjs');
const { hashTemplateContent } = require('../templates-sync.cjs');
const {
  syncPullTemplates, marcarEdicionLocal, tieneCambiosSinCompartir, sinCamposDePestana,
} = require('../templates-pull.cjs');
const rotulosStore = require('../rotulos-store.cjs');

const avisos = [];
console.error = (...a) => avisos.push(a.join(' '));
console.warn = (...a) => avisos.push(a.join(' '));

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const enTmp = (...n) => path.join(TMP, ...n);

// "Repo" compartido falso en memoria (como lo deja pushTemplate).
function repoFalso() {
  const archivos = new Map();
  const manifest = [];
  return {
    subir(tpl) {
      const { temporal, tabBacked, sourceTemplateId, localEditedAt, ...limpio } = tpl;
      archivos.set(tpl.id, JSON.parse(JSON.stringify(limpio)));
      const entry = { id: tpl.id, name: tpl.name, hash: hashTemplateContent(tpl), updatedAt: new Date().toISOString() };
      const i = manifest.findIndex((e) => e.id === tpl.id);
      if (i >= 0) manifest[i] = entry; else manifest.push(entry);
      return entry;
    },
    deps() {
      return {
        listRemote: async () => manifest.map((e) => ({ ...e })),
        pullTemplate: async (id) => (archivos.has(id) ? JSON.parse(JSON.stringify(archivos.get(id))) : null),
        store: templatesStore,
        hashTemplateContent,
      };
    },
  };
}
const limpiarPlantillas = () => {
  for (const f of fs.readdirSync(TMP)) if (f.startsWith('templates.json')) fs.unlinkSync(enTmp(f));
};
const get = (id) => templatesStore.list().find((t) => t.id === id);
// Lo que hace el main al guardar desde la pantalla (templates:save).
const guardarDesdePantalla = (tpl) => templatesStore.save(marcarEdicionLocal(tpl));
// Lo que hace el main al compartir (templates:share), con el repo falso.
const compartir = (repo, tpl) => {
  const e = repo.subir(tpl);
  return templatesStore.save({ ...tpl, sharedAt: e.updatedAt, sharedHash: e.hash, localEditedAt: undefined });
};

async function main() {
// ---------------------------------------------------------------------------
console.log('\n5) cambios de esta PC sin compartir');
{
  limpiarPlantillas();
  const repo = repoFalso();
  repo.subir({ id: 'tpl_s', name: 'Imanes', celdas: [{ x: 1 }], markMarginMm: 10 });
  await syncPullTemplates(repo.deps());
  ok(get('tpl_s')?.sharedAt && !get('tpl_s').localEditedAt, 'bajada: compartida, sin marca de edición local');

  // Esta PC la cambia (Guardar plantilla) y NO la comparte.
  guardarDesdePantalla({ ...get('tpl_s'), celdas: [{ x: 77 }] });
  ok(!!get('tpl_s').localEditedAt, 'guardar desde la pantalla deja la marca localEditedAt');
  ok(hashTemplateContent(get('tpl_s')) === hashTemplateContent({ ...get('tpl_s'), localEditedAt: undefined }),
    'la marca no cuenta en el hash (no dispara re-descargas ni cambia lo compartido)');

  // Otra PC cambia la compartida.
  repo.subir({ id: 'tpl_s', name: 'Imanes', celdas: [{ x: 2 }], markMarginMm: 10 });
  ok(tieneCambiosSinCompartir(get('tpl_s'), hashTemplateContent), '(antes se pisaba: la local tiene cambios sin compartir)');
  const r = await syncPullTemplates(repo.deps());
  ok(get('tpl_s').celdas[0].x === 77, 'el pull NO pisó los cambios de esta PC');
  ok(Array.isArray(r.keptLocal) && r.keptLocal.length === 1 && r.keptLocal[0].id === 'tpl_s' && r.keptLocal[0].name === 'Imanes',
    'se informa en keptLocal (para avisar "Imanes tiene cambios tuyos sin compartir")');
  ok(!r.updated.some((u) => u.id === 'tpl_s'), 'y no figura como actualizada');
  const r2 = await syncPullTemplates(repo.deps());
  ok(get('tpl_s').celdas[0].x === 77 && r2.keptLocal.length === 1, 'el siguiente pull tampoco la pisa (sigue avisando)');

  // La comparte: sus cambios pasan al equipo y la marca se va.
  compartir(repo, get('tpl_s'));
  ok(!get('tpl_s').localEditedAt, 'compartir borra la marca');
  repo.subir({ id: 'tpl_s', name: 'Imanes', celdas: [{ x: 3 }], markMarginMm: 10 });
  const r3 = await syncPullTemplates(repo.deps());
  ok(get('tpl_s').celdas[0].x === 3 && r3.keptLocal.length === 0 && r3.updated.some((u) => u.id === 'tpl_s'),
    'ya compartida: el siguiente cambio del equipo sí se baja');
  ok(!get('tpl_s').localEditedAt, 'y queda sin marca');
}

console.log('\n5b) sin cambios reales, o sin tocarla: se actualiza como siempre');
{
  limpiarPlantillas();
  const repo = repoFalso();
  repo.subir({ id: 'tpl_a', name: 'A', celdas: [{ x: 1 }] });
  repo.subir({ id: 'tpl_b', name: 'B', celdas: [{ x: 1 }] });
  await syncPullTemplates(repo.deps());
  // A: se guardó desde la pantalla sin cambiar nada.
  guardarDesdePantalla({ ...get('tpl_a') });
  ok(!!get('tpl_a').localEditedAt && !tieneCambiosSinCompartir(get('tpl_a'), hashTemplateContent),
    'guardada sin cambios: no cuenta como cambio sin compartir');
  repo.subir({ id: 'tpl_a', name: 'A', celdas: [{ x: 5 }] });
  repo.subir({ id: 'tpl_b', name: 'B', celdas: [{ x: 5 }] });
  const r = await syncPullTemplates(repo.deps());
  ok(get('tpl_a').celdas[0].x === 5 && get('tpl_b').celdas[0].x === 5 && r.keptLocal.length === 0,
    'A y B se actualizan con la versión del equipo');
  ok(!get('tpl_a').localEditedAt, 'bajar la versión del equipo borra la marca');

  // Una plantilla que en el repo trae la marca (PC con otra versión): no viaja.
  ok(!('localEditedAt' in sinCamposDePestana({ id: 'x', localEditedAt: '2026-01-01T00:00:00Z' })),
    'la marca de otra PC no se copia al bajar');
  // Propia de esta PC (nunca compartida): la marca no cambia nada del pull.
  guardarDesdePantalla({ id: 'tpl_propia', name: 'Propia', celdas: [] });
  const r2 = await syncPullTemplates(repo.deps());
  ok(!!get('tpl_propia') && r2.keptLocal.length === 0, 'una propia (sin compartir) no se informa ni se toca');
}

// ---------------------------------------------------------------------------
console.log('\n6) nombre de corte repetido entre una propia y una compartida');
{
  limpiarPlantillas();
  const repo = repoFalso();
  const corte = [[[0, 0], [10, 0], [10, 10], [0, 0]]];
  // Esta PC ya tenía su "Tarjetas" con QR "tarjetas" (de antes de que llegara la compartida).
  templatesStore.save({ id: 'tpl_propia_ab12', name: 'Tarjetas', cortes: corte, cutId: 'tarjetas' });
  // Otra PC compartió su "Tarjetas", también con QR "tarjetas".
  repo.subir({ id: 'tpl_comp_zz99', name: 'Tarjetas', cortes: corte, cutId: 'tarjetas' });
  const antes = templatesStore.list().filter((t) => t.cutId === 'tarjetas').length;
  const r = await syncPullTemplates(repo.deps());
  ok(antes === 1, '(la propia arrancaba con el QR "tarjetas")');
  ok(get('tpl_comp_zz99').cutId === 'tarjetas', 'la compartida NO se toca');
  ok(get('tpl_propia_ab12').cutId === 'tarjetas-ab12', `la propia pasa a un nombre propio estable (${get('tpl_propia_ab12').cutId})`);
  ok(r.cutIdRenamed.length === 1 && r.cutIdRenamed[0].id === 'tpl_propia_ab12'
    && r.cutIdRenamed[0].antes === 'tarjetas' && r.cutIdRenamed[0].to === 'tarjetas-ab12',
  'se informa en cutIdRenamed (con el nombre viejo, para las pestañas abiertas)');
  ok(!get('tpl_propia_ab12').localEditedAt && !get('tpl_propia_ab12').sharedAt, 'no la marca como editada ni compartida');
  const r2 = await syncPullTemplates(repo.deps());
  ok(r2.cutIdRenamed.length === 0 && get('tpl_propia_ab12').cutId === 'tarjetas-ab12', 'estable: el siguiente pull no la vuelve a cambiar');

  // Propia SIN nombre de corte guardado, mismo nombre que la compartida: sale con
  // el del nombre ("tarjetas") → también se separa (igual que deriveCutId).
  templatesStore.save({ id: 'tpl_otra_cd34', name: 'Tarjetas', cortes: corte });
  const r3 = await syncPullTemplates(repo.deps());
  ok(get('tpl_otra_cd34').cutId === 'tarjetas-cd34' && r3.cutIdRenamed.some((x) => x.id === 'tpl_otra_cd34' && x.from === null),
    `sin nombre guardado: queda fijo uno propio (${get('tpl_otra_cd34').cutId})`);

  // Nombre de corte manual igual al de la compartida (otro nombre de plantilla).
  templatesStore.save({ id: 'tpl_manual_ef56', name: 'Otra cosa', cortes: corte, cutId: 'Tarjetas', cutIdManual: true });
  await syncPullTemplates(repo.deps());
  ok(get('tpl_manual_ef56').cutId === 'Tarjetas-ef56', 'manual que choca (sin importar mayúsculas): también se separa');

  // No se tocan: sin corte, planchas de tags (cada trabajo lleva el suyo), rótulos, ni las que no chocan.
  templatesStore.save({ id: 'tpl_sincorte', name: 'Tarjetas', cortes: [], cutId: 'tarjetas' });
  templatesStore.save({ id: 'tpl_tags', name: 'Tarjetas', cortes: corte, cutId: 'tarjetas', tags: { cortesBase: [] } });
  templatesStore.save({ id: 'tpl_rot', name: 'Tarjetas', cortes: corte, cutId: 'tarjetas', rotulos: {} });
  templatesStore.save({ id: 'tpl_libre', name: 'Imanes', cortes: corte, cutId: 'imanes' });
  await syncPullTemplates(repo.deps());
  ok(['tpl_sincorte', 'tpl_tags', 'tpl_rot'].every((id) => get(id).cutId === 'tarjetas'), 'sin corte / tags / rótulos: no se tocan');
  ok(get('tpl_libre').cutId === 'imanes', 'una que no choca: no se toca');
  ok(get('tpl_comp_zz99').cutId === 'tarjetas', 'la compartida sigue intacta');

  // Dos compartidas con el mismo nombre de corte: no hay "propia", no se decide nada.
  limpiarPlantillas();
  const repo2 = repoFalso();
  repo2.subir({ id: 'tpl_c1', name: 'X', cortes: corte, cutId: 'x' });
  repo2.subir({ id: 'tpl_c2', name: 'X', cortes: corte, cutId: 'x' });
  const r4 = await syncPullTemplates(repo2.deps());
  ok(r4.cutIdRenamed.length === 0 && get('tpl_c1').cutId === 'x' && get('tpl_c2').cutId === 'x', 'dos compartidas: no se tocan');
}

// ---------------------------------------------------------------------------
console.log('\n7) índices de rótulos (tipografías y modelos)');
{
  const dir = enTmp('rotulos');
  const fontsIdx = path.join(dir, 'fonts-index.json');
  const modelsIdx = path.join(dir, 'models-index.json');
  ok(rotulosStore.rotulosDir() === dir, 'sin carpeta compartida: userData/rotulos');
  rotulosStore.addFont({ id: 'f1', familia: 'Uno' });
  rotulosStore.addFont({ id: 'f2', familia: 'Dos' });
  ok(!fs.existsSync(`${fontsIdx}.tmp`), 'no queda el .tmp');
  ok(fs.existsSync(`${fontsIdx}.bak`), 'el índice anterior queda como .bak (antes se escribía encima, sin copia)');
  ok(rotulosStore.listFonts().map((f) => f.id).join() === 'f1,f2', 'las dos tipografías');

  // Corte a mitad (red / luz): el índice quedó a medias.
  const roto = '[{"id":"f1","familia":"Uno"},{"id":"f2","fam';
  fs.writeFileSync(fontsIdx, roto, 'utf-8');
  ok(rotulosStore.listFonts().map((f) => f.id).join() === 'f1', 'índice roto → se usa el .bak (antes: lista vacía)');
  let freno = ''; try { rotulosStore.addFont({ id: 'f3', familia: 'Tres' }); } catch (e) { freno = e.message; }
  ok(/dañada.*no se cambió nada/.test(freno) && fs.readFileSync(fontsIdx, 'utf-8') === roto, 'leída de la copia no se escribe encima hasta que alguien la revise');
  ok(rotulosStore.darPorBuenas().join() === 'tipografías', 'confirmada, la copia pasa a ser la lista');
  rotulosStore.addFont({ id: 'f3', familia: 'Tres' });
  ok(rotulosStore.listFonts().map((f) => f.id).join() === 'f1,f3', 'agregar otra NO borra las de antes (antes quedaba solo la nueva)');
  ok(fs.readdirSync(dir).some((f) => f.startsWith('fonts-index.json.roto-') && fs.readFileSync(path.join(dir, f), 'utf-8') === roto),
    'el roto se apartó (.roto-<fecha>), no se tiró');

  // Modelos: igual.
  rotulosStore.saveModel({ id: 'm1', nombre: 'Uno' });
  rotulosStore.saveModel({ id: 'm1', nombre: 'Uno bis' });
  ok(fs.existsSync(`${modelsIdx}.bak`) && rotulosStore.listModels()[0].nombre === 'Uno bis', 'modelos: atómico con .bak');
  fs.writeFileSync(modelsIdx, '{', 'utf-8');
  ok(rotulosStore.listModels().length === 1, 'modelos: índice roto → .bak');
  rotulosStore.darPorBuenas();
  rotulosStore.removeModel('nada');
  ok(rotulosStore.listModels().length === 1, 'y guardar después no lo deja vacío');

  // Migrar el catálogo a la carpeta de red: el índice que había allá queda de copia.
  const red = enTmp('red');
  fs.mkdirSync(red, { recursive: true });
  fs.writeFileSync(path.join(red, 'fonts-index.json'), '[{"id":"vieja"}]', 'utf-8');
  const n = rotulosStore.copiarIndice(fontsIdx, path.join(red, 'fonts-index.json'));
  ok(n === 2 && JSON.parse(fs.readFileSync(path.join(red, 'fonts-index.json'), 'utf-8')).length === 2, 'migrar: copia el índice');
  ok(fs.readFileSync(path.join(red, 'fonts-index.json.bak'), 'utf-8') === '[{"id":"vieja"}]', 'migrar: el que había en la red queda como .bak');
  ok(rotulosStore.copiarIndice(path.join(dir, 'no-existe.json'), path.join(red, 'x.json')) === null, 'sin índice local: no copia nada');
  fs.writeFileSync(path.join(dir, 'malo.json'), '[{', 'utf-8');
  let tiro = false;
  try { rotulosStore.copiarIndice(path.join(dir, 'malo.json'), path.join(red, 'malo.json')); } catch { tiro = true; }
  ok(tiro && !fs.existsSync(path.join(red, 'malo.json')), 'índice local dañado: no lleva basura a la red');
}

console.log(`\n${pass} ok, ${fail} fallas`);
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* nada */ }
process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.log('ERROR', err); process.exit(1); });
