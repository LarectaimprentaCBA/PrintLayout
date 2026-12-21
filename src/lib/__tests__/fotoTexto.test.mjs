// TEXTO DEBAJO DE LA FOTO (Polaroid web, contrato §14.2 y §14.3) y cierre de la
// parte 1. Con las plantillas REALES del catálogo (fixtures/plantillas-catalogo.json)
// y las 3 letras reales de la web (fixtures/letras).
//   1) zona del texto y fila del catálogo;   2) dibujo y ajuste;
//   3) pedido web: con texto, sin texto, copias y todo lo que NO se arma;
//   4) celdas giradas;   5) la hoja en PDF;
//   6) letras: copia local, descarga, apagadas;   7) catálogo sin las columnas;
//   8) entrada a mano y foco de las caras con la foto girada.
// Correr: npm run test:texto-foto

import { register, createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';
import { PDFDocument, PDFArray, decodePDFRawStream } from 'pdf-lib';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(AQUI, 'fixtures');
register(pathToFileURL(path.join(AQUI, 'helpers', 'stubUrlImports.mjs')));
// La lectura de fotos usa la pantalla: se reemplaza (el archivo dice su medida).
const url = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
const IMAGENES = url(`let n = 0; export async function readAnyFileToImage(f) { const [w, h] = (await f.text()).split('x').map(Number);
  return { id: 'img' + (++n), name: f.name, dataUrl: 'x', width: w, height: h, faces: [] }; }`);
register(url(`export async function resolve(s, c, n) { return s.endsWith('/lib/images.js') ? { url: ${JSON.stringify(IMAGENES)}, shortCircuit: true } : n(s, c); }`));

const T = await import('../fotoTexto.js');
const F = await import('../photoFrame.js');
const { catalogRowForTemplate } = await import('../../intake/catalog.js');
const { buildOrderJobs } = await import('../../intake/buildOrderJob.js');
const { buildPdf } = await import('../exportPdf.js');
const { coverCropRect } = await import('../faceDetection.js');
const { rotateFaces90CW } = await import('../imageRotate.js');

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const codigo = async (fn) => { try { await fn(); return 'sin error'; } catch (e) { return e.code || e.message; } };

const PLANTILLAS = JSON.parse(fs.readFileSync(path.join(FIX, 'plantillas-catalogo.json'), 'utf8'));
const tpl = (id) => PLANTILLAS.find((t) => t.catalogoId === id);
const GRANDE = tpl('polaroid-9-5x9x5'); const CHICA = tpl('polaroid-8x5');
const LETRAS = ['covered-by-your-grace', 'patrick-hand', 'cookie'];
const bytesDe = (id) => new Uint8Array(fs.readFileSync(path.join(FIX, 'letras', `${id}.ttf`)));
const leerLetra = async (id) => (LETRAS.includes(id)
  ? { ok: true, bytes: bytesDe(id), familia: id }
  : { ok: false, code: 'FUENTE_FALTA', error: `la letra "${id}" no está` });

console.log('\n1) Zona del texto y catálogo');
const zg = T.zonaTextoPlancha(GRANDE); const zc = T.zonaTextoPlancha(CHICA);
ok(JSON.stringify(zg) === '{"x":5,"y":78,"w":85,"h":14}', `Polaroid 9,5×9,5: ${JSON.stringify(zg)}`);
ok(JSON.stringify(zc) === '{"x":5,"y":68,"w":40,"h":9}', `Polaroid 8×5: ${JSON.stringify(zc)}`);
ok(PLANTILLAS.filter((t) => T.zonaTextoPlancha(t)).length === 2, 'ninguna otra plantilla del catálogo lleva zona (square, 10×15…)');
const fila = catalogRowForTemplate(GRANDE, true);
ok(fila.texto_left_mm === 5 && fila.texto_top_mm === 78 && fila.texto_wmm === 85 && fila.texto_hmm === 14, 'la fila del catálogo lleva las 4 columnas');
ok(fila.texto_top_mm >= fila.foto_top_mm + fila.hmm + 2 && fila.texto_top_mm + fila.texto_hmm <= fila.marco_hmm - 2, 'la zona queda lejos de la foto y del corte');
const sq = catalogRowForTemplate(tpl('fotos-square-10x14'), true);
ok(sq.marco_wmm === 140 && ['texto_left_mm', 'texto_top_mm', 'texto_wmm', 'texto_hmm'].every((k) => sq[k] === null), 'square 10×14: con marco y la zona vacía');
ok(catalogRowForTemplate({ ...GRANDE, cutShape: 'contour' }, true).marco_wmm === null && catalogRowForTemplate({ ...GRANDE, tags: {} }, true).marco_wmm === null, 'contorno y tags: el catálogo tampoco publica marco (misma regla que la app)');

console.log('\n2) Dibujo y ajuste');
const MMPT = 72 / 25.4;
for (const id of LETRAS) {
  const letra = await T.abrirLetra(bytesDe(id), id);
  for (const t of [GRANDE, CHICA]) {
    const z = T.zonaTextoPlancha(t); const l = T.lugarDelTexto(t, t.celdas[0], t.celdas, t.cortes);
    const corto = T.trazoDelTexto({ contenido: 'Sol', fuente: id }, letra, l);
    const largo = T.trazoDelTexto({ contenido: 'Cumpleaños de Agustín y Begoña', fuente: id }, letra, l);
    const foto = t.celdas[0];
    const libre = [corto, largo].every((r) => r.caja.y0 > foto.y + foto.h + 0.5 && r.caja.y1 < l.marco.y + l.marco.h - 2 && r.caja.x0 > l.marco.x + 2 && r.caja.x1 < l.marco.x + l.marco.w - 2);
    ok(Math.abs(corto.fontSizePt * 1.15 - z.h * MMPT) < 0.1 && largo.fontSizePt < corto.fontSizePt
      && Math.abs(letra.medirPt('Cumpleaños de Agustín y Begoña', largo.fontSizePt) - z.w * MMPT) < 0.3 && libre,
    `${id} en ${t.name}: corto ${corto.fontSizePt} pt, largo ${largo.fontSizePt} pt (usa todo el ancho), sin tocar foto ni corte`);
    ok(Math.abs((corto.caja.x0 + corto.caja.x1) / 2 - (foto.x + foto.w / 2)) < 0.8, '   centrado con la foto');
  }
}

console.log('\n3) Pedido web');
const pedir = (id, fotos, letra = leerLetra) => buildOrderJobs(
  { id: 'x', numero_presupuesto: 77, items: fotos.length ? [{ tamano: { tipo: 'preset', id, label: id }, fotos: fotos.map((f, i) => ({ path: `p${i}`, localPath: '3000x4000', nombre: 'a.jpg', copias: 1, encuadre: { fit: 'cover', rotation: 0, focalPoint: { x: 0.5, y: 0.5 } }, ...f })) }] : [] },
  { templates: PLANTILLAS, readFileBytes: async (p) => new TextEncoder().encode(p), leerLetra: letra },
);
const tx = (contenido, fuente = 'patrick-hand') => ({ texto: { contenido, fuente } });
let r = await pedir('polaroid-9-5x9x5', [{ ...tx('Ñandú 2026'), copias: 3 }, {}, tx('Mamá', 'cookie')]);
let s = r.specs[0];
ok(r.skipped.length === 0 && s.images[0].textoFoto.contenido === 'Ñandú 2026' && !s.images[1].textoFoto && s.images[2].textoFoto.fuente === 'cookie', 'cada foto lleva SU texto; la que no trae, no lleva');
ok(Object.keys(s.template.fotoTexto.letras).sort().join() === 'cookie,patrick-hand', 'las letras viajan adentro del trabajo');
const hoja = (sp) => T.trazosDeHoja({ template: sp.template, cells: sp.template.celdas, cortes: sp.template.cortes, assignments: sp.assignmentsFront, imageMap: new Map(sp.images.map((i) => [i.id, i])) });
let tz = await hoja(s);
ok(tz.map((x) => x.i).join() === '0,1,2,4', 'las 3 copias repiten el texto y la foto sin texto queda sin texto');
const reabierto = JSON.parse(JSON.stringify(s));
ok(JSON.stringify(await hoja(reabierto)) === JSON.stringify(tz), 'guardado y vuelto a abrir (.pljob): sale igual, sin pedir nada a la web');
r = await pedir('polaroid-8x5', [{}, {}]);
ok(r.specs.length === 1 && !r.specs[0].template.fotoTexto && (await hoja(r.specs[0])).length === 0, 'pedido sin textos: igual que antes');
r = await pedir('polaroid-8x5', [tx('   ')]);
ok(r.specs.length === 1 && !r.specs[0].images[0].textoFoto, 'texto en blanco = sin texto (como la web)');
r = await pedir('polaroid-8x5', [tx('Mama\u0301  y\u200b yo ')]);
ok(r.specs[0].images[0].textoFoto.contenido === 'Mamá y yo', 'se limpia igual que en la web (tilde suelta, invisibles, espacios)');
const noSeArma = async (que, codigoEsperado, id, fotos, letra) => {
  const x = await pedir(id, fotos, letra);
  ok(x.specs.length === 0 && x.skipped.length === 1 && x.skipped[0].code === codigoEsperado, `${que}: no se arma, ${x.skipped[0]?.code} — ${x.skipped[0]?.reason}`);
};
await noSeArma('letra que no existe', 'FUENTE_FALTA', 'polaroid-8x5', [{}, tx('Hola', 'no-esta')]);
await noSeArma('letra que no baja', 'FUENTE_DESCARGA', 'polaroid-8x5', [tx('Hola')], async () => ({ ok: false, code: 'FUENTE_DESCARGA', error: 'la web contestó 503' }));
await noSeArma('archivo de letra roto', 'FUENTE_ILEGIBLE', 'polaroid-8x5', [tx('Hola')], async () => ({ ok: true, bytes: new Uint8Array(300), familia: 'Rota' }));
await noSeArma('carácter que la letra no tiene', 'CARACTER_FALTA', 'polaroid-9-5x9x5', [{}, {}, tx('Te amo 😀')]);
await noSeArma('plantilla sin zona (square 10×14)', 'SIN_ZONA_TEXTO', 'fotos-square-10x14', [tx('Hola')]);
await noSeArma('más de una línea', 'TEXTO_INVALIDO', 'polaroid-8x5', [tx('uno\ndos')]);
await noSeArma('más de 30 caracteres', 'TEXTO_INVALIDO', 'polaroid-8x5', [tx('a'.repeat(31))]);
await noSeArma('texto sin letra', 'FUENTE_FALTA', 'polaroid-8x5', [{ texto: { contenido: 'Hola' } }]);
r = await buildOrderJobs({ id: 'y', numero_presupuesto: 78, items: [
  { tamano: { tipo: 'preset', id: 'polaroid-8x5', label: 'P' }, fotos: [{ localPath: '3x4', nombre: 'a.jpg', copias: 1, ...tx('Hola', 'no-esta') }] },
  { tamano: { tipo: 'preset', id: 'fotos-10x15', label: 'F' }, fotos: [{ localPath: '3x4', nombre: 'a.jpg', copias: 1 }] }] },
{ templates: PLANTILLAS, readFileBytes: async (p) => new TextEncoder().encode(p), leerLetra });
ok(r.specs.length === 1 && r.specs[0].planchaId === 'fotos-10x15' && r.skipped[0].code === 'FUENTE_FALTA', 'en un pedido con dos planchas, solo se frena la del texto');
ok(await codigo(() => hoja({ ...s, template: { ...s.template, fotoTexto: undefined } })) === 'FUENTE_FALTA', 'un trabajo al que le falta la letra no se puede exportar sin el texto');

console.log('\n4) Celdas giradas');
// Marco de 50×80 con franja abajo (5/5/15/5) y el mismo acostado para cada lado.
const R = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const girada = {
  name: 'giradas', catalogoId: 'g', celdas: [{ x: 5, y: 5, w: 40, h: 60 }, { x: 75, y: 5, w: 60, h: 40 }, { x: 5, y: 115, w: 40, h: 60 }, { x: 65, y: 115, w: 60, h: 40 }],
  cortes: [R(0, 0, 50, 80), R(60, 0, 80, 50), R(0, 100, 50, 80), R(60, 110, 80, 50)],
};
const lug = girada.celdas.map((c) => T.lugarDelTexto(girada, c, girada.celdas, girada.cortes));
ok(lug.map((l) => l.giro).join() === '0,90,180,270', `el texto gira con la celda (${lug.map((l) => l.giro)})`);
const L0 = await T.abrirLetra(bytesDe('patrick-hand'));
const cajas = lug.map((l) => T.trazoDelTexto({ contenido: 'Verano 2026', fuente: 'p' }, L0, l).caja);
ok(cajas.every((c, i) => { const k = girada.celdas[i]; return c.x1 < k.x || c.x0 > k.x + k.w || c.y1 < k.y || c.y0 > k.y + k.h; }), 'en las cuatro posiciones cae en la franja, sin tapar la foto');

console.log('\n5) La hoja en PDF');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const contenidoDe = async (bytes) => {
  const doc = await PDFDocument.load(bytes); const c = doc.getPages()[0].node.Contents();
  return (c instanceof PDFArray ? c.asArray().map((x) => doc.context.lookup(x)) : [c]).map((x) => Buffer.from(decodePDFRawStream(x).decode()).toString('latin1')).join('\n');
};
const enPdf = (sp) => buildPdf(sp.template, sp.assignmentsFront, new Map(sp.images.map((i) => [i.id, { ...i, dataUrl: PNG, fitOverride: 'contain' }])), { face: 'front', embedBackground: false, qr: { text: 'polaroid', sizeMm: 8, bottomMm: 9.5, centered: true } });
const pdfCon = await enPdf(s); const con = await contenidoDe(pdfCon);
const GRIS = /0\.2274509\d* 0\.2274509\d* 0\.2274509\d* rg/g;
ok((con.match(GRIS) || []).length === 4, 'los 4 textos salen en vectores, color #3A3A3A');
ok(!/Patrick|Cookie/.test(Buffer.from(pdfCon).toString('latin1')), 'como trazos: el PDF no depende de ninguna letra instalada');
const sinTexto = { ...s, images: s.images.map(({ textoFoto: _t, ...i }) => i) };
const sin = await contenidoDe(await enPdf(sinTexto));
ok(!GRIS.test(sin) && sin.split('\n').every((l) => con.includes(l)), 'sin texto: la hoja es la misma de siempre; con texto no se mueve nada (marcas, QR, fotos)');
ok(await codigo(() => enPdf({ ...s, template: { ...s.template, fotoTexto: { letras: {} } } })) === 'FUENTE_FALTA', 'si la letra no está, el PDF no sale');

console.log('\n6) Letras: copia local');
const require = createRequire(import.meta.url);
const { crearFuentesFotos } = require('../../../electron/intake/fuentes-fotos.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-letras-'));
const fila1 = { id: 'cookie', familia: 'Cookie', archivo_url: 'https://web/cookie.ttf', ext: 'ttf' };
let tabla = [fila1]; let red = 'ok'; let pedidos = []; let bajadas = 0;
const cf = () => crearFuentesFotos({
  dir, listar: async () => { if (red === 'lista') throw new Error('503'); return tabla; },
  fetch: async (u, o) => {
    bajadas++; pedidos.push(o.headers);
    if (red === 'archivo') return new Response('no', { status: 503 });
    if (red === 'html') return new Response('<html>'.repeat(50), { status: 200 });
    if (red === 'corte') return new Response(bytesDe('cookie').slice(0, 5000), { status: 200, headers: { 'content-length': '43800' } });
    return new Response(bytesDe('cookie'), { status: 200 });
  },
});
for (const [como, cod] of [['lista', 'FUENTE_DESCARGA'], ['archivo', 'FUENTE_DESCARGA'], ['html', 'FUENTE_DESCARGA'], ['corte', 'FUENTE_DESCARGA']]) {
  red = como; const x = await cf().get('cookie');
  ok(!x.ok && x.code === cod, `falla (${como}): ${x.code} — ${x.error}`);
}
red = 'ok';
ok((await cf().get('otra')).code === 'FUENTE_FALTA' && (await cf().get('../x')).code === 'FUENTE_FALTA', 'letra que no está en la tabla, o con un id raro: FUENTE_FALTA');
const sinc = await cf().sincronizar();
ok(sinc.nuevas.join() === 'Cookie' && pedidos.every((h) => !h.apikey && !h.Authorization), 'toda letra vista se guarda, sin mandar la clave de la base');
tabla = []; bajadas = 0; red = 'lista';
const g = await cf().get('cookie');
ok(g.ok && g.familia === 'Cookie' && Buffer.compare(g.bytes, Buffer.from(bytesDe('cookie'))) === 0 && bajadas === 0, 'letra APAGADA y sin internet: sale de la copia local');
fs.writeFileSync(path.join(dir, 'cookie.ttf'), 'rota');
ok(!(await cf().get('cookie')).ok, 'copia local dañada: no se usa');
fs.rmSync(dir, { recursive: true, force: true });

console.log('\n7) Publicar el catálogo si todavía no están las columnas');
const enviados = []; let hayColumnas = false; let otroError = null;
const load = Module._load;
Module._load = function (req, ...a) {
  if (req !== 'electron') return load.call(this, req, ...a);
  return { net: { fetch: async (_u, o) => {
    const filas = JSON.parse(o.body); enviados.push(filas);
    if (otroError) return new Response(otroError, { status: 400 });
    if (!hayColumnas && 'texto_hmm' in filas[0]) return new Response('{"code":"PGRST204","message":"Could not find the \'texto_hmm\' column of \'planchas_catalogo\' in the schema cache"}', { status: 400 });
    return new Response(null, { status: 201 });
  } } };
};
const supa = require('../../../electron/intake/supabase.cjs');
Module._load = load;
const cfg = { supabaseUrl: 'http://sb', serviceKey: 'k' };
let p = await supa.upsertCatalog(cfg, [fila, sq]);
ok(p.ok && p.sinZonaTexto && enviados.length === 2 && !('texto_hmm' in enviados[1][0]) && enviados[1][0].marco_wmm === 95 && enviados[1].length === 2, 'sin las columnas: se publica todo lo demás y se avisa');
hayColumnas = true; enviados.length = 0;
p = await supa.upsertCatalog(cfg, [fila, sq]);
ok(p.ok && !p.sinZonaTexto && enviados.length === 1 && enviados[0][0].texto_top_mm === 78, 'con las columnas: se publica la zona');
otroError = '{"code":"42501","message":"permission denied"}'; enviados.length = 0;
ok(/permission denied/.test(await codigo(() => supa.upsertCatalog(cfg, [fila]))) && enviados.length === 1, 'cualquier otro error se sigue informando');

console.log('\n8) Entrada a mano, con las plantillas reales');
const V = { id: 'v', width: 3000, height: 4000 }; const H = { id: 'h', width: 4000, height: 3000 };
const espera = { // [vertical gira, horizontal gira, entra en "Rellenar"]
  'fotos-10x15': [true, false, false], 'fotos-13x18': [true, false, false], 'fotos-6x8': [false, true, false], 'fotos-4x4': [false, false, false], 'fotos-9x13': [false, true, false],
  'polaroid-9-5x9x5': [false, false, true], 'polaroid-8x5': [false, false, true], 'square-9-5x9-5': [false, false, true], 'fotos-square-10x14': [true, false, true],
};
for (const t of PLANTILLAS) {
  const da = [F.shouldAutoRotate(t, V), F.shouldAutoRotate(t, H), F.withFrameFit(t, V).fitOverride === 'cover'];
  ok(JSON.stringify(da) === JSON.stringify(espera[t.catalogoId]), `${t.name}: vertical ${da[0] ? 'gira' : 'derecha'}, horizontal ${da[1] ? 'gira' : 'derecha'}, ${da[2] ? '"Rellenar"' : 'modo de la hoja'}`);
}
// La web decide con las medidas del catálogo (redondeadas a 0,1): misma respuesta.
const web = (f, w, h) => { const o = (a, b) => (a > b ? 'h' : b > a ? 'v' : 'c'); const [a, b] = [o(w, h), o(f.wmm, f.hmm)]; return a !== 'c' && b !== 'c' && a !== b && !(f.marco_hmm !== null && f.marco_hmm - f.foto_top_mm - f.hmm - f.foto_top_mm > 1); };
const bordes = [[85.04, 85.06], [85.002, 84.991], [40.96, 41.04], [90.14, 90.05]].map(([w, h]) => ({ catalogoId: 'b', celdas: [{ x: 10, y: 10, w, h }], cortes: [] }));
ok([...PLANTILLAS, ...bordes].every((t) => { const f = catalogRowForTemplate(t, true); return web(f, 3, 4) === F.shouldAutoRotate(t, V) && web(f, 4, 3) === F.shouldAutoRotate(t, H); }), 'la web y la app deciden lo mismo, también con casilleros casi cuadrados');
const deOtra = F.withFrameFit(tpl('fotos-10x15'), { ...V, fitOverride: 'cover', fitAuto: true });
ok(deOtra.fitOverride === undefined && F.withFrameFit(GRANDE, deOtra).fitOverride === 'cover', 'una foto copiada de una Polaroid no arrastra su "Rellenar" a una 10×15; y al revés, entra en "Rellenar"');
ok(!T.puedeLlevarTexto(GRANDE, s.images[0]) && T.puedeLlevarTexto(s.template, s.images[0]), 'al pegar en otra hoja el texto solo viaja si esa hoja tiene la letra');
const app = fs.readFileSync(path.join(AQUI, '..', '..', 'App.jsx'), 'utf8');
ok((app.match(/withFrameFit\(selected,/g) || []).length === 6, 'cargar, pegar (de la app, varias juntas o de otro programa), clic en un casillero y posar desde PDF: todos pasan por la misma regla');

// Foco de las caras: la web gira el centro con la foto (focoGirado) y la app lo mide
// sobre la foto ya girada. La cara tiene que quedar en el mismo lugar del recorte.
const focoGirado = ({ x, y }, g) => (g === 90 ? { x: 1 - y, y: x } : g === 180 ? { x: 1 - x, y: 1 - y } : g === 270 ? { x: y, y: 1 - x } : { x, y });
const cara = { x: 1900, y: 500, width: 400, height: 500 };
for (const giro of [0, 90, 180, 270]) {
  let img = { width: 3000, height: 4000, faces: [cara] };
  for (let i = 0; i < giro / 90; i++) img = { width: img.height, height: img.width, faces: rotateFaces90CW(img.faces, img.width, img.height) };
  const foco = focoGirado({ x: (cara.x + 200) / 3000, y: (cara.y + 250) / 4000 }, giro);
  const a = coverCropRect({ ...img, faces: [], focalPoint: foco }, 85, 70); const b = coverCropRect(img, 85, 70);
  const c = img.faces[0];
  ok(['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) < 0.01) && c.x >= a.x && c.y >= a.y && c.x + c.width <= a.x + a.w && c.y + c.height <= a.y + a.h, `foto girada ${giro}° por el cliente: el foco de la web cae en la cara y no se corta`);
}

console.log(`\n${pass} ok, ${fail} fallas`);
process.exit(fail ? 1 : 0);
