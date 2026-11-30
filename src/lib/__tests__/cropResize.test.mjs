// Recuadro de recorte: tiradores como en Corel. node src/lib/__tests__/cropResize.test.mjs
import { resizeCropRect, nudgeCropRect, setCropSize, isCornerHandle } from '../cropResize.js';

let ok = 0; let fail = 0;
function t(cond, msg) {
  if (cond) { ok++; console.log(`ok   - ${msg}`); } else { fail++; console.log(`FAIL - ${msg}`); }
}
const cerca = (a, b, tol = 0.001) => Math.abs(a - b) <= tol;
const igual = (r, x, y, w, h) => cerca(r.x, x) && cerca(r.y, y) && cerca(r.w, w) && cerca(r.h, h);

const W = 1000; const H = 800;
const base = { x: 200, y: 100, w: 400, h: 200 }; // proporción 2:1, centro (400, 200)
const op = (extra) => ({ W, H, ...extra });

console.log('# lados');
t(igual(resizeCropRect(base, 'e', { x: 700, y: 999 }, op()), 200, 100, 500, 200), 'lado derecho: solo cambia el ancho (el puntero en Y no importa)');
t(igual(resizeCropRect(base, 'w', { x: 300, y: 0 }, op()), 300, 100, 300, 200), 'lado izquierdo: el derecho queda quieto');
t(igual(resizeCropRect(base, 'n', { x: 0, y: 150 }, op()), 200, 150, 400, 150), 'lado de arriba');
t(igual(resizeCropRect(base, 's', { x: 0, y: 500 }, op()), 200, 100, 400, 400), 'lado de abajo');
t(igual(resizeCropRect(base, 'e', { x: 5000, y: 0 }, op()), 200, 100, 800, 200), 'no se sale de la imagen');
t(igual(resizeCropRect(base, 'e', { x: 0, y: 0 }, op()), 200, 100, 4, 200), 'no se da vuelta: queda en el mínimo');
t(igual(resizeCropRect(base, 'e', { x: 700, y: 0 }, op({ alt: true })), 200, 100, 500, 200), 'Alt en un lado no cambia nada');

console.log('# lados con Shift (los dos lados juntos)');
t(igual(resizeCropRect(base, 'e', { x: 700, y: 0 }, op({ shift: true })), 100, 100, 600, 200), 'Shift + lado derecho: el izquierdo se abre igual (centro quieto)');
t(igual(resizeCropRect(base, 'w', { x: 300, y: 0 }, op({ shift: true })), 300, 100, 200, 200), 'Shift + lado izquierdo: achica de los dos lados');
t(igual(resizeCropRect(base, 's', { x: 0, y: 250 }, op({ shift: true })), 200, 150, 400, 100), 'Shift + lado de abajo: arriba y abajo juntos');
t(igual(resizeCropRect(base, 'e', { x: 5000, y: 0 }, op({ shift: true })), 0, 100, 800, 200), 'Shift: frena en el borde más cercano al centro');

console.log('# esquinas (proporcional sin apretar nada)');
{
  const r = resizeCropRect(base, 'se', { x: 800, y: 0 }, op());
  t(igual(r, 200, 100, 600, 300), 'esquina: agranda manteniendo 2:1, la esquina de enfrente quieta');
  const r2 = resizeCropRect(base, 'se', { x: 0, y: 250 }, op());
  t(igual(r2, 200, 100, 300, 150), 'esquina: manda el eje que más se movió');
  const r3 = resizeCropRect(base, 'nw', { x: 400, y: 250 }, op());
  t(igual(r3, 400, 200, 200, 100), 'esquina de arriba-izquierda: la de abajo-derecha queda quieta');
  const r4 = resizeCropRect(base, 'se', { x: 9999, y: 9999 }, op());
  t(cerca(r4.w / r4.h, 2) && r4.x + r4.w <= W + 0.001 && r4.y + r4.h <= H + 0.001, 'esquina: frena en el borde SIN perder la proporción');
  t(igual(r4, 200, 100, 800, 400), 'y queda lo más grande que entra');
  const r5 = resizeCropRect(base, 'se', { x: 200, y: 100 }, op());
  t(igual(r5, 200, 100, 8, 4), 'esquina: al mínimo sigue proporcional (8×4)');
}

console.log('# círculo (misma caja cuadrada)');
{
  const circ = { x: 300, y: 200, w: 200, h: 200 };
  const r = resizeCropRect(circ, 'ne', { x: 600, y: 190 }, op());
  t(cerca(r.w, r.h) && cerca(r.w, 300) && igual(r, 300, 100, 300, 300), 'esquina sin teclas: sigue siendo círculo');
  const o = resizeCropRect(circ, 'e', { x: 600, y: 0 }, op());
  t(igual(o, 300, 200, 300, 200), 'lado: lo estira a óvalo');
  const l = resizeCropRect(circ, 'se', { x: 600, y: 450 }, op({ alt: true }));
  t(igual(l, 300, 200, 300, 250), 'Alt + esquina: libre');
  const c = resizeCropRect(circ, 'se', { x: 550, y: 300 }, op({ shift: true }));
  t(igual(c, 250, 150, 300, 300), 'Shift + esquina: círculo que crece desde el centro');
}

console.log('# esquinas con teclas');
t(igual(resizeCropRect(base, 'se', { x: 700, y: 250 }, op({ alt: true })), 200, 100, 500, 150), 'Alt + esquina: cada lado por separado');
t(igual(resizeCropRect(base, 'se', { x: 700, y: 200 }, op({ shift: true })), 100, 50, 600, 300), 'Shift + esquina: proporcional desde el centro (los cuatro lados)');
t(igual(resizeCropRect(base, 'se', { x: 700, y: 250 }, op({ shift: true, alt: true })), 100, 150, 600, 100), 'Shift + Alt + esquina: libre desde el centro');
{
  const r = resizeCropRect(base, 'se', { x: 9999, y: 9999 }, op({ shift: true }));
  t(cerca(r.w / r.h, 2) && r.x >= -0.001 && r.y >= -0.001 && r.x + r.w <= W + 0.001 && r.y + r.h <= H + 0.001, 'Shift + esquina: frena en el borde sin perder la proporción');
  t(cerca(r.x + r.w / 2, 400) && cerca(r.y + r.h / 2, 200), 'y el centro no se mueve');
}

console.log('# flechas');
t(igual(nudgeCropRect(base, 1, 0, W, H), 201, 100, 400, 200), 'flecha derecha: 1 px');
t(igual(nudgeCropRect(base, 0, -10, W, H), 200, 90, 400, 200), 'Shift + flecha arriba: 10 px');
t(igual(nudgeCropRect(base, -999, -999, W, H), 0, 0, 400, 200), 'no se sale por arriba/izquierda');
t(igual(nudgeCropRect(base, 999, 999, W, H), 600, 600, 400, 200), 'ni por abajo/derecha');

console.log('# medida escrita a mano');
t(igual(setCropSize(base, { w: 300 }, W, H), 250, 100, 300, 200), 'ancho: el centro queda donde estaba');
t(igual(setCropSize(base, { h: 100 }, W, H), 200, 150, 400, 100), 'alto');
t(igual(setCropSize(base, { w: 5000 }, W, H), 0, 100, 1000, 200), 'más grande que la imagen: queda del ancho de la imagen');
t(igual(setCropSize({ x: 0, y: 0, w: 100, h: 100 }, { w: 300 }, W, H), 0, 0, 300, 100), 'pegado al borde: se corre lo justo para entrar');
t(igual(setCropSize(base, { w: 'abc' }, W, H), 200, 100, 400, 200), 'texto inválido: no cambia');
t(igual(setCropSize(base, { w: 0 }, W, H), 200, 100, 400, 200), 'cero: no cambia');
t(igual(setCropSize(base, { w: 1 }, W, H), 398, 100, 4, 200), 'muy chico: queda en el mínimo');

t(isCornerHandle('nw') && !isCornerHandle('n'), 'isCornerHandle');

console.log(`\nRESULTADO: ${ok} OK, ${fail} FALLAS`);
process.exit(fail ? 1 : 0);
