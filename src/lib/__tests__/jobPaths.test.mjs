// Auditoría M4.11: el mismo .pljob se podía abrir en dos pestañas con el botón
// "Abrir" (solo el doble clic chequeaba). Ahora los dos caminos usan
// pestanaConJob: si el archivo ya está abierto, se va a esa pestaña.
// Corre con: node src/lib/__tests__/jobPaths.test.mjs
import { normalizarRutaJob, mismaRutaJob, pestanaConJob } from '../jobPaths.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};

const tabs = [
  { id: 't1', name: 'Sin archivo' },
  { id: 't2', name: 'Cliente', jobPath: 'C:\\Users\\4\\Desktop\\Pedidos\\Cliente.pljob' },
  { id: 't3', name: 'Red', jobPath: '\\\\SERVIDOR\\trabajos\\Tarjetas.pljob' },
];

check('misma ruta exacta → esa pestaña', pestanaConJob(tabs, 'C:\\Users\\4\\Desktop\\Pedidos\\Cliente.pljob')?.id === 't2');
check('mayúsculas distintas (Windows no distingue)', pestanaConJob(tabs, 'c:\\users\\4\\desktop\\pedidos\\CLIENTE.PLJOB')?.id === 't2');
check('con / en vez de \\', pestanaConJob(tabs, 'C:/Users/4/Desktop/Pedidos/Cliente.pljob')?.id === 't2');
check('con \\ repetidas', pestanaConJob(tabs, 'C:\\Users\\\\4\\Desktop\\Pedidos\\Cliente.pljob')?.id === 't2');
check('ruta de red', pestanaConJob(tabs, '\\\\servidor\\trabajos\\tarjetas.pljob')?.id === 't3');
check('ruta de red no se confunde con local', !mismaRutaJob('\\\\servidor\\x.pljob', '\\servidor\\x.pljob'));
check('otro archivo → ninguna', pestanaConJob(tabs, 'C:\\Users\\4\\Desktop\\Pedidos\\Otro.pljob') === null);
check('pestaña sin archivo no coincide con nada', pestanaConJob([{ id: 'a' }], '') === null);
check('ruta vacía no coincide', !mismaRutaJob('', ''));
check('sin lista de pestañas', pestanaConJob(undefined, 'C:\\a.pljob') === null);
check('normaliza', normalizarRutaJob('C:/A//B/') === 'c:\\a\\b');

console.log(`\nJOB PATHS: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
