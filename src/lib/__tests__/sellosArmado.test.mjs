// SELLOS ESCOLARES, entrega 1, punto 1: las reglas de armado (src/sellos/armadoSello.js).
//   A) un solo archivo, sin pantalla: es lo que copia la web
//   B) la medida de las letras sale del archivo de la tipografía (contra fontkit y contra la orden)
//   C) dibujo: lo más grande posible, dejando escribir, nunca menos que el mínimo
//   D) nombre y datos: renglones, cuerpos, alineación, puntos
//   E) no entra: motivo y salidas que de verdad sirven
//   F) lo que se guarda en el pedido y cómo se compara
//   G) docs/sellos-armado: copia igual y tabla de casos
// Correr: node src/lib/__tests__/sellosArmado.test.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as R from '../../sellos/armadoSello.js';
import * as COPIA from '../../../docs/sellos-armado/armadoSello.js';

const require = createRequire(import.meta.url);
const fontkit = require('fontkit');
let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lanza = (f) => { try { f(); return null; } catch (e) { return e; } };
const ruta = (rel) => new URL(rel, import.meta.url);
const leer = (rel) => fs.readFileSync(ruta(rel), 'utf8').replace(/\r\n/g, '\n');

const INICIALES = JSON.parse(leer('../../../electron/sellos/tipografias/iniciales.json')).tipografias;
const BYTES = {}; const TIP = {};
for (const t of INICIALES) {
  BYTES[t.id] = fs.readFileSync(ruta('../../../electron/sellos/tipografias/' + t.archivo));
  TIP[t.id] = R.leerMetricas(BYTES[t.id]);
}
const Q = {
  Q01: { ancho: 8.065, alto: 7.426 }, Q05: { ancho: 13.622, alto: 5.971 }, Q08: { ancho: 12.255, alto: 6.301 },
  Q10: { ancho: 11.637, alto: 6.742 }, Q12: { ancho: 11.196, alto: 6.566 }, Q33: { ancho: 12.078, alto: 5.155 },
  Q59: { ancho: 5.728, alto: 11.174 }, Q64: { ancho: 12.607, alto: 7.823 }, Q25: { ancho: 9.476, alto: 9.476 },
};
const FORMATOS = [['910', 'horizontal'], ['910', 'vertical'], ['901', 'horizontal'], ['901', 'vertical']];
const HOJA = { texto: 'Hoja N°', relleno: 'puntos' };
const TRES = [{ texto: 'Grado', relleno: 'puntos' }, { texto: 'Mat.', relleno: 'puntos' }, { texto: 'Hoja', relleno: 'puntos' }];
const armar = (p) => R.armarSello({ aparato: '901', orientacion: 'horizontal', tipografia: TIP['comic-neue-negrita'], ...p });

let semilla = 17;
const azar = () => { semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0; return semilla / 4294967296; };
const uno = (l) => l[Math.floor(azar() * l.length)];
const PALABRAS = ['Ana', 'Juan', 'MARÍA', 'José', 'Ñandú', 'VALENTINA', 'de', 'los', 'Ángeles', 'Pérez', 'Wilhelmina', 'Etchegaray', 'Jorgelina', 'Lu', 'ÁGATA'];
const DATOS = [HOJA, { texto: 'Grado', relleno: 'blanco' }, { texto: '2do B', relleno: 'ninguno' }, { texto: 'Mat.', relleno: 'puntos' }, { texto: 'Grado y división', relleno: 'puntos' }];
function pedidoAlAzar() {
  const [aparato, orientacion] = uno(FORMATOS);
  const n = 1 + Math.floor(azar() * 4);
  let nombre = '';
  for (let i = 0; i < n; i++) nombre += (i ? uno([' ', ' ', '\n']) : '') + uno(PALABRAS);
  const datos = []; const cuantos = Math.floor(azar() * (R.APARATOS[aparato].datos + 1));
  for (let i = 0; i < cuantos; i++) datos.push(uno(DATOS));
  return { aparato, orientacion, nombre, datos, dibujo: azar() < 0.55 ? Q[uno(Object.keys(Q))] : null, tipografia: TIP[uno(INICIALES).id] };
}
// La tinta real de un renglón (en mm del diseño), medida con fontkit y no con las reglas.
const FK = {}; for (const t of INICIALES) FK[t.id] = fontkit.create(BYTES[t.id]);
const idDe = (tip) => INICIALES.find((t) => TIP[t.id] === tip).id;
function tinta(font, texto, x, base, cuerpoPt) {
  const e = (cuerpoPt * 25.4) / 72 / font.unitsPerEm;
  let pluma = x; const c = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  for (const ch of texto) {
    const g = font.glyphForCodePoint(ch.codePointAt(0)); const b = g.bbox;
    if (b.maxX > b.minX) {
      c.x0 = Math.min(c.x0, pluma + b.minX * e); c.x1 = Math.max(c.x1, pluma + b.maxX * e);
      c.y0 = Math.min(c.y0, base - b.maxY * e); c.y1 = Math.max(c.y1, base - b.minY * e);
    }
    pluma += g.advanceWidth * e;
  }
  return c;
}

console.log('A. Un solo archivo, sin pantalla');
{
  const src = leer('../../sellos/armadoSello.js');
  const codigo = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  ok(!/\bimport\b|\brequire\b/.test(codigo), 'no importa nada: la web lo copia tal cual');
  ok(!/\b(window|document|canvas|navigator|fetch|process|Date|localStorage)\b/.test(codigo), 'no usa pantalla, red, reloj ni disco');
  const math = [...new Set((codigo.match(/Math\.\w+/g) || []))].sort();
  ok(igual(math, ['Math.ceil', 'Math.floor', 'Math.max', 'Math.min', 'Math.round']), `sólo cuentas que dan igual en cualquier navegador (${math})`);
  ok(R.MOTOR_SELLOS === 1, 'motor 1 (contrato 17.3)');
  ok(R.APARATOS['910'].ancho === 25 && R.APARATOS['910'].alto === 12 && R.APARATOS['910'].datos === 1, '910: 25 × 12, 1 dato');
  ok(R.APARATOS['901'].ancho === 36 && R.APARATOS['901'].alto === 15 && R.APARATOS['901'].datos === 3, '901: 36 × 15, 3 datos');
  ok(R.CONFIG_INICIAL.letra_min_pt === 8 && R.CONFIG_INICIAL.dibujo_min_mm === 7, 'mínimos de arranque: 8 pt y 7 mm');
}

console.log('B. La medida de las letras');
{
  for (const t of INICIALES) {
    const f = FK[t.id]; let distintas = 0; let vistas = 0; let sueltas = 0;
    for (let cp = 32; cp < 0x250; cp++) {
      const g = f.glyphForCodePoint(cp); const m = TIP[t.id].glifo(cp);
      if (g.id === 0) { if (m) distintas += 1; continue; }
      vistas += 1;
      const b = g.bbox; const vacia = !(b.maxX > b.minX);
      const c = vacia ? null : g.cbox; // la caja que declara el archivo
      if (!m || m[0] !== g.advanceWidth || (c && !igual(m.slice(1), [c.minX, c.minY, c.maxX, c.maxY]))) distintas += 1;
      // El trazo de verdad cae adentro de esa caja, pegado (menos de 3 milésimas de cuerpo).
      const aire = c ? [b.minX - c.minX, b.minY - c.minY, c.maxX - b.maxX, c.maxY - b.maxY] : [];
      if (aire.some((v) => v < -0.01 || v > 0.003 * f.unitsPerEm)) sueltas += 1;
    }
    ok(distintas === 0 && vistas > 90, `${t.familia}: ${vistas} letras con el mismo avance y la misma caja que fontkit (${distintas} distintas)`);
    ok(sueltas === 0, `${t.familia}: el trazo cae adentro de la caja y pegado a ella (${sueltas} no)`);
    ok([...'ÁÉÍÓÚÜÑáéíóúüñ°.'].every((c) => TIP[t.id].glifo(c.codePointAt(0))), `${t.familia}: tiene tildes, ñ y °`);
    ok(fs.existsSync(ruta('../../../electron/sellos/tipografias/' + t.licencia)), `${t.familia}: va con su licencia`);
  }
  const COMIC = 'C:/Windows/Fonts/comic.ttf';
  if (fs.existsSync(COMIC)) {
    const cs = R.leerMetricas(fs.readFileSync(COMIC));
    const mm = (s) => [...s].reduce((a, c) => a + cs.glifo(c.codePointAt(0))[0], 0) / cs.unidadesPorEm * 8 * R.PT_A_MM;
    ok([['Mariano', 10.5], ['MARIANO', 14.4], ['VALENTINA', 17.2]].every(([s, v]) => Math.abs(mm(s) - v) < 0.06), 'Comic Sans a 8 pt da las medidas de la orden (10,5 / 14,4 / 17,2 mm)');
  }
  ok(Math.abs((R.SOBRE_LA_BASE + R.BAJO_LA_BASE) * 8 * R.PT_A_MM - 3.2) < 0.01, 'un renglón de 8 pt ocupa 3,2 mm');
  const otf = Buffer.from('OTTO00000000000000000000');
  ok(lanza(() => R.leerMetricas(otf))?.codigo === 'TIPOGRAFIA_NO_SIRVE', 'un .otf se rechaza con motivo');
  ok(lanza(() => R.leerMetricas(Buffer.from('hola, no soy una tipografía')))?.codigo === 'TIPOGRAFIA_ILEGIBLE', 'un archivo cualquiera se rechaza');
  ok(lanza(() => R.leerMetricas(BYTES.arimo.subarray(0, 4000)))?.codigo === 'TIPOGRAFIA_ILEGIBLE', 'un .ttf cortado se rechaza');
  const datos = R.metricasEnDatos(TIP.chewy, 'Emma Díaz.');
  const p = { nombre: 'Emma Díaz', datos: [], dibujo: Q.Q33, orientacion: 'vertical' };
  ok(igual(armar({ ...p, tipografia: TIP.chewy }), armar({ ...p, tipografia: JSON.parse(JSON.stringify(datos)) })), 'la tipografía en datos (JSON) da lo mismo que el archivo');
}

console.log('C. El dibujo');
{
  const M = R.MARGEN_MM; const S = R.SEPARACION_MM;
  let r = armar({ nombre: 'Ana', dibujo: Q.Q25 });
  ok(r.entra && r.dibujo.alto === 14 && r.dibujo.ancho === 14 && r.dibujo.x === M && r.dibujo.y === M, 'horizontal: a la izquierda y a todo el alto');
  r = armar({ nombre: 'Ana', dibujo: Q.Q25, orientacion: 'vertical' });
  ok(r.entra && r.ancho_mm === 15 && r.alto_mm === 36 && r.dibujo.ancho === 14 && r.dibujo.x === M, 'vertical: a todo el ancho');
  ok(r.renglones[0].base_y > r.dibujo.y + r.dibujo.alto, 'vertical: el texto va abajo del dibujo');
  ok(armar({ nombre: 'Ana' }).dibujo === null, 'sin dibujo, toda el área es para el texto');

  // Propiedades sobre 3.000 pedidos al azar.
  const mal = { proporcion: 0, minimo: 0, fuera: 0, pisa: 0, noPleno: 0, achicadoDeMas: 0, noCentrado: 0, aireDesparejo: 0 }; let conDibujo = 0; let conAire = 0; let achicados = 0; let frenados = 0;
  for (let i = 0; i < 3000; i++) {
    const p = pedidoAlAzar(); const a = R.armarSello(p);
    if (!a.entra) continue;
    const f = FK[idDe(p.tipografia)];
    const cajas = a.renglones.map((l) => tinta(f, l.texto, l.x, l.base_y, l.cuerpo_pt));
    a.renglones.forEach((l) => { if (l.puntos) cajas.push(tinta(f, '.'.repeat(l.puntos), l.puntos_x, l.base_y, l.cuerpo_pt)); });
    if (cajas.some((c) => c.x0 < M - 0.002 || c.y0 < M - 0.002 || c.x1 > a.ancho_mm - M + 0.002 || c.y1 > a.alto_mm - M + 0.002)) mal.fuera += 1;
    if (!a.dibujo) continue;
    conDibujo += 1;
    const d = a.dibujo; const prop = p.dibujo.ancho / p.dibujo.alto;
    if (Math.abs(d.ancho / d.alto - prop) > 0.002 * prop) mal.proporcion += 1;
    if (Math.max(d.ancho, d.alto) < 7 - 1e-6) mal.minimo += 1;
    if (d.x < M - 1e-6 || d.y < M - 1e-6 || d.x + d.ancho > a.ancho_mm - M + 1e-4 || d.y + d.alto > a.alto_mm - M + 1e-4) mal.fuera += 1;
    const horiz = a.orientacion === 'horizontal';
    if (cajas.some((c) => (horiz ? c.x0 < d.x + d.ancho + S - 0.002 : c.y0 < d.y + d.alto + S - 0.002))) mal.pisa += 1;
    if (!horiz) {
      // Vertical: dibujo y texto, un solo bloque centrado. El último renglón en blanco cuenta.
      const ult = a.renglones[a.renglones.length - 1];
      const abajo = Math.max(...cajas.filter((c) => c.y1 > 0).map((c) => c.y1), ult.base_y);
      const textoArriba = Math.min(...cajas.filter((c) => c.y1 > 0).map((c) => c.y0));
      const lados = [d.y - M, a.alto_mm - M - abajo]; const aire = textoArriba - d.y - d.alto;
      if (Math.abs(lados[0] - lados[1]) > 0.06) mal.noCentrado += 1;
      const sobra = lados[0] + lados[1] + aire;
      if (aire > S + 0.1) conAire += 1;
      if (Math.abs(aire - Math.max(S, Math.min(R.SEPARACION_VERTICAL_MAX_MM, sobra / 3))) > 0.1) mal.aireDesparejo += 1;
    }
    const pleno = horiz ? a.alto_mm - 2 * M : a.ancho_mm - 2 * M;
    if (pleno - (horiz ? d.alto : d.ancho) > 0.02) {
      achicados += 1;
      // Achicado: con un poco más de dibujo, el nombre saldría más chico (o no entraría).
      const con = (lado) => R.armarSello({ ...p, config: { letra_min_pt: 8, dibujo_min_mm: lado } });
      const lado = Math.max(d.ancho, d.alto); const letra = (x) => Math.min(12, x.renglones[0].cuerpo_pt);
      // (`con` sube el mínimo del dibujo: sólo compara si los rellenos quedan en el mismo renglón.)
      const bajos = (x) => x.renglones.filter((l) => l.tipo === 'relleno').length;
      const mas = con(lado + 0.02);
      if (mas.entra && bajos(mas) === bajos(a) && letra(mas) >= letra(a)) mal.noPleno += 1;
      // Y cede hasta el 70 % del más grande posible (se busca probando mínimos).
      if (/\n/.test(p.nombre) || !/ /.test(p.nombre)) {
        let si = lado; let no = 40;
        while (no - si > 0.005) { const m = (si + no) / 2; const x = con(m); if (x.entra && bajos(x) === bajos(a)) si = m; else no = m; }
        if (lado < 0.7 * si - 0.03) mal.achicadoDeMas += 1;
        if (letra(a) < 12 && lado > 0.7 * si + 0.03 && lado > 7.03) frenados += 1;
      }
    }
  }
  ok(conDibujo > 500 && achicados > 100, `casos con dibujo ${conDibujo}, achicados ${achicados}`);
  for (const [k, m] of Object.entries({ proporcion: 'mantiene su proporción', minimo: 'nunca baja de 7 mm de lado mayor', fuera: 'dibujo y tinta siempre dentro del margen', pisa: 'el texto no pisa el dibujo', noPleno: 'si está achicado, es lo justo: con más dibujo el nombre saldría más chico', achicadoDeMas: 'no se achica a menos del 70 % del más grande posible', noCentrado: 'vertical: el conjunto queda centrado en el alto', aireDesparejo: 'vertical: entre dibujo y texto, un tercio de lo que sobra, de 0,8 a 2 mm' })) ok(mal[k] === 0, `${m} (${mal[k]} mal)`);

  for (const q of ['Q05', 'Q08', 'Q10', 'Q12', 'Q33', 'Q64']) {
    const a = R.armarSello({ aparato: '910', orientacion: 'horizontal', nombre: 'Mariano', dibujo: Q[q], tipografia: TIP['comic-neue-negrita'] });
    const anchoAPleno = 11 * Q[q].ancho / Q[q].alto;
    ok(a.entra && a.dibujo.alto < 11 && a.dibujo.ancho < anchoAPleno && a.renglones[0].cuerpo_pt >= 8, `${q} (ancho) en el 910: se achica y deja escribir`);
  }
  ok(conAire > 50, `y hay casos con aire de sobra (${conAire})`);
  ok(frenados > 0, `cuando achicar más no agranda la letra, no se achica (${frenados} casos)`);
  const panda = (mas) => R.armarSello({ aparato: '901', orientacion: 'horizontal', nombre: 'Lucía Páez', dibujo: Q.Q05, tipografia: TIP['arimo-negrita'], ...mas });
  ok(panda().renglones[0].cuerpo_pt >= 12 && panda().dibujo.ancho > 20, 'el dibujo cede lugar: el nombre llega a 12 pt y el dibujo sigue grande');
  // Números exactos: la regla de 12 pt y 70 % (contrato 17.1) y la separación vertical de 2 mm.
  ok(R.LETRA_COMODA_PT === 12 && R.DIBUJO_CEDE === 0.7 && R.SEPARACION_VERTICAL_MAX_MM === 2 && R.SEPARACION_MM === 0.8 && R.MARGEN_MM === 0.5, 'los números de las reglas');
  const de = (aparato, orientacion, nombre, q, t) => { const a = R.armarSello({ aparato, orientacion, nombre, dibujo: Q[q], tipografia: TIP[t] }); return [a.renglones[0].cuerpo_pt, a.dibujo.ancho, a.dibujo.y, a.renglones[0].base_y, a.dibujo_achicado]; };
  const exacto = (p, v, m) => { const a = de(...p); ok(igual(a, v), `${m}: ${p.join(' ')} (${JSON.stringify(a)})`); };
  exacto(['910', 'horizontal', 'Mariano', 'Q25', 'comic-neue-negrita'], [12, 8.26, 1.87, 7.3949, { pleno_mm: [11, 11], quedo_mm: [8.26, 8.26], para_que_entre: false, para_el_nombre: true }], 'cede lo justo para 12 pt');
  exacto(['910', 'horizontal', 'Mariano', 'Q01', 'comic-neue-negrita'], [11.9, 8.38, 2.142, 7.3833, { pleno_mm: [11.94, 10.99], quedo_mm: [8.38, 7.72], para_que_entre: false, para_el_nombre: true }], 'se frena en el 70 % aunque no llegue a 12 pt');
  exacto(['901', 'horizontal', 'Lucía Páez', 'Q05', 'arimo-negrita'], [12, 23.11, 2.435, 6.6314, { pleno_mm: [31.93, 14], quedo_mm: [23.11, 10.13], para_que_entre: true, para_el_nombre: true }], 'los dos motivos');
  exacto(['901', 'vertical', 'Emma', 'Q05', 'chewy'], [17.5, 14, 11.5261, 24.293, null], 'vertical con 2 mm entre dibujo y texto, a pleno');
  {
    // Los motivos, contra otra forma de saberlo: subir el mínimo del dibujo y ver si entra.
    const malos = { nulo: 0, entre: 0, nombre: 0, medidas: 0, resuelto: 0 }; const hubo = { entre: 0, nombre: 0, solo: 0 };
    for (let i = 0; i < 3000; i++) {
      const p = pedidoAlAzar(); if (!p.dibujo) continue;
      if (p.orientacion === 'horizontal' && p.datos.some((d) => d.relleno !== 'ninguno')) continue; // el mínimo cambia dónde va el relleno
      const a = R.armarSello(p); if (!a.entra) continue;
      const M2 = R.MARGEN_MM * 2; const W = a.ancho_mm - M2; const H = a.alto_mm - M2; const r = p.dibujo.ancho / p.dibujo.alto;
      const pleno = Math.floor(Math.max(Math.min(W, H * r), Math.min(H, W / r)) * 100 + 1e-6) / 100; const lado = Math.max(a.dibujo.ancho, a.dibujo.alto);
      const con = (m) => R.armarSello({ ...p, config: { letra_min_pt: 8, dibujo_min_mm: m } }).entra; const q = a.dibujo_achicado;
      if ((q === null) !== (pleno - lado < 0.005)) { malos.nulo += 1; continue; }
      if (JSON.stringify(R.resueltoDe(a)).includes('achicado')) malos.resuelto += 1;
      if (!q) continue;
      if (Math.abs(Math.max(...q.pleno_mm) - pleno) > 0.006 || Math.abs(Math.max(...q.quedo_mm) - lado) > 0.006) malos.medidas += 1;
      if (q.para_que_entre === con(pleno)) malos.entre += 1;
      if (q.para_el_nombre !== con(Math.round(lado * 100 + 1) / 100)) malos.nombre += 1;
      hubo.entre += q.para_que_entre; hubo.nombre += q.para_el_nombre; hubo.solo += q.para_que_entre && !q.para_el_nombre;
    }
    ok(Object.values(malos).every((v) => v === 0) && hubo.entre > 100 && hubo.nombre > 100 && hubo.solo > 3, `avisa que se achicó, de cuánto a cuánto y por qué (${JSON.stringify(malos)} ${JSON.stringify(hubo)})`);
    ok(armar({ nombre: 'Ana' }).dibujo_achicado === null, 'sin dibujo no hay nada para avisar');
  }
  const v59 = (m) => R.armarSello({ aparato: '910', orientacion: 'vertical', nombre: 'Mariano', dibujo: Q.Q59, tipografia: TIP['comic-neue-negrita'], config: { dibujo_min_mm: m } }).entra;
  const h05 = (m) => R.armarSello({ aparato: '910', orientacion: 'horizontal', nombre: 'Mariano', dibujo: Q.Q05, tipografia: TIP['comic-neue-negrita'], config: { dibujo_min_mm: m } }).entra;
  ok(v59(21.24) && !v59(21.26) && h05(13.24) && !h05(13.26), 'lo más grande que puede llegar a ser: 21,24 mm (Q59 vertical) y 13,24 mm (Q05), medidos a mano');
  const justo = { aparato: '910', nombre: 'WILHELMINA', dibujo: Q.Q25, tipografia: TIP['arimo-negrita'] };
  const no = armar(justo);
  ok(!no.entra && no.falla === 'dibujo', 'si ni con el dibujo a 7 mm entra, es "no entra"');
  ok(armar({ ...justo, config: { letra_min_pt: 8, dibujo_min_mm: 4 } }).entra, 'el mínimo del dibujo es configurable');
}

console.log('D. Nombre y datos');
{
  const textos = (r) => r.renglones.map((l) => l.texto);
  ok(igual(textos(armar({ nombre: 'María José\nGómez' })), ['María José', 'Gómez']), 'corta en el Enter del cliente');
  ok(igual(textos(armar({ nombre: 'Valentina Rodríguez' })), ['Valentina', 'Rodríguez']), 'sin Enter, corta entre palabras si la letra queda más grande');
  ok(igual(textos(armar({ nombre: 'Lu Paz', datos: TRES })).slice(0, 1), ['Lu Paz']), 'y si en uno queda más grande, uno');
  ok(igual(textos(armar({ nombre: ' Juan   Cruz \n\n Pérez ' })), ['Juan Cruz', 'Pérez']), 'limpia espacios de más y Enter vacíos');
  ok(armar({ nombre: 'a\nb\nc\nd' }).renglones.length === 2, 'nunca más de 2 renglones de nombre');

  const mal = { minima: 0, datosMayores: 0, datosDistintos: 0, izquierda: 0, centrado: 0, masGrande: 0, puntos: 0, faltanPuntos: 0, seTocan: 0, sinLugar: 0, abajoDeGusto: 0, corte: 0 }; const vistosAbajo = { horizontal: 0, vertical: 0 }; let alLado = 0;
  for (let i = 0; i < 2500; i++) {
    const p = pedidoAlAzar(); const a = R.armarSello(p);
    if (!a.entra) continue;
    const M = R.MARGEN_MM; const horiz = a.orientacion === 'horizontal';
    const izq = a.dibujo && horiz ? a.dibujo.x + a.dibujo.ancho + R.SEPARACION_MM : M;
    const der = a.ancho_mm - M;
    const f = FK[idDe(p.tipografia)];
    const n = a.renglones.filter((l) => l.tipo === 'nombre'); const d = a.renglones.filter((l) => l.tipo === 'dato');
    // El lugar para escribir: 6 mm al lado del texto o, si no se puede, un renglón propio de lado a lado.
    const espera = [];
    for (const x of p.datos) {
      const i = espera.length; const l = a.renglones[n.length + i]; espera.push(x.texto);
      if (x.relleno === 'ninguno') continue;
      const libreCon = (pt, desde) => der - desde - tinta(f, x.texto, 0, 0, pt).x1;
      const sig = a.renglones[n.length + i + 1];
      if (sig && sig.tipo === 'relleno') {
        espera.push(''); vistosAbajo[a.orientacion] += 1;
        if (l.relleno !== 'ninguno' || l.puntos || sig.relleno !== x.relleno || sig.base_y - l.base_y < 3.19 || (x.relleno === 'puntos' && Math.abs(sig.puntos_x - izq) > 0.001)) mal.sinLugar += 1;
        const menorDibujo = a.dibujo && horiz ? 7 * Math.min(1, p.dibujo.ancho / p.dibujo.alto) + R.SEPARACION_MM : 0;
        if (libreCon(8, M + menorDibujo) > 6.05) mal.abajoDeGusto += 1;
      } else { alLado += 1; if (l.relleno !== x.relleno || der - tinta(f, x.texto, l.x, 0, l.cuerpo_pt).x1 < 5.99) mal.sinLugar += 1; }
    }
    if (!igual(espera, a.renglones.slice(n.length).map((l) => l.texto))) mal.sinLugar += 1;
    // El corte del nombre es el mejor: ninguno escrito a mano con Enter da un sello mejor.
    const pal = p.nombre.split(' ');
    if (!/\n/.test(p.nombre) && pal.length > 2) for (let k = 1; k < pal.length; k++) {
      const b = R.armarSello({ ...p, nombre: pal.slice(0, k).join(' ') + '\n' + pal.slice(k).join(' ') });
      if (!b.entra) continue;
      const v = (x) => { const t = x.renglones[0].cuerpo_pt; return [Math.min(12, t), x.dibujo ? Math.max(x.dibujo.ancho, x.dibujo.alto) : 0, t]; };
      const [vb, va] = [v(b), v(a)]; const j = vb.findIndex((x, q) => x !== va[q]);
      if (j >= 0 && vb[j] > va[j]) mal.corte += 1;
    }
    if (a.renglones.some((l) => l.cuerpo_pt < 8)) mal.minima += 1;
    if (d.length && (d[0].cuerpo_pt > n[0].cuerpo_pt || d[0].cuerpo_pt > Math.max(8, n[0].cuerpo_pt * 0.75) + 1e-6 || (n[0].cuerpo_pt > 10.7 && d[0].cuerpo_pt >= n[0].cuerpo_pt))) mal.datosMayores += 1;
    if (d.some((l) => l.cuerpo_pt !== d[0].cuerpo_pt)) mal.datosDistintos += 1;
    if (d.some((l) => Math.abs(l.x - izq) > 0.35)) mal.izquierda += 1;
    if (n.some((l) => { const t = tinta(f, l.texto, l.x, l.base_y, l.cuerpo_pt); return Math.abs((Math.min(l.x, t.x0) + Math.max(l.x + l.ancho, t.x1)) / 2 - (izq + der) / 2) > 0.03; })) mal.centrado += 1;
    for (const l of a.renglones.slice(n.length)) {
      if (l.relleno !== 'puntos') { if (l.puntos) mal.puntos += 1; continue; }
      const paso = f.glyphForCodePoint(46).advanceWidth / f.unitsPerEm * l.cuerpo_pt * R.PT_A_MM;
      const fin = l.puntos_x + l.puntos * paso;
      if (l.puntos < 3 || fin > der + 0.05) mal.puntos += 1;
      if (der - fin > paso + 0.05) mal.faltanPuntos += 1;
    }
    const c = a.renglones.map((l) => (l.tipo === 'relleno' ? tinta(f, '.', izq, l.base_y, l.cuerpo_pt) : tinta(f, l.texto, l.x, l.base_y, l.cuerpo_pt)));
    if (c.some((x, j) => j && x.y0 < c[j - 1].y1)) mal.seTocan += 1;
    // El nombre no puede ir más grande: con la mínima un poco por encima, mismo dibujo, no entra.
    if (!a.dibujo && !d.length && R.armarSello({ ...p, config: { letra_min_pt: n[0].cuerpo_pt + 0.1, dibujo_min_mm: 7 } }).entra) mal.masGrande += 1;
  }
  for (const [k, m] of Object.entries({ minima: 'ningún renglón por debajo de 8 pt', datosMayores: 'los datos van más chicos que el nombre (iguales sólo cerca del mínimo)', datosDistintos: 'todos los datos del mismo cuerpo', izquierda: 'datos a la izquierda', centrado: 'nombre centrado', masGrande: 'el nombre va lo más grande que entra', puntos: 'puntos: 3 o más, sin pasarse, y sólo si se piden', faltanPuntos: 'los puntos llegan al final del renglón', seTocan: 'la tinta de un renglón no toca la del otro', sinLugar: 'con puntos o en blanco quedan 6 mm al lado del texto, o un renglón propio de lado a lado', abajoDeGusto: 'el renglón propio se usa sólo si al lado no quedan 6 mm', corte: 'ningún otro corte del nombre da un sello mejor' })) ok(mal[k] === 0, `${m} (${mal[k]} mal)`);
  ok(alLado > 200 && vistosAbajo.horizontal > 5 && vistosAbajo.vertical > 100, `rellenos al lado ${alLado}, en renglón propio ${JSON.stringify(vistosAbajo)}`);
  ok(R.ESPACIO_PARA_ESCRIBIR_MM === 6, 'el lugar para escribir, 6 mm');
  const v901 = (datos) => armar({ orientacion: 'vertical', nombre: 'Rosa', dibujo: Q.Q64, datos }).renglones.map((l) => [l.tipo, l.texto, l.relleno]);
  ok(igual(v901([{ texto: 'Hoja N°', relleno: 'puntos' }, { texto: 'Mat.', relleno: 'blanco' }]).slice(1), [['dato', 'Hoja N°', 'ninguno'], ['relleno', '', 'puntos'], ['dato', 'Mat.', 'blanco']]), 'vertical: "Hoja N°" baja los puntos a su renglón y "Mat." los deja al lado');
  const rosa = armar({ orientacion: 'vertical', nombre: 'Rosa', tipografia: TIP.chewy, dibujo: Q.Q64, datos: TRES });
  ok(rosa.renglones[0].cuerpo_pt > 20 && rosa.renglones[1].cuerpo_pt < 10 && rosa.renglones.length === 4, 'para dejar los 6 mm se achica el dato, no el nombre');
  const paz = armar({ nombre: 'Juan Ignacio Paz', tipografia: TIP.chewy });
  ok(paz.renglones[0].cuerpo_pt === 19.7 && paz.renglones[0].texto === 'Juan Ignacio', '"Juan Ignacio Paz" en el 901, Chewy: 19,7 pt (antes 18,4)');
  ok(igual(textos(armar({ nombre: 'Juan\nIgnacio Paz', tipografia: TIP.chewy })), ['Juan', 'Ignacio Paz']), 'pero si el cliente cortó en otro lado, se respeta');
  ok(armar({ nombre: 'Ana', datos: [{ texto: 'Grado', relleno: 'blanco' }] }).renglones[1].puntos === 0, '"blanco" deja el lugar sin puntos');
  ok(armar({ nombre: 'Ana', datos: [{ texto: '  ', relleno: 'puntos' }] }).renglones.length === 1, 'un dato vacío no ocupa renglón');
  ok(igual(armar({ nombre: 'Ana', datos: TRES }).renglones.slice(1).map((l) => l.texto), ['Grado', 'Mat.', 'Hoja']), 'tres datos en el 901, en orden');
  ok(armar({ nombre: 'Mariano', config: { letra_min_pt: 9.5 } }).entra && !armar({ aparato: '910', orientacion: 'vertical', nombre: 'Mariano', config: { letra_min_pt: 9.5 } }).entra, 'la letra mínima es configurable');
}

console.log('E. No entra');
{
  const v = (p) => R.armarSello({ aparato: '910', orientacion: 'vertical', tipografia: TIP['comic-neue-negrita'], ...p });
  ok(igual(v({ nombre: 'MARIANO' }).salidas, ['aparato_901', 'horizontal', 'minusculas']), 'MARIANO en el 910 vertical: sirven el 901, el horizontal y las minúsculas');
  ok(igual(v({ nombre: 'Ana\nMaría\nde los Ángeles', orientacion: 'horizontal', aparato: '901', tipografia: TIP['arimo-negrita'], config: { letra_min_pt: 15 } }).salidas, ['sin_enter']), 'si lo que sobra es el Enter del cliente, se ofrece sacarlo');
  const sd = armar({ aparato: '910', nombre: 'WILHELMINA', dibujo: Q.Q25, tipografia: TIP['arimo-negrita'] });
  ok(igual(sd.salidas, ['aparato_901', 'minusculas', 'sin_dibujo']) && sd.combinacion === null, 'WILHELMINA con dibujo en el 910: sirve cualquiera de las tres salidas');
  {
    const p = { aparato: '910', orientacion: 'vertical', tipografia: TIP['comic-neue-negrita'], nombre: 'MAXIMILIANO FERNÁNDEZ ETCHEGARAY' }; const a = R.armarSello(p);
    ok(a.salidas.length === 0 && a.combinacion?.length >= 2 && R.armarSello(R.aplicarSalidas(p, a.combinacion)).entra, `si ninguna alcanza sola, la combinación (${a.combinacion})`);
    const nada = R.armarSello({ ...p, nombre: 'MAXIMILIANOFERNÁNDEZETCHEGARAYWILHELMINA' });
    ok(!nada.entra && nada.salidas.length === 0 && nada.combinacion === null, 'y si no hay forma, no ofrece nada');
    ok(lanza(() => R.aplicarSalidas(p, ['magia']))?.codigo === 'LLAMADA_MAL', 'una salida que no existe es un error');
  }
  ok(igual(armar({ aparato: '910', nombre: 'Ana', datos: TRES }).salidas, ['aparato_901']) && armar({ aparato: '910', nombre: 'Ana', datos: TRES }).motivo === 'datos_de_mas', 'tres datos en el 910: datos de más, sirve el 901');
  let mal = 0; let vistos = 0; let faltan = 0; let combis = 0; let combiMal = 0; let sinCamino = 0;
  for (let i = 0; i < 4000; i++) {
    const p = pedidoAlAzar(); if (azar() < 0.3) p.nombre = p.nombre.toUpperCase();
    const a = R.armarSello(p); if (a.entra) continue;
    vistos += 1;
    const prueba = {
      aparato_901: p.aparato === '910' ? { ...p, aparato: '901' } : null,
      minusculas: R.enMinusculas(p.nombre) !== p.nombre ? { ...p, nombre: R.enMinusculas(p.nombre) } : null,
      horizontal: p.orientacion === 'vertical' ? { ...p, orientacion: 'horizontal' } : null,
      sin_enter: /\n/.test(p.nombre) ? { ...p, nombre: p.nombre.replace(/\n/g, ' ') } : null,
      sin_dibujo: p.dibujo ? { ...p, dibujo: null } : null,
    };
    if (!a.salidas.length) {
      // Todas las combinaciones, a mano: la ofrecida entra y no hay ninguna más corta.
      const pos = Object.keys(prueba).filter((k) => prueba[k]); let menor = 99;
      for (let b = 1; b < 1 << pos.length; b++) { const l = pos.filter((_, i) => b & (1 << i)); if (l.length < menor && R.armarSello(R.aplicarSalidas(p, l)).entra) menor = l.length; }
      if (a.combinacion) { combis += 1; if (a.combinacion.length !== menor || !R.armarSello(R.aplicarSalidas(p, a.combinacion)).entra) combiMal += 1; } else { sinCamino += 1; if (menor < 99) combiMal += 1; }
    } else if (a.combinacion !== null) combiMal += 1;
    for (const [k, q] of Object.entries(prueba)) {
      const sirve = !!q && R.armarSello(q).entra;
      if (a.salidas.includes(k) && !sirve) mal += 1;
      if (!a.salidas.includes(k) && sirve) faltan += 1;
    }
  }
  ok(vistos > 500 && mal === 0, `ninguna salida ofrecida falla (${vistos} sellos que no entran, ${mal} mal)`);
  ok(faltan === 0, `y no se calla ninguna que sirva (${faltan})`);
  ok(combis > 20 && combiMal === 0, `la combinación ofrecida es la más corta y entra (${combis} combinaciones, ${sinCamino} sin camino, ${combiMal} mal)`);
  const raro = armar({ nombre: 'Zoé 😀 Ж' });
  ok(raro.motivo === 'letra_que_falta' && raro.faltan.includes('😀') && !raro.faltan.includes('é'), 'dice qué letra le falta a la tipografía');
  ok(armar({ nombre: ' \n ' }).motivo === 'sin_nombre', 'sin nombre');
  ok(lanza(() => armar({ aparato: '902', nombre: 'Ana' }))?.codigo === 'LLAMADA_MAL', 'aparato que no existe: error, no un sello cualquiera');
  ok(lanza(() => armar({ orientacion: 'oblicua', nombre: 'Ana' }))?.codigo === 'LLAMADA_MAL', 'orientación que no existe');
  ok(lanza(() => armar({ nombre: 'Ana', datos: [{ texto: 'x', relleno: 'rayas' }] }))?.codigo === 'LLAMADA_MAL', 'relleno que no existe');
  ok(lanza(() => R.armarSello({ aparato: '901', orientacion: 'horizontal', nombre: 'Ana' }))?.codigo === 'TIPOGRAFIA_ILEGIBLE', 'sin tipografía');
  ok(R.enMinusculas("MARÍA-JOSÉ D'ANGELO ÑANDÚ") === "María-José D'Angelo Ñandú" && R.enMayusculas('ñandú') === 'ÑANDÚ', 'minúsculas = primera letra en mayúscula');
  const m = { 'MARÍA DE LOS ÁNGELES': 'María de los Ángeles', 'DE LA CRUZ': 'De la Cruz', 'JUAN Y ANA DEL VALLE': 'Juan y Ana del Valle', 'ROSA\nDE LAS NIEVES': 'Rosa\nde las Nieves', 'LAURA DELIA YAÑEZ LASTRA': 'Laura Delia Yañez Lastra', '  LA PAZ': '  La Paz' };
  for (const [k, w] of Object.entries(m)) ok(R.enMinusculas(k) === w && R.enMinusculas(w) === w, `${JSON.stringify(k)} → ${JSON.stringify(R.enMinusculas(k))}`);
}

console.log('F. Lo que se guarda y cómo se compara');
{
  const p = { nombre: 'Juan Cruz', datos: [HOJA], dibujo: Q.Q01 };
  const a = armar(p); const g = JSON.parse(JSON.stringify(R.resueltoDe(a)));
  ok(g.motor === 1 && g.renglones.length === a.renglones.length && g.renglones.every((r) => r.cuerpo_pt >= 8 && r.texto), 'resuelto: motor, renglones y cuerpos');
  ok(igual(R.diferenciasDeResuelto(armar(p), g), []), 'el mismo pedido da el mismo sello');
  const otro = (f) => { const c = JSON.parse(JSON.stringify(g)); f(c); return R.diferenciasDeResuelto(a, c).length; };
  ok(otro((c) => { c.renglones[0].cuerpo_pt -= 0.1; }) === 1, 'una décima de punto de diferencia se nota');
  ok(otro((c) => { c.renglones[0].texto = 'Jvan'; }) === 1 && otro((c) => { c.renglones.pop(); }) === 1, 'otro texto u otra cantidad de renglones');
  {
    const pv = { nombre: 'Rosa', orientacion: 'vertical', datos: [HOJA] }; const av = armar(pv); const gv = R.resueltoDe(av);
    ok(igual(gv.renglones.map((l) => l.tipo), ['nombre', 'dato', 'relleno']) && gv.renglones[2].puntos > 5 && !R.diferenciasDeResuelto(av, gv).length, 'resuelto dice que los puntos van en su renglón');
    ok(R.diferenciasDeResuelto(av, { ...gv, renglones: gv.renglones.slice(0, 2) }).length > 0, 'y si el cliente los vio al lado, se nota');
  }
  ok(otro((c) => { c.dibujo_mm = null; }) === 1 && otro((c) => { c.dibujo_mm[0] += 0.01; }) === 1, 'sin dibujo o de otra medida');
  ok(otro((c) => { c.motor = 2; }) === 1 && otro((c) => { c.renglones[a.renglones.length - 1].puntos -= 1; }) === 1, 'otras reglas u otros puntos');
  ok(R.diferenciasDeResuelto(a, null).length === 1 && R.diferenciasDeResuelto(armar({ nombre: '' }), g).length === 1, 'sin lo que vio el cliente, o si ya no entra: también es diferencia');
}

console.log('G. docs/sellos-armado');
{
  const src = leer('../../sellos/armadoSello.js');
  ok(src === leer('../../../docs/sellos-armado/armadoSello.js'), 'la copia para la web es el mismo archivo');
  const T = JSON.parse(leer('../../../docs/sellos-armado/casos.json'));
  const F = JSON.parse(leer('../../../docs/sellos-armado/tipografias.json'));
  ok(T.reglas_sha256 === crypto.createHash('sha256').update(src).digest('hex'), 'la tabla se generó con estas reglas');
  ok(INICIALES.every((t) => F[t.id].sha256 === crypto.createHash('sha256').update(BYTES[t.id]).digest('hex')), 'y con estas tipografías');
  let a = 0; let b = 0; let c = 0;
  for (const caso of T.casos) {
    const { tipografia, dibujo, ...e } = caso.entrada; const p = { ...e, dibujo: dibujo ? T.dibujos[dibujo] : null };
    if (!igual(R.armarSello({ ...p, tipografia: TIP[tipografia] }), caso.resultado)) a += 1;
    const w = COPIA.armarSello({ ...p, tipografia: F[tipografia] });
    if (!igual(w, caso.resultado)) b += 1;
    if (!igual(COPIA.resueltoDe(w), caso.resuelto)) c += 1;
  }
  ok(T.casos.length > 900 && a === 0, `${T.casos.length} casos con la tipografía de verdad (${a} distintos)`);
  ok(b === 0 && c === 0, `y con la copia y la tipografía en datos, como la web (${b} y ${c} distintos)`);
  const no = T.casos.filter((x) => !x.resultado.entra);
  ok(no.length > 50 && FORMATOS.every(([ap, or]) => no.some((x) => x.entrada.aparato === ap && x.entrada.orientacion === or)), 'hay casos que no entran en los cuatro formatos');
  ok(['Q05', 'Q08', 'Q10', 'Q12', 'Q33', 'Q64'].every((q) => FORMATOS.every(([ap, or]) => T.casos.some((x) => x.entrada.dibujo === q && x.entrada.aparato === ap && x.entrada.orientacion === or))), 'están los seis dibujos anchos en los cuatro formatos');
}

console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
