// Hoja en blanco, hallazgos medios de la auditoría v0.1.242:
//   M6.3  recortar una imagen sin medida (se mide a 300 ppp) que se vuelve a
//         dibujar desde el PDF con más píxeles: lo que queda conserva sus mm
//         (antes "crecía" de golpe);
//   M6.5  el recorte entra en el deshacer, abrir "Recortar" no borra el deshacer
//         y al volver a la pestaña se sigue pudiendo deshacer;
//   m6.6  con una ventana abierta (imprimir…) o escribiendo en un casillero, las
//         teclas de la hoja (flechas, Supr, L/R/T…, Ctrl+Z) no la tocan;
//   m6.8  girar la imagen gira también el punto de enfoque elegido a mano.
// Se corre el hook REAL (useEditHistory) con un React mínimo.
// Correr: node src/lib/__tests__/freeSheetMedios.test.mjs
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(AQUI, '..', '..', '..');
register(pathToFileURL(path.join(AQUI, 'helpers', 'fakeReactLoader.mjs')));

// Una ventana falsa: solo escucha teclas (el hook de deshacer las pide).
const oyentes = [];
globalThis.window = {
  addEventListener: (tipo, fn) => oyentes.push({ tipo, fn }),
  removeEventListener: (tipo, fn) => { const i = oyentes.findIndex((o) => o.tipo === tipo && o.fn === fn); if (i >= 0) oyentes.splice(i, 1); },
};
const tecla = (key, mas = {}) => {
  const e = { key, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: null, stopPropagation() {}, preventDefault() { this.prevenido = true; }, ...mas };
  for (const o of [...oyentes]) if (o.tipo === 'keydown') o.fn(e);
  return e;
};

const { renderHook } = await import('./helpers/fakeReact.mjs');
const { useEditHistory } = await import('../useEditHistory.js');
const {
  afterCrop, naturalSizeMm, scalePercent, sheetKeysBlocked, isTypingField,
} = await import('../freeSheet.js');
const {
  sheetMemory, newSheetMemory, sheetSnapshot, rememberCrop, imagesToRestore, pruneVersions, HOJAS_CON_MEMORIA,
} = await import('../freeSheetHistory.js');
const { rotateFocalPoint90CW, rotateFaces90CW } = await import('../imageRotate.js');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const cerca = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;

console.log('\n1) M6.3 — recortar conserva los mm');
{
  // Página de PDF sin medida: 1000×600 px → a 300 ppp mide 84,67×50,8 mm.
  const vieja = { id: 'a', width: 1000, height: 600, dataUrl: 'vieja' };
  const nat = naturalSizeMm(vieja);
  const item = { id: 'o1', imageId: 'a', x: 10, y: 10, w: nat.w, h: nat.h, rot: 0 };
  // Recorte de la mitad izquierda, vuelto a dibujar desde el PDF con MÁS
  // píxeles (1200×1200 en vez de 500×600).
  const cambios = { dataUrl: 'nueva', width: 1200, height: 1200, physicalSizeMm: null };
  const recorte = { frac: { x: 0, y: 0, w: 0.5, h: 1 }, sx: 1, sy: 1 };
  // Cómo lo hacía antes: escala por los píxeles nuevos → la pieza crece.
  const viejoK = naturalSizeMm({ ...vieja, ...cambios }).w / nat.w;
  check('(antes: con los píxeles nuevos la pieza cambiaba de tamaño)', !cerca(item.w * viejoK, nat.w / 2), `${(item.w * viejoK).toFixed(2)} mm`);
  const r = afterCrop([item], vieja, cambios, recorte);
  const it = r.items[0];
  check('la pieza queda de la mitad del ancho y el mismo alto', cerca(it.w, nat.w / 2) && cerca(it.h, nat.h), `${it.w}×${it.h}`);
  check('queda centrada donde estaba', cerca(it.x + it.w / 2, item.x + item.w / 2) && cerca(it.y + it.h / 2, item.y + item.h / 2));
  check('la imagen recortada sabe cuánto mide (la mitad de lo que medía)', cerca(r.cambios.physicalSizeMm.w, nat.w / 2, 0.001) && cerca(r.cambios.physicalSizeMm.h, nat.h, 0.001), J(r.cambios.physicalSizeMm));
  const s = scalePercent(it, { ...vieja, ...r.cambios });
  check('la escala sigue en 100 % ("1:1" no la agranda)', cerca(s.w, 100, 0.1) && cerca(s.h, 100, 0.1), J(s));

  // Con medida (PDF importado a la hoja): la que manda la ventana de recortar.
  const conMedida = { id: 'b', width: 1000, height: 600, physicalSizeMm: { w: 200, h: 120 } };
  const itb = { id: 'o2', imageId: 'b', x: 0, y: 0, w: 100, h: 60, rot: 0 };
  const rb = afterCrop([itb], conMedida, { width: 900, height: 900, physicalSizeMm: { w: 100, h: 120 } }, recorte);
  check('con medida: igual que antes (mitad de ancho, misma escala 50 %)', cerca(rb.items[0].w, 50) && cerca(rb.items[0].h, 60), J(rb.items[0]));

  // Deformada (sx 1,2) y girada 90° en la hoja.
  const girado = { id: 'o3', imageId: 'a', x: 0, y: 0, w: nat.h, h: nat.w, rot: 90 };
  const rd = afterCrop([girado], vieja, cambios, { frac: { w: 0.5, h: 1 }, sx: 1.2, sy: 1 });
  check('deformada y girada: el lado que corresponde', cerca(rd.items[0].h, nat.w * 0.5 * 1.2) && cerca(rd.items[0].w, nat.h), J(rd.items[0]));

  // Otras imágenes no se tocan; sin datos del recorte, como siempre.
  const otra = { id: 'o4', imageId: 'z', x: 1, y: 2, w: 3, h: 4, rot: 0 };
  check('los objetos de otras imágenes quedan igual', afterCrop([otra], vieja, cambios, recorte).items[0] === otra);
  const sinInfo = afterCrop([item], vieja, { width: 500, height: 600 });
  check('sin datos del recorte: por los píxeles, como antes', cerca(sinInfo.items[0].w, nat.w / 2) && !('physicalSizeMm' in sinInfo.cambios));
}

console.log('\n2) M6.5 — el recorte entra en el deshacer (cuentas)');
{
  const mem = newSheetMemory();
  const vieja = { id: 'a', dataUrl: 'ORIGINAL', width: 1000, height: 600, physicalSizeMm: null, faces: [{ x: 1 }] };
  const cambios = { dataUrl: 'RECORTADA', width: 500, height: 600, physicalSizeMm: { w: 42, h: 50 }, faces: [] };
  const fotoA = J(sheetSnapshot(mem, { w: 210, h: 297 }, [{ id: 'o', w: 84 }]));
  rememberCrop(mem, vieja, cambios);
  const fotoB = J(sheetSnapshot(mem, { w: 210, h: 297 }, [{ id: 'o', w: 42 }]));
  mem.history.entries.push(fotoA, fotoB); mem.history.index = 1;
  // Deshacer → la foto A: la imagen vuelve a la original.
  let r = imagesToRestore(mem, JSON.parse(fotoA).vers);
  check('deshacer: la imagen vuelve a como era', r.length === 1 && r[0].id === 'a' && r[0].cambios.dataUrl === 'ORIGINAL' && r[0].cambios.width === 1000 && r[0].cambios.physicalSizeMm === null && r[0].cambios.faces.length === 1, J(r));
  check('y la foto de ahora coincide con la A (no se anota un paso de más)', J(sheetSnapshot(mem, { w: 210, h: 297 }, [{ id: 'o', w: 84 }])) === fotoA);
  r = imagesToRestore(mem, JSON.parse(fotoB).vers);
  check('rehacer: vuelve la recortada', r.length === 1 && r[0].cambios.dataUrl === 'RECORTADA');
  check('sin cambios de imagen entre dos fotos: no se toca ninguna', imagesToRestore(mem, JSON.parse(fotoB).vers).length === 0);

  // Dos recortes seguidos: se vuelve de a uno.
  rememberCrop(mem, { ...vieja, ...cambios }, { ...cambios, dataUrl: 'OTRA VEZ' });
  const fotoC = J(sheetSnapshot(mem, { w: 210, h: 297 }, [{ id: 'o', w: 20 }]));
  mem.history.entries.push(fotoC); mem.history.index = 2;
  r = imagesToRestore(mem, JSON.parse(fotoB).vers);
  check('segundo recorte deshecho: queda el primero', r[0]?.cambios.dataUrl === 'RECORTADA');
  // Lo que ya no alcanza ningún paso se suelta (pesa).
  mem.history.entries = [fotoA]; mem.history.index = 0;
  imagesToRestore(mem, JSON.parse(fotoA).vers);
  pruneVersions(mem);
  check('versiones que ningún paso usa se sueltan (queda solo la original)', mem.versiones.size === 1 && mem.versiones.has(mem.base.a), [...mem.versiones.keys()].join(','));

  // La memoria es por hoja (pestaña) y sobrevive a volver a montar la pantalla.
  const m1 = sheetMemory('tab-1');
  check('misma pestaña = misma memoria', sheetMemory('tab-1') === m1 && sheetMemory('tab-2') !== m1);
  for (let i = 0; i < HOJAS_CON_MEMORIA + 2; i++) sheetMemory(`otra-${i}`);
  check(`se recuerdan las últimas ${HOJAS_CON_MEMORIA} hojas (las viejas se olvidan)`, sheetMemory('tab-1') !== m1);
}

console.log('\n3) M6.5 — el hook de deshacer (React mínimo)');
{
  const hoja = { v: 'A' };
  const mk = (history) => (p) => useEditHistory({
    active: p.active, resetKey: 'hoja', history, snapshot: { v: p.v },
    restore: (s) => { hoja.v = s.v; }, isHolding: () => false, keysOff: p.keysOff ?? null,
  });

  // Antes (sin historia de afuera): abrir Recortar (active=false) la borraba.
  {
    const h = renderHook(mk(null), { active: true, v: 'A' });
    await espera(90);
    h.rerender({ active: true, v: 'B' }); await espera(350);
    h.rerender({ active: false, v: 'B' }); await espera(20);
    h.rerender({ active: true, v: 'B' }); await espera(90);
    check('(antes: después de abrir Recortar ya no se podía deshacer)', h.result.canUndo === false);
    h.unmount();
  }

  const mem = newSheetMemory();
  let h = renderHook(mk(mem.history), { active: true, v: 'A' });
  await espera(90);
  h.rerender({ active: true, v: 'B' }); await espera(350);
  // Se abre Recortar y se recorta (el cambio llega mientras está en pausa).
  h.rerender({ active: false, v: 'B' }); await espera(20);
  h.rerender({ active: false, v: 'C' }); await espera(20);
  h.rerender({ active: true, v: 'C' }); await espera(350);
  check('abrir Recortar no borra el deshacer', h.result.canUndo === true);
  check('Ctrl+Z deshace el recorte (vuelve a B)', h.result.undo() === true && hoja.v === 'B', hoja.v);
  h.rerender({ active: true, v: 'B' }); await espera(20);
  check('y otra vez, lo de antes (vuelve a A)', h.result.undo() === true && hoja.v === 'A', hoja.v);
  h.rerender({ active: true, v: 'A' }); await espera(20);
  // Cambiar de pestaña = la pantalla se desmonta; al volver se monta de nuevo.
  h.unmount();
  h = renderHook(mk(mem.history), { active: true, v: 'A' });
  await espera(90);
  check('al volver a la pestaña se puede rehacer lo deshecho', h.result.canRedo === true && h.result.redo() === true && hoja.v === 'B', hoja.v);
  h.rerender({ active: true, v: 'B' }); await espera(20);
  check('y deshacer otra vez', h.result.undo() === true && hoja.v === 'A');
  h.rerender({ active: true, v: 'A' }); await espera(20);
  h.result.redo(); h.rerender({ active: true, v: 'B' }); await espera(20);

  // m6.6: Ctrl+Z con otra ventana encima no toca la hoja.
  h.rerender({ active: true, v: 'B', keysOff: () => true }); await espera(20);
  tecla('z');
  check('con una ventana abierta, Ctrl+Z no deshace la hoja de atrás', hoja.v === 'B', hoja.v);
  h.rerender({ active: true, v: 'B', keysOff: () => false }); await espera(20);
  tecla('z');
  check('sin ventana, Ctrl+Z deshace', hoja.v === 'A', hoja.v);
  h.unmount();
}

console.log('\n4) m6.6 — teclas con una ventana abierta o escribiendo');
{
  const el = (tag, dentro = true, extra = {}) => ({ tagName: tag, dentro, ...extra });
  const raiz = { contains: (x) => !!x?.dentro };
  const body = el('BODY', false);
  const doc = (ventana, activo = body) => ({ body, activeElement: activo, querySelector: (s) => (ventana && s === '.fixed.inset-0' ? {} : null) });
  check('sin ventana, foco en la página: la hoja responde', sheetKeysBlocked({ target: body }, doc(false), raiz) === false);
  check('sin ventana, foco en la hoja: responde', sheetKeysBlocked({ target: el('DIV') }, doc(false), raiz) === false);
  check('con la ventana de Imprimir abierta y el foco en la página: NO (antes sí)', sheetKeysBlocked({ target: body }, doc(true), raiz) === true);
  check('foco en un botón de la ventana: no', sheetKeysBlocked({ target: el('BUTTON', false) }, doc(false), raiz) === true);
  check('escribiendo en un casillero de la hoja: no', sheetKeysBlocked({ target: el('INPUT') }, doc(false), raiz) === true);
  check('foco en una lista (select) aunque la tecla llegue a la página: no', sheetKeysBlocked({ target: body }, doc(false, el('SELECT')), raiz) === true);
  check('texto editable: es casillero', isTypingField({ tagName: 'DIV', isContentEditable: true }) && !isTypingField({ tagName: 'BUTTON' }));
  const src = fs.readFileSync(path.join(REPO, 'src', 'components', 'FreeSheet.jsx'), 'utf8');
  check('la hoja usa esa regla para sus teclas y para Ctrl+Z', /sheetKeysBlocked\(e, document, raizRef\.current\)/.test(src) && /keysOff: \(\) => hayVentana\(\)/.test(src));
  check('todas las ventanas cuentan (también las de z-[60])', /querySelector\(VENTANA_SELECTOR\)/.test(src) && !/\.fixed\.inset-0\.z-50/.test(src));
}

console.log('\n5) M6.5 en la pantalla de la hoja');
{
  const src = fs.readFileSync(path.join(REPO, 'src', 'components', 'FreeSheet.jsx'), 'utf8');
  check('la historia vive afuera, por pestaña', /history: memoria\.history/.test(src) && /sheetMemory\(historyKey\)/.test(src));
  check('el recorte se anota y se recorta con afterCrop', /rememberCrop\(memoria, vieja, r\.cambios\)/.test(src) && /afterCrop\(items, vieja, cambios, recorte\)/.test(src));
  check('deshacer vuelve las imágenes', /imagesToRestore\(memoria, s\.vers\)/.test(src));
  const app = fs.readFileSync(path.join(REPO, 'src', 'App.jsx'), 'utf8');
  check('App le pasa la pestaña', /historyKey=\{activeTabId\}/.test(app));
  const crop = fs.readFileSync(path.join(REPO, 'src', 'components', 'ImageCropModal.jsx'), 'utf8');
  check('la ventana de recortar manda qué parte quedó', /\}, recorte\);/.test(crop));
}

console.log('\n6) m6.8 — girar gira el enfoque');
{
  const fp = rotateFocalPoint90CW({ x: 0.2, y: 0.1 });
  check('arriba a la izquierda → arriba a la derecha', cerca(fp.x, 0.9, 1e-9) && cerca(fp.y, 0.2, 1e-9), J(fp));
  // Igual que las caras: el centro de una cara y el enfoque puesto encima siguen juntos.
  const W = 1000, H = 600;
  const cara = { x: 100, y: 50, width: 80, height: 40 };
  const enfoque = { x: (cara.x + cara.width / 2) / W, y: (cara.y + cara.height / 2) / H };
  const [c2] = rotateFaces90CW([cara], W, H);
  const e2 = rotateFocalPoint90CW(enfoque);
  check('el enfoque sigue sobre la misma cara', cerca(e2.x * H, c2.x + c2.width / 2, 1e-6) && cerca(e2.y * W, c2.y + c2.height / 2, 1e-6), `${J(e2)} vs ${J(c2)}`);
  let p = { x: 0.3, y: 0.7 };
  for (let i = 0; i < 4; i++) p = rotateFocalPoint90CW(p);
  check('cuatro giros = como estaba', cerca(p.x, 0.3, 1e-9) && cerca(p.y, 0.7, 1e-9));
  check('sin enfoque manual queda sin enfoque', rotateFocalPoint90CW(null) === null && rotateFocalPoint90CW(undefined) === null);
  const app = fs.readFileSync(path.join(REPO, 'src', 'App.jsx'), 'utf8');
  check('"Girar" de la imagen y el giro automático lo usan', (app.match(/focalPoint: rotateFocalPoint90CW\((?:img|actual)\.focalPoint\)/g) || []).length === 2);
}

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exit(fail ? 1 : 0);
