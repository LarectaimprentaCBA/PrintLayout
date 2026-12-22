// FOTOS en doble faz en "Imprimir con PrintLayout" (mismo problema que el
// G8.2 del PDF, arreglado en 0.1.243 solo para PDF).
//
// Las hojas de fotos salen con las copias de cada foto juntas: 2 fotos × 2
// copias de a una por hoja = hojas A, A, B, B. Con la impresora en doble faz el
// driver junta las hojas de a dos y salía A|A y B|B: la misma foto de los dos
// lados del papel. Ahora se emparejan hojas distintas (A|B, A|B) y lo que
// sobra de una sola hoja sale de un solo lado.
//
// Corre con: node electron/quickprint/__tests__/fotosDobleFaz.test.cjs
'use strict';
const { ordenarHojasDobleFaz, trabajosFotosDobleFaz, ordenarHojas } = require('../orden-copias.cjs');

let ok = 0, mal = 0;
const check = (nombre, cond, extra = '') => {
  if (cond) { ok++; console.log('  OK  ', nombre); }
  else { mal++; console.log('  FALLA', nombre, extra); }
};

// Igual que en ordenCopiasDobleFaz.test: cada copia de un trabajo arranca papel
// nuevo y en doble faz el driver junta las páginas de a dos (frente|dorso).
const papeles = (trabajos) => {
  const out = [];
  for (const t of trabajos) {
    for (let c = 0; c < t.copias; c++) {
      for (let i = 0; i < t.orden.length; i += 2) {
        out.push(i + 1 < t.orden.length ? `${t.orden[i]}|${t.orden[i + 1]}` : `${t.orden[i]}|-`);
      }
    }
  }
  return out;
};
// Lo que salía antes: un solo trabajo con las hojas tal cual.
const antes = (orden) => papeles([{ orden, copias: 1 }]);
const mismaDeLosDosLados = (ps) => ps.some((s) => { const [a, b] = s.split('|'); return a === b; });
const cuenta = (ps) => {
  const m = {};
  for (const s of ps) for (const x of s.split('|')) if (x !== '-' && x !== '') m[x] = (m[x] || 0) + 1;
  return JSON.stringify(Object.keys(m).sort().map((k) => [k, m[k]]));
};
const cuentaOrden = (orden) => cuenta([orden.join('|')]);

console.log('\n1) Así fallaba');
{
  const orden = [0, 0, 1, 1]; // 2 fotos × 2 copias, una por hoja
  check('(antes) la misma foto de los dos lados', mismaDeLosDosLados(antes(orden)), antes(orden).join(' '));
}

console.log('\n2) 2 fotos × 2 copias, una por hoja');
{
  const t = ordenarHojasDobleFaz([0, 0, 1, 1]);
  const p = papeles(t);
  check('nunca la misma de los dos lados', !mismaDeLosDosLados(p), p.join(' '));
  check('salen 0|1 y 0|1', p.join(' ') === '0|1 0|1', p.join(' '));
  check('un solo trabajo', t.length === 1);
}

console.log('\n3) Una foto × 5 copias (todas iguales)');
{
  const t = ordenarHojasDobleFaz([0, 0, 0, 0, 0]);
  const p = papeles(t);
  check('5 papeles de un solo lado', p.join(' ') === '0|- 0|- 0|- 0|- 0|-', p.join(' '));
  check('una página con COPIES=5 (como antes, rápido)', t.length === 1 && t[0].orden.length === 1 && t[0].copias === 5, JSON.stringify(t));
}

console.log('\n4) Cantidades distintas: lo que sobra sale de un lado');
{
  const orden = [0, 0, 0, 0, 1]; // 4 de una hoja y 1 de otra
  const t = ordenarHojasDobleFaz(orden);
  const p = papeles(t);
  check('nunca la misma de los dos lados', !mismaDeLosDosLados(p), p.join(' '));
  check('0|1 y después tres de un lado', p.join(' ') === '0|1 0|- 0|- 0|-', p.join(' '));
  check('dos trabajos (el segundo, una página con COPIES=3)', t.length === 2 && t[1].orden.length === 1 && t[1].copias === 3, JSON.stringify(t));
}

console.log('\n5) Muchas combinaciones: no se pierde ni sobra ninguna hoja');
{
  let bien = 0, total = 0, mismas = 0;
  const ordenes = [
    [0, 0, 1, 1, 2, 2], [0, 0, 0, 1, 1, 1], [0, 1, 1, 2], [0, 0, 1], [0, 1, 2, 3],
    [0, 0, 1, 2, 2, 2, 2], [3, 3, 3, 1, 1, 0], [0], [], [0, 1, 0, 1], [5, 5, 5, 5, 6, 6, 7],
  ];
  for (const o of ordenes) {
    total++;
    const p = papeles(ordenarHojasDobleFaz(o));
    if (cuenta(p) === cuentaOrden(o)) bien++;
    else console.log('     distinto:', o.join(), '→', p.join(' '));
    if (mismaDeLosDosLados(p)) mismas++;
  }
  check(`las ${total} salen con las mismas hojas`, bien === total, `${bien}/${total}`);
  check('y en ninguna queda la misma de los dos lados', mismas === 0, String(mismas));
}

console.log('\n6) Lo que ya salía bien no cambia');
{
  const t = ordenarHojasDobleFaz([0, 1, 2, 3, 4]);
  check('hojas distintas: mismo orden, un trabajo', t.length === 1 && t[0].orden.join() === '0,1,2,3,4' && t[0].copias === 1, JSON.stringify(t));
}

console.log('\n7) Con las rutas de las hojas (lo que usa la impresión de fotos)');
{
  const A = 'C:/tmp/sheet-000.png', B = 'C:/tmp/sheet-001.png';
  const t = trabajosFotosDobleFaz([A, B], [0, 0, 1, 1], 1);
  check('A|B dos veces, en un trabajo', t && t.length === 1 && t[0].paths.join() === [A, B, A, B].join() && t[0].copias === 1, JSON.stringify(t));
  const sola = trabajosFotosDobleFaz([A], new Array(50).fill(0), 1);
  check('50 de la misma: una página con COPIES=50', sola && sola.length === 1 && sola[0].paths.join() === A && sola[0].copias === 50, JSON.stringify(sola));
  check('sin repetidas seguidas: null (se manda como siempre)', trabajosFotosDobleFaz([A, B], [0, 1], 1) === null);
  check('sin orden: una de cada una', trabajosFotosDobleFaz([A, B], null, 1) === null);
  const copias = trabajosFotosDobleFaz([A, B], [0, 1], 2);
  check('copias del pedido: se cuentan (0,1,0,1 no tiene repetidas)', copias === null);
}

console.log('\n8) Una hoja que no existe en el orden: error claro, no se imprime nada');
{
  const A = 'C:/tmp/sheet-000.png', B = 'C:/tmp/sheet-001.png';
  const tira = (fn) => { try { fn(); return null; } catch (e) { return e; } };
  // Antes se descartaba callada: [0,0,7] quedaba 0,0 → la misma hoja de los dos lados.
  const e1 = tira(() => trabajosFotosDobleFaz([A], [0, 0, 7], 1));
  check('doble faz: índice 7 con 1 hoja → error', e1 instanceof Error && /no se imprimió nada/i.test(e1.message), e1 && e1.message);
  check('el aviso dice qué lugar falló y cuántas hojas hay', e1 && /lugar 3/.test(e1.message) && /armaron 1/.test(e1.message), e1 && e1.message);
  check('doble faz: índice negativo → error', tira(() => trabajosFotosDobleFaz([A, B], [0, -1], 1)) instanceof Error);
  check('doble faz: índice no entero → error', tira(() => trabajosFotosDobleFaz([A, B], [0, 1.5], 1)) instanceof Error);
  check('doble faz: hoja vacía (ruta faltante) → error', tira(() => trabajosFotosDobleFaz([A, null], [0, 1, 1], 1)) instanceof Error);
  check('doble faz: todo bien no tira', tira(() => trabajosFotosDobleFaz([A, B], [0, 0, 1, 1], 1)) === null);

  const e2 = tira(() => ordenarHojas([A], [0, 7, 0], 1));
  check('ordenarHojas: índice 7 con 1 hoja → error (antes quedaban 2 copias calladas)', e2 instanceof Error && /no se imprimió nada/i.test(e2.message), e2 && e2.message);
  check('ordenarHojas: sin orden no valida nada (como siempre)', ordenarHojas([A, B], null, 3).paths.join() === [A, B].join());
  const ok1 = ordenarHojas([A], new Array(50).fill(0), 1);
  check('ordenarHojas: 50 de la misma sigue siendo 1 hoja × 50', ok1.paths.length === 1 && ok1.copias === 50, JSON.stringify(ok1));
}

console.log(`\nfotosDobleFaz: ${ok} OK, ${mal} fallas`);
process.exit(mal ? 1 : 0);
