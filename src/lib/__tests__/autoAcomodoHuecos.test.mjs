// Auditoría G4.2: "Cantidad por foto" / auto-acomodar arman una plantilla nueva
// y le vuelcan las fotos con un mapa casillero → foto. Los casilleros SIN foto
// (huecos) se quedaban con lo que había antes en memoria: fotos de la pestaña
// anterior (pedido A×5, B×2 salía B×7). Ahora el acomodo es completo: los
// huecos quedan vacíos.
// Corre con: node src/lib/__tests__/autoAcomodoHuecos.test.mjs
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'fakeReactLoader.mjs')));
const { renderHook } = await import('./helpers/fakeReact.mjs');
const { useLayoutEditor } = await import('../../hooks/useLayoutEditor.js');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

globalThis.window = {
  printlayout: { workStates: {
    list: async () => [], load: async () => null, save: async () => ({ ok: true }), delete: async () => ({ ok: true }),
  } },
  addEventListener: () => {}, removeEventListener: () => {},
};

const celdas = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, x: i * 20, y: 0, w: 10, h: 10 }));
const T = { id: 'tabtpl_pack', name: 'pack', celdas: celdas(7) };

const h = renderHook((t) => useLayoutEditor(t), T);
await espera(20);
// Lo que quedó en memoria de antes (ej. la pestaña anterior): B en todos lados.
h.result.loadImagesWithMapping([{ id: 'B', name: 'b.jpg' }], [0, 0, 0, 0, 0, 0, 0]);
await espera(10);
check('arranque: B en los 7', h.result.assignmentsFront.filter((x) => x === 'B').length === 7);
// Acomodo nuevo: A×5 y dos huecos.
h.result.loadImagesWithMapping([{ id: 'A', name: 'a.jpg' }], [0, 0, 0, 0, 0, -1, -1]);
await espera(10);
const f = h.result.assignmentsFront;
check('A en los 5 casilleros pedidos', f.slice(0, 5).every((x) => x === 'A'), JSON.stringify(f));
check('los huecos quedan VACÍOS (no con la foto de antes)', f[5] === null && f[6] === null, JSON.stringify(f));
check('ningún B suelto', !f.includes('B'), JSON.stringify(f));
check('dorso vacío', h.result.assignmentsBack.every((x) => x === null));
h.unmount();

console.log(`\nAUTO-ACOMODO HUECOS: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
