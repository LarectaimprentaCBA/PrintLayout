// "Imprimir con PrintLayout": al cambiar de impresora no tienen que quedar los
// datos de papel de la anterior (auditoría M8.8). Antes: mientras llegaban los
// de la nueva seguían los viejos (y se podía imprimir con ese tamaño), y si la
// respuesta de la anterior llegaba tarde, pisaba la de la nueva.
//
// Corre con: node src/quickprint/__tests__/cambioImpresora.test.mjs

import { crearUltimoPedido, refrescarImpresora } from '../ultimoPedido.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const PAPEL = {
  'Ricoh SRA3': { ok: true, paperWmm: 320, paperHmm: 450, printWmm: 310, printHmm: 440 },
  'Epson A4': { ok: true, paperWmm: 210, paperHmm: 297, printWmm: 200, printHmm: 287 },
};
// Impresora "lenta": su respuesta tarda lo que diga `demora`.
function armar(demora) {
  const estado = { pageInfo: 'sin pedir', colorActive: 'sin pedir', historial: [] };
  const pedidos = crearUltimoPedido();
  const refrescar = (dev, cambioDeImpresora) => refrescarImpresora({
    dev, cambioDeImpresora, pedidos,
    pedirPapel: (d) => new Promise((res) => setTimeout(() => res(PAPEL[d] || { ok: false }), demora[d] || 0)),
    pedirColor: (d) => new Promise((res) => setTimeout(() => res({ active: d === 'Ricoh SRA3' }), demora[d] || 0)),
    setPageInfo: (v) => { estado.pageInfo = v; estado.historial.push(v ? v.paperWmm : null); },
    setColorActive: (v) => { estado.colorActive = v; },
  });
  return { estado, refrescar };
}

console.log('\n1) La anterior contesta TARDE');
{
  const { estado, refrescar } = armar({ 'Ricoh SRA3': 80, 'Epson A4': 10 });
  refrescar('Ricoh SRA3', true);
  await espera(5);
  refrescar('Epson A4', true); // la persona cambió de impresora enseguida
  check('al cambiar, se borran ya los datos de la anterior', estado.pageInfo === null);
  await espera(150);
  check('queda el papel de la NUEVA', estado.pageInfo && estado.pageInfo.paperWmm === 210, JSON.stringify(estado.pageInfo));
  check('la respuesta vieja no la pisó', !estado.historial.includes(320), estado.historial.join());
  check('el cartel de color es el de la nueva', estado.colorActive === false);
}

console.log('\n2) Mientras llega el papel de la nueva, no queda el de la anterior');
{
  const { estado, refrescar } = armar({ 'Ricoh SRA3': 0, 'Epson A4': 60 });
  refrescar('Ricoh SRA3', true);
  await espera(20);
  check('(preparación) Ricoh cargada', estado.pageInfo && estado.pageInfo.paperWmm === 320);
  check('(preparación) con corrección', estado.colorActive === true);
  refrescar('Epson A4', true);
  await espera(10);
  check('mientras tanto no hay papel (no se puede imprimir con el de la Ricoh)', estado.pageInfo === null);
  check('ni cartel de corrección de la Ricoh', estado.colorActive === false);
  await espera(100);
  check('después llega el de la Epson', estado.pageInfo && estado.pageInfo.paperWmm === 210);
}

console.log('\n3) Reconfigurar la MISMA impresora no borra nada en el medio');
{
  const { estado, refrescar } = armar({ 'Ricoh SRA3': 20 });
  refrescar('Ricoh SRA3', true);
  await espera(50);
  const antes = estado.historial.length;
  refrescar('Ricoh SRA3', false);
  check('no parpadea (sigue el papel mientras pregunta)', estado.pageInfo && estado.pageInfo.paperWmm === 320);
  await espera(50);
  check('y se actualiza', estado.historial.length === antes + 1);
}

console.log('\n4) Impresora que no contesta bien');
{
  const { estado, refrescar } = armar({});
  refrescar('Una que no existe', true);
  await espera(20);
  check('queda sin papel (no inventa uno)', estado.pageInfo === null);
  refrescar('', true);
  check('sin impresora: sin papel', estado.pageInfo === null);
}

console.log(`\ncambioImpresora: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
