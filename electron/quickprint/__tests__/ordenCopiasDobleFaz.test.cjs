// "Hoja por hoja" + doble faz en "Imprimir con PrintLayout" (PDF).
//
// El problema: sin intercalar repetíamos cada página N veces en UN trabajo
// (1,1,1,2,2,2). Con la impresora en doble faz el driver arma cada hoja con dos
// páginas seguidas, así que salía la página 1 de los dos lados (1|1, 1|2, 2|2).
// Ahora, con doble faz, se repite la HOJA entera (1|2, 1|2 …) y la última
// página suelta (cantidad impar) va sola, de un lado.
//
// Corre con: node electron/quickprint/__tests__/ordenCopiasDobleFaz.test.cjs
'use strict';
const { ordenarCopias } = require('../orden-copias.cjs');

let ok = 0, mal = 0;
const check = (nombre, cond, extra = '') => {
  if (cond) { ok++; console.log('  OK  ', nombre); }
  else { mal++; console.log('  FALLA', nombre, extra); }
};

// Los trabajos que se mandan (si no viene la lista, es uno solo).
const trabajosDe = (r) => (Array.isArray(r.trabajos) && r.trabajos.length)
  ? r.trabajos
  : [{ paginas: r.paginas, copias: r.copias }];

// Lo que sale de la impresora: cada copia del trabajo arranca hoja nueva y, en
// doble faz, el driver junta las páginas de a dos (frente|dorso). Para trabajos
// de 1 o 2 páginas intercalar o no da lo mismo, así que no depende del driver.
const hojas = (r, duplex) => {
  const out = [];
  for (const t of trabajosDe(r)) {
    for (let c = 0; c < t.copias; c++) {
      if (!duplex) { for (const p of t.paginas) out.push(String(p)); continue; }
      for (let i = 0; i < t.paginas.length; i += 2) {
        out.push(i + 1 < t.paginas.length ? `${t.paginas[i]}|${t.paginas[i + 1]}` : `${t.paginas[i]}|-`);
      }
    }
  }
  return out;
};

console.log('\n1) Doble faz, hoja por hoja, cantidad par');
{
  const r = ordenarCopias([1, 2, 3, 4], 3, false, true);
  const h = hojas(r, true);
  check('nunca la misma página de los dos lados', h.every((s) => { const [a, b] = s.split('|'); return a !== b; }), h.join(' '));
  check('salen 1|2 ×3 y después 3|4 ×3', h.join(' ') === '1|2 1|2 1|2 3|4 3|4 3|4', h.join(' '));
}

console.log('\n2) Doble faz, hoja por hoja, cantidad impar');
{
  const r = ordenarCopias([1, 2, 3, 4, 5], 2, false, true);
  const h = hojas(r, true);
  check('la última página sale sola, de un lado', h.join(' ') === '1|2 1|2 3|4 3|4 5|- 5|-', h.join(' '));
  const u = hojas(ordenarCopias([7], 4, false, true), true);
  check('una sola página × 4 → 4 hojas de un lado', u.join(' ') === '7|- 7|- 7|- 7|-', u.join(' '));
}

console.log('\n3) Respeta las páginas elegidas (frente = 1ra elegida, dorso = 2da)');
{
  const h = hojas(ordenarCopias([3, 5, 7], 2, false, true), true);
  check('3|5 ×2 y 7 sola ×2', h.join(' ') === '3|5 3|5 7|- 7|-', h.join(' '));
}

console.log('\n4) Lo que ya andaba no cambia');
{
  // Doble faz con juegos completos: un trabajo, el driver repite el juego.
  const j = ordenarCopias([1, 2, 3], 2, true, true);
  check('juegos: un solo trabajo', trabajosDe(j).length === 1);
  check('juegos: hojas una vez y COPIES=2', j.paginas.join() === '1,2,3' && j.copias === 2, `${j.paginas} / ${j.copias}`);
  // Simple faz hoja por hoja: igual que antes (repetidas en un envío, COPIES=1).
  const s = ordenarCopias([1, 2], 99, false, false);
  check('simple faz: 198 hojas en un envío', s.paginas.length === 198 && s.copias === 1 && trabajosDe(s).length === 1);
  check('simple faz: primero las 99 de la 1', s.paginas.slice(0, 99).every((p) => p === 1) && s.paginas.slice(99).every((p) => p === 2));
  const sinDato = ordenarCopias([3, 5, 7], 2, false);
  check('sin dato de doble faz = simple faz', sinDato.paginas.join() === '3,3,5,5,7,7' && sinDato.copias === 1, sinDato.paginas.join());
  // Una copia: nada que ordenar, aunque sea doble faz.
  const c = ordenarCopias([1, 2, 3], 1, false, true);
  check('1 copia doble faz: un trabajo 1,2,3', trabajosDe(c).length === 1 && c.paginas.join() === '1,2,3' && c.copias === 1);
  check('y sale 1|2 3|-', hojas(c, true).join(' ') === '1|2 3|-', hojas(c, true).join(' '));
}

console.log('\n5) Cantidad de hojas igual que con juegos');
{
  const a = hojas(ordenarCopias([1, 2, 3, 4, 5], 10, false, true), true);
  const b = hojas(ordenarCopias([1, 2, 3, 4, 5], 10, true, true), true);
  check('30 hojas en los dos modos', a.length === 30 && b.length === 30, `${a.length} / ${b.length}`);
  check('las mismas hojas, en otro orden', a.slice().sort().join() === b.slice().sort().join());
}

console.log(`\nordenCopiasDobleFaz: ${ok} OK, ${mal} fallas`);
process.exit(mal ? 1 : 0);
