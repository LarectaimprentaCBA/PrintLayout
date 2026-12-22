// Nombres de impresora con acentos y eñes (auditoría M8.7).
//
// PowerShell contesta en la página de códigos de la consola (850), Node lo leía
// como UTF-8 y "Peña" llegaba como "Pe�a": no coincidía con la cola real y no se
// podía imprimir ni asignar la corrección. Se prueba con un listado INVENTADO
// (no se instala ni se toca ninguna impresora): la capa que lee y parsea es la
// misma que usa el listado de verdad.
//
// Corre con: node electron/__tests__/nombresImpresora.test.cjs
'use strict';
const { spawn } = require('node:child_process');
const { correrPsJson, conSalidaUtf8, juntarTexto } = require('../powershell-utf8.cjs');
const printers = require('../color/printers.cjs');

let ok = 0, mal = 0;
const check = (n, c, e = '') => {
  if (c) { ok++; console.log(`  ok   ${n}`); }
  else { mal++; console.log(`  FALLA ${n}  ${e}`); }
};

const NOMBRES = ['Ricoh Oficina Peña', 'Epson Diseño (Recepción)', 'Impresión Mágica Ñandú', 'Cañón ÁÉÍÓÚ üÜ'];
const lista = NOMBRES.map((n, i) => `[pscustomobject]@{ Name = '${n}'; Default = $${i === 0 ? 'true' : 'false'} }`).join(', ');

function crudo(script) {
  return new Promise((resolve) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => { out += d.toString('utf-8'); });
    p.on('close', () => resolve(out.trim()));
  });
}

(async () => {
  console.log('\n1) Cómo estaba: la salida de la consola se lee rota');
  {
    const t = await crudo(`@(${lista}) | ConvertTo-Json -Compress`);
    const arr = JSON.parse(t);
    // Informativo: depende de la página de códigos de esta PC (con "UTF-8 beta"
    // activado en Windows llegaría bien), así que no cuenta como falla.
    const rotos = arr.filter((x, i) => x.Name !== NOMBRES[i]).length;
    console.log(`  (info) sin el arreglo llegan rotos ${rotos} de ${NOMBRES.length}: ${t}`);
  }

  console.log('\n2) El listado de impresoras (print:list-printers) los lee bien');
  {
    const r = await correrPsJson(`@(${lista}) | ConvertTo-Json -Compress`);
    check('contesta', r.ok, r.error);
    const nombres = (r.data || []).map((x) => x.Name);
    check('los cuatro nombres llegan exactos', NOMBRES.every((n, i) => nombres[i] === n), JSON.stringify(nombres));
    check('la predeterminada sigue marcada', r.data && r.data[0].Default === true);
    const uno = await correrPsJson(`[pscustomobject]@{ Name = 'Peña' } | ConvertTo-Json -Compress`);
    check('una sola impresora (no viene como lista) también', uno.ok && uno.data.Name === 'Peña', JSON.stringify(uno));
    const vacio = await correrPsJson('$null');
    check('sin impresoras: lista vacía, no error', vacio.ok && vacio.data === null, JSON.stringify(vacio));
  }

  console.log('\n3) El listado con IP de la corrección de color, igual');
  {
    const script = `@(${NOMBRES.map((n) => `[pscustomobject]@{ Name = '${n}'; IsDefault = $false; Port = 'IP_192.168.100.9'; IP = '192.168.100.9'; IPAnotada = $null }`).join(', ')}) | ConvertTo-Json -Compress`;
    const r = await printers.runPs(script);
    check('contesta', r.ok, r.error);
    check('los nombres llegan exactos', NOMBRES.every((n, i) => r.printers[i] && r.printers[i].name === n), JSON.stringify(r.printers.map((p) => p.name)));
    check('con su IP', r.printers.every((p) => p.ip === '192.168.100.9'));
  }

  console.log('\n4) Una letra partida entre dos pedazos de salida no se rompe');
  {
    const { PassThrough } = require('node:stream');
    const s = new PassThrough();
    const texto = juntarTexto(s);
    const b = Buffer.from('Peña', 'utf8'); // la ñ son 2 bytes
    s.write(b.subarray(0, 3)); s.write(b.subarray(3)); s.end();
    await new Promise((r) => setImmediate(r));
    check('se arma "Peña" entero', texto() === 'Peña', JSON.stringify(texto()));
    check('el arreglo va al principio del script', conSalidaUtf8('X').startsWith('[Console]::OutputEncoding') && conSalidaUtf8('X').endsWith('X'));
  }

  console.log(`\nnombresImpresora: ${ok} OK, ${mal} fallas`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
