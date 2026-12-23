// Pestañas y guardado de trabajos (auditoría v0.1.242, tanda 3):
//   1) "Tamaño de hoja" (customPaper) viaja en el .pljob y vuelve al abrirlo;
//      los .pljob viejos sin el dato abren igual; cambiarlo marca "sin guardar".
//   2) "Guardar como" sobre un archivo abierto en OTRA pestaña: no se permite.
//   3) Abrir desde la lista interna un trabajo ya abierto: va a esa pestaña.
//   4) Ctrl+Z / Ctrl+Y no tocan la hoja de atrás con una ventana abierta.
//   6) Nombre de corte: la regla de la pantalla y la del sync son la misma, y
//      las pestañas abiertas siguen el renombre que hace el sync.
// Corre con: node src/lib/__tests__/pestanasGuardado.test.mjs
import { createRequire, register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import { customPaperAlAbrir, hojaValida } from '../jobPaper.js';
import { customPaperChange } from '../tabDirty.js';
import { choqueGuardarComo, pestanaConJob, pestanaConJobId } from '../jobPaths.js';
import { undoRedoAction } from '../modalOpen.js';
import { slugCutId, cutIdSuffix, cutIdTrasRenombre, cutIdConSufijo } from '../cutRegen.js';
import { avisoSinCompartir, avisoCortesRenombrados } from '../syncAvisos.js';

const require = createRequire(import.meta.url);
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const pull = require('../../../electron/templates-pull.cjs');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('\n1) "Tamaño de hoja" en el trabajo');
{
  const plantilla = { id: 'tabtpl_1', name: 'SRA3', pageWidthMm: 320, pageHeightMm: 450 };
  // Lo que arma buildJobPayloadFor (con la hoja de la pestaña) y lo que vuelve del disco.
  const guardar = (tab) => JSON.parse(JSON.stringify({
    name: 'x', template: { ...tab.template }, images: [], customPaper: tab.customPaper ?? null,
  }));
  const tab = { template: plantilla, customPaper: { widthMm: 310, heightMm: 440 } };
  const job = guardar(tab);
  check('se guarda dentro del trabajo', igual(job.customPaper, { widthMm: 310, heightMm: 440 }));
  check('y al abrirlo vuelve', igual(customPaperAlAbrir(job), { widthMm: 310, heightMm: 440 }));
  // Antes: el trabajo no lo traía y se abría con el de la plantilla (= nada).
  const { customPaper: _fuera, ...viejo } = job;
  check('(antes) sin el dato se perdía: abre con el de la plantilla', customPaperAlAbrir(viejo) === null);
  // .pljob viejo cuya plantilla tenía una hoja fija: abre con esa (como antes).
  const viejoFija = { template: { ...plantilla, customPaper: { widthMm: 300, heightMm: 430 } } };
  check('.pljob viejo: usa la hoja fija de su plantilla', igual(customPaperAlAbrir(viejoFija), { widthMm: 300, heightMm: 430 }));
  // Se eligió "Plantilla" a propósito (null) aunque la plantilla tenga hoja fija: se respeta.
  check('trabajo con "Plantilla" elegida (null): se respeta', customPaperAlAbrir({ ...viejoFija, customPaper: null }) === null);
  check('dato dañado: abre con el tamaño de la plantilla',
    customPaperAlAbrir({ customPaper: { widthMm: 'a', heightMm: 0 } }) === null && hojaValida(null) === null);
  check('trabajo vacío / sin plantilla: no rompe', customPaperAlAbrir(null) === null && customPaperAlAbrir({}) === null);

  // Cambiarlo marca "sin guardar"; elegir el mismo no.
  const p = customPaperChange(null, { widthMm: 310, heightMm: 440 });
  check('cambiar la hoja marca "sin guardar"', p.isDirty === true && igual(p.customPaper, { widthMm: 310, heightMm: 440 }));
  check('volver a "Plantilla" también', igual(customPaperChange({ widthMm: 310, heightMm: 440 }, null), { customPaper: null, isDirty: true }));
  check('elegir la misma: nada', igual(customPaperChange({ widthMm: 310, heightMm: 440 }, { widthMm: 310, heightMm: 440 }), {}));
  check('"Plantilla" estando en "Plantilla": nada', igual(customPaperChange(null, null), {}));
}

console.log('\n2) "Guardar como" sobre un archivo abierto en otra pestaña');
{
  const tabs = [
    { id: 'A', name: 'Cliente', jobPath: 'C:\\Trabajos\\cliente.pljob' },
    { id: 'B', name: 'Otro', jobPath: null },
  ];
  // Antes se guardaba encima sin mirar: quedaban A y B con el mismo archivo.
  const otra = choqueGuardarComo(tabs, 'B', 'c:/trabajos/CLIENTE.pljob');
  check('desde B sobre el archivo de A: lo detecta (mayúsculas y / no importan)', otra?.id === 'A');
  check('desde A sobre su propio archivo: se puede (es como Guardar)', choqueGuardarComo(tabs, 'A', 'C:\\Trabajos\\cliente.pljob') === null);
  check('otro archivo: se puede', choqueGuardarComo(tabs, 'B', 'C:\\Trabajos\\nuevo.pljob') === null);
  check('sin pestañas: no rompe', choqueGuardarComo(null, 'B', 'x') === null && pestanaConJob(undefined, 'x') === null);
}

console.log('\n3) Abrir desde la lista interna un trabajo ya abierto');
{
  const tabs = [{ id: 'A', jobId: 'job_1' }, { id: 'B', jobId: null }];
  check('ya abierto: es la pestaña A', pestanaConJobId(tabs, 'job_1')?.id === 'A');
  check('no abierto: null (se abre en una pestaña nueva)', pestanaConJobId(tabs, 'job_2') === null);
  check('sin id: null (no confunde con las pestañas sin trabajo)', pestanaConJobId(tabs, null) === null);
}

console.log('\n4) Ctrl+Z / Ctrl+Y con una ventana abierta');
{
  const el = (tag) => ({
    tagName: tag,
    closest: (sel) => (/input|textarea|select/.test(sel) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) ? {} : null),
    matches: (sel) => /input|textarea|select/.test(sel) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag),
  });
  const body = el('BODY');
  const doc = (ventana, active = body) => ({
    activeElement: active,
    body,
    querySelector: (sel) => (ventana && sel.includes('.fixed.inset-0') ? {} : null),
  });
  const ctrl = (key, target = body) => ({ ctrlKey: true, key, target });
  check('sin ventana: Ctrl+Z deshace la hoja', undoRedoAction(ctrl('z'), doc(false)) === 'undo');
  check('sin ventana: Ctrl+Y rehace', undoRedoAction(ctrl('Y'), doc(false)) === 'redo');
  check('con una ventana abierta (editor, Imprimir…): NO (antes deshacía la hoja de atrás)', undoRedoAction(ctrl('z'), doc(true)) === null);
  check('con una ventana abierta: Ctrl+Y tampoco', undoRedoAction(ctrl('y'), doc(true)) === null);
  check('escribiendo en un casillero: NO (deshace el texto)', undoRedoAction(ctrl('z', el('INPUT')), doc(false)) === null);
  check('foco en una lista: NO', undoRedoAction(ctrl('z'), doc(false, el('SELECT'))) === null);
  check('Z sin Ctrl: nada', undoRedoAction({ key: 'z', target: body }, doc(false)) === null);
  check('Ctrl+S: no es de esto', undoRedoAction(ctrl('s'), doc(false)) === null);
}

console.log('\n6) Nombre de corte: misma regla en la pantalla y en el sync');
{
  const nombres = ['Tarjetas', 'Tarjetas 9x5 (Doble faz)', 'Imanes  Ñandú', 'Árbol de navidad con nombre largo', '', '***', 'plancha-1'];
  check('slugCutId igual en src/lib y en el sync',
    nombres.every((n) => slugCutId(n) === pull.slugCutId(n)), nombres.map((n) => `${slugCutId(n)}|${pull.slugCutId(n)}`).join(' '));
  const ids = ['tpl_lx2k3_ab12', 'tpl_x', '', 'TPL_ZZ_99AA'];
  check('cutIdSuffix igual en src/lib y en el sync', ids.every((i) => cutIdSuffix(i) === pull.cutIdSuffix(i)));
  check('cutIdConSufijo igual en src/lib y en el sync', nombres.map(slugCutId).every((n) => ['ab12', 'x', 'k3f9z1'].every((s) => cutIdConSufijo(n, s) === pull.cutIdConSufijo(n, s))));
  check('slug: sin acentos, minúsculas, guiones', slugCutId('Imanes  Ñandú') === 'imanes-nandu');

  // Pestañas abiertas de la plantilla renombrada por el sync.
  const ren = [{ id: 'tpl_propia_ab12', antes: 'tarjetas', to: 'tarjetas-ab12' }];
  const tab = { template: { id: 'tabtpl_1', sourceTemplateId: 'tpl_propia_ab12', cutId: 'tarjetas', cortes: [[1]] } };
  check('pestaña de esa plantilla con el nombre viejo: pasa al nuevo', cutIdTrasRenombre(tab, ren).template?.cutId === 'tarjetas-ab12');
  check('y no la marca "sin guardar" (es automático)', cutIdTrasRenombre(tab, ren).isDirty === undefined);
  check('con un nombre propio de trabajo (ya separado): no se toca',
    igual(cutIdTrasRenombre({ template: { ...tab.template, cutId: 'tarjetas-261222101010' } }, ren), {}));
  check('pestaña de la compartida (otra plantilla): no se toca',
    igual(cutIdTrasRenombre({ template: { ...tab.template, sourceTemplateId: 'tpl_comp' } }, ren), {}));
  check('pestaña vacía / sin renombres: nada', igual(cutIdTrasRenombre({}, ren), {}) && igual(cutIdTrasRenombre(tab, null), {}));
}

console.log('\n5/6) Avisos del sync');
{
  check('sin nada: sin aviso', avisoSinCompartir({}) === '' && avisoCortesRenombrados({ cutIdRenamed: [] }) === '');
  const a = avisoSinCompartir({ keptLocal: [{ id: 'x', name: 'Imanes' }] });
  check('una: "Imanes tiene cambios tuyos sin compartir; no se actualizó"',
    a.includes('“Imanes” tiene cambios tuyos sin compartir') && a.includes('no se actualizó'), a);
  const b = avisoSinCompartir({ keptLocal: [{ name: 'A' }, { name: 'B' }, { name: 'A' }] });
  check('varias: en plural y sin repetir', b.startsWith('“A”, “B” tienen') && b.includes('no se actualizaron'), b);
  const c = avisoCortesRenombrados({ cutIdRenamed: [{ name: 'Tarjetas', to: 'tarjetas-ab12' }] });
  check('QR renombrado: dice cuál y a qué', c.includes('“Tarjetas” → QR “tarjetas-ab12”'), c);
}

console.log('\n6b) updateTab con función (el renombre llega después de esperar al sync)');
{
  register(pathToFileURL(path.join(AQUI, 'helpers', 'fakeReactLoader.mjs')));
  const { renderHook } = await import('./helpers/fakeReact.mjs');
  globalThis.window = {
    printlayout: { openTabs: { load: async () => null, save: async () => ({ ok: true }) } },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const { useTabs } = await import('../../hooks/useTabs.js');
  const h = renderHook(() => useTabs(), null);
  await new Promise((r) => setTimeout(r, 50));
  const id = h.result.activeTabId;
  h.result.updateActiveTab({ template: { id: 't', sourceTemplateId: 'tpl_propia_ab12', cutId: 'tarjetas', name: 'viejo' } });
  // Mientras se esperaba al sync, el usuario siguió cambiando la pestaña.
  h.result.updateActiveTab((t) => ({ template: { ...t.template, name: 'cambio del usuario' } }));
  h.result.updateTab(id, (t) => cutIdTrasRenombre(t, [{ id: 'tpl_propia_ab12', antes: 'tarjetas', to: 'tarjetas-ab12' }]));
  await new Promise((r) => setTimeout(r, 10));
  const t = h.result.tabs.find((x) => x.id === id);
  check('toma lo último de la pestaña: el cambio del usuario no se pierde', t.template.name === 'cambio del usuario' && t.template.cutId === 'tarjetas-ab12',
    JSON.stringify(t.template));
  h.result.updateTab(id, { name: 'objeto' });
  await new Promise((r) => setTimeout(r, 10));
  check('con objeto sigue andando como antes', h.result.tabs.find((x) => x.id === id).name === 'objeto');
  // Lo que usa el sync: a todas las pestañas que haya en ese momento.
  h.result.updateActiveTab((t) => ({ template: { ...t.template, cutId: 'tarjetas' } }));
  h.result.createTab({ id: 'nueva', template: { id: 'u', sourceTemplateId: 'tpl_propia_ab12', cutId: 'tarjetas' } });
  await new Promise((r) => setTimeout(r, 10));
  const antes = h.result.tabs.map((x) => x.template);
  h.result.updateEveryTab((t) => cutIdTrasRenombre(t, [{ id: 'tpl_propia_ab12', antes: 'tarjetas', to: 'tarjetas-ab12' }]));
  await new Promise((r) => setTimeout(r, 10));
  check('updateEveryTab: también la pestaña abierta mientras se esperaba',
    h.result.tabs.length === 2 && h.result.tabs.every((x) => x.template.cutId === 'tarjetas-ab12'), JSON.stringify(h.result.tabs.map((x) => x.template?.cutId)));
  h.result.updateEveryTab(() => ({}));
  await new Promise((r) => setTimeout(r, 10));
  check('y con {} no cambia nada', h.result.tabs.every((x, i) => x.template.id === antes[i].id));
  h.unmount();
}

console.log(`\n${pass} ok, ${fail} fallas`);
process.exit(fail ? 1 : 0);
