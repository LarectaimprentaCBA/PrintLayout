// Guardado del "trabajo en curso" de cada pestaña (work-states-store.cjs).
// Auditoría G4.3: una lectura que falla (archivo roto, disco ocupado) se tomaba
// como "no hay nada guardado" y el próximo guardado PISABA el trabajo. Cubre:
//   1) archivo que no existe → null (pestaña nueva, igual que antes);
//   2) archivo bueno → se lee;
//   3) archivo roto → NO devuelve null (falla) y el archivo queda intacto;
//   4) guardar después de un archivo roto → el roto se aparta (no se pierde);
//   5) cada guardado deja el anterior como .bak; si el principal está roto o
//      falta (corte de luz entre los dos renombres), se recupera del .bak;
//   6) borrar la pestaña borra el principal y el .bak; la lista no muestra
//      los .bak / apartados como pestañas.
// Todo en una carpeta temporal: no se toca el userData real.
// Correr:  node electron/__tests__/workStatesStore.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-work-states-'));
const DIR = path.join(TMP, 'work-states');

const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return { app: { getPath: () => TMP } };
  return origLoad.apply(this, arguments);
};
const store = require('../work-states-store.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const archivo = (id) => path.join(DIR, `${id}.json`);
const escribir = (id, texto) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(archivo(id), texto, 'utf-8'); };
const leerOError = (id) => { try { return { valor: store.load(id) }; } catch (err) { return { error: err }; } };
const estado = (n) => ({ images: [{ id: `img${n}` }], assignmentsFront: [`img${n}`], assignmentsBack: [null], minPages: 1 });

console.log('\n1) Pestaña nueva: no hay archivo');
{
  const r = leerOError('tabtpl_nueva');
  ok(!r.error && r.valor === null, 'sin archivo → null (como siempre)');
}

console.log('\n2) Archivo bueno');
{
  store.save('tabtpl_buena', estado(1));
  const r = leerOError('tabtpl_buena');
  ok(!r.error && r.valor?.images?.[0]?.id === 'img1', 'se lee lo guardado');
  ok(!fs.existsSync(`${archivo('tabtpl_buena')}.tmp`), 'no queda el .tmp');
}

console.log('\n3) Archivo roto: no es "nada guardado"');
{
  const roto = '{"images":[{"id":"imgX"}],"assignmentsFront":["im';
  escribir('tabtpl_rota', roto);
  const r = leerOError('tabtpl_rota');
  ok(!!r.error, 'leer un archivo roto FALLA (no devuelve null)', r.valor);
  ok(fs.readFileSync(archivo('tabtpl_rota'), 'utf-8') === roto, 'el archivo roto queda intacto al leerlo');

  console.log('\n4) Guardar después de un archivo roto: el roto se aparta, no se pisa');
  store.save('tabtpl_rota', estado(2));
  const apartados = fs.readdirSync(DIR).filter((n) => n.startsWith('tabtpl_rota') && n !== 'tabtpl_rota.json');
  const conservado = apartados.some((n) => fs.readFileSync(path.join(DIR, n), 'utf-8') === roto);
  ok(conservado, `el contenido roto sigue en disco aparte (${apartados.join(', ') || 'nada'})`);
  ok(store.load('tabtpl_rota')?.images?.[0]?.id === 'img2', 'y lo nuevo quedó guardado');
}

console.log('\n5) Copia de resguardo (.bak)');
{
  store.save('tabtpl_bak', estado(1));
  store.save('tabtpl_bak', estado(2));
  const bak = `${archivo('tabtpl_bak')}.bak`;
  ok(fs.existsSync(bak) && JSON.parse(fs.readFileSync(bak, 'utf-8')).images[0].id === 'img1', 'el guardado anterior queda como .bak');
  // El principal se rompe (corte de luz, disco): se recupera del .bak.
  fs.writeFileSync(archivo('tabtpl_bak'), '{roto', 'utf-8');
  const r = leerOError('tabtpl_bak');
  ok(!r.error && r.valor?.images?.[0]?.id === 'img1', 'principal roto + .bak bueno → se recupera el .bak');
  // Y el próximo guardado no tira el .bak bueno con el roto encima.
  store.save('tabtpl_bak', estado(3));
  const apartadoRoto = fs.readdirSync(DIR).some((n) => n.startsWith('tabtpl_bak') && n !== 'tabtpl_bak.json'
    && fs.readFileSync(path.join(DIR, n), 'utf-8') === '{roto');
  ok(apartadoRoto, 'el principal roto se apartó (no reemplazó al .bak sin dejar rastro)');
  ok(store.load('tabtpl_bak')?.images?.[0]?.id === 'img3', 'lo nuevo quedó guardado');

  // Corte entre "principal → .bak" y ".tmp → principal": falta el principal.
  store.save('tabtpl_corte', estado(1));
  store.save('tabtpl_corte', estado(2));
  fs.unlinkSync(archivo('tabtpl_corte'));
  const r2 = leerOError('tabtpl_corte');
  ok(!r2.error && r2.valor?.images?.[0]?.id === 'img1', 'falta el principal pero está el .bak → se recupera');
}

console.log('\n6) Borrar y listar');
{
  const ids = store.list();
  ok(ids.includes('tabtpl_buena') && ids.includes('tabtpl_rota') && ids.includes('tabtpl_bak'), 'la lista tiene las pestañas guardadas');
  ok(ids.every((id) => /^tabtpl_[a-z]+$/.test(id)), `la lista no muestra copias como pestañas (${ids.join(', ')})`);
  ok(new Set(ids).size === ids.length, 'sin repetidos');
  store.remove('tabtpl_bak');
  ok(!fs.existsSync(archivo('tabtpl_bak')) && !fs.existsSync(`${archivo('tabtpl_bak')}.bak`), 'borrar quita el principal y el .bak');
  const r = leerOError('tabtpl_bak');
  ok(!r.error && r.valor === null, 'después de borrar: null (no resucita del .bak)');
  ok(!store.list().includes('tabtpl_bak'), 'y ya no figura en la lista');
}

console.log(`\nWORK-STATES (disco): ${pass} OK, ${fail} fallas`);
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
