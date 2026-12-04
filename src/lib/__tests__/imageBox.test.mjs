// Deformar la imagen en "Editar imagen": la caja de la imagen y sus tiradores.
//   node src/lib/__tests__/imageBox.test.mjs
import {
  contentBoxMm, boxToParams, validBox, resizeBox, setBoxSize, restoreAspect, stretchPercent,
} from '../imageBox.js';
import { stretchedPixelSize, shrinkContentSizeMm } from '../imageBleed.js';

let ok = 0;
let mal = 0;
function check(nombre, cond, extra = '') {
  if (cond) { ok++; } else { mal++; console.log('  FALLA:', nombre, extra); }
}
const cerca = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const igual = (a, b, tol = 1e-6) => cerca(a.x, b.x, tol) && cerca(a.y, b.y, tol) && cerca(a.w, b.w, tol) && cerca(a.h, b.h, tol);
const J = JSON.stringify;

const celda = { w: 90, h: 180 };

console.log('1) Dónde queda la imagen según el método');
{
  // Encoger al 100 %: una imagen 1:2 llena justo una celda 90×180.
  let b = contentBoxMm({ method: 'shrinkBleed', fillMode: 'mirror', aspect: 0.5, targetMm: celda, shrinkPercent: 100 });
  check('encoger 100 % llena la celda', igual(b, { x: 0, y: 0, w: 90, h: 180 }), J(b));
  // Al 50 % queda centrada a la mitad.
  b = contentBoxMm({ method: 'shrinkBleed', fillMode: 'mirror', aspect: 0.5, targetMm: celda, shrinkPercent: 50 });
  check('encoger 50 % queda centrada', igual(b, { x: 22.5, y: 45, w: 45, h: 90 }), J(b));
  // Con corrimiento.
  b = contentBoxMm({ method: 'shrinkBleed', fillMode: 'mirror', aspect: 0.5, targetMm: celda, shrinkPercent: 50, offsetMm: { x: 10, y: -5 } });
  check('el corrimiento mueve la caja', igual(b, { x: 32.5, y: 40, w: 45, h: 90 }), J(b));
  // Una imagen cuadrada en una celda alta: manda el ancho.
  b = contentBoxMm({ method: 'shrinkBleed', fillMode: 'mirror', aspect: 1, targetMm: celda, shrinkPercent: 100 });
  check('cuadrada en celda alta', igual(b, { x: 0, y: 45, w: 90, h: 90 }), J(b));
  // Más del 100 %: se pasa de la celda.
  b = contentBoxMm({ method: 'shrinkBleed', fillMode: 'mirror', aspect: 0.5, targetMm: celda, shrinkPercent: 150 });
  check('150 % se pasa de la celda', igual(b, { x: -22.5, y: -45, w: 135, h: 270 }), J(b));
  // Espejo: el tamaño es el declarado (sin deformar).
  b = contentBoxMm({ method: 'mirror', aspect: 0.5, srcMm: { w: 80, h: 160 }, targetMm: celda });
  check('espejo usa el tamaño declarado', igual(b, { x: 5, y: 10, w: 80, h: 160 }), J(b));
  // Espejo con declarado de otra proporción: la imagen entra adentro sin deformarse.
  b = contentBoxMm({ method: 'mirror', aspect: 1, srcMm: { w: 80, h: 160 }, targetMm: celda });
  check('espejo no deforma', igual(b, { x: 5, y: 50, w: 80, h: 80 }), J(b));
  // Espejo con declarado más grande que la celda: se achica para entrar.
  b = contentBoxMm({ method: 'color', aspect: 0.5, srcMm: { w: 180, h: 360 }, targetMm: celda });
  check('declarado gigante se achica', igual(b, { x: 0, y: 0, w: 90, h: 180 }), J(b));
  // Recortar: tapa todo + zoom.
  b = contentBoxMm({ method: 'crop', aspect: 1, srcMm: { w: 90, h: 90 }, targetMm: celda, cropPercent: 0 });
  check('recortar tapa toda la celda', igual(b, { x: -45, y: 0, w: 180, h: 180 }), J(b));
  b = contentBoxMm({ method: 'crop', aspect: 0.5, srcMm: celda, targetMm: celda, cropPercent: 10 });
  check('recortar 10 % agranda 10 %', igual(b, { x: -4.5, y: -9, w: 99, h: 198 }), J(b));
  check('9-slice no tiene caja', contentBoxMm({ method: 'nineSlice', aspect: 1, srcMm: celda, targetMm: celda }) === null);
  check('sin medidas → null', contentBoxMm({ method: 'mirror', aspect: 1, srcMm: celda, targetMm: { w: 0, h: 10 } }) === null);
}

console.log('2) De la caja a los ajustes, ida y vuelta');
{
  const nat = 0.5; // proporción del archivo
  for (const box of [
    { x: 0, y: 0, w: 90, h: 180 },
    { x: 5, y: 12, w: 70, h: 150 },   // más angosta que la original
    { x: -10, y: 30, w: 110, h: 100 }, // más ancha y pasada de la celda
    { x: 20, y: 20, w: 30, h: 30 },
  ]) {
    const p = boxToParams(box, celda, nat);
    const vuelta = contentBoxMm({
      method: 'shrinkBleed', fillMode: 'mirror', aspect: nat * p.stretch, targetMm: celda,
      shrinkPercent: p.shrinkPercent, offsetMm: p.offsetMm,
    });
    check(`ida y vuelta ${J(box)}`, igual(vuelta, box, 1e-6), J(vuelta));
  }
  const p = boxToParams({ x: 0, y: 0, w: 90, h: 180 }, celda, 0.5);
  check('caja = celda → 100 %, sin deformar, centrada',
    cerca(p.shrinkPercent, 100) && cerca(p.stretch, 1) && cerca(p.offsetMm.x, 0) && cerca(p.offsetMm.y, 0), J(p));
  const q = boxToParams({ x: 0, y: 0, w: 90, h: 90 }, celda, 0.5);
  check('aplastada a la mitad de alto → el doble de ancha', cerca(q.stretch, 2), J(q));
  check('válida', validBox({ x: 0, y: 0, w: 90, h: 180 }, celda, 0.5));
  check('muy chica → no', !validBox({ x: 0, y: 0, w: 5, h: 10 }, celda, 0.5));
  check('muy grande → no', !validBox({ x: 0, y: 0, w: 200, h: 400 }, celda, 0.5));
  check('demasiado deformada → no', !validBox({ x: 0, y: 0, w: 90, h: 20 }, celda, 0.5));
  check('sin tamaño → no', !validBox({ x: 0, y: 0, w: 0, h: 20 }, celda, 0.5));
  check('null → no', !validBox(null, celda, 0.5));
}

console.log('3) Tiradores (reglas de Corel)');
{
  const s = { x: 10, y: 20, w: 60, h: 120 };
  // Lado derecho: estira solo el ancho (deforma), el izquierdo queda quieto.
  let r = resizeBox(s, 'e', { x: 85, y: 500 });
  check('lado derecho estira el ancho', igual(r, { x: 10, y: 20, w: 75, h: 120 }), J(r));
  // Lado de arriba, pasándose de la celda (negativo): se puede.
  r = resizeBox(s, 'n', { x: 0, y: -15 });
  check('lado de arriba puede salir de la celda', igual(r, { x: 10, y: -15, w: 60, h: 155 }), J(r));
  // Lado izquierdo con Shift: desde el centro (el derecho se mueve igual).
  r = resizeBox(s, 'w', { x: 0, y: 0 }, { shift: true });
  check('Shift en un lado: desde el centro', igual(r, { x: 0, y: 20, w: 80, h: 120 }), J(r));
  // Esquina: parejo, con la esquina de enfrente quieta.
  r = resizeBox(s, 'se', { x: 100, y: 100 });
  check('esquina agranda parejo', cerca(r.w / r.h, 0.5) && cerca(r.x, 10) && cerca(r.y, 20) && cerca(r.w, 90), J(r));
  r = resizeBox(s, 'nw', { x: 40, y: 130 });
  check('esquina achica parejo', cerca(r.w / r.h, 0.5) && cerca(r.x + r.w, 70) && cerca(r.y + r.h, 140), J(r));
  // Esquina con Alt: libre.
  r = resizeBox(s, 'se', { x: 100, y: 100 }, { alt: true });
  check('Alt en la esquina: libre', igual(r, { x: 10, y: 20, w: 90, h: 80 }), J(r));
  // Esquina con Shift: parejo desde el centro.
  r = resizeBox(s, 'se', { x: 80, y: 80 }, { shift: true });
  check('Shift en la esquina: parejo desde el centro',
    cerca(r.w / r.h, 0.5) && cerca(r.x + r.w / 2, 40) && cerca(r.y + r.h / 2, 80) && cerca(r.w, 80), J(r));
  // No se da vuelta ni queda en cero.
  r = resizeBox(s, 'e', { x: -50, y: 0 });
  check('no se da vuelta', r.w >= 1 && cerca(r.x, 10), J(r));
}

console.log('4) Imán a las líneas (borde de la celda y corte)');
{
  const s = { x: 10, y: 20, w: 60, h: 120 };
  const lineasX = [0, 2, 88, 90];
  const lineasY = [0, 2, 178, 180];
  const o = { snapX: lineasX, snapY: lineasY, snapDist: 1.5 };
  let r = resizeBox(s, 'e', { x: 87.2, y: 0 }, o);
  check('el lado se pega al corte', igual(r, { x: 10, y: 20, w: 78, h: 120 }), J(r));
  r = resizeBox(s, 'e', { x: 89.4, y: 0 }, o);
  check('…o al borde de la celda, el que esté más cerca', igual(r, { x: 10, y: 20, w: 80, h: 120 }), J(r));
  r = resizeBox(s, 'e', { x: 80, y: 0 }, o);
  check('lejos de las líneas no se pega', igual(r, { x: 10, y: 20, w: 70, h: 120 }), J(r));
  r = resizeBox(s, 'n', { x: 0, y: 1.1 }, o);
  check('lado de arriba al corte', igual(r, { x: 10, y: 2, w: 60, h: 138 }), J(r));
  r = resizeBox(s, 'se', { x: 89, y: 179.3 }, { ...o, alt: true });
  check('esquina libre: se pegan los dos lados', igual(r, { x: 10, y: 20, w: 80, h: 160 }), J(r));
  // Esquina pareja: se pega un lado y el otro acompaña sin deformar.
  r = resizeBox(s, 'se', { x: 87.5, y: 100 }, o);
  check('esquina pareja: se pega y no deforma', cerca(r.x + r.w, 88) && cerca(r.w / r.h, 0.5) && cerca(r.x, 10) && cerca(r.y, 20), J(r));
  r = resizeBox(s, 'e', { x: 87.2, y: 0 }, { ...o, snapDist: 0 });
  check('sin imán queda donde está el mouse', igual(r, { x: 10, y: 20, w: 77.2, h: 120 }), J(r));
  // Desde el centro, con imán.
  r = resizeBox({ x: 15, y: 20, w: 60, h: 120 }, 'e', { x: 87.3, y: 0 }, { ...o, shift: true });
  check('Shift + imán: el lado llega a la línea y el centro no se mueve',
    cerca(r.x + r.w, 88) && cerca(r.x + r.w / 2, 45), J(r));
}

console.log('5) Escribir la medida y volver a la proporción');
{
  const b = { x: 10, y: 20, w: 60, h: 120 };
  let r = setBoxSize(b, { w: 30 });
  check('ancho con proporción: el alto acompaña', igual(r, { x: 25, y: 50, w: 30, h: 60 }), J(r));
  r = setBoxSize(b, { w: 30 }, { keepAspect: false });
  check('ancho libre: el alto no cambia', igual(r, { x: 25, y: 20, w: 30, h: 120 }), J(r));
  r = setBoxSize(b, { h: 100 }, { keepAspect: false });
  check('alto libre: el ancho no cambia', igual(r, { x: 10, y: 30, w: 60, h: 100 }), J(r));
  r = setBoxSize(b, { w: 'abc' });
  check('un valor que no es número no cambia nada', igual(r, b), J(r));
  r = setBoxSize(b, { w: -4 });
  check('un valor negativo no cambia nada', igual(r, b), J(r));
  // Deformada a 60×60 (era 1:2) → vuelve a 1:2 adentro de la caja, mismo centro.
  r = restoreAspect({ x: 10, y: 20, w: 60, h: 60 }, 0.5);
  check('proporción original: entra en la caja actual', igual(r, { x: 25, y: 20, w: 30, h: 60 }), J(r));
  check('+10 % más ancha', cerca(stretchPercent(1.1), 10, 1e-9));
  check('10 % más alta', cerca(stretchPercent(1 / 1.1), -10, 1e-9));
  check('sin deformar = 0', stretchPercent(1) === 0 && stretchPercent(NaN) === 0);
}

console.log('6) Píxeles de la imagen estirada');
{
  let p = stretchedPixelSize(1000, 2000, 1.1);
  check('más ancha: crece el ancho, el alto queda', p.w === 1100 && p.h === 2000, J(p));
  p = stretchedPixelSize(1000, 2000, 0.8);
  check('más alta: crece el alto, el ancho queda', p.w === 1000 && p.h === 2500, J(p));
  p = stretchedPixelSize(1000, 2000, 1);
  check('sin deformar: igual', p.w === 1000 && p.h === 2000, J(p));
  p = stretchedPixelSize(8000, 6000, 2);
  check('enorme: se achica parejo', p.w * p.h <= 40e6 * 1.001 && cerca(p.w / p.h, (8000 * 2) / 6000, 0.01), J(p));
  p = stretchedPixelSize(1000, 2000, NaN);
  check('dato inválido: igual', p.w === 1000 && p.h === 2000, J(p));
  // La proporción de la imagen estirada es la que usa el método para ubicarla.
  const c = shrinkContentSizeMm((1100 / 2000), celda, 100, 'mirror');
  check('la estirada 10 % en celda 90×180 toca los lados', cerca(c.w, 90) && cerca(c.h, 90 / 0.55), J(c));
}

console.log(mal ? `\n${mal} FALLARON (${ok} OK)` : `\nTodo OK (${ok})`);
process.exit(mal ? 1 : 0);
