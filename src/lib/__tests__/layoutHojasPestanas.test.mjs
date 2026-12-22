// Editor de la hoja (useLayoutEditor): "Hojas", deshacer, pestañas y guardado
// pendiente. Se corre el hook REAL con un React mínimo y un disco simulado.
//   M4.10b  trabajo con Hojas > 1 quedaba "sin guardar" apenas se abría, y
//           cambiar "Hojas" dejaba dos pasos en el deshacer (y cortaba el rehacer).
//   M3.5    "Quitar hoja" deja una nota en su paso: al deshacer/rehacer se avisa
//           (así el texto de la etiqueta vuelve a su lugar).
//   M9.7    lo que termina de cargar después de cambiar de pestaña puede
//           preguntar si su pestaña sigue en pantalla (isCurrentTemplate).
//   m4.12   el guardado pendiente se puede hacer YA (flushPendingSaves).
// Corre con: node src/lib/__tests__/layoutHojasPestanas.test.mjs
// (HOOK=ruta/al/hook.js para correrlo contra otra versión del hook).
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'fakeReactLoader.mjs')));
const { renderHook } = await import('./helpers/fakeReact.mjs');
const hookPath = process.env.HOOK
  ? pathToFileURL(path.resolve(process.env.HOOK)).href
  : '../../hooks/useLayoutEditor.js';
const { useLayoutEditor } = await import(hookPath);
const { fitSheetsToMinPages } = await import('../sheetPages.js');
const { applyToTab } = await import('../tabGuard.js');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function instalar() {
  const disco = { archivos: {}, saves: [] };
  globalThis.window = {
    printlayout: {
      workStates: {
        list: async () => Object.keys(disco.archivos),
        load: async (id) => disco.archivos[id] ?? null,
        save: async (id, state) => { disco.saves.push({ id, state }); disco.archivos[id] = state; return { ok: true }; },
        delete: async (id) => { delete disco.archivos[id]; return { ok: true }; },
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return disco;
}

const tpl = (id) => ({ id, name: id, celdas: [{ id: 'c1', x: 0, y: 0, w: 10, h: 10 }, { id: 'c2', x: 20, y: 0, w: 10, h: 10 }] });
const TA = tpl('tabtpl_A');
const TB = tpl('tabtpl_B');

console.log('\n1) Abrir un trabajo con Hojas = 3 (M4.10b)');
{
  instalar();
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  const tick0 = h.result.mutationTick;
  h.result.loadFromJob({ images: [{ id: 'f' }], assignmentsFront: ['f', null], assignmentsBack: [null, null], minPages: 3 });
  await espera(10);
  check('no cuenta como cambio del usuario (no queda "sin guardar")', h.result.mutationTick === tick0, `tick ${tick0} → ${h.result.mutationTick}`);
  check('no deja nada para deshacer', h.result.canUndo === false);
  check('salen las 3 hojas', h.result.pageCount === 3, String(h.result.pageCount));
  check('con sus casilleros vacíos (6)', h.result.assignmentsFront.length === 6 && h.result.assignmentsBack.length === 6, JSON.stringify(h.result.assignmentsFront));
  h.unmount();
}

console.log('\n2) Cambiar "Hojas" es UN paso de deshacer y el rehacer sigue');
{
  instalar();
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  h.result.addImages([{ id: 'a' }]);
  await espera(10);
  h.result.setMinPages(3);
  await espera(10);
  check('Hojas = 3 → 3 hojas', h.result.pageCount === 3 && h.result.assignmentsFront.length === 6, `${h.result.pageCount} / ${h.result.assignmentsFront.length}`);
  h.result.undo();
  await espera(10);
  check('un Ctrl+Z vuelve a 1 hoja', h.result.minPages === 1 && h.result.pageCount === 1, `minPages=${h.result.minPages} pages=${h.result.pageCount}`);
  check('y se puede rehacer', h.result.canRedo === true);
  h.result.redo();
  await espera(10);
  check('Ctrl+Y vuelve a 3 hojas', h.result.minPages === 3 && h.result.pageCount === 3, `minPages=${h.result.minPages} pages=${h.result.pageCount}`);
  h.result.undo();
  await espera(10);
  h.result.undo();
  await espera(10);
  check('dos Ctrl+Z: vuelve a antes de cargar la foto', h.result.assignmentsFront.every((x) => x == null), JSON.stringify(h.result.assignmentsFront));
  h.result.setMinPages(1);
  await espera(10);
  const antes = h.result.mutationTick;
  h.result.setMinPages(1);
  await espera(10);
  check('pedir las mismas hojas no cuenta como cambio', h.result.mutationTick === antes);
  h.unmount();
}

console.log('\n3) "Quitar hoja" lleva su nota al deshacer / rehacer (M3.5)');
{
  instalar();
  const avisos = [];
  const h = renderHook((t) => useLayoutEditor(t, 'front', { onHistoryTag: (tag, dir) => avisos.push({ tag, dir }) }), TA);
  await espera(10);
  h.result.loadFromJob({ images: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], assignmentsFront: ['a', 'a', 'b', 'b', 'c', 'c'], assignmentsBack: [], minPages: 3 });
  await espera(10);
  const nota = { kind: 'prueba', idx: 1 };
  h.result.removePage(1, nota);
  await espera(10);
  check('se sacó la hoja 2', h.result.pageCount === 2 && h.result.assignmentsFront.join() === 'a,a,c,c', h.result.assignmentsFront.join());
  check('un solo paso en el deshacer', h.result.canUndo === true);
  h.result.undo();
  await espera(10);
  check('Ctrl+Z la devuelve', h.result.pageCount === 3 && h.result.assignmentsFront.join() === 'a,a,b,b,c,c', h.result.assignmentsFront.join());
  check('y avisa "undo" con la nota', avisos.length === 1 && avisos[0].tag === nota && avisos[0].dir === 'undo', JSON.stringify(avisos));
  check('no queda otro paso que deshacer', h.result.canUndo === false);
  h.result.redo();
  await espera(10);
  check('Ctrl+Y la vuelve a sacar y avisa "redo"', h.result.pageCount === 2 && avisos.length === 2 && avisos[1].dir === 'redo', JSON.stringify(avisos));
  h.unmount();
}

console.log('\n4) Imágenes que terminan de cargar después de cambiar de pestaña (M9.7)');
{
  instalar();
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  const pedidaEn = 'tabtpl_A';
  check('la pestaña que pidió está en pantalla', h.result.isCurrentTemplate(pedidaEn));
  h.rerender(TB); await espera(10);
  check('después del cambio ya no', h.result.isCurrentTemplate(pedidaEn) === false);
  let perdida = 0;
  const ok = applyToTab(h.result.isCurrentTemplate, pedidaEn, () => h.result.addImages([{ id: 'deA' }]), () => { perdida++; });
  await espera(10);
  check('no se agregan en la otra pestaña', !ok && h.result.images.length === 0 && h.result.assignmentsFront.every((x) => x == null), JSON.stringify(h.result.images));
  check('y se avisa', perdida === 1);
  const ok2 = applyToTab(h.result.isCurrentTemplate, 'tabtpl_B', () => h.result.addImages([{ id: 'deB' }]), () => { perdida++; });
  await espera(10);
  check('en la pestaña correcta sí entran', ok2 && h.result.images[0]?.id === 'deB');
  // Sin el control (como antes): caen en la pestaña equivocada.
  h.rerender(TA); await espera(10);
  h.result.addImages([{ id: 'tarde' }]);
  await espera(10);
  check('(sin control, lo cargado cae donde esté la pantalla)', h.result.images.some((i) => i.id === 'tarde'));
  h.unmount();
}

console.log('\n5) Guardado pendiente: se hace YA si se pide (m4.12)');
{
  const d = instalar();
  const { flushPendingSaves } = await import('../pendingSaves.js');
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  h.result.addImages([{ id: 'ya' }]);
  await espera(10);
  check('todavía no se escribió (espera 800 ms)', !d.saves.some((s) => s.state.images[0]?.id === 'ya'));
  const r = await flushPendingSaves();
  check('flushPendingSaves lo escribe en el momento', d.saves.some((s) => s.id === 'tabtpl_A' && s.state.images[0]?.id === 'ya'), JSON.stringify(d.saves.map((s) => s.id)));
  check('y avisa que terminó bien', r.ok === true);
  check('queda disponible para el proceso principal', typeof globalThis.window.printlayoutFlushPendingSaves === 'function');
  h.unmount();
}

console.log('\n5b) La lista de pestañas (forma, margen… de cada una) también (m4.12)');
{
  const saves = [];
  const oyentes = {};
  globalThis.window = {
    printlayout: { openTabs: { load: async () => null, save: async (snap) => { saves.push(snap); return { ok: true }; } } },
    addEventListener: (ev, fn) => { (oyentes[ev] ||= []).push(fn); },
    removeEventListener: (ev, fn) => { oyentes[ev] = (oyentes[ev] || []).filter((f) => f !== fn); },
  };
  const { useTabs } = await import('../../hooks/useTabs.js');
  const h = renderHook(() => useTabs(), null);
  await espera(950);
  const n0 = saves.length;
  h.result.updateActiveTab({ name: 'Cambio recién hecho' });
  await espera(10);
  check('todavía no se escribió (espera 800 ms)', saves.length === n0);
  (oyentes.beforeunload || []).forEach((f) => f());
  await espera(10);
  check('al cerrar la ventana se escribe en el momento', saves.length === n0 + 1 && saves.at(-1).tabs[0].name === 'Cambio recién hecho', JSON.stringify(saves.at(-1)?.tabs?.[0]?.name));
  await espera(950);
  check('y no se escribe dos veces', saves.length === n0 + 1);
  h.result.updateActiveTab({ name: 'Otro' });
  await espera(10);
  const { flushPendingSaves } = await import('../pendingSaves.js');
  await flushPendingSaves();
  check('flushPendingSaves también la guarda', saves.at(-1).tabs[0].name === 'Otro');
  h.unmount();
}

console.log('\n6) fitSheetsToMinPages (puro)');
{
  const [f, b] = fitSheetsToMinPages(['a', null], [null, null], 2, 3);
  check('agrega las hojas que faltan', f.length === 6 && b.length === 6);
  const F = ['a', null, null, null];
  const B = [null, null, null, null];
  const [f2, b2] = fitSheetsToMinPages(F, B, 2, 1);
  check('saca las vacías del final que sobran', f2.length === 2 && b2.length === 2);
  const [f3, b3] = fitSheetsToMinPages(['a', 'b'], [null, null], 2, 1);
  check('sin cambios devuelve los mismos arreglos', f3.length === 2 && b3.length === 2);
  const X = ['a', 'b'];
  const Y = [null, null];
  const [f4, b4] = fitSheetsToMinPages(X, Y, 2, 1);
  check('…los mismos objetos (no cuenta como cambio)', f4 === X && b4 === Y);
  const [f5] = fitSheetsToMinPages(['a', null, null, null], [], 2, 1, { compact: false });
  check('compact:false no saca nada', f5.length === 4);
}

console.log(`\nHOJAS / PESTAÑAS: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
