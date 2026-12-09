// Deshacer / rehacer en las ventanas de recortar y editar + deformar al recortar.
//   node src/lib/__tests__/editHistoryDeform.test.mjs
import {
  createHistory, record, undo, redo, canUndo, canRedo, HISTORY_MAX,
} from '../editHistory.js';
import {
  clampFactor, normalizeDeform, isDeformed, changesShape, fitDisplayScale, deformDrag,
  panAfterRefit, visualSquare, deformedPhysicalMm, deformText, DEFORM_MIN, DEFORM_MAX,
} from '../cropDeform.js';
import { stretchedPixelSize } from '../imageBleed.js';

let ok = 0;
let mal = 0;
function check(nombre, cond, extra = '') {
  if (cond) { ok++; } else { mal++; console.log('  FALLA:', nombre, extra); }
}
const cerca = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const J = JSON.stringify;

console.log('1) Deshacer y rehacer');
{
  const h = createHistory();
  check('vacío: nada para deshacer ni rehacer', !canUndo(h, 'a') && !canRedo(h, 'a') && undo(h, 'a') === null && redo(h, 'a') === null);
  check('se anota el primer paso', record(h, 'a') === true && h.index === 0);
  check('con un solo paso no hay nada para deshacer', !canUndo(h, 'a') && undo(h, 'a') === null);
  check('un paso igual no se anota dos veces', record(h, 'a') === false && h.entries.length === 1);
  record(h, 'b');
  record(h, 'c');
  check('tres pasos', h.entries.length === 3 && canUndo(h, 'c') && !canRedo(h, 'c'));
  check('deshacer vuelve al anterior', undo(h, 'c') === 'b' && undo(h, 'b') === 'a');
  check('al principio no hay más para deshacer', undo(h, 'a') === null && !canUndo(h, 'a'));
  check('rehacer avanza', canRedo(h, 'a') && redo(h, 'a') === 'b' && redo(h, 'b') === 'c' && redo(h, 'c') === null);
  undo(h, 'c'); // queda en b
  check('un cambio nuevo borra lo que se podía rehacer', record(h, 'x') === true && J(h.entries) === J(['a', 'b', 'x']) && !canRedo(h, 'x'));

  // Ctrl+Z apretado ANTES de que el cambio se llegue a anotar.
  const g = createHistory();
  record(g, 'a');
  check('un cambio sin anotar también se puede deshacer', canUndo(g, 'b') && undo(g, 'b') === 'a');
  check('...y después rehacer', canRedo(g, 'a') && redo(g, 'a') === 'b');
  record(g, 'c');
  undo(g, 'c'); // en b
  check('con un cambio sin anotar no se puede rehacer', !canRedo(g, 'z') && redo(g, 'z') === null);

  const largo = createHistory();
  for (let i = 0; i < HISTORY_MAX + 30; i++) record(largo, 'p' + i);
  check('no crece sin límite', largo.entries.length === HISTORY_MAX && largo.index === HISTORY_MAX - 1);
  check('queda lo más nuevo', largo.entries[HISTORY_MAX - 1] === 'p' + (HISTORY_MAX + 29));
  check('algo que no es texto no se anota', record(createHistory(), { a: 1 }) === false);
}

console.log('2) Cuánto se puede deformar');
{
  check('un valor raro vale 1', clampFactor('x') === 1 && clampFactor(0) === 1 && clampFactor(-3) === 1);
  check('no pasa de los límites', clampFactor(99) === DEFORM_MAX && clampFactor(0.01) === DEFORM_MIN);
  check('un casi-1 es 1', J(normalizeDeform({ sx: 1.001, sy: 0.9995 })) === J({ sx: 1, sy: 1 }));
  check('un cambio de verdad queda', J(normalizeDeform({ sx: 1.1, sy: 1 })) === J({ sx: 1.1, sy: 1 }));
  check('sin datos → sin deformar', J(normalizeDeform(null)) === J({ sx: 1, sy: 1 }));
  check('1 y 1 no es deformada', !isDeformed(1, 1) && isDeformed(1.1, 1) && isDeformed(1, 0.9));
  check('agrandar parejo no cambia la forma', isDeformed(1.2, 1.2) && !changesShape(1.2, 1.2) && changesShape(1.2, 1));
}

console.log('3) Cómo se ve');
{
  // Imagen de 3000×2000 en un lugar de 1500×800: manda el alto (0,4).
  check('entra en el lugar', cerca(fitDisplayScale(3000, 2000, 1, 1, 1500, 800), 0.4));
  // Estirada al doble de ancho: ahora manda el ancho (1500 / 6000).
  check('estirada: se achica para entrar', cerca(fitDisplayScale(3000, 2000, 2, 1, 1500, 800), 0.25));
  check('una imagen chica no se agranda', fitDisplayScale(100, 100, 1, 1, 1500, 800) === 1);
  const sq = visualSquare(300, 200, 1, 1);
  check('sin deformar: cuadrado centrado', J(sq) === J({ x: 50, y: 0, w: 200, h: 200 }), J(sq));
  const sq2 = visualSquare(300, 200, 2, 1); // se ve de 600×200
  check('estirada: lo que se VE es un cuadrado', cerca(sq2.w * 2, sq2.h * 1) && cerca(sq2.x + sq2.w / 2, 150) && cerca(sq2.h, 200), J(sq2));
}

console.log('4) Arrastrar un lado');
{
  // Imagen 1000×1000 vista a 0,5 px/px; la pieza es el cuadrado del medio (400..600).
  const start = { sx: 1, sy: 1, pan: { x: 0, y: 0 }, zoom: 1, b: 0.5, W: 1000, H: 1000, bbox: { x: 400, y: 400, w: 200, h: 200 } };
  // La pieza se ve de 100 px. Arrastro el lado derecho 20 px hacia afuera → 120 px.
  let r = deformDrag(start, 'e', 20, 0);
  check('lado derecho +20 px: 20 % más ancha', cerca(r.sx, 1.2) && r.sy === 1, J(r));
  // El lado izquierdo de la pieza tiene que quedar donde estaba en la pantalla.
  const xIzq = (s, pan) => pan.x + start.zoom * start.b * s * (start.bbox.x - start.W / 2);
  check('el lado de enfrente no se mueve', cerca(xIzq(1, start.pan), xIzq(r.sx, r.pan)), J(r.pan));
  const xDer = (s, pan) => pan.x + start.zoom * start.b * s * (start.bbox.x + start.bbox.w - start.W / 2);
  check('el lado agarrado sigue al mouse', cerca(xDer(r.sx, r.pan) - xDer(1, start.pan), 20));

  r = deformDrag(start, 'w', -20, 0); // lado izquierdo hacia la izquierda = más ancha
  check('lado izquierdo hacia afuera: más ancha', cerca(r.sx, 1.2), J(r));
  check('...y el derecho queda quieto', cerca(xDer(1, start.pan), xDer(r.sx, r.pan)));

  r = deformDrag(start, 's', 0, -10); // de abajo hacia arriba = más petisa
  check('lado de abajo hacia adentro: más baja', cerca(r.sy, 0.9) && r.sx === 1, J(r));
  r = deformDrag(start, 'n', 0, -10); // de arriba hacia arriba = más alta
  check('lado de arriba hacia afuera: más alta', cerca(r.sy, 1.1), J(r));

  r = deformDrag(start, 'e', 100000, 0);
  check('no se pasa del máximo', r.sx === DEFORM_MAX);
  r = deformDrag(start, 'e', -100000, 0);
  check('no se pasa del mínimo', r.sx === DEFORM_MIN);
  r = deformDrag(start, 'e', 0, 50);
  check('mover el mouse para el otro lado no cambia nada', r.sx === 1 && r.sy === 1 && r.pan.x === 0);

  // Con zoom 2 y ya estirada.
  const s2 = { ...start, sx: 1.5, zoom: 2 }; // la pieza se ve de 200×1.5 = 300 px
  r = deformDrag(s2, 'e', 30, 0);
  check('con zoom: el lado sigue al mouse', cerca(r.sx, 1.5 * 330 / 300), J(r));

  // Al soltar, la vista se acomoda sin que la pieza salte.
  const centro = (pan, s, b) => pan.x + 1 * b * s * (500 + 100 - 500);
  const pieza = { x: 500, y: 500, w: 200, h: 200 };
  const antes = { x: 7, y: -3 };
  const despues = panAfterRefit(antes, { zoom: 1, W: 1000, H: 1000, bbox: pieza, sx: 1.3, sy: 1, bOld: 0.5, bNew: 0.4 });
  check('al reacomodar, el centro de la pieza no salta', cerca(centro(antes, 1.3, 0.5), centro(despues, 1.3, 0.4)), J(despues));
}

console.log('5) Lo que queda');
{
  const f = deformedPhysicalMm({ w: 100, h: 50 }, { w: 0.5, h: 0.5 }, 1.2, 1);
  check('tamaño real: la parte recortada y estirada', cerca(f.w, 60) && cerca(f.h, 25), J(f));
  check('sin tamaño real → nada', deformedPhysicalMm(null, { w: 1, h: 1 }, 2, 2) === null);
  const g = deformedPhysicalMm({ w: 100, h: 50 }, null);
  check('sin recorte ni deformación queda igual', cerca(g.w, 100) && cerca(g.h, 50));

  check('sin deformar no avisa nada', deformText(1, 1) === '');
  check('más ancha', deformText(1.1, 1) === '10,0 % más ancha que el original', deformText(1.1, 1));
  check('más alta', deformText(1, 1.25) === '25,0 % más alta que el original', deformText(1, 1.25));
  check('achicar el ancho = más alta', /más alta/.test(deformText(0.8, 1)), deformText(0.8, 1));
  check('pareja: avisa que no deforma', /sin deformar/.test(deformText(1.2, 1.2)) && /más grande/.test(deformText(1.2, 1.2)), deformText(1.2, 1.2));
  check('un pelito', /menos de 0,1/.test(deformText(1.0004, 1)), deformText(1.0004, 1));

  // Los píxeles: crece el lado que se estira, el otro no pierde definición.
  let p = stretchedPixelSize(1000, 500, 1.2 / 1);
  check('más ancha: crece el ancho', p.w === 1200 && p.h === 500, J(p));
  p = stretchedPixelSize(1000, 500, 0.8 / 1);
  check('más angosta: crece el alto (no se pierde definición)', p.w === 1000 && p.h === 625, J(p));
}

console.log(mal ? `\n${mal} FALLARON (${ok} OK)` : `\nTodo OK (${ok})`);
process.exit(mal ? 1 : 0);
