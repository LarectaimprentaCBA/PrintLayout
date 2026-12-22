// Auditoría G4.3: al reabrir la app, cada pestaña lee su trabajo del disco en
// segundo plano. Si se cambiaba de pestaña (o se cerraba) ANTES de que
// terminara de leerse, la pestaña quedaba vacía en memoria y a los 800 ms el
// auto-guardado BORRABA su trabajo del disco. Igual si la lectura fallaba.
// Se corre el hook REAL (useLayoutEditor) con un React mínimo y un disco
// simulado: no se toca nada real.
// Corre con: node src/lib/__tests__/workStateAutosave.test.mjs
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'fakeReactLoader.mjs')));
const { renderHook } = await import('./helpers/fakeReact.mjs');
const { useLayoutEditor } = await import('../../hooks/useLayoutEditor.js');
const guard = await import('../workStateGuard.js');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const DEBOUNCE = 950; // un poco más que los 800 ms del auto-guardado

// ---- disco simulado ----
function crearDisco(guardados = {}) {
  const lecturas = new Map(); // id → { resolve, reject } de la lectura en curso
  const disco = {
    archivos: { ...guardados },
    saves: [], deletes: [],
    lecturaManual: new Set(), // ids cuya lectura la resuelve el test a mano
    api: {
      list: async () => Object.keys(disco.archivos),
      load: (id) => {
        if (disco.lecturaManual.has(id)) {
          return new Promise((resolve, reject) => lecturas.set(id, { resolve, reject }));
        }
        return Promise.resolve(disco.archivos[id] ?? null);
      },
      save: async (id, state) => { disco.saves.push({ id, state }); disco.archivos[id] = state; return { ok: true }; },
      delete: async (id) => { disco.deletes.push(id); delete disco.archivos[id]; return { ok: true }; },
    },
    terminarLectura: (id, valor = disco.archivos[id] ?? null) => { lecturas.get(id).resolve(valor); lecturas.delete(id); },
    fallarLectura: (id) => { lecturas.get(id).reject(new Error('archivo roto')); lecturas.delete(id); },
  };
  return disco;
}
const oyentes = {};
function instalar(disco) {
  for (const k of Object.keys(oyentes)) delete oyentes[k];
  globalThis.window = {
    printlayout: { workStates: disco.api },
    addEventListener: (ev, fn) => { (oyentes[ev] ||= []).push(fn); },
    removeEventListener: (ev, fn) => { oyentes[ev] = (oyentes[ev] || []).filter((f) => f !== fn); },
  };
}

const tpl = (id) => ({ id, name: id, celdas: [{ id: 'c1', x: 0, y: 0, w: 10, h: 10 }, { id: 'c2', x: 20, y: 0, w: 10, h: 10 }] });
const TA = tpl('tabtpl_A');
const TB = tpl('tabtpl_B');
const trabajoA = { images: [{ id: 'fotoA', name: 'a.jpg' }], assignmentsFront: ['fotoA', null], assignmentsBack: [null, null], minPages: 1 };
const borroA = (d) => d.deletes.includes('tabtpl_A');
const guardoVacioA = (d) => d.saves.some((s) => s.id === 'tabtpl_A' && !guard.workStateHasContent(s.state));

console.log('\n1) Pestaña restaurada: se cambia a otra y se vuelve ANTES de que termine de leerse');
{
  const d = crearDisco({ tabtpl_A: trabajoA });
  d.lecturaManual.add('tabtpl_A');
  instalar(d);
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  h.rerender(TB); await espera(10);
  h.rerender(TA); await espera(DEBOUNCE);
  check('NO se borró el trabajo de A', !borroA(d), JSON.stringify(d.deletes));
  check('NO se guardó A vacía encima', !guardoVacioA(d));
  check('el archivo de A sigue en el disco', !!d.archivos.tabtpl_A);
  d.terminarLectura('tabtpl_A'); await espera(10);
  check('cuando termina la lectura, A muestra su trabajo', h.result.images[0]?.id === 'fotoA', JSON.stringify(h.result.images));
  h.unmount();
}

console.log('\n2) Termina de leerse mientras se está en OTRA pestaña');
{
  const d = crearDisco({ tabtpl_A: trabajoA });
  d.lecturaManual.add('tabtpl_A');
  instalar(d);
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  h.rerender(TB); await espera(10);
  d.terminarLectura('tabtpl_A'); await espera(10);
  h.rerender(TA); await espera(DEBOUNCE);
  check('al volver, A tiene su trabajo (no quedó vacía)', h.result.images[0]?.id === 'fotoA', JSON.stringify(h.result.images));
  check('y no se borró del disco', !borroA(d) && !guardoVacioA(d));
  h.unmount();
}

console.log('\n3) Se cierra la app antes de que termine de leerse');
{
  const d = crearDisco({ tabtpl_A: trabajoA });
  d.lecturaManual.add('tabtpl_A');
  instalar(d);
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(DEBOUNCE);
  (oyentes.beforeunload || []).forEach((f) => f());
  check('ni se borra ni se pisa', !borroA(d) && !guardoVacioA(d));
  h.unmount();
}

console.log('\n4) La lectura FALLA (archivo roto / disco): no es "no hay nada"');
{
  const d = crearDisco({ tabtpl_A: trabajoA });
  d.lecturaManual.add('tabtpl_A');
  instalar(d);
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  d.fallarLectura('tabtpl_A'); await espera(DEBOUNCE);
  check('no se borra al fallar', !borroA(d));
  h.result.clearAll(); await espera(DEBOUNCE);
  check('ni aunque la pestaña vuelva a quedar vacía (Limpiar)', !borroA(d) && !guardoVacioA(d), JSON.stringify(d.deletes));
  // Al volver a la pestaña se reintenta la lectura.
  d.lecturaManual.delete('tabtpl_A');
  h.rerender(TB); await espera(10);
  h.rerender(TA); await espera(10);
  check('al volver a la pestaña se reintenta y aparece el trabajo', h.result.images[0]?.id === 'fotoA', JSON.stringify(h.result.images));
  h.unmount();
}

console.log('\n5) La lectura falla y el usuario trabaja igual: eso sí se guarda');
{
  const d = crearDisco({ tabtpl_A: trabajoA });
  d.lecturaManual.add('tabtpl_A');
  instalar(d);
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  d.fallarLectura('tabtpl_A'); await espera(10);
  h.result.loadFromJob({ images: [{ id: 'nueva' }], assignmentsFront: ['nueva', null], assignmentsBack: [null, null], minPages: 1 });
  await espera(DEBOUNCE);
  check('se guarda lo nuevo (el disco aparta el archivo roto)', d.saves.some((s) => s.id === 'tabtpl_A' && s.state.images[0]?.id === 'nueva'));
  h.unmount();
}

console.log('\n6) Lo de siempre, sin cambios');
{
  const d = crearDisco({ tabtpl_A: trabajoA });
  instalar(d);
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  check('pestaña con trabajo: se lee', h.result.images[0]?.id === 'fotoA');
  h.result.clearAll(); await espera(DEBOUNCE);
  check('ya leída, si el usuario la vacía se borra el archivo (como antes)', borroA(d));
  h.unmount();

  const d2 = crearDisco({});
  instalar(d2);
  const h2 = renderHook((t) => useLayoutEditor(t), TB);
  await espera(DEBOUNCE);
  check('pestaña nueva vacía: no se crea archivo ni se borra nada', d2.saves.length === 0 && d2.deletes.length === 0);
  h2.result.loadFromJob({ images: [{ id: 'x' }], assignmentsFront: ['x', null], assignmentsBack: [null, null], minPages: 1 });
  await espera(DEBOUNCE);
  check('pestaña nueva con trabajo: se guarda', d2.saves.some((s) => s.id === 'tabtpl_B' && s.state.images[0]?.id === 'x'));
  h2.result.resetCurrentTemplateWork(); await espera(DEBOUNCE);
  check('"Empezar de cero" borra el archivo', d2.deletes.includes('tabtpl_B'));
  h2.unmount();

  // Pestaña nueva: el trabajo llega (abrir un .pljob) antes de que termine la
  // lectura del disco (que no encuentra nada): igual se guarda.
  const d3 = crearDisco({});
  d3.lecturaManual.add('tabtpl_B');
  instalar(d3);
  const h3 = renderHook((t) => useLayoutEditor(t), TB);
  await espera(10);
  h3.result.loadFromJob({ images: [{ id: 'y' }], assignmentsFront: ['y', null], assignmentsBack: [null, null], minPages: 1 });
  await espera(10);
  d3.terminarLectura('tabtpl_B', null); await espera(DEBOUNCE);
  check('trabajo cargado mientras se leía una pestaña nueva: se guarda al terminar', d3.saves.some((s) => s.id === 'tabtpl_B' && s.state.images[0]?.id === 'y'));
  check('y sigue en pantalla', h3.result.images[0]?.id === 'y');
  h3.unmount();
}

console.log('\n7) Cambios recién hechos no se pierden al cambiar de pestaña o cerrar');
{
  const d = crearDisco({});
  instalar(d);
  const h = renderHook((t) => useLayoutEditor(t), TA);
  await espera(10);
  h.result.loadFromJob({ images: [{ id: 'z' }], assignmentsFront: ['z', null], assignmentsBack: [null, null], minPages: 1 });
  await espera(10);
  h.rerender(TB); await espera(DEBOUNCE);
  check('cambiar de pestaña antes de los 800 ms: el cambio de A igual se guarda', d.saves.some((s) => s.id === 'tabtpl_A' && s.state.images[0]?.id === 'z'));
  h.result.loadFromJob({ images: [{ id: 'w' }], assignmentsFront: ['w', null], assignmentsBack: [null, null], minPages: 1 });
  await espera(10);
  (oyentes.beforeunload || []).forEach((f) => f());
  check('cerrar la app antes de los 800 ms: se guarda en el momento', d.saves.some((s) => s.id === 'tabtpl_B' && s.state.images[0]?.id === 'w'));
  h.unmount();
}

console.log('\n8) Reglas sueltas (workStateGuard)');
{
  const { decideAutosave: dec, shouldRestoreFromMemory: rest } = guard;
  check('leyendo + vacía → no tocar', dec({ loadStatus: 'pending', hasContent: false, onDisk: true }) === 'skip');
  check('leyendo + con trabajo → esperar a que termine', dec({ loadStatus: 'pending', hasContent: true, onDisk: true }) === 'skip');
  check('falló + vacía → nunca borrar', dec({ loadStatus: 'failed', hasContent: false, onDisk: true }) === 'skip');
  check('falló + con trabajo → guardar', dec({ loadStatus: 'failed', hasContent: true, onDisk: true }) === 'save');
  check('leída + vacía + en disco → borrar', dec({ loadStatus: 'loaded', hasContent: false, onDisk: true }) === 'delete');
  check('leída + vacía + sin disco → nada', dec({ loadStatus: 'loaded', hasContent: false, onDisk: false }) === 'skip');
  check('sin disco (navegador) + con trabajo → guardar', dec({ loadStatus: undefined, hasContent: true, onDisk: false }) === 'save');
  check('memoria vacía de una lectura fallida → reintentar', rest({ inMemory: { images: [], assignmentsFront: [null] }, loadStatus: 'failed' }) === false);
  check('memoria con trabajo → usar memoria', rest({ inMemory: trabajoA, loadStatus: 'failed' }) === true);
}

console.log(`\nAUTO-GUARDADO PESTAÑAS: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
