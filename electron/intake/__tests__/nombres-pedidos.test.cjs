// Nombres de los PDF de pedidos web (auditoría G5.1). Antes el nombre salía SOLO
// del presupuesto + el nombre (rótulos: cliente; busca2: mazo; tarjetas:
// cantidad + papel). Dos pedidos distintos con esos mismos datos daban el MISMO
// archivo y el segundo pisaba el PDF del primero sin avisar (se imprimía uno
// solo). Ahora el id del pedido va en el nombre: " (pedido <id>)". Cubre:
//   1) los nombres: otro pedido → otro nombre; el mismo pedido → el mismo nombre
//      (se reemplaza, no se apilan copias); nombres larguísimos no cortan el id;
//   2) en disco: dos pedidos con los mismos datos dejan DOS PDF, cada uno con lo
//      suyo; el mismo pedido guardado dos veces deja UNO (el último);
//   3) el manejador de rótulos de la pantalla (src/rotulos/intakeOrder.js) le
//      pasa el id al guardado;
//   4) la pantalla, el puente (preload) y el main pasan el id en los tres
//      guardados (busca2, rótulos, tarjetas).
//
// Correr:  node electron/intake/__tests__/nombres-pedidos.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const savePdf = require('../save-pdf.cjs');
const T = require('../tarjetas.cjs');

const TMP = path.join(os.tmpdir(), `pl-nombres-pedidos-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const pdf = (texto) => Buffer.from(`%PDF-1.7\n% ${texto}\n%%EOF\n`, 'latin1');
const leer = (f) => fs.readFileSync(f, 'latin1');
const pdfsEn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.pdf')) : []);
const ROOT = path.join(__dirname, '..', '..', '..');

async function main() {
  // =====================================================================
  console.log('1) Nombres');
  // Tarjetas: mismo presupuesto, cantidad y papel; otro pedido.
  const t1 = T.tarjetasPdfFileName('1954', 100, 'Ilustracion', false, 501);
  const t2 = T.tarjetasPdfFileName('1954', 100, 'Ilustracion', false, 502);
  ok(t1 !== t2, `tarjetas: otro pedido → otro nombre ("${t1}" / "${t2}")`);
  ok(t1 === 'PR-1954 - Tarjetas 100u Ilustracion (pedido 501).pdf', `tarjetas: sigue legible, el id al final (${t1})`);
  ok(T.tarjetasPdfFileName('1954', 100, 'Ilustracion', false, 501) === t1, 'tarjetas: el mismo pedido → el mismo nombre');
  ok(T.tarjetasPdfFileName('1960', 300, 'Laminado brillo', true, 7) === 'PR-1960 - Tarjetas 300u Laminado brillo - LAMINAR (pedido 7).pdf', 'tarjetas: el "- LAMINAR" sigue a la vista');
  // Rótulos: mismo presupuesto y nombre del cliente.
  const r1 = savePdf.rotuloPdfFileName('701', 'Juan Pérez', 3, 'r-1');
  const r2 = savePdf.rotuloPdfFileName('701', 'Juan Pérez', 3, 'r-2');
  ok(r1 !== r2, `rótulos: otro pedido → otro nombre ("${r1}" / "${r2}")`);
  ok(r1 === 'PR-701 - Juan Pérez x3 (pedido r-1).pdf', `rótulos: legible, con el x3 (${r1})`);
  ok(savePdf.rotuloPdfFileName('701', 'Juan Pérez', 3, 'r-1') === r1, 'rótulos: el mismo pedido → el mismo nombre');
  // busca2: mismo presupuesto y mazo.
  const d1 = savePdf.dobblePdfFileName('500', 'Mundialista', 'uuid-a');
  const d2 = savePdf.dobblePdfFileName('500', 'Mundialista', 'uuid-b');
  ok(d1 !== d2, `busca2: otro pedido → otro nombre ("${d1}" / "${d2}")`);
  ok(d1 === 'PR-500 - Mundialista (pedido uuid-a).pdf', `busca2: legible (${d1})`);
  // Ids con caracteres prohibidos de Windows: se sanean, no rompen la ruta.
  ok(savePdf.dobblePdfFileName('1', 'M', 'a/b:c') === 'PR-1 - M (pedido a_b_c).pdf', 'id con / y : → _');
  // Nombres larguísimos: se corta el NOMBRE, nunca el id (si se cortara, dos
  // pedidos podrían volver a quedar con el mismo archivo).
  const largo = 'N'.repeat(400);
  const lr1 = savePdf.rotuloPdfFileName('1', largo, 10, '123456');
  const lr2 = savePdf.rotuloPdfFileName('1', largo, 10, '123457');
  ok(lr1 !== lr2 && lr1.endsWith(' x10 (pedido 123456).pdf') && lr1.length <= 180, `rótulos larguísimo: ${lr1.length} letras, termina en " x10 (pedido 123456).pdf"`);
  const ld1 = savePdf.dobblePdfFileName('1', largo, '123456');
  const ld2 = savePdf.dobblePdfFileName('1', largo, '123457');
  ok(ld1 !== ld2 && ld1.endsWith(' (pedido 123456).pdf') && ld1.length <= 180, `busca2 larguísimo: ${ld1.length} letras, termina en " (pedido 123456).pdf"`);
  const lt1 = T.tarjetasPdfFileName('1', 100, largo, true, '123456');
  const lt2 = T.tarjetasPdfFileName('1', 100, largo, true, '123457');
  ok(lt1 !== lt2 && lt1.endsWith(' - LAMINAR (pedido 123456).pdf'), 'tarjetas larguísimo: el LAMINAR y el id quedan enteros');

  // =====================================================================
  console.log('\n2) En disco');
  // Tarjetas.
  const DT = path.join(TMP, 'tarjetas');
  const st1 = T.saveTarjetasPdf(DT, '1954', 100, 'Ilustracion', false, pdf('pedido 501'), 501);
  const st2 = T.saveTarjetasPdf(DT, '1954', 100, 'Ilustracion', false, pdf('pedido 502'), 502);
  ok(st1.ok && st2.ok && st1.path !== st2.path, 'tarjetas: dos pedidos con los mismos datos → dos rutas distintas');
  ok(pdfsEn(DT).length === 2, `tarjetas: quedan los DOS PDF (${pdfsEn(DT).join(' | ')})`);
  ok(st1.ok && /pedido 501/.test(leer(st1.path)) && st2.ok && /pedido 502/.test(leer(st2.path)), 'tarjetas: cada PDF tiene lo de su pedido (ninguno pisó al otro)');
  const st1b = T.saveTarjetasPdf(DT, '1954', 100, 'Ilustracion', false, pdf('pedido 501 rearmado'), 501);
  ok(st1b.ok && st1b.path === st1.path && pdfsEn(DT).length === 2, 'tarjetas: "Volver a armar" el mismo pedido reemplaza SU PDF (no se suma otro)');
  ok(st1b.ok && /rearmado/.test(leer(st1b.path)) && /pedido 502/.test(leer(st2.path)), 'tarjetas: queda el rearmado y el del otro pedido intacto');

  // Rótulos.
  const DR = path.join(TMP, 'rotulos');
  const sr1 = savePdf.saveRotuloPdf(DR, '701', 'Juan Pérez', pdf('rotulo r-1'), 1, 'r-1');
  const sr2 = savePdf.saveRotuloPdf(DR, '701', 'Juan Pérez', pdf('rotulo r-2'), 1, 'r-2');
  ok(sr1.ok && sr2.ok && pdfsEn(DR).length === 2, `rótulos: dos pedidos con el mismo presupuesto y nombre → dos PDF (${pdfsEn(DR).join(' | ')})`);
  ok(sr1.ok && /rotulo r-1/.test(leer(sr1.path)) && sr2.ok && /rotulo r-2/.test(leer(sr2.path)), 'rótulos: cada PDF tiene lo de su pedido');
  savePdf.saveRotuloPdf(DR, '701', 'Juan Pérez', pdf('rotulo r-1 otra vez'), 1, 'r-1');
  ok(pdfsEn(DR).length === 2 && sr1.ok && /otra vez/.test(leer(sr1.path)), 'rótulos: el mismo pedido otra vez reemplaza su PDF');

  // busca2 (lo que hace el main con 'dobble:save-pdf-silent').
  const DD = path.join(TMP, 'dobble');
  const hayDobble = typeof savePdf.saveDobblePdf === 'function';
  ok(hayDobble, 'existe saveDobblePdf (el guardado de busca2, testeable fuera del main)');
  if (hayDobble) {
    const sd1 = savePdf.saveDobblePdf(DD, '500', 'Mundialista', pdf('mazo a'), 'uuid-a');
    const sd2 = savePdf.saveDobblePdf(DD, '500', 'Mundialista', pdf('mazo b'), 'uuid-b');
    ok(sd1.ok && sd2.ok && pdfsEn(DD).length === 2, `busca2: dos pedidos con el mismo presupuesto y mazo → dos PDF (${pdfsEn(DD).join(' | ')})`);
    ok(sd1.ok && sd1.size === pdf('mazo a').length && sd1.fileName === 'PR-500 - Mundialista (pedido uuid-a).pdf', `busca2: devuelve nombre y tamaño en disco (${sd1.fileName}, ${sd1.size} bytes)`);
    savePdf.saveDobblePdf(DD, '500', 'Mundialista', pdf('mazo a de nuevo'), 'uuid-a');
    ok(pdfsEn(DD).length === 2 && /de nuevo/.test(leer(sd1.path)) && /mazo b/.test(leer(sd2.path)), 'busca2: el mismo pedido otra vez reemplaza el suyo, el otro queda');
    const sinDir = savePdf.saveDobblePdf('', '500', 'M', pdf('x'), 'u');
    ok(sinDir.ok === false && /carpeta/.test(sinDir.error), 'busca2: sin carpeta → error, no lanza');
    const malo = savePdf.saveDobblePdf(DD, '500', 'M', Buffer.from('hola'), 'u');
    ok(malo.ok === false && !fs.existsSync(path.join(DD, 'PR-500 - M (pedido u).pdf')), 'busca2: bytes que no son PDF → error, no deja archivo');
  }

  // =====================================================================
  console.log('\n3) Manejador de rótulos de la pantalla');
  const { createRotuloIntakeHandler } = await import(pathToFileURL(path.join(ROOT, 'src', 'rotulos', 'intakeOrder.js')).href);
  const SALIDA = path.join(TMP, 'salida-rotulos');
  const handler = createRotuloIntakeHandler({
    intake: {
      getConfig: async () => ({ rotulosOutputDir: SALIDA }),
      saveRotuloPdf: async (...a) => savePdf.saveRotuloPdf(...a), // lo mismo que el main
      rotuloOrderBuilt: async () => ({ ok: true }),
    },
    qrcut: { ensureBaseCut: async () => ({ ok: true, existed: true }) },
    buildTemplate: () => ({ cutId: 'plancha1', cortes: [[[0, 0], [1, 1]]], pageWidthMm: 320, pageHeightMm: 450, markMarginMm: 10 }),
    buildPdf: async (spec) => pdf(`plancha de ${spec.text} / ${spec.color}`),
    repeatPdfPage: async (bytes) => bytes,
    markType: 0,
    getBladeOffsetMm: () => 0,
    toast: () => {},
    notify: () => {},
  });
  const pedido = { numero_presupuesto: '900', plancha_id: 'plancha1', modelo_id: 'm1', tipografia_id: 'f1', nombre: 'Ana Gómez', overrides: null, cantidad: 1 };
  const h1 = await handler({ ...pedido, id: 'w-1', color: '#111111' });
  const h2 = await handler({ ...pedido, id: 'w-2', color: '#222222' });
  ok(h1.ok && h2.ok, `los dos pedidos se arman (${h1.error || 'ok'} / ${h2.error || 'ok'})`);
  ok(h1.fileName !== h2.fileName, `cada uno con su nombre ("${h1.fileName}" / "${h2.fileName}")`);
  ok(pdfsEn(SALIDA).length === 2, `en la carpeta quedan los DOS PDF (${pdfsEn(SALIDA).join(' | ')})`);
  ok(h1.fileName && /#111111/.test(leer(path.join(SALIDA, h1.fileName))) && h2.fileName && /#222222/.test(leer(path.join(SALIDA, h2.fileName))), 'y cada uno con el color de su pedido');
  await handler({ ...pedido, id: 'w-1', color: '#333333' });
  ok(pdfsEn(SALIDA).length === 2 && /#333333/.test(leer(path.join(SALIDA, h1.fileName))), 'rearmar w-1 reemplaza su PDF (siguen siendo dos)');

  // =====================================================================
  console.log('\n4) La pantalla, el puente y el main pasan el id');
  const src = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const app = src('src/App.jsx');
  ok(/dobble\.saveSilent\(\s*outDir, order\.numero_presupuesto, order\.nombre_mazo, bytes, id,?\s*\)/.test(app), 'App.jsx (busca2) le pasa el id del pedido al guardado');
  const tar = src('src/tarjetas/intakeTarjetas.js');
  ok(/saveTarjetasPdf\([^)]*bytes, id\)/.test(tar), 'intakeTarjetas.js le pasa el id del pedido al guardado');
  const pre = src('electron/preload.cjs');
  ok(/'dobble:save-pdf-silent', \{[^}]*pedidoId[^}]*\}/.test(pre), 'preload: busca2 manda pedidoId');
  ok(/'intake:save-tarjetas-pdf', \{[^}]*pedidoId[^}]*\}/.test(pre), 'preload: tarjetas manda pedidoId');
  ok(/'intake:save-rotulo-pdf', \{[^}]*pedidoId[^}]*\}/.test(pre), 'preload: rótulos manda pedidoId');
  const mainSrc = src('electron/main.cjs');
  ok(/'dobble:save-pdf-silent'[^\n]*pedidoId[^\n]*\n\s*saveDobblePdf\([^)]*pedidoId\)/.test(mainSrc), 'main: busca2 usa saveDobblePdf con el pedidoId');
  ok(/'intake:save-tarjetas-pdf'[^\n]*pedidoId[^\n]*\n\s*saveTarjetasPdf\([^)]*pedidoId\)/.test(mainSrc), 'main: tarjetas pasa el pedidoId');
  ok(/'intake:save-rotulo-pdf'[^\n]*pedidoId[^\n]*\n\s*saveRotuloPdf\([^)]*pedidoId\)/.test(mainSrc), 'main: rótulos pasa el pedidoId');
  ok(/dobblePdfFileName\(order\.numero_presupuesto, order\.nombre_mazo, id\)/.test(src('electron/intake/service.cjs')), 'service: el pedido de catálogo (copia del PDF) también lleva el id');

  // =====================================================================
  console.log('\n5) Re-armar con otra cantidad reemplaza el PDF viejo del MISMO pedido (m5.9)');
  const DV = path.join(TMP, 'rearmar');
  fs.mkdirSync(DV, { recursive: true });
  // Vecinos que NO se pueden tocar: otro pedido del mismo presupuesto, el mismo
  // id en otra cola (rótulos) en la misma carpeta, y archivos que no son PDF.
  const vecinos = [
    'PR-1954 - Tarjetas 100u Ilustracion (pedido 502).pdf',
    'PR-1954 - Juan (pedido 501).pdf',
    'PR-1954 - Juan x3 (pedido 501).pdf',
    'PR-1955 - Tarjetas 100u Ilustracion (pedido 501).pdf',
    'PR-1954 - Tarjetas 100u Ilustracion (pedido 501).txt',
  ];
  for (const v of vecinos) fs.writeFileSync(path.join(DV, v), 'vecino');
  const v1 = T.saveTarjetasPdf(DV, '1954', 100, 'Ilustracion', false, pdf('100u'), 501);
  const v2 = T.saveTarjetasPdf(DV, '1954', 250, 'Ilustracion', false, pdf('250u'), 501);
  ok(v2.ok && !fs.existsSync(v1.path) && fs.existsSync(v2.path), `tarjetas: el de 100u se reemplazó por el de 250u (${(v2.reemplazados || []).join(' | ')})`);
  const v3 = T.saveTarjetasPdf(DV, '1954', 250, 'Laminado brillo', true, pdf('otro papel'), 501);
  ok(v3.ok && !fs.existsSync(v2.path) && fs.existsSync(v3.path), 'tarjetas: con otro papel también se reemplaza');
  ok(vecinos.every((v) => fs.existsSync(path.join(DV, v)) && fs.readFileSync(path.join(DV, v), 'utf8') === 'vecino'), 'tarjetas: otros pedidos, otras colas y otros archivos quedan intactos');
  const w1 = savePdf.saveRotuloPdf(DV, '1954', 'Juan', pdf('x3 nuevo'), 5, 501);
  ok(w1.ok && w1.fileName === 'PR-1954 - Juan x5 (pedido 501).pdf' && !fs.existsSync(path.join(DV, 'PR-1954 - Juan x3 (pedido 501).pdf')) && !fs.existsSync(path.join(DV, 'PR-1954 - Juan (pedido 501).pdf')), `rótulos: el x3 y el de 1 plancha del mismo pedido se reemplazaron (${(w1.reemplazados || []).join(' | ')})`);
  ok(fs.existsSync(path.join(DV, 'PR-1954 - Tarjetas 100u Ilustracion (pedido 502).pdf')) && fs.existsSync(v3.path), 'rótulos: no toca las tarjetas (aunque tengan el mismo id y presupuesto)');
  fs.writeFileSync(path.join(DV, 'PR-1954 - Pedro x2 (pedido 501).pdf'), 'otro nombre');
  savePdf.saveRotuloPdf(DV, '1954', 'Juan', pdf('x5 otra vez'), 5, 501);
  ok(fs.existsSync(path.join(DV, 'PR-1954 - Pedro x2 (pedido 501).pdf')), 'rótulos: solo nombres exactos del pedido (otro nombre de cliente queda)');
  const sinId = savePdf.saveRotuloPdf(DV, '1954', 'Juan', pdf('sin id'), 1);
  ok(sinId.ok && fs.existsSync(path.join(DV, 'PR-1954 - Juan x5 (pedido 501).pdf')), 'sin id de pedido no se borra nada');

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* da igual */ }
  console.log(`\nNOMBRES DE PEDIDOS: ${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('FALLO:', e); process.exit(1); });
