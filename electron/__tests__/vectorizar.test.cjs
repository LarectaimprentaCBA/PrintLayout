// Herramienta "Vectorizar" de punta a punta contra el MOTOR REAL (Python +
// potrace), manejado por electron/vectorizar.cjs igual que lo hace la app.
// Dibuja una imagen de prueba (fondo blanco, disco rojo, rectángulo azul y una
// línea negra finita, con ruido como el de un JPG) y cubre:
//   1) cargar → encuentra los colores, con sus áreas;
//   2) trazar → una capa por color, áreas que cierran, la línea fina NO se pierde;
//   3) UNIR dos colores → una capa menos; QUITAR el fondo → transparente;
//   4) cambiar un color no vuelve a trazar (instantáneo) y sale en el archivo;
//   5) guardar SVG y PDF: vectores de verdad, a la medida pedida en mm;
//   6) lo que va a la hoja en blanco: PDF + PNG con transparencia;
//   7) pedidos mal armados dan error claro (no cuelgan el motor);
//   8) cancelar a mitad de una carga corta el pedido; cerrar borra lo temporal;
//   9) si a la instalación le falta el motor, lo dice (no revienta);
//  10) una PC que no puede usar la IA vectoriza igual, sin ella.
// Sin IA (tarda y depende de la placa); la IA se prueba aparte abajo, y si la
// PC no puede se acepta que siga sin ella.
// Correr:  node electron/__tests__/vectorizar.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { crearVectorizar } = require('../vectorizar.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg + (extra ? '  ' + extra : '')); } };

// PL_PIEZAS=<carpeta> prueba las piezas de OTRA copia (por ejemplo la carpeta
// "resources" de un instalador recién armado) en vez de las del repo.
const RAIZ = process.env.PL_PIEZAS || path.join(__dirname, '..', '..');
const PYTHON = path.join(RAIZ, 'python-runtime', 'python.exe');
const PYDIR = path.join(RAIZ, 'python');
const TOOLS = path.join(RAIZ, 'vectorizar-tools');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-vectorizar-test-'));

// ---- imagen de prueba (PNG armado a mano, sin dependencias) ----
function png(w, h, pixel, conAlpha = false) {
  const n = conAlpha ? 4 : 3;
  const crudo = Buffer.alloc((w * n + 1) * h);
  for (let y = 0; y < h; y++) {
    crudo[y * (w * n + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const c = pixel(x, y);
      for (let k = 0; k < n; k++) crudo[y * (w * n + 1) + 1 + x * n + k] = c[k];
    }
  }
  const trozo = (tipo, datos) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
    const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(cuerpo) >>> 0);
    return Buffer.concat([len, cuerpo, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = conAlpha ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', ihdr), trozo('IDAT', zlib.deflateSync(crudo)), trozo('IEND', Buffer.alloc(0)),
  ]);
}
// ruido parejo y repetible (±3), como el de un JPG
let semilla = 12345;
const ruido = () => { semilla = (semilla * 1103515245 + 12345) & 0x7fffffff; return (semilla % 7) - 3; };
const W = 400, H = 300;
const DISCO = { cx: 120, cy: 150, r: 70 };        // rojo
const RECT = { x0: 240, y0: 60, x1: 360, y1: 200 }; // azul
const LINEA = { y0: 250, y1: 252, x0: 30, x1: 370 }; // negra, 2 px de alto
function pixelPrueba(x, y) {
  let c = [255, 255, 255];
  if (Math.hypot(x - DISCO.cx, y - DISCO.cy) <= DISCO.r) c = [220, 30, 40];
  else if (x >= RECT.x0 && x < RECT.x1 && y >= RECT.y0 && y < RECT.y1) c = [30, 80, 200];
  else if (y >= LINEA.y0 && y < LINEA.y1 && x >= LINEA.x0 && x < LINEA.x1) c = [10, 10, 10];
  return c.map((v) => Math.max(0, Math.min(255, v + ruido())));
}
const IMAGEN = png(W, H, pixelPrueba);
const AREA = {
  rojo: (Math.PI * DISCO.r * DISCO.r) / (W * H),
  azul: ((RECT.x1 - RECT.x0) * (RECT.y1 - RECT.y0)) / (W * H),
};

const cerca = (hex, [r, g, b], tol = 40) => {
  const m = /^#(..)(..)(..)$/.exec(hex || '');
  return !!m && Math.abs(parseInt(m[1], 16) - r) <= tol && Math.abs(parseInt(m[2], 16) - g) <= tol && Math.abs(parseInt(m[3], 16) - b) <= tol;
};
const capas = (svg) => (svg.match(/data-g="/g) || []).length;

(async () => {
  const vc = await import('../../src/lib/vectorColors.js');
  if (!fs.existsSync(PYTHON) || !fs.existsSync(path.join(TOOLS, 'potrace', 'potrace.exe'))) {
    console.log('  (sin python-runtime o vectorizar-tools en este checkout: correr scripts/setup-python.ps1 y scripts/setup-vectorizar.ps1)');
    process.exit(1);
  }

  // 9) instalación sin motor
  {
    const roto = crearVectorizar({ pythonBin: PYTHON, pythonDir: PYDIR, toolsDir: path.join(TMP, 'no-existe'), tmpBase: TMP });
    ok(roto.disponible().ok === false, 'sin las herramientas: disponible() dice que no');
    const r = await roto.cargar({ bytes: IMAGEN, mejorar: false });
    ok(r.ok === false && /falta el motor/i.test(r.error || ''), 'sin las herramientas: cargar avisa en claro', r.error);
    ok(roto.abierto() === false, 'sin las herramientas: no deja ningún proceso abierto');
  }

  const v = crearVectorizar({ pythonBin: PYTHON, pythonDir: PYDIR, toolsDir: TOOLS, tmpBase: TMP });
  ok(v.disponible().ok === true, 'instalación completa: disponible');

  // 7) trazar sin imagen
  {
    const r = await v.trazar({ grupos: [{ ids: [0] }] });
    ok(r.ok === false && /ninguna imagen/i.test(r.error || ''), 'trazar sin imagen cargada → error claro', r.error);
  }

  // 1) cargar
  const etapas = new Set();
  const c = await v.cargar({ bytes: IMAGEN, mejorar: false }, (p) => etapas.add(p.etapa));
  ok(c.ok === true, 'cargar: ok', c.error);
  if (!c.ok) { console.log(`\n${pass} OK, ${fail + 1} fallas`); v.cerrar(); process.exit(1); }
  ok(c.srcW === W && c.srcH === H, 'cargar: recuerda el tamaño original');
  ok(c.w > W && Math.abs(c.w / c.h - W / H) < 0.01, 'cargar: agranda la imagen chica sin deformarla', `${c.w}x${c.h}`);
  ok(c.mejora === 'no', 'cargar: sin IA cuando no se pide');
  ok(c.transparente === false, 'cargar: imagen sin transparencia');
  ok(Array.isArray(c.finos) && c.finos.length >= 4 && c.finos.length <= 40, 'cargar: encuentra los colores', `${c.finos?.length}`);
  ok(c.finos.every((f) => f.lab.length === 3 && /^#[0-9a-f]{6}$/.test(f.hex) && f.peso > 0 && f.px >= 0), 'cargar: cada color con Lab, hex, peso y área');
  ok(etapas.has('analizar'), 'cargar: avisa el avance');

  // 2) trazar
  // Igual que la pantalla: agrupar, trazar, y si algún color quedó sin área
  // (era solo borde) sumarlo a su vecino y trazar de nuevo.
  let grupos = vc.agruparAuto(c.finos, { minPx: c.minPx });
  let t = await v.trazar({ grupos: vc.paraMotor(grupos, c.finos) });
  ok(t.ok === true, 'trazar: ok', t.error);
  const limpios = vc.absorberVacios(grupos, t.grupos.map((g) => g.px), c.finos, c.minPx / 4);
  if (limpios !== grupos) { grupos = limpios; t = await v.trazar({ grupos: vc.paraMotor(grupos, c.finos) }); }
  ok(grupos.length === 4, 'colores de arranque: 4 (blanco, rojo, azul, negro)', `${grupos.length}: ${grupos.map((g) => vc.hexDe(g, c.finos)).join(' ')}`);
  ok(limpios === vc.agruparAuto(c.finos, { minPx: c.minPx }) || vc.agruparAuto(c.finos, { minPx: c.minPx }).length === 4, 'agrandar sin IA no inventa colores en los bordes (rebote del filtro)', `${vc.agruparAuto(c.finos, { minPx: c.minPx }).length} colores antes de limpiar`);
  ok(capas(t.svg) === 4 && t.colores === 4, 'trazar: una capa por color', `${capas(t.svg)}`);
  const total = c.w * c.h;
  const iRojo = t.grupos.findIndex((g) => cerca(g.hex, [220, 30, 40]));
  const iAzul = t.grupos.findIndex((g) => cerca(g.hex, [30, 80, 200]));
  const iNegro = t.grupos.findIndex((g) => cerca(g.hex, [10, 10, 10], 50));
  const iBlanco = t.grupos.findIndex((g) => g.hex === '#ffffff');
  ok(iRojo >= 0 && iAzul >= 0 && iNegro >= 0, 'trazar: están el rojo, el azul y el negro', t.grupos.map((g) => g.hex).join(' '));
  ok(iBlanco >= 0, 'trazar: el fondo casi blanco sale blanco puro (#ffffff)', t.grupos.map((g) => g.hex).join(' '));
  ok(Math.abs(t.grupos[iRojo].px / total - AREA.rojo) < 0.01, 'trazar: el área del disco rojo cierra', `${(t.grupos[iRojo].px / total).toFixed(4)} vs ${AREA.rojo.toFixed(4)}`);
  ok(Math.abs(t.grupos[iAzul].px / total - AREA.azul) < 0.01, 'trazar: el área del rectángulo azul cierra', `${(t.grupos[iAzul].px / total).toFixed(4)} vs ${AREA.azul.toFixed(4)}`);
  const areaLinea = ((LINEA.x1 - LINEA.x0) * (LINEA.y1 - LINEA.y0)) / (W * H);
  ok(t.grupos[iNegro].px / total > areaLinea * 0.6 && t.grupos[iNegro].px / total < areaLinea * 1.6, 'trazar: la línea fina (2 px) NO se pierde ni engorda', `${(t.grupos[iNegro].px / total).toFixed(5)} vs ${areaLinea.toFixed(5)}`);
  ok(t.grupos.reduce((s, g) => s + g.px, 0) === total, 'trazar: las áreas suman toda la imagen');
  ok(/<svg[^>]+viewBox="0 0 \d+ \d+"/.test(t.svg) && t.svg.includes('<path'), 'trazar: devuelve un SVG con curvas');
  ok(t.svg.indexOf('<rect data-g=') > 0 && t.svg.indexOf('<rect data-g=') < t.svg.indexOf('<g data-g='), 'trazar: el fondo va abajo de todo, entero');

  // 3) unir y quitar
  const unidos = vc.unir(grupos, [grupos.findIndex((g) => cerca(vc.hexDe(g, c.finos), [220, 30, 40])), grupos.findIndex((g) => cerca(vc.hexDe(g, c.finos), [30, 80, 200]))], c.finos);
  const u = await v.trazar({ grupos: vc.paraMotor(unidos, c.finos) });
  ok(u.ok && capas(u.svg) === 3, 'unir rojo + azul: una capa menos', `${capas(u.svg)}`);
  // El rectángulo azul (14 %) es más grande que el disco rojo (12,8 %): manda el azul.
  const iUnido = u.grupos.findIndex((g) => cerca(g.hex, [30, 80, 200]));
  ok(iUnido >= 0 && !u.grupos.some((g) => cerca(g.hex, [220, 30, 40])) && Math.abs(u.grupos[iUnido].px / total - (AREA.rojo + AREA.azul)) < 0.015, 'unir: el color unido ocupa las dos zonas y toma el color del más grande', u.grupos.map((g) => `${g.hex}:${(g.px / total).toFixed(3)}`).join(' '));

  const sinFondo = vc.ocultar(grupos, [grupos.findIndex((g) => vc.hexDe(g, c.finos) === '#ffffff')]);
  const q = await v.trazar({ grupos: vc.paraMotor(sinFondo, c.finos) });
  ok(q.ok && capas(q.svg) === 3 && !q.svg.includes('<rect'), 'quitar el fondo: queda transparente (sin el rectángulo de fondo)', `${capas(q.svg)}`);
  ok(q.grupos.length === 4, 'quitar: la lista de colores sigue entera (para poder restaurarlo)');

  // 4) cambiar un color: no vuelve a trazar
  const pintados = vc.pintar(sinFondo, sinFondo.findIndex((g) => cerca(vc.hexDe(g, c.finos), [30, 80, 200])), '#00aa55');
  let avisos = 0;
  const t0 = Date.now();
  const p = await v.trazar({ grupos: vc.paraMotor(pintados, c.finos) }, () => { avisos++; });
  ok(p.ok && p.svg.includes('fill="#00aa55"') && !/fill="#1e50c8"/i.test(p.svg), 'cambiar color: sale el color nuevo');
  ok(avisos === 0 && Date.now() - t0 < 1500, 'cambiar color: no vuelve a trazar (instantáneo)', `${Date.now() - t0} ms, avisos ${avisos}`);
  ok(p.svg.replace(/fill="#[0-9a-f]{6}"/g, '') === q.svg.replace(/fill="#[0-9a-f]{6}"/g, ''), 'cambiar color: las formas son exactamente las mismas');

  // 7) pedidos mal armados
  {
    const r1 = await v.trazar({ grupos: [] });
    ok(r1.ok === false, 'trazar sin grupos → error (no cuelga)', r1.error);
    const r2 = await v.trazar({ grupos: [{ ids: [0] }, { ids: [0] }] });
    ok(r2.ok === false && /dos grupos/i.test(r2.error || ''), 'un color en dos grupos → error claro', r2.error);
    const r3 = await v.trazar({ grupos: [{ ids: [] }] });
    ok(r3.ok === false, 'grupo vacío → error', r3.error);
    const r4 = await v.trazar({ grupos: [{ ids: [0], hex: 'javascript:alert(1)' }] });
    ok(r4.ok === true && !r4.svg.includes('javascript'), 'color inválido → se ignora (usa el suyo)');
    const r5 = await v.trazar({ grupos: vc.paraMotor(pintados, c.finos) });
    ok(r5.ok === true && capas(r5.svg) === 3, 'después de los errores el motor sigue andando');
  }

  // 5) guardar
  const destinoSvg = path.join(TMP, 'salida ñandú', 'dibujo.svg');
  const gs = await v.guardar({ tipo: 'svg', destino: destinoSvg, mm: { w: 120 } });
  ok(gs.ok === true && fs.existsSync(destinoSvg), 'guardar SVG: ok (carpeta con ñ y espacios)', gs.error);
  const svgArchivo = fs.existsSync(destinoSvg) ? fs.readFileSync(destinoSvg, 'utf8') : '';
  ok(!svgArchivo.includes('data-g'), 'guardar SVG: archivo limpio (sin marcas internas)');
  ok(/width="120\.00mm" height="90\.00mm"/.test(svgArchivo), 'guardar SVG: a la medida pedida (120 mm de ancho, alto proporcional)', (svgArchivo.match(/<svg[^>]+>/) || [''])[0]);
  ok(svgArchivo.includes('fill="#00aa55"'), 'guardar SVG: con el color cambiado');
  const destinoPdf = path.join(TMP, 'salida ñandú', 'dibujo.pdf');
  const gp = await v.guardar({ tipo: 'pdf', destino: destinoPdf, mm: { w: 120 } });
  ok(gp.ok === true && fs.existsSync(destinoPdf), 'guardar PDF: ok', gp.error);
  if (fs.existsSync(destinoPdf)) {
    const info = JSON.parse(execFileSync(PYTHON, ['-I', '-c', [
      'import sys, json, fitz',
      'd = fitz.open(sys.argv[1]); p = d[0]',
      'print(json.dumps({"paginas": len(d), "w": p.rect.width, "h": p.rect.height, "imagenes": len(p.get_images()), "dibujos": len(p.get_drawings())}))',
    ].join('\n'), destinoPdf], { encoding: 'utf8' }));
    ok(info.paginas === 1 && info.imagenes === 0 && info.dibujos >= 3, 'guardar PDF: son vectores de verdad (ninguna foto adentro)', JSON.stringify(info));
    const mm = (pt) => (pt * 25.4) / 72;
    ok(Math.abs(mm(info.w) - 120) < 0.2 && Math.abs(mm(info.h) - 90) < 0.2, 'guardar PDF: la página mide lo pedido (120 × 90 mm)', `${mm(info.w).toFixed(2)} x ${mm(info.h).toFixed(2)}`);
  }
  ok(fs.readdirSync(TMP).filter((n) => n.startsWith('pl-vectorizar-')).every((d) => !fs.existsSync(path.join(TMP, d, 'salida.pdf'))), 'guardar: no deja copias en la carpeta temporal');

  // 6) hoja en blanco
  const h = await v.paraHoja({ mm: { w: 80 }, lado: 1200 });
  ok(h.ok === true, 'hoja en blanco: ok', h.error);
  if (h.ok) {
    const pngBytes = Buffer.from(h.pngBase64, 'base64');
    ok(pngBytes.subarray(1, 4).toString('ascii') === 'PNG' && pngBytes[25] === 6, 'hoja en blanco: la vista es un PNG con transparencia');
    ok(Math.max(pngBytes.readUInt32BE(16), pngBytes.readUInt32BE(20)) === 1200, 'hoja en blanco: la vista al tamaño pedido', `${pngBytes.readUInt32BE(16)}x${pngBytes.readUInt32BE(20)}`);
    ok(Buffer.from(h.pdfBase64, 'base64').subarray(0, 5).toString('ascii') === '%PDF-', 'hoja en blanco: trae el PDF en vectores');
    ok(Math.abs(h.mm.w - 80) < 0.01 && Math.abs(h.mm.h - 60) < 0.01, 'hoja en blanco: medida en mm (80 × 60)', JSON.stringify(h.mm));
  }

  // transparencia de entrada: lo transparente no se vectoriza
  {
    const conAlpha = png(200, 200, (x, y) => (Math.hypot(x - 100, y - 100) <= 80 ? [240, 180, 20, 255] : [0, 0, 0, 0]), true);
    const ca = await v.cargar({ bytes: conAlpha, mejorar: false });
    ok(ca.ok && ca.transparente === true, 'PNG con transparencia: lo detecta', ca.error);
    const ga = vc.agruparAuto(ca.finos, { minPx: ca.minPx });
    const ta = await v.trazar({ grupos: vc.paraMotor(ga, ca.finos) });
    ok(ta.ok && ga.length === 1 && !ta.svg.includes('<rect'), 'PNG con transparencia: solo el disco, sin fondo inventado', `${ga.length} colores`);
    const frac = ta.grupos[0].px / (ca.w * ca.h);
    ok(Math.abs(frac - (Math.PI * 80 * 80) / (200 * 200)) < 0.01, 'PNG con transparencia: el área del disco cierra', frac.toFixed(4));
  }

  // imagen que no es imagen
  {
    const r = await v.cargar({ bytes: Buffer.from('esto no es una imagen'), mejorar: false });
    ok(r.ok === false && /no se pudo leer/i.test(r.error || ''), 'archivo que no es imagen → error claro', r.error);
    const r2 = await v.cargar({ bytes: IMAGEN, mejorar: false });
    ok(r2.ok === true, 'y después se puede cargar otra');
  }

  // IA (si la PC puede): imagen chica ×4. Si no puede, sigue sin IA.
  if (v.disponible().ia) {
    const chica = png(96, 72, (x, y) => (Math.hypot(x - 48, y - 36) <= 24 ? [200, 30, 40] : [255, 255, 255]));
    const pasos = [];
    const r = await v.cargar({ bytes: chica, mejorar: true }, (p) => pasos.push(p.etapa));
    ok(r.ok === true && ['ia4', 'ia2', 'sin-ia'].includes(r.mejora), 'con IA: carga (o sigue sin IA si la placa no puede)', `${r.mejora} ${r.error || ''}`);
    // 96 px ×4 = 384 px sigue siendo chica para trazar: se termina de agrandar (hasta ×4 más).
    if (r.mejora === 'ia4') ok(r.w >= 96 * 4 * 2 && Math.abs(r.w / r.h - 96 / 72) < 0.01, 'con IA: una imagen diminuta termina bien grande y sin deformarse', `${r.w}x${r.h}`);
    else console.log(`  (esta PC no usó la IA: ${r.mejora})`);
    ok(pasos.includes('mejorar'), 'con IA: avisa la etapa de mejora');
  }

  // PC sin la IA (sin placa compatible, o el programa no está): se pide la mejora
  // y sigue igual, agrandando con el filtro común.
  {
    const sinIa = path.join(TMP, 'tools-sin-ia');
    fs.mkdirSync(path.join(sinIa, 'potrace'), { recursive: true });
    fs.copyFileSync(path.join(TOOLS, 'potrace', 'potrace.exe'), path.join(sinIa, 'potrace', 'potrace.exe'));
    const v2 = crearVectorizar({ pythonBin: PYTHON, pythonDir: PYDIR, toolsDir: sinIa, tmpBase: TMP });
    const d = v2.disponible();
    ok(d.ok === true && d.ia === false, 'sin la IA: la herramienta igual está disponible');
    const r = await v2.cargar({ bytes: IMAGEN, mejorar: true });
    ok(r.ok === true && r.mejora === 'sin-ia', 'sin la IA: carga igual y avisa que fue sin ella', `${r.mejora} ${r.error || ''}`);
    ok(r.ok && r.w > W, 'sin la IA: agranda con el filtro común', `${r.w}x${r.h}`);
    if (r.ok) {
      const g2 = vc.agruparAuto(r.finos, { minPx: r.minPx });
      const t2 = await v2.trazar({ grupos: vc.paraMotor(g2, r.finos) });
      ok(t2.ok && capas(t2.svg) >= 4, 'sin la IA: vectoriza', `${capas(t2.svg || '')} capas ${t2.error || ''}`);
    }
    v2.cerrar();
  }

  // 8) cancelar a mitad de una carga
  {
    const grande = png(1500, 1200, pixelPrueba);
    const pedido = v.cargar({ bytes: grande, mejorar: false });
    await new Promise((r) => setTimeout(r, 300));
    v.cerrar();
    const r = await pedido;
    ok(r.ok === false && /cancel/i.test(r.error || ''), 'cancelar a mitad de la carga: el pedido termina como cancelado', JSON.stringify(r).slice(0, 120));
    ok(v.abierto() === false, 'cancelar: no queda el motor abierto');
    const otra = await v.cargar({ bytes: IMAGEN, mejorar: false });
    ok(otra.ok === true, 'después de cancelar se puede volver a usar (arranca un motor nuevo)', otra.error);
    v.cerrar();
  }
  await new Promise((r) => setTimeout(r, 2500));
  const restos = fs.readdirSync(TMP).filter((n) => n.startsWith('pl-vectorizar-') && n !== path.basename(TMP));
  ok(restos.length === 0, 'cerrar: borra las carpetas temporales del motor', restos.join(', '));

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  console.log(`\n${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
