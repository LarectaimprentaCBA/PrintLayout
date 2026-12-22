// Al salir de la app, lo que esperaba los 800 ms del auto-guardado se guarda
// en el momento (auditoría M8.10). El main pide "guardá ya" (lib/guardarYa.js)
// y las pestañas (useTabs) y su trabajo (useLayoutEditor) escriben al toque.
// Se corren los hooks REALES con un React mínimo y un disco simulado.
// Corre con: node src/lib/__tests__/guardarYaAlSalir.test.mjs
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'fakeReactLoader.mjs')));
const { renderHook } = await import('./helpers/fakeReact.mjs');
const { useTabs } = await import('../../hooks/useTabs.js');
const { useLayoutEditor } = await import('../../hooks/useLayoutEditor.js');
const { conectarGuardarYa, EVENTO_GUARDAR_YA } = await import('../guardarYa.js');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const oyentes = {};
const disco = { tabs: [], work: [] };
let pedidoDelMain = null; // lo que el preload le pasa a conectarGuardarYa
const listos = [];
globalThis.window = {
  printlayout: {
    openTabs: {
      load: async () => null,
      save: async (snap) => { disco.tabs.push(snap); return { ok: true }; },
    },
    workStates: {
      list: async () => [],
      load: async () => null,
      save: async (id, state) => { disco.work.push({ id, state }); return { ok: true }; },
      delete: async () => ({ ok: true }),
    },
    // Como el preload: corre el callback y DESPUÉS manda el "listo".
    app: { onGuardarYa: (cb) => { pedidoDelMain = () => { cb(); listos.push({ tabs: disco.tabs.length, work: disco.work.length }); }; return () => {}; } },
  },
  addEventListener: (ev, fn) => { (oyentes[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { oyentes[ev] = (oyentes[ev] || []).filter((f) => f !== fn); },
  dispatchEvent: (e) => { (oyentes[e.type] || []).slice().forEach((f) => f(e)); return true; },
};
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

conectarGuardarYa();
check('(preparación) quedó conectado al pedido del main', typeof pedidoDelMain === 'function');

console.log('\n1) Lista de pestañas: un cambio recién hecho');
{
  const h = renderHook(() => useTabs());
  await espera(20); // terminó de "restaurar" (no había nada)
  const antes = disco.tabs.length;
  h.result.createTab({ name: 'Pedido Peña' });
  await espera(10);
  check('(preparación) todavía no se guardó (esperando los 800 ms)', disco.tabs.length === antes, String(disco.tabs.length - antes));
  pedidoDelMain();
  const ult = disco.tabs[disco.tabs.length - 1];
  check('el main pide "guardá ya": se guarda en el momento', disco.tabs.length === antes + 1);
  check('con la pestaña nueva', !!ult && ult.tabs.some((t) => t.name === 'Pedido Peña'), JSON.stringify(ult && ult.tabs.map((t) => t.name)));
  check('el guardado salió ANTES del "listo"', listos[listos.length - 1].tabs === disco.tabs.length);
  await espera(900);
  check('y no se vuelve a guardar a los 800 ms', disco.tabs.length === antes + 1, String(disco.tabs.length - antes));
  pedidoDelMain();
  check('sin nada pendiente, no guarda de más', disco.tabs.length === antes + 1);
  h.unmount();
  check('al desmontar deja de escuchar', (oyentes[EVENTO_GUARDAR_YA] || []).length === 0, String((oyentes[EVENTO_GUARDAR_YA] || []).length));
}

console.log('\n2) Trabajo de la pestaña (fotos y asignaciones)');
{
  const tpl = { id: 'tpl_A', name: 'A', celdas: [{ id: 'c1', x: 0, y: 0, w: 10, h: 10 }] };
  const h = renderHook((t) => useLayoutEditor(t), tpl);
  await espera(20);
  const antes = disco.work.length;
  h.result.loadFromJob({ images: [{ id: 'foto1', name: 'a.jpg' }], assignmentsFront: ['foto1'], assignmentsBack: [null], minPages: 1 });
  await espera(10);
  check('(preparación) todavía no se guardó', disco.work.length === antes);
  pedidoDelMain();
  const ult = disco.work[disco.work.length - 1];
  check('el main pide "guardá ya": se guarda en el momento', disco.work.length === antes + 1 && ult.id === 'tpl_A');
  check('con la foto', ult && ult.state.images[0]?.id === 'foto1');
  check('antes del "listo"', listos[listos.length - 1].work === disco.work.length);
  h.unmount();
}

console.log(`\nguardarYaAlSalir: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
