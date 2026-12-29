// ENTREGA 3, punto 7: el nombre del rótulo en hasta 4 renglones.
//   A) sin `motor` (pedidos viejos, fotos con marco): EXACTAMENTE lo de la v0.1.251
//   B) motor 2: 1 y 2 como siempre; 3 y 4 cortando en los Enter
//   C) motor 2 en automático: quién compite y quién gana
//   D) qué motor pide una receta
//   E) el texto de las fotos con marco no cambia
//   F) docs/rotulos-renglones: copias iguales a los archivos de la app y tabla de casos
//   G) enchufado: ventana de planchas, armado, PDF y pedidos de la web
// Correr: node src/lib/__tests__/rotulosRenglones.test.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as T from '../../rotulos/textLayout.js';
import * as V251 from './fixtures/textLayout-v0.1.251.js';
import { medidaDePrueba } from '../../../docs/rotulos-renglones/medidaDePrueba.js';
import * as COPIA from '../../../docs/rotulos-renglones/textLayout.js';

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// El reparto pelado (lo que devolvía la v0.1.251): renglones y cuerpo.
const pelado = (r) => ({ count: r.count, lines: r.lines, fontSizePt: r.fontSizePt });
const leer = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// Azar con semilla: siempre los mismos casos.
let semilla = 20261229;
const azar = () => { semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0; return semilla / 4294967296; };
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
const uno = (l) => l[entre(0, l.length - 1)];
const PALABRAS = ['Juan', 'Pérez', 'María', 'de', 'los', 'Ángeles', '3ro', 'B', 'Colegio', 'San', 'José', 'Ñandú', 'Wilhelmina', 'i', 'Sala', 'verde', '5', 'Turno', 'mañana', 'Emma'];
const SEPARADORES = [' ', ' ', ' ', '\n', '\n', '  ', '\r\n', '\n\n', ' \n ', '\t'];
function textoAlAzar(maxPalabras = 9) {
  const n = entre(0, maxPalabras);
  let t = uno(['', '', ' ', '\n']);
  for (let i = 0; i < n; i++) t += (i ? uno(SEPARADORES) : '') + uno(PALABRAS);
  return t + uno(['', '', ' ', '\n']);
}
// Tres "tipografías" de prueba: la de docs, una de ancho fijo y una despareja.
const MEDIDAS = [
  medidaDePrueba,
  (s, pt) => s.length * pt * 0.5,
  (s, pt) => { let u = 0; for (const c of s) u += 300 + ((c.codePointAt(0) * 37) % 500); return (u * pt) / 1000; },
];
const palabrasDe = (t) => String(t).replace(/\r/g, '').split(/\s+/).filter(Boolean);

console.log('A. Sin `motor`: exactamente lo de la v0.1.251');
{
  let distintos = 0; let primer = '';
  const MODOS = ['auto', '1', '2', '3', '4', undefined, 'x', 2];
  for (let i = 0; i < 4000; i++) {
    const text = uno([textoAlAzar(), textoAlAzar(3), null, undefined, 7]);
    const measurePt = uno(MEDIDAS);
    const p = { text, mode: uno(MODOS), boxWmm: entre(8, 600) / 10, boxHmm: entre(15, 400) / 10, measurePt };
    if (azar() < 0.3) Object.assign(p, { minPt: entre(2, 6), maxPt: entre(20, 200), lineHeightFactor: uno([1, 1.15, 1.3]) });
    const antes = V251.resolveSizeLayout(p);
    for (const extra of [{}, { motor: 1 }, { motor: undefined }, { motor: 0 }, { motor: '2' }, { motor: 3 }]) {
      if (!igual(pelado(T.resolveSizeLayout({ ...p, ...extra })), antes)) { distintos += 1; primer ||= JSON.stringify({ p: { ...p, measurePt: undefined }, extra }); }
    }
    for (const count of [0, 1, 2, 3, 4, 5]) {
      const m = uno([measurePt, null, undefined]);
      const viejo = V251.computeLines(text, count, m);
      if (!igual(T.computeLines(text, count, m), viejo) || !igual(T.computeLines(text, count, m, 1), viejo)) { distintos += 1; primer ||= JSON.stringify({ text, count }); }
    }
  }
  ok(distintos === 0, `4.000 textos al azar, todos los modos y medidas: ni un resultado distinto al de la v0.1.251 (distintos: ${distintos} ${primer})`);
  ok(igual(T.resolveSizeLayout({ text: 'Juan\nPérez\n3ro B\nColegio', mode: 'auto', boxWmm: 30, boxHmm: 30, measurePt: medidaDePrueba }).lines.length <= 2, true), 'sin motor nunca salen más de 2 renglones, aunque el cliente haya escrito 4');
  ok(igual(pelado(T.resolveSizeLayout({ text: 'Juan\nPérez\n3ro B\nColegio', mode: '4', boxWmm: 30, boxHmm: 30, measurePt: medidaDePrueba })), V251.resolveSizeLayout({ text: 'Juan\nPérez\n3ro B\nColegio', mode: '4', boxWmm: 30, boxHmm: 30, measurePt: medidaDePrueba })), 'ni pidiendo "4": sin motor ese modo no existe y vale lo de antes');
  const fuente = leer('../../rotulos/textLayout.js');
  ok(/measurePt, motor = 1,\n  zone = null, cutW, cutH, outlineMm = 0,\n\}\) \{/.test(fuente) && /export function computeLines\(text, count, measurePt, motor = 1\) \{/.test(fuente), 'el motor de siempre es el que vale si no se dice nada');
}

console.log('B. Motor 2: el reparto');
{
  const m = medidaDePrueba;
  const L = (t, n, medida = m) => T.computeLines(t, n, medida, T.MOTOR_TEXTO);
  // 1 y 2 renglones: como siempre.
  let distintos = 0;
  for (let i = 0; i < 2000; i++) {
    const t = textoAlAzar(); const medida = uno(MEDIDAS);
    for (const n of [0, 1, 2]) if (!igual(L(t, n, medida), V251.computeLines(t, n, medida))) distintos += 1;
  }
  ok(distintos === 0, `1 y 2 renglones dan lo mismo que con las reglas de antes (2.000 textos; distintos: ${distintos})`);
  // Cortar en los Enter.
  ok(igual(L('Juan Pérez\n3ro B\nColegio San José', 3), ['Juan Pérez', '3ro B', 'Colegio San José']), '3 renglones escritos y se piden 3: los del cliente');
  ok(igual(L('Emma López\n2do A\nTurno mañana\nColegio del Sol', 4), ['Emma López', '2do A', 'Turno mañana', 'Colegio del Sol']), '4 escritos y se piden 4: los del cliente');
  ok(igual(L('  Juan   Pérez \r\n\r\n 3ro  B \n\n\nColegio   San José\n', 3), ['Juan Pérez', '3ro B', 'Colegio San José']), 'los renglones vacíos no cuentan y los espacios de más se sacan');
  ok(igual(L('Emma López\n2do A\nTurno mañana\nColegio del Sol', 3), ['Emma López 2do A', 'Turno mañana', 'Colegio del Sol']), '4 escritos y se piden 3: se juntan dos, cortando solo en los Enter');
  ok(igual(L('Mateo\nFernández\n4to C\nTurno tarde\nEscuela Belgrano', 4), ['Mateo', 'Fernández 4to C', 'Turno tarde', 'Escuela Belgrano']), 'más de 4 escritos: se agrupan en 4');
  ok(igual(L('Mateo\nFernández\n4to C\nTurno tarde\nEscuela Belgrano', 9), L('Mateo\nFernández\n4to C\nTurno tarde\nEscuela Belgrano', 4)), 'nunca más de 4 renglones');
  ok(T.MAX_RENGLONES === 4, 'el tope es 4');
  // Menos Enter de los necesarios: reparte por palabras respetando los Enter.
  ok(igual(L('Benjamín Álvarez Sala de 5 Jardín Arco Iris', 3), ['Benjamín', 'Álvarez Sala de 5', 'Jardín Arco Iris']), 'sin Enter y se piden 3: reparte por palabras');
  ok(igual(L('Benjamín Álvarez Sala de 5 Jardín Arco Iris', 4), ['Benjamín', 'Álvarez Sala', 'de 5 Jardín', 'Arco Iris']), 'sin Enter y se piden 4: reparte por palabras');
  ok(igual(L('Juan Pérez\n3ro B Colegio San José', 3), ['Juan Pérez', '3ro B Colegio', 'San José']), 'un Enter y se piden 3: el Enter se respeta y el corte que falta va entre palabras');
  ok(igual(L('Thiago Núñez\nSala verde', 4), ['Thiago', 'Núñez', 'Sala', 'verde']), 'un Enter y se piden 4');
  ok(igual(L('Juan Pérez', 4), ['Juan', 'Pérez']) && igual(L('Ana', 3), ['Ana']) && igual(L('', 4), ['']) && igual(L(null, 3), ['']), 'menos palabras que renglones: un renglón por palabra');
  // El criterio: el renglón más ancho lo más corto posible; después el segundo.
  const fijo = (s, pt) => s.length * pt;
  ok(igual(L('aaaaaaaaaa\nb\nccccc\ndd\nee', 3, fijo), ['aaaaaaaaaa', 'b ccccc', 'dd ee']), 'a igual renglón más ancho, gana el que deja más corto el segundo (y no «b / ccccc dd ee»)');
  ok(igual(L('aa bb cc dd', 3, fijo), ['aa', 'bb', 'cc dd']), 'si empatan en todo, gana el que corta antes');
  // Contra la cuenta hecha a lo bruto, de otra manera.
  const bruto = (t, n, medida) => {
    const escritos = T.renglonesEscritos(t).map((r) => r.split(' '));
    const palabras = escritos.flat();
    const cant = Math.min(n, 4, palabras.length);
    if (cant <= 1) return [palabras.join(' ')];
    const enters = new Set(); let p = 0;
    for (const r of escritos.slice(0, -1)) { p += r.length; enters.add(p); }
    let mejor = null;
    for (let mascara = 0; mascara < (1 << (palabras.length - 1)); mascara++) {
      const cortes = [];
      for (let i = 1; i < palabras.length; i++) if (mascara & (1 << (i - 1))) cortes.push(i);
      if (cortes.length !== cant - 1) continue;
      if (escritos.length >= cant ? cortes.some((c) => !enters.has(c)) : [...enters].some((e) => !cortes.includes(e))) continue;
      const lineas = []; let d = 0;
      for (const c of [...cortes, palabras.length]) { lineas.push(palabras.slice(d, c).join(' ')); d = c; }
      const anchos = lineas.map((l) => Math.round(medida(l, 10) * 1000)).sort((a, b) => b - a);
      const clave = anchos.map((a) => String(a).padStart(12, '0')).join(',') + '|' + cortes.map((c) => String(c).padStart(3, '0')).join(',');
      if (!mejor || clave < mejor.clave) mejor = { clave, lineas };
    }
    return mejor.lineas;
  };
  let mal = 0; let primer = ''; let probados = 0;
  for (let i = 0; i < 1500; i++) {
    const t = textoAlAzar(10); const medida = uno(MEDIDAS);
    for (const n of [3, 4]) {
      probados += 1;
      const r = L(t, n, medida);
      if (!igual(r, bruto(t, n, medida))) { mal += 1; primer ||= JSON.stringify({ t, n, r, bruto: bruto(t, n, medida) }); }
      if (!igual(palabrasDe(r.join(' ')), palabrasDe(t)) || r.some((l) => l !== l.trim() || (l === '' && palabrasDe(t).length))) { mal += 1; primer ||= 'palabras ' + JSON.stringify({ t, r }); }
    }
  }
  ok(mal === 0, `${probados} repartos al azar iguales a la cuenta hecha a lo bruto, sin perder ni desordenar palabras (mal: ${mal} ${primer})`);
  // Un texto larguísimo no cuelga la app.
  const largo = Array.from({ length: 400 }, (_, i) => PALABRAS[i % PALABRAS.length]).join(' ');
  let medidos = 0;
  const rl = L(largo, 4, (s, pt) => { medidos += 1; return m(s, pt); });
  ok(rl.length === 4 && igual(palabrasDe(rl.join(' ')), palabrasDe(largo)) && medidos < 5000, `400 palabras en 4 renglones: sale midiendo ${medidos} tramos (sin tope serían unos 80.000)`);
  ok(igual(T.renglonesEscritos(' Juan   Pérez \n\n 3ro  B\r\n'), ['Juan Pérez', '3ro B']) && igual(T.renglonesEscritos(null), []), 'renglonesEscritos: uno por Enter, sin vacíos');
}

console.log('C. Motor 2 en automático');
{
  const m = medidaDePrueba;
  const R = (text, mode, w, h, medida = m) => T.resolveSizeLayout({ text, mode, boxWmm: w, boxHmm: h, measurePt: medida, motor: T.MOTOR_TEXTO });
  const fijos = (text, w, h) => [1, 2, 3, 4].map((n) => R(text, String(n), w, h));
  // 3 solo con al menos dos Enter; 4 solo con al menos tres.
  const sinEnter = 'Benjamín Álvarez Sala de 5 Jardín Arco Iris';
  const [, f2, f3, f4] = fijos(sinEnter, 34, 20);
  ok(f3.fontSizePt > f2.fontSizePt && f4.fontSizePt > f2.fontSizePt, `(sin Enter, en 3 o 4 renglones la letra sería más grande: ${f2.fontSizePt} → ${f3.fontSizePt})`);
  ok(igual(R(sinEnter, 'auto', 34, 20), { ...f2, count: 2 }), 'pero sin Enter el automático no pasa de 2 renglones');
  const unEnter = 'Thiago Núñez\nSala verde';
  ok(fijos(unEnter, 34, 20)[2].fontSizePt > fijos(unEnter, 34, 20)[1].fontSizePt && R(unEnter, 'auto', 34, 20).lines.length === 2, 'con un solo Enter tampoco');
  const dosEnter = 'Juan\nPérez\nColegio';
  const g = fijos(dosEnter, 20, 30);
  ok(g[2].fontSizePt > g[1].fontSizePt && igual(R(dosEnter, 'auto', 20, 30).lines, ['Juan', 'Pérez', 'Colegio']), 'con dos Enter van los 3 renglones');
  const cuatro = 'Emma López\n2do A\nTurno mañana\nColegio del Sol';
  ok(igual(R(cuatro, 'auto', 34, 20).lines, ['Emma López', '2do A', 'Turno mañana', 'Colegio del Sol']), 'con tres Enter compite el de 4');
  const tres = 'Juan Pérez\n3ro B\nColegio San José';
  const t3 = fijos(tres, 34, 20);
  ok(t3[3].fontSizePt > t3[2].fontSizePt && R(tres, 'auto', 34, 20).lines.length < 4, 'con dos Enter el de 4 NO compite aunque dejara la letra más grande');
  // Los Enter del cliente se respetan mientras la letra quede en 6 pt o más.
  ok(T.LETRA_LEGIBLE_PT === 6, 'el mínimo para respetar los Enter es 6 pt');
  const caso = 'Mariano\nSajoza\n4b';
  ok(fijos(caso, 46, 11)[0].fontSizePt > 15 && igual(R(caso, 'auto', 46, 11).lines, ['Mariano', 'Sajoza', '4b']), 'aunque en 1 renglón la letra sea mucho más grande');
  ok(fijos(caso, 46, 6)[2].fontSizePt < 6 && igual(R(caso, 'auto', 46, 6).lines, ['Mariano', 'Sajoza 4b']), 'si en 3 queda en menos de 6 pt, van 2 (juntando en un Enter)');
  ok(fijos(caso, 30, 3.4)[1].fontSizePt < 6 && R(caso, 'auto', 30, 3.4).lines.length === 1, 'si en 2 tampoco llega, gana la letra más grande: 1 renglón');
  // El borde justo de los 6 pt: 3 renglones a 6 pt ocupan 7,30 mm.
  const alto6 = (3 * 6 * 1.15) / (72 / 25.4);
  ok(R(caso, 'auto', 46, alto6 + 0.002).lines.length === 3 && R(caso, 'auto', 46, alto6 + 0.002).fontSizePt === 6 && R(caso, 'auto', 46, alto6 - 0.02).lines.length === 2, 'con 6 pt justos se respetan; con 5,98 no');
  ok(igual(R('Mateo\nFernández\n4to C\nTurno tarde\nEscuela Belgrano', 'auto', 46, 30).lines, ['Mateo', 'Fernández 4to C', 'Turno tarde', 'Escuela Belgrano']), 'con más de 4 escritos se prueba con 4');
  ok(R('Sofía\nMartínez', 'auto', 46, 6).lines.length === 2 && R('Sofía Martínez', 'auto', 46, 6).lines.length === 1, 'con un Enter van 2; sin Enter gana la letra más grande');
  // A igual letra: el que entra, el que menos se pasa, menos renglones.
  const largoTres = 'María de los Ángeles Fernández\n4to B Turno tarde\nColegio Nuestra Señora del Rosario';
  const chico = fijos(largoTres, 38, 2.4);
  ok(chico[0].fontSizePt === 3 && !chico[0].entra && chico[1].fontSizePt === 3 && R(largoTres, 'auto', 38, 2.4).lines.length === 2, 'si a 3 pt no entra ninguno, no gana el de 1 renglón que se pasa más');
  const ancha = (s, pt) => s.length * pt; // 1 renglón: no entra de ancho; 2: entra justo
  const [u1, u2] = [1, 2].map((n) => R('aaaa bbbb', String(n), 5, 2.435, ancha));
  ok(u1.fontSizePt === 3 && u2.fontSizePt === 3 && !u1.entra && u2.entra && R('aaaa bbbb', 'auto', 5, 2.435, ancha).lines.length === 2, 'a igual letra gana el que entra, aunque tenga más renglones');
  ok(t3[1].fontSizePt === t3[2].fontSizePt, '(a igual letra y entrando los dos, menos renglones: lo compara la cuenta de abajo)');
  let mal = 0; let primer = '';
  for (let i = 0; i < 1500; i++) {
    const t = textoAlAzar(8); const medida = uno(MEDIDAS); const w = entre(80, 600) / 10; const h = entre(20, 400) / 10;
    const escritos = T.renglonesEscritos(t).length;
    const cand = [1, 2, ...(escritos >= 3 ? [3] : []), ...(escritos >= 4 ? [4] : [])].map((n) => R(t, String(n), w, h, medida));
    const respetados = escritos >= 2 ? cand.slice(1).reverse().find((c) => c.fontSizePt >= 6) : null;
    const micras = (c) => Math.round(c.seSaleMm * 1000);
    const mejor = respetados || cand.reduce((a, b) => {
      if (b.fontSizePt !== a.fontSizePt) return b.fontSizePt > a.fontSizePt ? b : a;
      if (a.entra !== b.entra) return b.entra ? b : a;
      return micras(b) < micras(a) ? b : a;
    });
    const r = R(t, 'auto', w, h, medida);
    if (!igual(r, mejor)) { mal += 1; primer ||= JSON.stringify({ t, w, h, r, mejor }); }
    for (const modo of [undefined, 'x']) if (!igual(R(t, modo, w, h, medida), r)) mal += 1;
  }
  ok(mal === 0, `1.500 textos al azar: el automático respeta los Enter desde 6 pt y, si no, da la letra más grande con sus desempates (mal: ${mal} ${primer})`);
  // Cantidad fija.
  ok(igual(fijos(cuatro, 34, 20).map((x) => x.lines.length), [1, 2, 3, 4]) && igual(fijos(cuatro, 34, 20).map((x) => x.count), [1, 2, 3, 4]), 'con cantidad fija salen 1, 2, 3 y 4');
  ok(igual(T.MODOS_DE_RENGLONES, ['auto', '1', '2', '3', '4']), 'los modos que se pueden elegir');
}

console.log('C2. El resultado dice si no entra y si se corta');
{
  const m = medidaDePrueba;
  const zona = { x: 13.1, y: 1.5, w: 24.6, h: 4, rotation: 0 };
  const con = (text, mode, extra = {}) => T.resolveSizeLayout({ text, mode, boxWmm: 23.2, boxHmm: 2.6, measurePt: m, motor: 2, zone: zona, cutW: 40, cutH: 7, ...extra });
  const largo = 'María de los Ángeles Fernández\n4to B Turno tarde\nColegio Nuestra Señora del Rosario';
  let r = con('Ana', 'auto');
  ok(r.entra === true && r.seSaleMm === 0 && r.pasaCorte === false && r.pasaCorteMm === 0, 'un nombre corto entra y no se corta');
  r = con(largo, '1');
  const ancho = m(r.lines[0], 3) / (72 / 25.4);
  ok(!r.entra && Math.abs(r.seSaleMm - (ancho - 23.2)) < 1e-9, 'en 1 renglón no entra, y dice cuánto se sale de ancho');
  ok(r.pasaCorte && Math.abs(r.pasaCorteMm - (25.4 + ancho / 2 - 40)) < 1e-9, 'se corta por la derecha: la zona no está en el centro de la etiqueta');
  for (const modo of ['3', '4']) { r = con(largo, modo); ok(!r.entra && r.seSaleMm > 0.9 && r.pasaCorte === false, `el modo fijo «${modo}» en el chico avisa que se sale del recuadro`); }
  ok(con(largo, '4', { zone: { ...zona, y: 0, h: 4 }, }).pasaCorte === true, 'y si la zona está contra el borde, que se corta');
  ok(con(largo, '1', { motor: 1 }).pasaCorte === true && con(largo, '1', { motor: 1 }).entra === false, 'con las reglas de antes también avisa');
  ok(!('pasaCorte' in T.resolveSizeLayout({ text: 'Ana', boxWmm: 20, boxHmm: 5, measurePt: m, motor: 2 })), 'sin zona ni etiqueta no inventa si se corta');
  // Girada: lo que cuenta es la caja envolvente.
  const g = { text: 'Juan Pérez López', mode: '1', boxWmm: 30, boxHmm: 4, measurePt: m, motor: 2, zone: { x: 5, y: 1.5, w: 30, h: 4 }, cutW: 40, cutH: 7 };
  ok(!T.resolveSizeLayout(g).pasaCorte && T.resolveSizeLayout({ ...g, zone: { ...g.zone, rotation: 20 } }).pasaCorte, 'con la zona girada puede pasar el corte aunque derecha no');
  const justo = { text: 'Ana', mode: '1', boxWmm: 30, boxHmm: 7, measurePt: m, motor: 2, zone: { x: 5, y: 0, w: 30, h: 7 }, cutW: 40, cutH: 7 };
  ok(!T.resolveSizeLayout(justo).pasaCorte && T.resolveSizeLayout({ ...justo, outlineMm: 0.3 }).pasaCorte, 'el contorno de la letra también cuenta');
  ok(!T.resolveSizeLayout({ ...justo, text: '  \n ', outlineMm: 3 }).pasaCorte, 'sin texto no hay nada que se corte');
  // entra ⇔ a 3 pt cabe, hecho por separado.
  let mal = 0;
  for (let i = 0; i < 1500; i++) {
    const medida = uno(MEDIDAS); const w = entre(50, 400) / 10; const h = entre(10, 120) / 10;
    const q = T.resolveSizeLayout({ text: textoAlAzar(9), mode: uno(['auto', '1', '2', '3', '4']), boxWmm: w, boxHmm: h, measurePt: medida, motor: uno([1, 2]) });
    const a = Math.max(...q.lines.map((l) => medida(l, 3))) / (72 / 25.4); const b = (q.lines.length * 3 * 1.15) / (72 / 25.4);
    if (q.entra !== (a <= w + 1e-6 && b <= h + 1e-6) || (q.fontSizePt > 3 && !q.entra) || (q.entra ? q.seSaleMm !== 0 : !(q.seSaleMm > 0))) mal += 1;
  }
  ok(mal === 0, `1.500 al azar: «entra» y «se sale» coinciden con la cuenta aparte (mal: ${mal})`);
  // La letra agrandada: resolveScaledOverlay lo recalcula.
  const zonaBorde = { x: 0.5, y: 0.5, w: 20, h: 6, rotation: 0 };
  const chicoL = T.resolveSizeLayout({ text: largo, mode: '1', boxWmm: 19, boxHmm: 5, measurePt: m, motor: 2 });
  const o = T.resolveScaledOverlay({ zone: zonaBorde, layout: chicoL, padMm: 0.5, cutW: 40, cutH: 7, measurePt: m });
  ok(o.pasaCorte && o.pasaCorteMm > 5, 'el recuadro armado también dice si el texto se corta');
  const ana = T.resolveSizeLayout({ text: 'Ana', mode: '1', boxWmm: 19, boxHmm: 5, measurePt: m, motor: 2 });
  ok([0.4, 1, 1.5, 3].every((s) => !T.resolveScaledOverlay({ zone: zonaBorde, layout: ana, scale: s, padMm: 0.5, cutW: 40, cutH: 7, measurePt: m }).pasaCorte), 'agrandar la letra de un nombre corto no la saca de la etiqueta');
}

console.log('D. Qué motor pide una receta');
{
  ok(T.MOTOR_TEXTO === 2, 'el motor nuevo es el 2 (contrato §16.2)');
  ok(T.motorDe({ motorTexto: 2 }) === 2 && T.motorDe({ motorTexto: '2' }) === 2, 'la receta que trae motorTexto = 2 usa las reglas nuevas');
  ok([undefined, null, {}, { motorTexto: 1 }, { motorTexto: 3 }, { motorTexto: 'dos' }, { motorTexto: null }, { motorTexto: true }, { lineModes: { grande: '4' } }].every((o) => T.motorDe(o) === 1), 'sin ese dato (o con cualquier otra cosa), las de siempre');
  ok(T.motorPara('3', 1) === 2 && T.motorPara('4') === 2, '"3" y "4" elegidos a mano solo existen en el motor nuevo');
  ok(T.motorPara('auto', 1) === 1 && T.motorPara('1') === 1 && T.motorPara('2', 1) === 1 && T.motorPara(undefined, 1) === 1 && T.motorPara('auto', '2') === 1, 'lo demás de un trabajo viejo sigue con el de siempre');
  ok(T.motorPara('auto', 2) === 2 && T.motorPara('1', 2) === 2, 'y un trabajo nuevo usa el nuevo en todo');
}

console.log('E. El texto de las fotos con marco no cambia');
{
  const foto = leer('../fotoTexto.js');
  ok(/export const AJUSTE_TEXTO_FOTO = \{ mode: '1', minPt: 3, maxPt: 120, lineHeightFactor: 1\.15 \};/.test(foto), 'las fotos con marco piden siempre UN renglón, con el ajuste de siempre');
  ok(/resolveSizeLayout\(\{\n\s+\.\.\.AJUSTE_TEXTO_FOTO, text: contenido, boxWmm: zona\.w, boxHmm: zona\.h, measurePt: letra\.medirPt,\n\s+\}\)/.test(foto), 'y llaman al reparto sin pedir el motor nuevo');
  ok(!/\bmotor\s*[:=]|MOTOR_TEXTO|motorDe|motorPara|motorTexto/.test(foto), 'en todo el archivo no se elige ningún motor');
  ok((foto.match(/resolveSizeLayout\(/g) || []).length === 1 && !/computeLines/.test(foto), 'y esa es la única llamada al reparto');
  const { AJUSTE_TEXTO_FOTO } = { AJUSTE_TEXTO_FOTO: { mode: '1', minPt: 3, maxPt: 120, lineHeightFactor: 1.15 } };
  let distintos = 0;
  for (let i = 0; i < 1500; i++) {
    const p = { ...AJUSTE_TEXTO_FOTO, text: textoAlAzar(7), boxWmm: entre(100, 900) / 10, boxHmm: entre(20, 200) / 10, measurePt: uno(MEDIDAS) };
    const antes = V251.resolveSizeLayout(p);
    if (!igual(pelado(T.resolveSizeLayout(p)), antes) || antes.lines.length !== 1) distintos += 1;
  }
  ok(distintos === 0, `1.500 textos con ese ajuste: el mismo renglón y el mismo cuerpo que en la v0.1.251 (distintos: ${distintos})`);
}

console.log('F. docs/rotulos-renglones: lo que copia la web');
{
  const datos = JSON.parse(leer('../../../docs/rotulos-renglones/casos.json'));
  const huella = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
  for (const a of datos.archivos) {
    const copia = leer(`../../../docs/rotulos-renglones/${a.archivo}`);
    ok(copia === leer(`../../../${a.origen}`), `docs/rotulos-renglones/${a.archivo} es igual a ${a.origen}`);
    ok(huella(copia) === a.sha256, `y su huella es la anotada en casos.json`);
  }
  ok(igual(datos.archivos.map((a) => a.archivo), ['textLayout.js', 'vendor/fitText.js', 'boxEditing.js']), 'están el archivo del reparto y los dos que importa');
  ok(datos.motorTexto === 2 && igual(datos.ajuste, { minPt: 3, maxPt: 120, lineHeightFactor: 1.15 }), 'los casos están hechos con el motor 2 y el ajuste de la app');
  // Tabla 1: exacta, con el archivo de la app y con la copia.
  let mal = 0; let primer = '';
  for (const c of datos.casosRegla) {
    for (const M of [T, COPIA]) {
      const r = M.resolveSizeLayout({ ...datos.ajuste, text: c.texto, mode: c.modo, boxWmm: c.anchoMm, boxHmm: c.altoMm, measurePt: medidaDePrueba, motor: 2 });
      if (!igual(r.lines, c.renglones) || r.fontSizePt !== c.cuerpoPt || r.entra !== c.entra || Math.abs(r.seSaleMm - c.seSaleMm) > 1e-4) { mal += 1; primer ||= JSON.stringify({ c, r }); }
    }
  }
  ok(datos.casosRegla.length >= 200 && mal === 0, `tabla 1: los ${datos.casosRegla.length} casos de regla dan los mismos renglones y el mismo cuerpo (mal: ${mal} ${primer})`);
  ok(new Set(datos.casosRegla.map((c) => c.modo)).size === 5 && [1, 2, 3, 4].every((n) => datos.casosRegla.some((c) => c.modo === 'auto' && c.renglones.length === n)), 'la tabla 1 tiene los cinco modos y automáticos que terminan en 1, 2, 3 y 4 renglones');
  ok(['Juan   Pérez  López', 'Juan  Pérez\n3ro   B', 'Juan Pérez\r\n3ro B\r\nColegio San José', 'Juan\rPérez', 'Ana Ema Ivo Noa', 'Mariano\nSajoza\n4b'].every((t) => datos.casosRegla.some((c) => c.texto === t)), 'la tabla 1 tiene espacios dobles, retornos, el desempate «corta antes» y los Enter respetados');
  ok(datos.casosRegla.some((c) => c.texto === 'Juan  Pérez\n3ro   B' && c.modo === '2' && igual(c.renglones, ['Juan  Pérez', '3ro   B'])), 'y muestra que en 2 renglones con Enter los espacios repetidos quedan');
  ok(datos.casosRegla.some((c) => c.texto === 'Ana Ema Ivo Noa' && c.modo === '3' && igual(c.renglones, ['Ana', 'Ema', 'Ivo Noa'])), 'y el que empata y corta antes');
  // Tabla 3: el recuadro que se dibuja.
  mal = 0; primer = '';
  const cerca = (a, b) => Math.abs(a - b) <= 1e-3;
  for (const c of datos.casosRecuadro) {
    for (const M of [T, COPIA]) {
      const aire = M.effectivePad(c.aireMm, c.contornoMm, c.zona);
      const l = M.resolveSizeLayout({ ...datos.ajuste, text: c.texto, mode: c.modo, boxWmm: Math.max(1, c.zona.w - 2 * aire), boxHmm: Math.max(1, c.zona.h - 2 * aire), measurePt: medidaDePrueba, motor: 2 });
      const r = M.resolveScaledOverlay({ zone: c.zona, layout: l, scale: c.escala, padMm: aire, cutW: c.corte.w, cutH: c.corte.h, measurePt: medidaDePrueba, outlineMm: c.contornoMm });
      // El recuadro, hecho aparte: lo que ocupa el texto más el aire, con su tope.
      const pt = r.drawLayout.fontSizePt / (72 / 25.4);
      const tope = c.escala > 1 ? c.corte : c.zona;
      const w = Math.min(tope.w, Math.max(...c.renglones.map((s) => medidaDePrueba(s, 1))) * pt + 2 * aire);
      const h = Math.min(tope.h, c.renglones.length * 1.15 * pt + 2 * aire);
      if (!igual(r.drawLayout.lines, c.renglones) || !cerca(r.drawLayout.fontSizePt, c.cuerpoPt) || !cerca(r.box.w, c.recuadro.w) || !cerca(r.box.h, c.recuadro.h) || !cerca(w, c.recuadro.w) || !cerca(h, c.recuadro.h)
        || !cerca(r.box.radius, c.recuadro.radius) || !cerca(r.drawZone.x + r.drawZone.w / 2, c.centro.x) || !cerca(r.drawZone.y + r.drawZone.h / 2, c.centro.y) || l.entra !== c.entra || r.pasaCorte !== c.pasaCorte) { mal += 1; primer ||= JSON.stringify({ c, w, h, box: r.box }); }
    }
  }
  ok(datos.casosRecuadro.length >= 80 && mal === 0, `tabla 3: los ${datos.casosRecuadro.length} recuadros dan el mismo ancho y alto (mal: ${mal} ${primer})`);
  ok(datos.casosRecuadro.some((c) => c.recuadro.w < c.zona.w / 4) && datos.casosRecuadro.some((c) => c.pasaCorte) && datos.casosRecuadro.some((c) => c.centro.x !== c.zona.x + c.zona.w / 2), 'la tabla 3 tiene recuadros mucho más chicos que la zona, uno que se corta y uno corrido');
  // Tabla 2: con los anchos que midió Chromium, el reparto en renglones es el mismo.
  ok(datos.tipografias.length >= 4 && datos.casosTipografias.length >= 200, `tabla 2: ${datos.casosTipografias.length} casos con ${datos.tipografias.length} tipografías`);
  ok(datos.casosTipografias.every((c) => { const t = datos.tipografias.find((x) => x.familia === c.tipografia); return t && ![...c.texto].some((ch) => (t.noTiene || '').includes(ch)); }), 'tabla 2: ningún caso usa una letra que su tipografía no tiene (ahí el navegador dibuja con otra letra y la medida no vale)');
  mal = 0; primer = '';
  for (const c of datos.casosTipografias) {
    const anchos = datos.tipografias.find((t) => t.familia === c.tipografia)?.anchos10 || {};
    const medir = (s, pt) => { if (pt !== 10 || !(s in anchos)) throw new Error(`falta el ancho de «${s}»`); return anchos[s]; };
    let r;
    try { r = T.computeLines(c.texto, c.renglones.length, medir, 2); } catch (e) { r = [String(e.message)]; }
    const escritos = T.renglonesEscritos(c.texto).length;
    const tope = c.modo === 'auto' ? Math.max(2, Math.min(4, escritos)) : Number(c.modo);
    if (c.modo === 'auto' && escritos >= 2 && c.renglones.length < Math.min(4, escritos)) {
      const lleno = datos.casosTipografias.find((x) => x.texto === c.texto && x.recuadro === c.recuadro && x.tipografia === c.tipografia && x.modo === String(Math.min(4, escritos)));
      if (lleno && lleno.cuerpoPt >= 6) { mal += 1; primer ||= 'no respeta los Enter ' + JSON.stringify(c); }
    }
    if (!igual(r, c.renglones) || c.renglones.length > tope || !(c.cuerpoPt >= 3 && c.cuerpoPt <= 120)) { mal += 1; primer ||= JSON.stringify({ c, r }); }
  }
  ok(mal === 0, `tabla 2: con los anchos anotados sale el mismo reparto, y ningún automático usa más renglones que los que el cliente escribió (mal: ${mal} ${primer})`);
  const leeme = leer('../../../docs/rotulos-renglones/LEEME.md');
  ok(datos.casosRegla.concat(datos.casosTipografias, datos.casosRecuadro).every((c) => leeme.includes(`${c.renglones.length}: ${c.renglones.map((s) => s.replace(/ {2,}/g, (e) => '·'.repeat(e.length))).join(' / ')} | ${String(c.cuerpoPt).replace('.', ',')} |`)), 'el LEEME muestra todos los casos');
  ok(/hugBoxToText/.test(leeme) && /resolveScaledOverlay/.test(leeme) && /menos en 2 renglones cuando el cliente escribió Enter/.test(leeme), 'el LEEME explica el recuadro y dice cuándo quedan los espacios de más');
  ok(!/eyJ|supabase|@hotmail|C:\\\\Users/i.test(leeme + JSON.stringify(datos)), 'ni el LEEME ni los casos llevan rutas de esta PC ni datos privados');
}

console.log('G. Enchufado: ventana de planchas, armado, PDF y pedidos de la web');
{
  const modal = leer('../../components/RotulosPlanchaModal.jsx');
  const job = leer('../../rotulos/planchaJob.js');
  const pdf = leer('../../rotulos/exportRotulos.js');
  const veces = (s, re) => (s.match(re) || []).length;
  // Los tres lugares que reparten el nombre de un rótulo lo hacen con el mismo motor.
  ok(veces(modal, /resolveSizeLayout\(/g) === 1 && /measurePt: measure, motor: motorPara\(mode, motor\) \}\);\n  \}, \[measure, textBox, text, mode, motor, pad\]\);/.test(modal), 'la vista previa de la ventana usa el motor del trabajo (y se rehace si cambia)');
  ok(veces(job, /resolveSizeLayout\(/g) === 1 && /const mode = spec\.lineModes\?\.\[size\] \|\| 'auto';/.test(job) && /motor: motorPara\(mode, motorDe\(spec\)\),/.test(job), 'la pestaña armada, también');
  ok(veces(pdf, /resolveSizeLayout\(/g) === 1 && /motor: motorPara\(lineModes\[key\] \|\| 'auto', motorTexto\),/.test(pdf) && /lineModes: spec\.lineModes, motorTexto: motorDe\(spec\),/.test(job), 'y el PDF que se imprime, con el motor de la receta');
  ok(/\n  motorTexto = 1, /.test(pdf), 'el PDF sin ese dato usa las reglas de siempre');
  // El selector.
  igual([...modal.matchAll(/\{ v: '(\w+)', t: '/g)].map((m) => m[1]), T.MODOS_DE_RENGLONES) ? ok(true, 'el selector de renglones por tamaño ofrece Auto, 1, 2, 3 y 4') : ok(false, 'el selector de renglones por tamaño ofrece Auto, 1, 2, 3 y 4');
  ok(/mode=\{lineModes\[key\]\} motor=\{motorTexto\}/.test(modal), 'cada tamaño recibe su modo y el motor del trabajo');
  // Qué motor usa un trabajo.
  ok(/const \[motorTexto, setMotorTexto\] = useState\(MOTOR_TEXTO\);/.test(modal) && /setLineModes\(MODOS_AUTO\);\n      setTextScales\(\{\}\);\n      setMotorTexto\(MOTOR_TEXTO\);/.test(modal), 'un trabajo nuevo hecho a mano usa las reglas nuevas y no hereda los renglones del anterior');
  ok(/setLineModes\(\{ \.\.\.MODOS_AUTO, \.\.\.\(init\.lineModes \|\| \{\}\) \}\);/.test(modal), 'al reabrir uno armado, los renglones son los suyos (sin arrastrar los del anterior)');
  ok(/setTextScales\(init\.textScales \|\| \{\}\);\n      setMotorTexto\(motorDe\(init\)\);/.test(modal), 'uno ya armado se reabre con las que tenía (sin el dato, las de siempre)');
  ok(/      lineModes,\n      motorTexto,\n      textScales,/.test(modal), 'y la receta que guarda la pestaña lleva el motor');
  ok(/motorTexto === MOTOR_TEXTO \? 'Texto \(se respetan los Enter mientras la letra se pueda leer\)' : 'Texto \(Enter = corte preferido\)'/.test(modal)
    && /motorTexto === MOTOR_TEXTO\s+\? 'Hasta 4 renglones\. Si con todos la letra queda muy chica, en Auto se juntan\./.test(modal)
    && /: 'Trabajo armado con las reglas de antes: en Auto, 1 o 2 renglones por tamaño\./.test(modal)
    && !/decide solo 1 o 2 líneas/.test(modal), 'el cartel del nombre dice lo que hace ese trabajo (hasta 4, o 1 o 2 si es de los de antes)');

  // Avisos y arte con demasía.
  ok(/maxPt: MAX_PT, outlineMm,\n    \}\);\n  \}, \[textBox, layout, textScale, pad, cutW, cutH, measure, outlineMm\]\);/.test(modal) && /scaled\?\.pasaCorte \? \{ que: 'corte'/.test(modal) && /: !layout\.entra \? \{ que: 'zona'/.test(modal) && /data-aviso=\{avisoTexto\.que\}/.test(modal), 'la ventana avisa si el nombre se corta o no entra');
  ok(/width: `\$\{\(cutW \+ 2 \* BLEED_MM\) \* scale\}px`, height: `\$\{\(cutH \+ 2 \* BLEED_MM\) \* scale\}px`/.test(modal), 'la vista de la ventana pone el arte con su demasía');
  ok(/const rect = arteDentroDelCorte\(wPx, hPx, cutMm\.w, cutMm\.h\);/.test(job), 'y la pestaña, la parte del arte que queda dentro del corte');
  const { arteDentroDelCorte, centerCoverRect, BLEED_MM } = await import('../../rotulos/arteEnElCorte.js');
  let malArte = 0;
  for (const [iw, ih, w, h] of [[732, 496, 60, 40], [498, 106, 40, 7], [500, 400, 40, 20], [900, 100, 40, 7], [420, 90, 40, 7]]) {
    const r = arteDentroDelCorte(iw, ih, w, h); const f = centerCoverRect(iw, ih, w + 2, h + 2);
    // El PDF dibuja f en (w+2)×(h+2) corrido -1 mm: el punto (0,0) y el (w,h) del corte.
    const enPdf = (xmm, ymm) => [f.x + ((xmm + 1) * f.w) / (w + 2), f.y + ((ymm + 1) * f.h) / (h + 2)];
    const [x0, y0] = enPdf(0, 0); const [x1, y1] = enPdf(w, h);
    if ([r.x - x0, r.y - y0, r.x + r.w - x1, r.y + r.h - y1].some((d) => Math.abs(d) > 1e-9)) malArte += 1;
  }
  ok(BLEED_MM === 1 && malArte === 0, 'el arte de la pestaña es exactamente lo que el PDF deja dentro del corte');

  // Los pedidos de la web.
  const { createRotuloIntakeHandler, modosDeLaReceta } = await import('../../rotulos/intakeOrder.js');
  const recetas = [];
  const handler = createRotuloIntakeHandler({
    intake: { getConfig: async () => ({ rotulosOutputDir: 'C:/salida' }), saveRotuloPdf: async () => ({ ok: true, fileName: 'x.pdf' }), rotuloOrderBuilt: async () => ({ ok: true }) },
    qrcut: { ensureBaseCut: async () => ({ ok: true }) },
    buildTemplate: () => ({ cutId: 'plancha1', cortes: [], pageWidthMm: 320, pageHeightMm: 450, markMarginMm: 10 }),
    buildPdf: async (spec) => { recetas.push(spec); return new Uint8Array([1]); },
    repeatPdfPage: async (b) => b, markType: 0, getBladeOffsetMm: () => 0, toast: () => {}, notify: () => {},
  });
  const pedido = (id, overrides) => ({ id, numero_presupuesto: '900', plancha_id: 'plancha1', modelo_id: 'm1', tipografia_id: 'f1', nombre: 'Emma López\n2do A\nTurno mañana\nColegio del Sol', color: '#000000', cantidad: 1, overrides });
  const armar = async (id, overrides) => { const r = await handler(pedido(id, overrides)); return r.ok ? recetas.at(-1) : { error: r }; };
  let s = await armar('n1', { motorTexto: 2, lineModes: { grande: '4', intermedio: 'auto', chico: '3' } });
  ok(s.motorTexto === 2 && igual(s.lineModes, { grande: '4', intermedio: 'auto', chico: '3' }), 'receta con motorTexto = 2: se arma con las reglas nuevas y sus modos');
  s = await armar('n2', JSON.stringify({ motorTexto: 2, lineModes: { grande: '3' } }));
  ok(s.motorTexto === 2 && igual(s.lineModes, { grande: '3' }), 'también si los ajustes llegan como texto');
  s = await armar('v1', { lineModes: { grande: '3', intermedio: '2', chico: 'x' } });
  ok(s.motorTexto === 1 && igual(s.lineModes, { grande: 'auto', intermedio: '2', chico: 'auto' }), 'receta SIN ese dato: reglas de siempre; un "3" que no existía se arma en automático, como antes');
  for (const [id, ov] of [['v2', null], ['v3', {}], ['v4', { motorTexto: 1, lineModes: { grande: '1' } }], ['v5', 'no es json'], ['v6', { motorTexto: 3 }]]) {
    s = await armar(id, ov);
    ok(s.motorTexto === 1 && !Object.values(s.lineModes).some((v) => v === '3' || v === '4'), `receta ${JSON.stringify(ov)}: reglas de siempre`);
  }
  ok(igual(modosDeLaReceta({ motorTexto: 2, lineModes: { grande: '4' } }), { grande: '4' }) && igual(modosDeLaReceta({ lineModes: { grande: '4', chico: '1' } }), { grande: 'auto', chico: '1' }) && igual(modosDeLaReceta(undefined), {}) && igual(modosDeLaReceta({ lineModes: 'auto' }), {}), 'modosDeLaReceta');

  // Lo importante: de punta a punta, una receta sin motorTexto da EXACTAMENTE
  // el reparto de la v0.1.251, traiga el modo que traiga.
  let distintos = 0; let primer = '';
  for (let i = 0; i < 3000; i++) {
    const crudo = uno(['auto', '1', '2', '3', '4', undefined, 'x', 2, null, '']);
    const ov = { lineModes: { grande: crudo } };
    const mt = uno([undefined, undefined, 1, 0, null, 'x', 3]);
    if (mt !== undefined) ov.motorTexto = mt;
    const receta = { lineModes: modosDeLaReceta(ov), motorTexto: T.motorDe(ov) }; // lo que arma intakeOrder
    const mode = receta.lineModes?.grande || 'auto';                              // lo que hace planchaJob
    const p = { text: textoAlAzar(), boxWmm: entre(80, 600) / 10, boxHmm: entre(20, 400) / 10, measurePt: uno(MEDIDAS), minPt: 3, maxPt: 120, lineHeightFactor: 1.15 };
    const ahora = T.resolveSizeLayout({ ...p, mode, motor: T.motorPara(mode, T.motorDe(receta)) });
    const antes = V251.resolveSizeLayout({ ...p, mode: crudo || 'auto' });
    if (!igual(pelado(ahora), antes)) { distintos += 1; primer ||= JSON.stringify({ ov, texto: p.text, ahora, antes }); }
  }
  ok(distintos === 0, `3.000 recetas sin motorTexto (con cualquier modo): el mismo resultado que en la v0.1.251 (distintos: ${distintos} ${primer})`);
  // Y con el dato, el pedido de 4 renglones sale en 4 donde entra.
  const nueva = { lineModes: modosDeLaReceta({ motorTexto: 2, lineModes: {} }), motorTexto: 2 };
  const r4 = T.resolveSizeLayout({ text: pedido('x').nombre, mode: nueva.lineModes.grande || 'auto', boxWmm: 34, boxHmm: 20, measurePt: medidaDePrueba, motor: T.motorPara('auto', T.motorDe(nueva)) });
  ok(r4.lines.length === 4, 'con motorTexto = 2, el nombre escrito en 4 renglones sale en 4 cuando así la letra es más grande');
}

console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
