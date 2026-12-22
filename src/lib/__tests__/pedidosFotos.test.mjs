// Pedidos de FOTOS de la web, armados del lado de la pantalla
// (src/intake/intakeFotos.js), con el armador real (buildOrderJobs) y todo lo de
// afuera falso (sin red, sin disco, sin pestañas de verdad). Cubre la auditoría
// v0.1.242:
//   M5.2  un pedido de ~50 fotos de un tamaño: el .pljob pasaba el tope de texto
//         de JavaScript y guardar fallaba SIEMPRE → ahora sale en partes;
//   Extra dos pedidos con el mismo presupuesto no se pisan los archivos
//         (" (pedido <id>)" en el nombre); el mismo pedido da el mismo nombre;
//   M5.7  si no se puede dejar el corte base o hacer el PDF, el pedido NO se
//         marca hecho: queda con su motivo ([CORTE] / [PDF]) y se reintenta;
//   M5.4  modo "abrir": un pedido incompleto que se reintenta no vuelve a abrir
//         las hojas que ya están abiertas.
// Correr: node src/lib/__tests__/pedidosFotos.test.mjs

import { register } from 'node:module';

// buildOrderJob usa la pantalla (canvas, caras): se reemplaza la lectura de
// fotos. Cada foto sale con un dataUrl de 13 millones de letras (lo que pesa una
// foto de celular de 3000 px pasada a PNG), el MISMO texto para todas (así el
// test no ocupa 650 MB de memoria; al guardarlas sí se escriben todas).
const FOTO_CHARS = 13 * 1000 * 1000;
const STUB_IMAGES = `
const GRANDE = 'data:image/png;base64,' + 'A'.repeat(${FOTO_CHARS});
let n = 0;
export async function readAnyFileToImage(file) {
  const t = await file.text();
  if (t === 'rota') throw new Error('Imagen inválida');
  const chica = t.startsWith('chica');
  return { id: 'img' + (++n), name: file.name, dataUrl: chica ? 'data:image/png;base64,QQ==' : GRANDE,
    width: 3000, height: 2000, faces: [] };
}`;
const STUB_ROTATE = `
export const rotateFaces90CW = (f) => f;
export async function rotateImageDataUrl90CW(u) { return { dataUrl: u, width: 2000, height: 3000 }; }`;
const url = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
register(url(`
export async function resolve(spec, ctx, next) {
  if (spec.endsWith('/lib/images.js')) return { url: ${JSON.stringify(url(STUB_IMAGES))}, shortCircuit: true };
  if (spec.endsWith('/lib/imageRotate.js')) return { url: ${JSON.stringify(url(STUB_ROTATE))}, shortCircuit: true };
  return next(spec, ctx);
}`));

const { buildOrderJobs } = await import('../../intake/buildOrderJob.js');
const {
  createFotosIntakeHandler, partirSpecPorPeso, MAX_CHARS_PARTE, sufijoPedido, nombreArchivoSeguro,
} = await import('../../intake/intakeFotos.js');

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

// Plancha 10×15 como la oficial: 2 fotos por hoja.
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const F10x15 = {
  id: 't-fotos-10x15', catalogoId: 'fotos-10x15', name: 'fotos-10x15', oficial: true,
  celdas: [{ x: 29, y: 45, w: 152, h: 102 }, { x: 29, y: 150, w: 152, h: 102 }],
  cortes: [rect(30, 46, 150, 100), rect(30, 151, 150, 100)],
  pageWidthMm: 325, pageHeightMm: 475, markMarginMm: 10,
};

const pedido = (id, numero, nFotos, extra = {}) => ({
  id, numero_presupuesto: numero,
  items: [{ tamano: { tipo: 'preset', id: 'fotos-10x15', label: '10x15' },
    fotos: Array.from({ length: nFotos }, (_, i) => ({ path: `p/${id}/${i}.jpg`, localPath: extra.chicas ? `chica${i}` : `foto${i}`, nombre: `${i}.jpg`, copias: 1 })) },
  ...(extra.items || [])],
});

// Lo de afuera, falso. `guardar` hace lo MISMO que el main (jobs:save-to-path):
// JSON.stringify del trabajo entero (sin escribirlo a disco).
function crear({ modo = 'carpeta', ensure, pdf, savePdf, qrCfg = { qrSizeMm: 8, qrBottomMm: 5, qrCentered: true }, maxCharsParte } = {}) {
  const r = { built: [], guardados: [], pdfs: [], cortes: [], toasts: [], tabs: [], abiertas: new Set(), jobs: 0 };
  const handler = createFotosIntakeHandler({
    intake: {
      getConfig: async () => ({ modoEntrega: modo, outputDir: 'C:/Salida/' }),
      readFile: async (p) => new TextEncoder().encode(p),
      fuenteFoto: async () => ({ ok: false }),
      savePhotoPdf: savePdf || (async (filePath, bytes) => { r.pdfs.push({ filePath, n: bytes.length }); return { ok: true }; }),
      orderBuilt: async (p) => { r.built.push(p); return { ok: true }; },
    },
    qrcut: {
      getConfig: async () => qrCfg,
      ensureBaseCut: ensure || (async (a) => { r.cortes.push(a); return { ok: true }; }),
    },
    jobs: {
      saveToPath: async (filePath, payload) => {
        try {
          const json = JSON.stringify({ ...payload, savedAt: 'x' });
          r.guardados.push({ filePath, chars: json.length, payload });
          return { ok: true, bytes: json.length };
        } catch (err) {
          r.guardados.push({ filePath, error: err.message });
          return { ok: false, error: err.message };
        }
      },
    },
    saveJobToDisk: async () => { r.jobs += 1; return { ok: true, job: { id: `job${r.jobs}` } }; },
    openInTab: (tpl, opts) => { const id = `tab${r.tabs.length + 1}`; r.tabs.push({ id, name: opts.name, opts }); r.abiertas.add(id); return id; },
    tabAbierta: (id) => r.abiertas.has(id),
    buildOrderJobs,
    getTemplates: () => [F10x15],
    buildPdf: pdf || (async () => new TextEncoder().encode('%PDF-1.7 hoja')),
    cutForPaper: (tpl, cortes) => ({ cortes, pageWidthMm: tpl.pageWidthMm, pageHeightMm: tpl.pageHeightMm }),
    plotterMarkType: () => 0,
    getBladeOffsetMm: () => 0,
    toast: (t) => r.toasts.push(t),
    notify: () => {},
    log: () => {},
    ...(maxCharsParte ? { maxCharsParte } : {}),
  });
  return { handler, r };
}

// ---------------------------------------------------------------------------
console.log('\n1) M5.2: pedido de 50 fotos de un tamaño');
{
  // El problema, tal cual estaba: UNA hoja con las 50 fotos no entra en un texto.
  const { specs } = await buildOrderJobs(pedido('g1', '900', 50), { templates: [F10x15], readFileBytes: async (p) => new TextEncoder().encode(p) });
  let antes = null;
  try { JSON.stringify({ ...specs[0], savedAt: 'x' }); antes = 'se pudo'; } catch (err) { antes = err.message; }
  ok(specs.length === 1 && /Invalid string length/.test(antes), `antes: una sola hoja de 50 fotos → guardar falla siempre ("${antes}")`);

  const { handler, r } = crear();
  const res = await handler(pedido('g1', '900', 50));
  const errores = r.guardados.filter((g) => g.error);
  ok(errores.length === 0, `ahora: ningún guardado falla (${errores.map((e) => e.error).join(' | ') || 'ninguno'})`);
  ok(r.guardados.length >= 2 && r.guardados.length === res.partes, `se guardó en ${r.guardados.length} partes`);
  ok(r.guardados.every((g) => g.chars < 512 * 1000 * 1000), `cada parte entra en un texto (la más grande: ${Math.max(...r.guardados.map((g) => g.chars)).toLocaleString('es-AR')} letras)`);
  const usadas = r.guardados.flatMap((g) => g.payload.assignmentsFront.filter(Boolean).map((id) => g.payload.images.find((im) => im.id === id)?.name));
  ok(usadas.length === 50 && new Set(usadas).size === 50, 'entre todas las partes están las 50 fotos, una vez cada una');
  ok(r.guardados.every((g) => g.payload.images.every((im) => g.payload.assignmentsFront.includes(im.id))), 'cada parte lleva SOLO las fotos que usa');
  ok(r.guardados.every((g) => g.payload.minPages * 2 === g.payload.assignmentsFront.length), 'cada parte con sus páginas enteras');
  const n = r.guardados.length;
  ok(r.guardados.every((g, i) => g.filePath === `C:/Salida/Pedidos/P-900-fotos (parte ${i + 1} de ${n}) (pedido g1).pljob`), `nombres: "${r.guardados[0].filePath}"…`);
  ok(r.pdfs.length === n && r.pdfs.every((p, i) => p.filePath === `C:/Salida/P-900-fotos (parte ${i + 1} de ${n}) (pedido g1).pdf`), 'un PDF listo para imprimir por parte, con el mismo nombre');
  ok(r.cortes.length === 1 && r.cortes[0].planchaId === 'fotos-10x15', 'el corte base de la plancha se asegura una vez');
  ok(res.ok && r.built.at(-1).ok === true && r.built.at(-1).built === n && r.built.at(-1).delivered === n, 'el pedido se da por armado (se marca en la web)');
  ok(/en \d+ partes/.test(r.toasts.at(-1).text), `el cartel lo dice: "${r.toasts.at(-1).text}"`);

  // Un pedido normal (pocas fotos) sale igual que siempre: una sola hoja.
  const c = crear();
  await c.handler(pedido('g2', '901', 6));
  ok(c.r.guardados.length === 1 && c.r.guardados[0].filePath === 'C:/Salida/Pedidos/P-901-fotos (pedido g2).pljob', `pedido chico: un solo archivo ("${c.r.guardados[0].filePath}")`);
}

console.log('\n1b) Partir por peso (cuentas)');
{
  const tpl = { celdas: [{}, {}] };
  const img = (id, chars) => ({ id, name: id, dataUrl: 'x'.repeat(chars) });
  const spec = { name: 'S', template: tpl, images: [img('a', 100), img('b', 100), img('c', 100)], assignmentsFront: ['a', 'a', 'a', 'b', 'c', 'c'], assignmentsBack: [], minPages: 3 };
  const partes = partirSpecPorPeso(spec, 4096 * 2 + 250);
  ok(partes.length === 2 && partes[0].images.map((i) => i.id).join() === 'a,b' && partes[1].images.map((i) => i.id).join() === 'c', 'las páginas se juntan hasta el tope; la foto repetida cuenta una vez');
  ok(partes[1].assignmentsFront.join() === 'c,c' && partes[1].minPages === 1 && partes[0].minPages === 2, 'cada parte con sus casilleros y sus páginas');
  ok(partirSpecPorPeso(spec, 1e9).length === 1 && partirSpecPorPeso(spec, 1e9)[0] === spec, 'si entra, no se toca');
  ok(partirSpecPorPeso({ ...spec, assignmentsFront: ['a', 'b'] }, 10).length === 1, 'una sola página no se parte (aunque pese más)');
  ok(MAX_CHARS_PARTE < 512 * 1000 * 1000, 'el tope deja margen bajo el límite de JavaScript');
}

// ---------------------------------------------------------------------------
console.log('\n2) Dos pedidos con el mismo presupuesto no se pisan');
{
  const { handler, r } = crear();
  await handler(pedido('501', '1954', 2, { chicas: true }));
  await handler(pedido('502', '1954', 2, { chicas: true }));
  const [a, b] = r.guardados;
  ok(a.filePath !== b.filePath, `otro pedido → otro .pljob ("${a.filePath}" / "${b.filePath}")`);
  ok(r.pdfs[0].filePath !== r.pdfs[1].filePath && /\(pedido 501\)\.pdf$/.test(r.pdfs[0].filePath), 'y otro PDF');
  ok(a.payload.name === 'P-1954-fotos (pedido 501)', `el nombre de la hoja también lo lleva ("${a.payload.name}")`);
  await handler(pedido('501', '1954', 2, { chicas: true }));
  ok(r.guardados[2].filePath === a.filePath && r.pdfs[2].filePath === r.pdfs[0].filePath, 'el mismo pedido otra vez → el mismo archivo (se reemplaza)');
  ok(sufijoPedido('a/b:c') === ' (pedido a_b_c)' && sufijoPedido(null) === '', 'ids con caracteres prohibidos: se sanean');
  const largo = nombreArchivoSeguro('N'.repeat(300), '(pedido 123456)');
  ok(largo.length <= 120 && largo.endsWith(' (pedido 123456)'), 'nombre larguísimo: se corta el nombre, nunca el id');
  // Dos tamaños: cada hoja con su tamaño y el pedido.
  const c = crear();
  await c.handler({ id: '77', numero_presupuesto: '5', items: [
    { tamano: { tipo: 'preset', id: 'fotos-10x15', label: '10x15' }, fotos: [{ path: 'a', localPath: 'chica', nombre: 'a.jpg' }] },
    { tamano: { tipo: 'custom', wmm: 50, hmm: 50, label: '5x5' }, fotos: [{ path: 'b', localPath: 'chica', nombre: 'b.jpg' }] },
  ] });
  ok(c.r.guardados.map((g) => g.payload.name).join(' | ') === 'P-5-fotos 10x15 (pedido 77) | P-5-fotos 5x5 (pedido 77)', `varios tamaños: ${c.r.guardados.map((g) => g.payload.name).join(' | ')}`);
}

// ---------------------------------------------------------------------------
console.log('\n3) M5.7: sin corte base o sin PDF, el pedido no se da por hecho');
{
  const casos = [
    ['corte base {ok:false}', { ensure: async () => ({ ok: false, error: 'No hay carpeta de cortes configurada.' }) }, 'CORTE', /carpeta de cortes/],
    ['corte base que tira error', { ensure: async () => { throw new Error('disco lleno'); } }, 'CORTE', /disco lleno/],
    ['corte base sin respuesta', { ensure: async () => undefined }, 'CORTE', /sin respuesta/],
    ['el PDF no se puede hacer', { pdf: async () => { throw new Error('foto ilegible'); } }, 'PDF', /foto ilegible/],
    ['el PDF no se puede guardar', { savePdf: async () => ({ ok: false, error: 'PDF guardado incompleto' }) }, 'PDF', /incompleto/],
    ['sin la config del corte QR', { qrCfg: null }, 'PDF', /configuración del corte por QR/],
  ];
  for (const [que, opts, code, re] of casos) {
    const { handler, r } = crear(opts);
    const res = await handler(pedido('c1', '300', 2, { chicas: true }));
    const conf = r.built.at(-1);
    ok(!res.ok && conf.ok === false && conf.error.startsWith(`[${code}] `) && re.test(conf.error), `${que} → no se marca, motivo ${code} (${conf.error})`);
    ok(r.toasts.at(-1).kind === 'error' && /INCOMPLETO/.test(r.toasts.at(-1).text), `${que} → cartel de pedido incompleto`);
  }
  // En modo abrir también: el corte base es el del QR de la hoja.
  const { handler, r } = crear({ modo: 'abrir', ensure: async () => ({ ok: false, error: 'sin carpeta' }) });
  await handler(pedido('c2', '301', 2, { chicas: true }));
  ok(r.built.at(-1).ok === false && /^\[CORTE\]/.test(r.built.at(-1).error) && r.tabs.length === 1, 'modo abrir: abre la hoja pero no da el pedido por hecho ([CORTE])');
  // Arreglado: sale bien.
  const bien = crear();
  await bien.handler(pedido('c3', '302', 2, { chicas: true }));
  ok(bien.r.built.at(-1).ok === true, 'con corte y PDF → se marca hecho');
}

// ---------------------------------------------------------------------------
console.log('\n4) M5.4: modo "abrir", pedido incompleto que se reintenta');
{
  const { handler, r } = crear({ modo: 'abrir' });
  // Dos tamaños: el 2do no tiene plantilla → incompleto (se reintenta solo).
  const incompleto = () => ({ id: 'ab1', numero_presupuesto: '400', items: [
    { tamano: { tipo: 'preset', id: 'fotos-10x15', label: '10x15' }, fotos: [{ path: 'a', localPath: 'chica', nombre: 'a.jpg' }] },
    { tamano: { tipo: 'preset', id: 'polaroid-no-existe', label: 'Polaroid' }, fotos: [{ path: 'b', localPath: 'chica', nombre: 'b.jpg' }] },
  ] });
  await handler(incompleto());
  ok(r.tabs.length === 1 && r.built.at(-1).ok === false, '1er intento: abre la hoja que se pudo armar, el pedido queda incompleto');
  await handler(incompleto());
  await handler(incompleto());
  ok(r.tabs.length === 1, `reintentos: NO se vuelve a abrir (pestañas abiertas: ${r.tabs.length})`);
  ok(r.jobs === 1, `…ni se guarda otra copia en Trabajos (${r.jobs})`);
  ok(r.built.at(-1).ok === false && r.built.at(-1).delivered === 1, '…y el pedido sigue incompleto (falta el otro tamaño)');
  ok(/ya estaban abiertas/.test(r.toasts.at(-1).text), `el cartel lo dice: "${r.toasts.at(-1).text}"`);
  // Si Mariano cerró la pestaña, el reintento la vuelve a abrir.
  r.abiertas.clear();
  await handler(incompleto());
  ok(r.tabs.length === 2, 'si la pestaña se cerró, el reintento la abre de nuevo');
  // Si la hoja cambió (ahora entra una foto que antes no), se abre la nueva.
  const otra = incompleto();
  otra.items[0].fotos.push({ path: 'c', localPath: 'chica2', nombre: 'c.jpg' });
  await handler(otra);
  ok(r.tabs.length === 3, 'si la hoja cambió, se abre la nueva');
  // Pedido que dejó de venir / se marcó: se olvida (otro intento abriría de nuevo).
  handler.ordenesIdas(['ab1']);
  await handler(otra);
  ok(r.tabs.length === 4, 'pedido olvidado (ya no viene) → se trata como nuevo');
  // Otro pedido con el mismo presupuesto: su propia pestaña.
  await handler({ ...otra, id: 'ab2' });
  ok(r.tabs.length === 5 && r.tabs.at(-1).name === 'P-400-fotos 10x15 (pedido ab2)', `otro pedido → su pestaña ("${r.tabs.at(-1).name}")`);
}

console.log(`\nPEDIDOS DE FOTOS: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
