// VERIFICACIÓN CONTRA EL MOTOR DE COLOR DE WINDOWS (mscms.dll), el mismo que
// usan Corel y la cola de impresión.
//
// Exporta el perfil de CADA calibración activa de esta PC, hace que Windows
// convierta los 343 colores de la carta de sRGB -> ese perfil, y lo compara con
// aplicar la tabla de la calibración directo. Si no coinciden, lo que Corel le
// manda a la impresora NO es lo que manda PrintLayout.
//
// ── POR QUÉ NO SE EXIGE "DIFERENCIA <= 2" ───────────────────────────────────
// Se mide también el PISO del motor: un perfil con la corrección en IDENTIDAD
// (que no hace nada). Lo ideal sería que diera 0, pero Windows devuelve hasta
// 6 sobre 255 (promedio 2,3): es la precisión del propio motor, por el ida y
// vuelta sRGB -> espacio de conexión de 16 bits -> dispositivo. Ningún perfil
// puede bajar de ese piso.
//
// ── QUÉ PASÓ EN DICIEMBRE 2026 (tope 15 en rojo con 18,4) ───────────────────
// No fue una regresión del código: el mismo test con el código de v0.1.182,
// v0.1.194 y v0.1.199 da 18,4 con la calibración de hoy. Cambió el DATO: la
// calibración de la .106 se rehízo el 11/11/2026 con una corrección más fuerte
// en los cyanes. Había dos causas:
//   1) DEL PERFIL (arreglada): PrintLayout interpola la tabla en forma
//      trilineal y Windows interpola el CLUT del perfil en forma tetraédrica.
//      Con 17 nodos, en zonas muy curvas difieren hasta 18. Ahora el perfil
//      lleva la tabla remuestreada a 33 nodos con la interpolación de
//      PrintLayout (icc.js, buildB2A_XYZ): la .106 bajó de 18,4 a 12,4 y el
//      promedio de todas las calibraciones mejoró.
//   2) DEL MOTOR DE WINDOWS (no se puede arreglar desde el perfil): en las
//      esquinas del cubo de color (un canal en 255 y los otros muy bajos)
//      algunas calibraciones doblan muy fuerte (ej. la .106 vieja: el verde
//      puro va a 204 pero rgb(42,255,42) va a 126). Windows aproxima ese doblez
//      por dentro y se aleja hasta ~22 en 1 o 2 colores de 343. Probado que no
//      depende del perfil: con la rejilla en 33, 49 o 65 da lo mismo, y
//      cambiando la tabla A2B por la identidad también.
// Por eso el tope ya no es "el peor color <= 15" (medía el motor, no el
// perfil) sino tres condiciones que SÍ detectan un perfil roto (un error de
// codificación daba 70-136 en casi todos los colores):
//   - promedio <= 2,5
//   - el 99 % de los colores <= 12 (o sea, a lo sumo 3 colores de 343 pasan de 12)
//   - ningún color por encima del tope de su calibración (13,5 la .106, 20 la
//     .189 y las nuevas; ver TOPE_PEOR_POR_CAL)
//
// Necesita csc.exe (.NET Framework) para compilar helper/CmsCheck.cs. Si no
// está, el test lo dice y se saltea en vez de fallar.
//
// Corre con: npm run test:color-icc-windows
//   PL_ICC_CAL=<id>        prueba solo esa calibración (activa o no)
//   PL_ICC_GRID_B2A=<n>    rejilla de B2A (para medir; por defecto la del perfil)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Lut3 } from '../colorMath.js';
import { preservarBlanco } from '../blanco.js';
import { Levels } from '../layout.js';
import { buildIccProfile } from '../icc.js';
import { construirPerfil } from '../iccExport.js';

const CAL_PATH = 'C:/Users/4/AppData/Roaming/PrintLayout/color-calibrations.json';
const SRGB = 'C:/Windows/System32/spool/drivers/color/sRGB Color Space Profile.icm';
const CSC = path.join(process.env.WINDIR || 'C:/Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const FUENTE = path.resolve('helper/CmsCheck.cs');
const INTENT_RELATIVO = 1;
const BEST_MODE = 3;
const TOPE_PROM = 2.5;
const TOPE_P99 = 12;
// Peor color: tope POR CALIBRACIÓN, apenas arriba de lo que da hoy (17/12, B2A a
// 33 nodos): así un empeoramiento se nota en la que corresponde. Un 25 general
// dejaba pasar casi el doble en la .106 (12,4). Una calibración nueva, sin tope
// propio, usa TOPE_PEOR (el de la más difícil de hoy, la .189: 18,6).
const TOPE_PEOR_POR_CAL = {
  'cal-41521-mvr6oe7e': 13.5, // .106 → hoy 12,4
  'cal-57570-mvvdsh3u': 20,   // .189 → hoy 18,6
};
const TOPE_PEOR = 20;

function salir(msg, code = 0) { console.log(msg); process.exit(code); }

let cals = [];
try {
  const j = JSON.parse(fs.readFileSync(CAL_PATH, 'utf8'));
  const todas = (j.calibrations || []).filter((c) => Array.isArray(c.lut) && c.lut.length);
  cals = process.env.PL_ICC_CAL
    ? todas.filter((c) => c.id === process.env.PL_ICC_CAL)
    : todas.filter((c) => c.active);
  if (!cals.length && !process.env.PL_ICC_CAL && todas.length) cals = [todas[0]];
} catch { /* sin calibración */ }
if (!cals.length) salir('SALTEADO: no hay ninguna calibración guardada en esta PC.');
if (!fs.existsSync(SRGB)) salir(`SALTEADO: no está el perfil sRGB de Windows (${SRGB}).`);
if (!fs.existsSync(CSC)) salir('SALTEADO: no está csc.exe (.NET Framework) para compilar el verificador.');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-icc-'));
const exe = path.join(dir, 'CmsCheck.exe');
try {
  execFileSync(CSC, ['-nologo', '-optimize+', `-out:${exe}`, FUENTE], { stdio: 'pipe' });
} catch (err) {
  salir(`SALTEADO: no se pudo compilar el verificador.\n${err.stderr?.toString() || err.message}`);
}

// los 343 colores de la carta
const colores = [];
for (const r of Levels) for (const g of Levels) for (const b of Levels) colores.push([r, g, b]);
const entrada = Buffer.alloc(colores.length * 3);
colores.forEach((c, i) => { entrada[i * 3] = c[0]; entrada[i * 3 + 1] = c[1]; entrada[i * 3 + 2] = c[2]; });
const inRaw = path.join(dir, 'in.raw');
fs.writeFileSync(inRaw, entrada);

/** Convierte los 343 colores con el motor de Windows usando `iccPath`. */
function porWindows(iccPath) {
  const out = path.join(dir, 'out.raw');
  execFileSync(exe, [SRGB, iccPath, inRaw, out, String(INTENT_RELATIVO), String(BEST_MODE)], { stdio: 'pipe' });
  return fs.readFileSync(out);
}

function comparar(sal, esperadoDe) {
  const difs = [];
  let caso = null; let peor = -1;
  for (let i = 0; i < colores.length; i++) {
    const esp = esperadoDe(colores[i]);
    const obt = [sal[i * 3], sal[i * 3 + 1], sal[i * 3 + 2]];
    const d = Math.max(...[0, 1, 2].map((k) => Math.abs(esp[k] - obt[k])));
    difs.push(d);
    if (d > peor) { peor = d; caso = { in: colores[i], esp: esp.map((v) => Math.round(v)), obt }; }
  }
  const orden = [...difs].sort((a, b) => a - b);
  return {
    peor,
    prom: difs.reduce((s, d) => s + d, 0) / difs.length,
    p99: orden[Math.floor(0.99 * (orden.length - 1))],
    fuera: difs.filter((d) => d > 2).length,
    caso,
  };
}

// ── 1) el PISO del motor: perfil con la corrección en identidad ─────────────
const S = 17;
const li = new Lut3(S);
for (let r = 0; r < S; r++) {
  for (let g = 0; g < S; g++) {
    for (let b = 0; b < S; b++) li.set(r, g, b, (255 * r) / (S - 1), (255 * g) / (S - 1), (255 * b) / (S - 1));
  }
}
const iccId = path.join(dir, 'identidad.icc');
fs.writeFileSync(iccId, Buffer.from(buildIccProfile(
  { lut: Array.from(li.V), lutSize: S, correctPrinter: { ip: '0.0.0.0' } },
  { descripcion: 'identidad', fecha: new Date(Date.UTC(2026, 0, 1)) },
)));
const piso = comparar(porWindows(iccId), (c) => c);
console.log('=== Windows convirtiendo los 343 colores de la carta ===');
console.log(`  PISO del motor (corrección identidad): peor ${piso.peor.toFixed(1)} · promedio ${piso.prom.toFixed(2)}`);

// ── 2) cada perfil REAL, por el MISMO camino que usa el botón ───────────────
let todoOk = true;
for (const cal of cals) {
  const { bytes, fileName } = construirPerfil(cal);
  const iccPath = path.join(dir, 'perfil.icc');
  fs.writeFileSync(iccPath, Buffer.from(bytes));
  const lut = new Lut3(cal.lutSize);
  // El perfil debe mandar lo MISMO que imprime PrintLayout: la tabla con el blanco limpio.
  lut.V.set(preservarBlanco(cal.lut, cal.lutSize));
  const o = new Float64Array(3);
  const real = comparar(porWindows(iccPath), (c) => {
    lut.apply(c[0], c[1], c[2], o);
    return [o[0], o[1], o[2]].map((v) => Math.max(0, Math.min(255, v)));
  });
  const topePeor = TOPE_PEOR_POR_CAL[cal.id] ?? TOPE_PEOR;
  const ok = real.prom <= TOPE_PROM && real.p99 <= TOPE_P99 && real.peor <= topePeor;
  todoOk = todoOk && ok;
  console.log('');
  console.log(`Calibración ${cal.id} · corrige ${cal.correctPrinter?.ip} para parecerse a ${cal.referencePrinter?.ip}`);
  console.log(`  Perfil: ${fileName}  (${Math.round(bytes.length / 1024)} KB)`);
  console.log(`  PERFIL vs aplicar la tabla: promedio ${real.prom.toFixed(2)} · 99 % ${real.p99.toFixed(1)} · peor ${real.peor.toFixed(1)}  (${real.fuera} de 343 pasan de 2)`);
  if (real.caso) console.log(`  peor caso: rgb(${real.caso.in.join(',')}) -> tabla [${real.caso.esp}] · Windows [${real.caso.obt}]`);
  console.log(`  ${ok ? 'OK' : 'FALLA'} (topes: promedio ${TOPE_PROM} · 99 % ${TOPE_P99} · peor ${topePeor})`);
}

try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* nada */ }

console.log(`\n${todoOk ? 'OK' : 'FALLA'}: ${cals.length} calibración(es) contra el motor de color de Windows.`);
if (todoOk) console.log('Los perfiles reproducen la corrección dentro de la precisión del motor de Windows.');
process.exit(todoOk ? 0 : 1);
