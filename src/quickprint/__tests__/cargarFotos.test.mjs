// "Imprimir con PrintLayout": las fotos que no se pueden abrir se AVISAN
// (cuántas y cuáles) antes de imprimir, en vez de saltearse calladas
// (auditoría M8.3).
//
// Corre con: node src/quickprint/__tests__/cargarFotos.test.mjs

import { cargarFotos, avisoFallidas } from '../cargarFotos.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};

const archivos = ['IMG_1.jpg', 'rota.jpg', 'IMG_3.jpg', 'vacia.heic', 'IMG_5.jpg'].map((n) => ({ path: `C:/fotos/${n}`, name: n }));
let aperturas = 0;
const cargar = async (f) => {
  aperturas++;
  if (f.name === 'rota.jpg') throw new Error('formato no reconocido');
  if (f.name === 'vacia.heic') return null; // el decodificador no devolvió nada
  return { id: f.name, width: 10, height: 10 };
};

console.log('\n1) Fotos que no abren');
{
  const avance = [];
  const r = await cargarFotos(archivos, { cargar, alAvanzar: (d, t) => avance.push(`${d}/${t}`) });
  check('las buenas se preparan', r.fotos.map((p) => p.id).join() === 'IMG_1.jpg,IMG_3.jpg,IMG_5.jpg', r.fotos.map((p) => p.id).join());
  check('las que no abren quedan anotadas', r.fallidas.map((f) => f.name).join() === 'rota.jpg,vacia.heic', JSON.stringify(r.fallidas));
  check('con el motivo', r.fallidas[0].motivo === 'formato no reconocido' && r.fallidas[1].motivo, JSON.stringify(r.fallidas));
  check('el avance cuenta todas', avance[avance.length - 1] === '5/5', avance.join(' '));
  const aviso = avisoFallidas(r.fallidas);
  check('el aviso dice cuántas', aviso.startsWith('2 fotos no se pudieron abrir'), aviso);
  check('y cuáles', aviso.includes('rota.jpg') && aviso.includes('vacia.heic'), aviso);
  check('y que no se van a imprimir', /NO se van a imprimir/.test(aviso), aviso);
}

console.log('\n2) El aviso');
{
  check('sin fallas no hay aviso', avisoFallidas([]) === '' && avisoFallidas(null) === '');
  check('una sola, en singular', avisoFallidas([{ name: 'a.jpg' }]) === '1 foto no se pudo abrir y NO se va a imprimir: a.jpg.', avisoFallidas([{ name: 'a.jpg' }]));
  const muchas = Array.from({ length: 8 }, (_, i) => ({ name: `f${i + 1}.jpg` }));
  const a = avisoFallidas(muchas);
  check('muchas: nombra las primeras y cuenta el resto', a.includes('f5.jpg') && !a.includes('f6.jpg') && a.includes('y 3 más'), a);
}

console.log('\n3) La lista crece (selección grande que llega en pedazos)');
{
  const cache = new Map();
  aperturas = 0;
  await cargarFotos(archivos.slice(0, 2), { cargar, cache });
  const antes = aperturas;
  const r = await cargarFotos(archivos, { cargar, cache });
  check('lo ya preparado no se vuelve a abrir', aperturas - antes === 4, String(aperturas - antes)); // IMG_1 ya está; rota se reintenta
  check('la rota sigue avisada', r.fallidas.map((f) => f.name).join() === 'rota.jpg,vacia.heic');
}

console.log('\n4) Si se cierra a mitad, corta sin avisar nada a medias');
{
  let vivo = true;
  const r = await cargarFotos(archivos, { cargar: async (f) => { if (f.name === 'IMG_3.jpg') vivo = false; return cargar(f); }, cancelado: () => !vivo });
  check('cancelado', r.cancelado === true);
}

console.log(`\ncargarFotos: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
