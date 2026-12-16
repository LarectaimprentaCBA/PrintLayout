// "Extender color en el borde" (corte lineal): cuentas puras.
// Correr:  npm run test:color-afuera
import {
  linearBleedMm, clampLinearBleedMm, perimeterSides, sidesToExtend, bleedStripRects,
  containRect, sourcePixelRect, LINEAR_BLEED_MAX_MM,
} from '../linearBleed.js';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FALLA ' + m); } };
const near = (a, b) => Math.abs(a - b) < 1e-9;

console.log('\n1) Cuándo se aplica');
ok(linearBleedMm({ linearCut: true, linearBleedMm: 1.5 }) === 1.5, 'corte lineal + 1,5 → 1,5 mm');
ok(linearBleedMm({ linearCut: true }) === 0, 'corte lineal sin valor (plantillas viejas) → apagado');
ok(linearBleedMm({ linearCut: false, linearBleedMm: 1.5 }) === 0, 'sin corte lineal → nada');
ok(linearBleedMm({ linearCut: true, cutShape: 'circle', linearBleedMm: 1.5 }) === 0, 'círculo → nada');
ok(linearBleedMm({ linearCut: true, linearBleedMm: 99 }) === LINEAR_BLEED_MAX_MM, `tope ${LINEAR_BLEED_MAX_MM} mm`);
ok(clampLinearBleedMm(-0.5) === 0 && clampLinearBleedMm(1.5 + 0.5) === 2 && clampLinearBleedMm(0.30000000004) === 0.3, '− / + redondea y no baja de 0');

console.log('\n2) Lados de afuera de una grilla 3×2 de 20×30 pegadas');
const cells = [];
for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) cells.push({ x: 22.5 + c * 20, y: 10 + r * 30, w: 20, h: 30 });
const s = perimeterSides(cells);
const lados = (o) => ['l', 't', 'r', 'b'].filter((k) => o[k]).join('');
ok(lados(s[0]) === 'lt' && lados(s[1]) === 't' && lados(s[2]) === 'tr', `fila de arriba: ${lados(s[0])} / ${lados(s[1])} / ${lados(s[2])}`);
ok(lados(s[3]) === 'lb' && lados(s[4]) === 'b' && lados(s[5]) === 'rb', `fila de abajo: ${lados(s[3])} / ${lados(s[4])} / ${lados(s[5])}`);
const g3 = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g3.push({ x: c * 10, y: r * 10, w: 10, h: 10 });
ok(lados(perimeterSides(g3)[4]) === '', 'la del medio de una 3×3 no se extiende para ningún lado');

console.log('\n3) Franjas (Rellenar: la foto llena la celda)');
const c0 = cells[0];
const f0 = bleedStripRects(c0, c0, sidesToExtend(c0, c0, s[0]), 1.5);
const k = (f) => f.map((x) => x.kind).sort().join(',');
ok(k(f0) === 'l,t,tl', `esquina de arriba a la izquierda: izquierda, arriba y la esquina (${k(f0)})`);
const L = f0.find((x) => x.kind === 'l').rect;
ok(near(L.x, 21) && near(L.w, 1.5) && near(L.y, 10) && near(L.h, 30), 'izquierda: 1,5 mm hacia afuera, a lo alto de la pieza');
const T = f0.find((x) => x.kind === 't').rect;
ok(near(T.y, 8.5) && near(T.h, 1.5) && near(T.x, 22.5) && near(T.w, 20), 'arriba: 1,5 mm hacia afuera, a lo ancho de la pieza');
const TL = f0.find((x) => x.kind === 'tl').rect;
ok(near(TL.x, 21) && near(TL.y, 8.5) && near(TL.w, 1.5) && near(TL.h, 1.5), 'esquina: cuadradito de 1,5 × 1,5');
const todas = cells.flatMap((c, i) => bleedStripRects(c, c, sidesToExtend(c, c, s[i]), 1.5));
const bx0 = 22.5, by0 = 10, bx1 = 82.5, by1 = 70;
const adentro = (r) => r.x < bx1 && r.x + r.w > bx0 && r.y < by1 && r.y + r.h > by0;
ok(todas.length === 14 && todas.every((f) => !adentro(f.rect)), `14 franjas (6 lados de arriba/abajo, 4 de los costados, 4 esquinas) y ninguna pisa piezas (${todas.length})`);
const area = todas.reduce((a, f) => a + f.rect.w * f.rect.h, 0);
ok(near(area, (60 + 3) * (60 + 3) - 60 * 60), 'cubren justo el marco de 1,5 mm alrededor del bloque, sin huecos ni encimadas');
const conOv = bleedStripRects(c0, c0, sidesToExtend(c0, c0, s[0]), 1.5, 0.1);
const Lo = conOv.find((x) => x.kind === 'l').rect;
ok(near(Lo.x, 21) && near(Lo.w, 1.6), 'con 0,1 mm de solape: la franja entra 0,1 mm en la pieza (no queda rayita), el borde de afuera no cambia');

console.log('\n4) Enteras: solo donde la foto llega al borde');
const cell = { x: 0, y: 0, w: 20, h: 30 };
const dr = containRect(cell, 400, 300); // foto apaisada en celda vertical: arriba y abajo queda blanco
ok(near(dr.x, 0) && near(dr.w, 20) && near(dr.h, 15) && near(dr.y, 7.5), 'foto apaisada centrada: 20 × 15');
const on = sidesToExtend(cell, dr, { l: true, t: true, r: false, b: false });
ok(on.l && !on.t, 'llega a la izquierda (se extiende); arriba hay papel blanco (no)');
const fl = bleedStripRects(cell, dr, on, 2);
ok(k(fl) === 'l' && near(fl[0].rect.y, 7.5) && near(fl[0].rect.h, 15), 'la franja va solo a lo alto de la foto, sin esquina');

console.log('\n5) Recorte en píxeles (igual que el recorte de "Rellenar")');
const px = sourcePixelRect({ x: 10, y: 0, w: 50, h: 100 }, 1000, 2000, 100, 200);
ok(px.sx === 100 && px.sy === 0 && px.sw === 500 && px.sh === 1000, JSON.stringify(px));
ok(JSON.stringify(sourcePixelRect(null, 640, 480, 64, 48)) === JSON.stringify({ sx: 0, sy: 0, sw: 640, sh: 480 }), 'sin recorte: la imagen entera');

console.log(`\nCOLOR HACIA AFUERA: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
