// Orden de las copias al imprimir: juegos completos vs hoja por hoja.
'use strict';
const { planPrintJobs } = require('../print-plan.cjs');

let ok = 0, mal = 0;
const check = (nombre, cond, extra = '') => {
  if (cond) { ok++; console.log('  OK  ', nombre); }
  else { mal++; console.log('  FALLA', nombre, extra); }
};
// Lo que sale de la impresora, hoja por hoja (números 1-based), para comparar.
const salida = (plan) => {
  const out = [];
  for (const job of plan) for (let c = 0; c < job.copies; c++) for (const p of job.pages) out.push(p + 1);
  return out;
};

console.log('\n1) Juegos completos (lo de siempre)');
{
  const p = planPrintJobs(14, 10, true);
  check('un solo trabajo', p.length === 1, String(p.length));
  check('con las 14 hojas, una vez cada una', p[0].pages.join() === Array.from({ length: 14 }, (_, i) => i).join());
  check('y 10 copias pedidas a la impresora', p[0].copies === 10);
  check('sin dato de orden es lo mismo que juegos', JSON.stringify(planPrintJobs(14, 10)) === JSON.stringify(p));
  check('salen 140 hojas', salida(p).length === 140);
  check('en orden 1, 2, 3 … y vuelve a empezar', salida(planPrintJobs(3, 2, true)).join() === '1,2,3,1,2,3');
}

console.log('\n2) Hoja por hoja');
{
  const p = planPrintJobs(14, 10, false);
  check('un trabajo por hoja (14)', p.length === 14, String(p.length));
  check('cada trabajo lleva UNA hoja', p.every((j) => j.pages.length === 1));
  check('cada hoja viaja una sola vez', p.map((j) => j.pages[0]).join() === Array.from({ length: 14 }, (_, i) => i).join());
  check('cada trabajo pide las 10 copias', p.every((j) => j.copies === 10));
  check('salen 140 hojas', salida(p).length === 140);
  check('en orden 1, 1 … 2, 2 … 3, 3', salida(planPrintJobs(3, 2, false)).join() === '1,1,2,2,3,3');
  check('el nombre dice qué hoja es', p[0].label === 'hoja 1 de 14' && p[13].label === 'hoja 14 de 14', `${p[0].label} / ${p[13].label}`);
}

console.log('\n3) Cuando elegir no cambia nada, va un solo trabajo');
{
  check('1 copia de varias hojas', planPrintJobs(14, 1, false).length === 1);
  check('varias copias de 1 hoja', planPrintJobs(1, 10, false).length === 1 && planPrintJobs(1, 10, false)[0].copies === 10);
}

console.log('\n4) Datos raros no rompen');
{
  check('sin hojas → nada', planPrintJobs(0, 5, false).length === 0);
  check('copias inválidas → 1', planPrintJobs(3, 'x', true)[0].copies === 1 && planPrintJobs(3, 0, true)[0].copies === 1);
  check('copias con decimales → entero', planPrintJobs(2, 3.9, false).every((j) => j.copies === 3));
}

console.log(`\n${ok} OK, ${mal} fallas`);
process.exit(mal ? 1 : 0);
