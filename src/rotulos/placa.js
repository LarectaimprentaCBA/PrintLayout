// La PLACA PINTADA del arte: la franja lisa (casi siempre blanca, de puntas
// redondeadas) que muchos dibujos traen para el nombre (contrato web §16.6).
//
// detectarRecuadro dice DÓNDE hay una placa, pero la caja que devuelve queda bien
// adentro (se descuentan el borde difuso, la grilla de 0,2 mm, las puntas redondas y
// un respiro): en una placa de 3,7 mm quedaban 2,2 para el nombre. Acá, partiendo de
// esa caja, se mide la placa DE VERDAD y salen de ahí:
//   textBox  el lugar del nombre: la placa entera menos el margen justo
//   cubre    el rectángulo que la tapa entera (el fondo que dibuja el programa)
//
// Funciones puras sobre la imagen de trabajo (corte + sangrado, a PPM px por mm):
// se prueban con node. Todo en mm relativos al CORTE.

import { PPM, SANGRADO_MM, TAMANOS } from './medidasRotulo.js';

const TOL = 30; // cuánto puede variar un color (0-255) y seguir siendo la placa
const DESBORDE_MM = 0.15; // el fondo pasa el filo difuso de la placa: que no asome
const MARGEN_LETRA = { x: 0.5, y: 0.15 }; // aire entre la letra y el borde de la placa
const MARGEN_CORTE_MM = 0.8; // la letra nunca más cerca que esto del corte
const PUNTA_DISTINTA_PX = 3; // en diagonal: cerca de 1 mm de radio de diferencia
const TRAMO_QUE_SE_VE_MM = 0.8; // blanco seguido afuera de la placa que ya se nota
const PASA_EL_CORTE_MM = 0.3; // si la placa se mete esto en el sangrado, es que sigue de largo

const r2 = (n) => Math.round(n * 100) / 100;
const girada = (c) => Math.abs(Math.round(c?.rotation || 0)) % 180 === 90;

// La caja {x,y,w,h,rotation} como rectángulo derecho (lados del rótulo), y al revés.
export function aRecto(c) {
  if (!girada(c)) return { x: c.x, y: c.y, w: c.w, h: c.h };
  const cx = c.x + c.w / 2; const cy = c.y + c.h / 2;
  return { x: cx - c.h / 2, y: cy - c.w / 2, w: c.h, h: c.w };
}
export function conGiro(r, rotation = 0) {
  if (!girada({ rotation })) return { x: r2(r.x), y: r2(r.y), w: r2(r.w), h: r2(r.h), rotation };
  const cx = r.x + r.w / 2; const cy = r.y + r.h / 2;
  return { x: r2(cx - r.h / 2), y: r2(cy - r.w / 2), w: r2(r.h), h: r2(r.w), rotation };
}

// Mide la placa que hay bajo `caja`. → null si ahí no hay una zona lisa, o
//   { clase, blanca, textBox, cubre, placa, color, asoma, tapa, motivos }
//   blanca   el color es blanco: el fondo del programa, que arranca en blanco, queda igual
//   clase    'placa' (se puede tapar entera) | 'fondo' (es el fondo del rótulo, sigue
//            del otro lado: no hay una franja que tapar)
//   asoma    parte del contorno donde el color de la placa sigue más allá (0 a 1)
//   tramo    el pedazo seguido más largo de ese contorno (mm)
//   tapa     cuánto dibujo queda debajo del rectángulo (mm²)
//   motivos  por qué conviene mirarlo ([] = limpio)
//   dudas    lo mismo, en corto: 'sigue' | 'tapa' | 'puntas'
export function medirPlaca(rgba, W, H, key, caja) {
  const t = TAMANOS[key];
  const c = aRecto(caja);
  const px = (mm) => Math.round((mm + SANGRADO_MM) * PPM);
  let x0 = Math.max(0, px(c.x)); let x1 = Math.min(W, px(c.x + c.w));
  let y0 = Math.max(0, px(c.y)); let y1 = Math.min(H, px(c.y + c.h));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;

  // El color de la placa: el del medio de la caja (mediana por canal).
  const canal = [[], [], []];
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * W + x) * 4; for (let k = 0; k < 3; k++) canal[k].push(rgba[i + k]); }
  const color = canal.map((l) => l.sort((a, b) => a - b)[l.length >> 1]);
  const es = (x, y) => { const i = (y * W + x) * 4; return Math.max(Math.abs(rgba[i] - color[0]), Math.abs(rgba[i + 1] - color[1]), Math.abs(rgba[i + 2] - color[2])) <= TOL; };
  const parte = (ax, ay, bx, by) => { let n = 0; let si = 0; for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++) { n += 1; if (es(x, y)) si += 1; } return n ? si / n : 0; };
  // Se arranca del medio de la caja (que puede estar puesta a mano y pisar los bordes).
  const sx = Math.round((x1 - x0) * 0.25); const sy = Math.round((y1 - y0) * 0.25);
  x0 += sx; x1 -= sx; y0 += sy; y1 -= sy;
  if (parte(x0, y0, x1, y1) < 0.98) return null;

  // Se estira cada lado mientras la fila (o columna) de al lado siga siendo placa.
  // Las puntas no cuentan: son redondeadas.
  for (let sigue = true; sigue;) {
    sigue = false;
    const rx = Math.min(Math.round((x1 - x0) * 0.15), 35); const ry = Math.min(Math.round((y1 - y0) * 0.3), 35);
    if (y0 > 0 && parte(x0 + rx, y0 - 1, x1 - rx, y0) >= 0.9) { y0 -= 1; sigue = true; }
    if (y1 < H && parte(x0 + rx, y1, x1 - rx, y1 + 1) >= 0.9) { y1 += 1; sigue = true; }
    if (x0 > 0 && parte(x0 - 1, y0 + ry, x0, y1 - ry) >= 0.9) { x0 -= 1; sigue = true; }
    if (x1 < W && parte(x1, y0 + ry, x1 + 1, y1 - ry) >= 0.9) { x1 += 1; sigue = true; }
  }
  // Un lado que pasa el corte sigue de largo: se tapa todo el sangrado.
  const lim = Math.round((SANGRADO_MM - PASA_EL_CORTE_MM) * PPM);
  const toca = { izq: x0 <= lim, der: x1 >= W - lim, arr: y0 <= lim, aba: y1 >= H - lim };
  if (toca.izq) x0 = 0; if (toca.der) x1 = W; if (toca.arr) y0 = 0; if (toca.aba) y1 = H;

  // Las puntas: cuánto se entra en diagonal hasta encontrar placa. Vale la menos redonda
  // (con un fondo más redondo que la placa asomaría la punta).
  const punta = (cx, cy, dx, dy) => { let n = 0; while (n < 40 && !es(cx + dx * n, cy + dy * n)) n += 1; return n; };
  const puntas = [];
  if (!toca.izq && !toca.arr) puntas.push(punta(x0, y0, 1, 1));
  if (!toca.der && !toca.arr) puntas.push(punta(x1 - 1, y0, -1, 1));
  if (!toca.izq && !toca.aba) puntas.push(punta(x0, y1 - 1, 1, -1));
  if (!toca.der && !toca.aba) puntas.push(punta(x1 - 1, y1 - 1, -1, -1));
  puntas.sort((a, b) => a - b);
  // El fondo sale DESBORDE_MM para afuera, así que su punta acompaña con ese mismo tanto
  // más de radio. Medio píxel menos por el filo difuso: aun con el peor redondeo de la
  // cuenta, en la diagonal el fondo sigue pasando a la placa.
  const radioDe = (n) => Math.min((Math.max(0, n) / PPM) / (1 - Math.SQRT1_2), Math.min(x1 - x0, y1 - y0) / PPM / 2);
  const radio = puntas.length === 4 && puntas[0] > 0 ? radioDe(puntas[0] - 0.5) + DESBORDE_MM : 0;
  const redonda = radioDe(puntas.length ? puntas[puntas.length - 1] : 0) * PPM; // la más redonda, en px

  // ¿Sigue el mismo color afuera, pegado al borde? Se sale 0,6 mm derecho desde cada
  // punto del contorno (sin las puntas): si nunca cambia de color, ahí la placa sigue.
  // `tramo` = el pedazo seguido más largo (un pedazo corto en una franja larga casi no
  // pesa en el total, pero se ve).
  let contorno = 0; let sigueDeLargo = 0; let tramo = 0;
  const sigueAfuera = (x, y, dx, dy) => { for (let n = 1; n <= 6; n++) { const xx = x + dx * n; const yy = y + dy * n; if (xx < 0 || yy < 0 || xx >= W || yy >= H || !es(xx, yy)) return false; } return true; };
  const lado = (desde, hasta, punto) => { let seguido = 0; for (let i = desde; i < hasta; i++) { contorno += 1; if (sigueAfuera(...punto(i))) { sigueDeLargo += 1; seguido += 1; tramo = Math.max(tramo, seguido); } else seguido = 0; } };
  if (!toca.arr) lado(x0 + 8, x1 - 8, (x) => [x, y0, 0, -1]);
  if (!toca.aba) lado(x0 + 8, x1 - 8, (x) => [x, y1 - 1, 0, 1]);
  if (!toca.izq) lado(y0 + 8, y1 - 8, (y) => [x0, y, -1, 0]);
  if (!toca.der) lado(y0 + 8, y1 - 8, (y) => [x1 - 1, y, 1, 0]);
  const asoma = contorno ? sigueDeLargo / contorno : 0;
  // Una punta pegada a otra cosa blanca no se puede medir: el fondo sale más cuadrado.
  const puntasDistintas = puntas.length === 4 && puntas[3] - puntas[0] >= PUNTA_DISTINTA_PX;

  // ¿Qué dibujo queda tapado? Adentro, lejos del filo y de las puntas.
  const f = 4; let otro = 0;
  for (let y = y0 + f; y < y1 - f; y++) {
    for (let x = x0 + f; x < x1 - f; x++) {
      const ex = redonda - Math.min(x - x0, x1 - 1 - x); const ey = redonda - Math.min(y - y0, y1 - 1 - y);
      if (ex > 0 && ey > 0 && Math.hypot(ex, ey) > redonda - f) continue; // la punta redonda
      if (!es(x, y)) otro += 1;
    }
  }
  const tapa = otro / (PPM * PPM); // mm²

  const mm = { x: x0 / PPM - SANGRADO_MM, y: y0 / PPM - SANGRADO_MM, w: (x1 - x0) / PPM, h: (y1 - y0) / PPM };
  // El rectángulo que cubre: la placa más un pelo. En los lados donde la placa llega al
  // borde de la imagen ya cubre todo el sangrado.
  const dz = (si) => (si ? 0 : DESBORDE_MM);
  const cu = { x: mm.x - dz(toca.izq), y: mm.y - dz(toca.arr) };
  cu.w = mm.x + mm.w + dz(toca.der) - cu.x; cu.h = mm.y + mm.h + dz(toca.aba) - cu.y;
  // El lugar del nombre: la placa menos el margen justo, y lejos del corte. En un
  // rótulo parado el renglón corre a lo alto.
  const gir = girada(caja);
  const mx = gir ? MARGEN_LETRA.y : MARGEN_LETRA.x; const my = gir ? MARGEN_LETRA.x : MARGEN_LETRA.y;
  const tx0 = Math.max(mm.x + mx, MARGEN_CORTE_MM); const tx1 = Math.min(mm.x + mm.w - mx, t.cutW - MARGEN_CORTE_MM);
  const ty0 = Math.max(mm.y + my, MARGEN_CORTE_MM); const ty1 = Math.min(mm.y + mm.h - my, t.cutH - MARGEN_CORTE_MM);

  const lados = Object.values(toca).filter(Boolean).length;
  const franja = lados === 3 && ((toca.izq && toca.der) ? mm.h < t.cutH * 0.45 : mm.w < t.cutW * 0.45);
  const clase = (lados === 4 || (lados >= 2 && !franja) || (lados === 1 && asoma > 0.35)) ? 'fondo' : 'placa';
  const blanca = Math.min(...color) >= 236 && Math.max(...color) - Math.min(...color) <= 14;
  const motivos = []; const dudas = [];
  if (clase === 'placa') {
    if (asoma > 0.05 || tramo >= TRAMO_QUE_SE_VE_MM * PPM) { dudas.push('sigue'); motivos.push('El blanco del dibujo sigue más allá del recuadro: en otro color puede quedar a la vista.'); }
    if (tapa > 0.3) { dudas.push('tapa'); motivos.push('El recuadro tapa una parte del dibujo.'); }
    if (puntasDistintas) { dudas.push('puntas'); motivos.push('Las puntas del recuadro no se pudieron medir bien: el fondo puede quedar más cuadrado.'); }
  }
  return {
    clase, blanca, toca, color, asoma: r2(asoma), tramo: r2(tramo / PPM), tapa: r2(tapa), motivos, dudas,
    placa: { x: r2(mm.x), y: r2(mm.y), w: r2(mm.w), h: r2(mm.h) },
    textBox: conGiro({ x: tx0, y: ty0, w: tx1 - tx0, h: ty1 - ty0 }, caja.rotation || 0),
    cubre: { ...conGiro(cu, caja.rotation || 0), ...(radio > 0 ? { r: r2(radio) } : {}) },
  };
}

// El fondo que se propone para tapar esa placa, o null: sólo placas blancas (el fondo
// arranca en blanco, así sin elegir color queda igual que el arte) y nunca cuando el
// color es el fondo del rótulo entero.
export function cubreSugerido(p) { return p?.clase === 'placa' && p.blanca ? p.cubre : null; }

// Al volver a cargar un modelo: ¿la imagen nueva trae la misma placa que la de antes?
//   'igual'   en el mismo lugar y del mismo color: el fondo que la tapaba sirve
//   'corrida' es la misma, pero un poco movida o de otra medida: hay que rehacer el fondo,
//             o en otro color asomaría el blanco por un costado
//   'no'      ya no está (Mariano sacó a mano el blanco pintado de algunos dibujos)
const TOL_IGUAL_MM = 0.12; // un píxel de la imagen de trabajo: menos que lo que pasa el fondo (DESBORDE_MM)
export function compararPlaca(a, b) {
  if (!a || !b || a.clase !== b.clase || a.color.some((v, i) => Math.abs(v - b.color[i]) > TOL)) return 'no';
  const [p, q] = [a.placa, b.placa];
  const lados = (r) => [r.x, r.y, r.x + r.w, r.y + r.h];
  const [l, m] = [lados(p), lados(q)];
  if (l.every((v, i) => Math.abs(v - m[i]) <= TOL_IGUAL_MM)) return 'igual';
  const comun = Math.max(0, Math.min(l[2], m[2]) - Math.max(l[0], m[0])) * Math.max(0, Math.min(l[3], m[3]) - Math.max(l[1], m[1]));
  const cerca = ['x', 'y', 'w', 'h'].every((k) => Math.abs(p[k] - q[k]) <= (k === 'w' || k === 'h' ? 2 : 1));
  return cerca || comun / (p.w * p.h + q.w * q.h - comun) >= 0.6 ? 'corrida' : 'no';
}

// El fondo corregido a mano, siempre dentro del dibujo con su sangrado (puede pasarse del
// corte, §16.6). → rectángulo limpio, con el radio que entre
export function cubreEnElArte(c, key) {
  const t = TAMANOS[key]; const S = SANGRADO_MM;
  const gir = girada(c);
  const w = Math.max(1, Math.min(c.w, (gir ? t.cutH : t.cutW) + 2 * S));
  const h = Math.max(1, Math.min(c.h, (gir ? t.cutW : t.cutH) + 2 * S));
  const rec = aRecto({ ...c, w, h });
  rec.x = Math.max(-S, Math.min(rec.x, t.cutW + S - rec.w));
  rec.y = Math.max(-S, Math.min(rec.y, t.cutH + S - rec.h));
  const r = r2(Math.max(0, Math.min(c.r || 0, w / 2, h / 2)));
  return { ...conGiro(rec, c.rotation || 0), ...(r > 0 ? { r } : {}) };
}
