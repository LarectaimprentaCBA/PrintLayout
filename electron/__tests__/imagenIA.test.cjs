// Herramientas "Mejorar imagen" y "Quitar fondo" de punta a punta contra el
// MOTOR REAL (Python), manejado por electron/imagenIA.cjs igual que lo hace la app.
// Cubre:
//   1) cargar: reconoce un fondo liso (logo) de uno que no lo es (foto, transparente);
//   2) quitar un fondo liso: se van las esquinas, queda el dibujo, el blanco de
//      ADENTRO se queda (y se va si se pide), y el borde no arrastra el blanco;
//   3) un logo crema sobre blanco NO pierde el crema (tolerancia automática);
//   4) mejorar: sale 4 (o 2) veces más grande, con su transparencia; las dos
//      cosas juntas; una imagen ya grande no se agranda;
//   5) guardar PNG / JPG y el resultado completo para la hoja;
//   6) la pieza de recorte de fotos: se baja una vez, se comprueba, una bajada
//      cortada o cambiada no deja nada a medias, sin internet lo dice claro;
//   7) cancelar corta el pedido y borra lo temporal; instalación incompleta.
// El recorte de FOTOS con el modelo real (223 MB, no está en el repo) se prueba
// solo si está a mano: variable PL_MODELO_FONDO con la ruta del .onnx.
// Correr:  node electron/__tests__/imagenIA.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const zlib = require('node:zlib');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { crearImagenIA } = require('../imagenIA.cjs');
const descargas = require('../descargas.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg + (extra ? '  ' + extra : '')); } };

// PL_PIEZAS=<carpeta> prueba las piezas de OTRA copia (por ejemplo la carpeta
// "resources" de un instalador recién armado) en vez de las del repo.
const RAIZ = process.env.PL_PIEZAS || path.join(__dirname, '..', '..');
const PYTHON = path.join(RAIZ, 'python-runtime', 'python.exe');
const PYDIR = path.join(RAIZ, 'python');
const TOOLS = path.join(RAIZ, 'vectorizar-tools');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-imagen-test-'));

// ---- PNG armado a mano (sin dependencias) y lectura con el Python de la app ----
function png(w, h, pixel, conAlpha = false) {
  const n = conAlpha ? 4 : 3;
  const crudo = Buffer.alloc((w * n + 1) * h);
  for (let y = 0; y < h; y++) {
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
    trozo('IHDR', ihdr), trozo('IDAT', zlib.deflateSync(crudo, { level: 1 })), trozo('IEND', Buffer.alloc(0)),
  ]);
}
// -> { w, h, px(x, y) => [r, g, b, a] } de un PNG o JPG (bytes o ruta)
let nLeer = 0;
function leer(origen) {
  let ruta = origen;
  if (Buffer.isBuffer(origen) || origen instanceof Uint8Array) {
    ruta = path.join(TMP, `leer-${++nLeer}.bin`);
    fs.writeFileSync(ruta, origen);
  }
  const crudo = execFileSync(PYTHON, ['-I', '-c', [
    'import sys, numpy as np, cv2',
    'im = cv2.imdecode(np.fromfile(sys.argv[1], np.uint8), cv2.IMREAD_UNCHANGED)',
    'im = cv2.cvtColor(im, cv2.COLOR_BGR2RGBA if im.shape[2] == 3 else cv2.COLOR_BGRA2RGBA)',
    'sys.stdout.buffer.write(np.array([im.shape[1], im.shape[0]], np.uint32).tobytes() + im.tobytes())',
  ].join('\n'), ruta], { maxBuffer: 1 << 30 });
  const w = crudo.readUInt32LE(0), h = crudo.readUInt32LE(4);
  return { w, h, px: (x, y) => { const i = 8 + (y * w + x) * 4; return [crudo[i], crudo[i + 1], crudo[i + 2], crudo[i + 3]]; } };
}

let semilla = 4321;
const ruido = () => { semilla = (semilla * 1103515245 + 12345) & 0x7fffffff; return (semilla % 7) - 3; };
const tope = (v) => Math.max(0, Math.min(255, Math.round(v)));

// Logo: fondo blanco, disco rojo con un agujero BLANCO adentro. El borde del
// disco es un pixel de mezcla (suavizado), como en cualquier imagen real.
const W = 320, H = 240;
const DISCO = { cx: 160, cy: 120, r: 80, hueco: 28 };
function pixelLogo(x, y) {
  const d = Math.hypot(x - DISCO.cx, y - DISCO.cy);
  const rojo = [215, 30, 40], blanco = [255, 255, 255];
  let c = blanco;
  if (d <= DISCO.hueco) c = blanco;
  else if (d <= DISCO.r - 0.5) c = rojo;
  else if (d <= DISCO.r + 0.5) c = rojo.map((v, i) => (v + blanco[i]) / 2);   // mezcla 50 %
  return c.map((v) => tope(v + ruido()));
}
const LOGO = png(W, H, pixelLogo);
const AREA_FUERA = 1 - (Math.PI * DISCO.r * DISCO.r) / (W * H);
const AREA_HUECO = (Math.PI * DISCO.hueco * DISCO.hueco) / (W * H);

// Logo crema sobre blanco: el crema está MUY cerca del blanco y no se tiene que ir.
function pixelCrema(x, y) {
  const d = Math.hypot(x - DISCO.cx, y - DISCO.cy);
  let c = [255, 255, 255];
  if (d <= 30) c = [70, 60, 40];
  else if (d <= DISCO.r) c = [240, 235, 224];
  return c.map((v) => tope(v + ruido() * 0.5));
}
// "Foto": fondo con degradé y textura (no hay un color de fondo) + una pelota.
function pixelFoto(x, y, w = W, h = H) {
  const d = Math.hypot(x - w / 2, y - h / 2);
  if (d <= h * 0.3) { const luz = 1 - d / (h * 0.3) * 0.5; return [tope(235 * luz), tope(120 * luz), tope(20 * luz)]; }
  return [tope(40 + (x / w) * 90 + ruido() * 4), tope(110 + (y / h) * 80 + ruido() * 4), tope(60 + ruido() * 4)];
}
// Logo con transparencia: disco azul sobre nada.
function pixelTransparente(x, y) {
  const d = Math.hypot(x - 48, y - 36);
  return d <= 24 ? [30, 80, 200, 255] : [0, 0, 0, 0];
}

function servidor(manejar) {
  return new Promise((resolve) => {
    const s = http.createServer(manejar);
    s.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${s.address().port}`, cerrar: () => new Promise((r) => { s.closeAllConnections?.(); s.close(r); }) }));
  });
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const modeloFalta = path.join(TMP, 'modelos', 'falta.onnx');
  const sinRed = async () => { throw new Error('sin red'); };
  const ia = crearImagenIA({ pythonBin: PYTHON, pythonDir: PYDIR, toolsDir: TOOLS, modeloFondo: modeloFalta, fetch: sinRed, tmpBase: TMP });

  console.log('\n1) cargar: fondo liso o no');
  const d0 = ia.disponible();
  ok(d0.ok && d0.mejorar, 'la instalación tiene el motor y el programa que mejora');
  ok(d0.modelo === false && d0.modeloMb === 223, 'la pieza de recorte todavía no está (223 MB)');
  let r = await ia.cargar({ bytes: LOGO });
  ok(r.ok && r.w === W && r.h === H && r.alfa === false, 'carga el logo', JSON.stringify(r));
  ok(r.fondoLiso === true && /^#f[c-f]f[c-f]f[c-f]$/.test(r.fondoHex), `fondo liso blanco (${r.fondoHex})`);
  ok(r.tolerancia >= 4 && r.tolerancia <= 14, `propone una tolerancia (${r.tolerancia})`);

  console.log('\n2) quitar un fondo liso');
  const avances = [];
  r = await ia.procesar({ op: { fondo: 'liso' } }, (p) => avances.push(p));
  ok(r.ok && r.alfa === true && r.w === W && r.h === H, 'quita el fondo', JSON.stringify({ ...r, png: undefined }));
  ok(Math.abs(r.quitado / 100 - AREA_FUERA) < 0.01, `se fue lo de afuera del disco (${r.quitado} %, esperado ${(AREA_FUERA * 100).toFixed(1)})`);
  ok(avances.some((p) => p.etapa === 'recortar'), 'avisa el avance');
  let v = leer(r.png);
  ok(v.w === W && v.h === H, 'la vista tiene el tamaño de la imagen');
  ok(v.px(3, 3)[3] === 0 && v.px(W - 4, H - 4)[3] === 0, 'las esquinas quedan transparentes');
  ok(v.px(DISCO.cx + 55, DISCO.cy)[3] === 255, 'el disco queda entero');
  ok(v.px(DISCO.cx, DISCO.cy)[3] === 255, 'el blanco de ADENTRO del disco se queda');
  const borde = v.px(DISCO.cx + DISCO.r, DISCO.cy);   // el pixel de mezcla
  ok(borde[3] > 40 && borde[3] < 215, `el borde queda a medio transparentar (${borde[3]})`);
  ok(borde[0] > 180 && borde[1] < 90 && borde[2] < 100, `y del color del disco, sin arrastrar blanco (${borde.slice(0, 3)})`);
  const afuera = v.px(4, 4);
  ok(afuera[0] > 150 && afuera[1] < 110, `debajo de lo transparente queda el color del dibujo, no blanco (${afuera.slice(0, 3)})`);

  r = await ia.procesar({ op: { fondo: 'liso', huecos: true } });
  v = leer(r.png);
  ok(r.ok && v.px(DISCO.cx, DISCO.cy)[3] === 0, 'con "también adentro" se va el blanco encerrado');
  ok(Math.abs(r.quitado / 100 - (AREA_FUERA + AREA_HUECO)) < 0.01, `y suma el área del hueco (${r.quitado} %)`);
  r = await ia.procesar({ op: {} });
  ok(r.ok && r.alfa === false, 'sin opciones vuelve a la imagen como vino');

  console.log('\n3) logo crema sobre blanco');
  r = await ia.cargar({ bytes: png(W, H, pixelCrema) });
  ok(r.ok && r.fondoLiso, 'es un fondo liso');
  const tolCrema = r.tolerancia;
  r = await ia.procesar({ op: { fondo: 'liso' } });
  v = leer(r.png);
  ok(v.px(DISCO.cx + 55, DISCO.cy)[3] === 255, `el crema NO se va con el blanco (tolerancia ${tolCrema})`);
  ok(v.px(3, 3)[3] === 0, 'el blanco de afuera sí');
  r = await ia.procesar({ op: { fondo: 'liso', tolerancia: 30 } });
  v = leer(r.png);
  ok(v.px(DISCO.cx + 55, DISCO.cy)[3] === 0 && v.px(DISCO.cx, DISCO.cy)[3] === 255, 'subiendo la tolerancia a mano se va el crema y queda el centro oscuro');

  r = await ia.cargar({ bytes: png(W, H, (x, y) => pixelFoto(x, y)) });
  ok(r.ok && r.fondoLiso === false, 'una foto no tiene fondo liso');
  r = await ia.cargar({ bytes: png(96, 72, pixelTransparente, true) });
  ok(r.ok && r.alfa === true && r.fondoLiso === false, 'un PNG transparente ya viene sin fondo');

  console.log('\n4) mejorar (agrandar con IA)');
  const avMej = [];
  let t0 = Date.now();
  r = await ia.procesar({ op: { mejorar: 'dibujo', escala: 4 } }, (p) => avMej.push(p));
  const sinPlaca = !r.ok && r.codigo === 'sin-placa';
  if (sinPlaca) {
    console.log('  (esta PC no puede correr Real-ESRGAN: se saltean las pruebas de agrandado)');
    ok(/placa de video/.test(r.error), 'lo dice con un mensaje claro');
  } else {
    ok(r.ok && r.w === 384 && r.h === 288 && r.escala === 4, `×4: 96×72 → ${r.w}×${r.h} (${Date.now() - t0} ms)`, JSON.stringify({ ...r, png: undefined }));
    ok(avMej.some((p) => p.etapa === 'mejorar'), 'avisa el avance');
    v = leer(r.png);
    ok(r.alfa && v.px(3, 3)[3] === 0 && v.px(192, 144)[3] === 255, 'la transparencia se agranda con la imagen');
    const centro = v.px(192, 144);
    ok(centro[2] > 150 && centro[0] < 90, `y el color se conserva (${centro.slice(0, 3)})`);
    t0 = Date.now();
    r = await ia.procesar({ op: { mejorar: 'dibujo', escala: 4 } });
    ok(r.ok && Date.now() - t0 < 1500, `pedir lo mismo no vuelve a agrandar (${Date.now() - t0} ms)`);
    r = await ia.procesar({ op: { mejorar: 'dibujo', escala: 2 } });
    ok(r.ok && r.w === 192 && r.h === 144 && r.escala === 2, `×2: → ${r.w}×${r.h}`);
    r = await ia.procesar({ op: { mejorar: 'foto', escala: 4 } });
    ok(r.ok && r.w === 384, 'el modelo de fotos también corre');

    await ia.cargar({ bytes: LOGO });
    r = await ia.procesar({ op: { mejorar: 'dibujo', escala: 2, fondo: 'liso' } });
    v = leer(r.png);
    ok(r.ok && r.w === W * 2 && v.px(6, 6)[3] === 0 && v.px(DISCO.cx * 2 + 110, DISCO.cy * 2)[3] === 255, 'mejorar + quitar fondo juntos');
  }
  r = await ia.cargar({ bytes: png(2100, 2000, () => [200, 200, 200]) });
  r = await ia.procesar({ op: { mejorar: 'foto', escala: 4 } });
  ok(!r.ok && r.codigo === 'ya-grande' && /ya es grande/.test(r.error), 'una foto de 4,2 MP no se agranda (lo dice)', JSON.stringify(r));

  console.log('\n5) guardar y pasar a la hoja');
  await ia.cargar({ bytes: LOGO });
  await ia.procesar({ op: { fondo: 'liso' } });
  const dPng = path.join(TMP, 'salida con espacios', 'logo ñ.png');
  r = await ia.guardar({ destino: dPng });
  ok(r.ok && r.tipo === 'png' && fs.existsSync(dPng), 'guarda PNG (carpeta nueva, nombre con ñ)', JSON.stringify(r));
  v = leer(dPng);
  ok(v.w === W && v.px(3, 3)[3] === 0 && v.px(DISCO.cx + 55, DISCO.cy)[3] === 255, 'con su transparencia');
  const dJpg = path.join(TMP, 'logo.jpg');
  r = await ia.guardar({ destino: dJpg });
  const cab = fs.readFileSync(dJpg).subarray(0, 2);
  v = leer(dJpg);
  ok(r.ok && r.tipo === 'jpg' && cab[0] === 0xff && cab[1] === 0xd8, 'guarda JPG');
  ok(v.px(3, 3)[0] > 245 && v.px(3, 3)[1] > 245, 'el JPG no tiene transparencia: va sobre blanco');
  r = await ia.completa();
  ok(r.ok && r.w === W && r.h === H && r.png.length > 1000 && r.png[1] === 0x50, 'el resultado completo para la hoja');
  ok(fs.readdirSync(TMP).filter((f) => f.startsWith('pl-imagen-')).every((d) => !fs.readdirSync(path.join(TMP, d)).some((f) => /^(salida|completa|vista)\./.test(f))), 'no deja archivos de paso');

  console.log('\n6) la pieza que recorta fotos');
  r = await ia.procesar({ op: { fondo: 'ia' } });
  ok(!r.ok && r.codigo === 'sin-internet' && /internet/.test(r.error), 'sin internet lo dice claro', JSON.stringify(r));
  ok(!fs.existsSync(modeloFalta) && !fs.existsSync(`${modeloFalta}.part`), 'y no deja nada a medias');

  const cuerpo = crypto.randomBytes(300000);
  const pieza = { nombre: 'prueba.bin', bytes: cuerpo.length, sha256: crypto.createHash('sha256').update(cuerpo).digest('hex'), urls: [] };
  let pedidos = 0;
  let lento = false;
  const srv = await servidor(async (req, res) => {
    pedidos++;
    if (req.url === '/roto') { res.writeHead(200); res.end(Buffer.concat([cuerpo.subarray(0, 1000), crypto.randomBytes(cuerpo.length - 1000)])); return; }
    if (req.url === '/no') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-length': cuerpo.length });
    for (let i = 0; i < cuerpo.length; i += 30000) {
      if (res.destroyed) return;
      res.write(cuerpo.subarray(i, i + 30000));
      if (lento) await espera(120);
    }
    res.end();
  });
  const dest = path.join(TMP, 'modelos', 'prueba.bin');
  const av = [];
  r = await descargas.asegurar({ ...pieza, urls: [`${srv.url}/no`, `${srv.url}/bien`] }, dest, { fetch, onProgreso: (p) => av.push(p) });
  ok(r.ok && fs.existsSync(dest) && fs.statSync(dest).size === cuerpo.length, 'baja la pieza (si la primera dirección falla, prueba la siguiente)', JSON.stringify(r));
  ok(av.length >= 2 && av[av.length - 1].pct === 100, 'avisa el avance hasta 100 %');
  ok(!fs.existsSync(`${dest}.part`), 'sin archivo ".part" al terminar');
  const antes = pedidos;
  r = await descargas.asegurar({ ...pieza, urls: [`${srv.url}/bien`] }, dest, { fetch });
  ok(r.ok && r.yaEstaba && pedidos === antes, 'la segunda vez no baja nada');
  const dest2 = path.join(TMP, 'modelos', 'roto.bin');
  r = await descargas.asegurar({ ...pieza, urls: [`${srv.url}/roto`] }, dest2, { fetch });
  ok(!r.ok && !fs.existsSync(dest2) && !fs.existsSync(`${dest2}.part`), 'una pieza cambiada en el camino se rechaza y no queda en disco', JSON.stringify(r));
  lento = true;
  const dest3 = path.join(TMP, 'modelos', 'cortada.bin');
  const p3 = descargas.asegurar({ ...pieza, urls: [`${srv.url}/bien`] }, dest3, { fetch });
  const p3b = descargas.asegurar({ ...pieza, urls: [`${srv.url}/bien`] }, dest3, { fetch });
  await espera(250);
  descargas.cancelar(dest3);
  r = await p3;
  ok(!r.ok && r.cancelado && (await p3b).cancelado, 'cancelar corta la bajada (los dos pedidos compartían una sola)');
  await espera(100);
  ok(!fs.existsSync(dest3) && !fs.existsSync(`${dest3}.part`), 'y no deja nada a medias');
  lento = false;
  {
    // Un error de disco sale como error, no suelto ni esperando para siempre.
    const w = descargas.abrirEscritura(path.join(TMP, 'no-existe', 'x.part')); let mal = 0;
    try { for (let i = 0; i < 50; i++) await w.escribir(Buffer.alloc(200000)); } catch { mal += 1; }
    try { await w.cerrar(); } catch { mal += 1; }
    await w.descartar(); ok(mal === 2, 'si el disco no deja escribir, lo dice');
  }

  // Una pieza con el tamaño y la huella bien pero que no es un modelo (disco
  // dañado después de bajarla): se baja de nuevo UNA vez y, si sigue mal, avisa.
  const antesRoto = pedidos;
  const iaRota = crearImagenIA({ pythonBin: PYTHON, pythonDir: PYDIR, toolsDir: TOOLS, modeloFondo: dest, fetch, pieza: { ...pieza, urls: [`${srv.url}/bien`] }, tmpBase: TMP });
  await iaRota.cargar({ bytes: png(W, H, (x, y) => pixelFoto(x, y)) });
  r = await iaRota.procesar({ op: { fondo: 'ia' } });
  ok(!r.ok && r.codigo === 'modelo-roto' && pedidos === antesRoto + 1, 'una pieza dañada se vuelve a bajar una vez y, si sigue mal, lo dice', JSON.stringify({ ...r, png: undefined }));
  iaRota.cerrar();
  await srv.cerrar();

  const modeloReal = process.env.PL_MODELO_FONDO;
  if (modeloReal && fs.existsSync(modeloReal)) {
    console.log('\n6b) recorte de una foto con el modelo real');
    const iaReal = crearImagenIA({ pythonBin: PYTHON, pythonDir: PYDIR, toolsDir: TOOLS, modeloFondo: modeloReal, fetch: sinRed, tmpBase: TMP });
    ok(iaReal.disponible().modelo === true, 'reconoce la pieza ya bajada');
    await iaReal.cargar({ bytes: png(640, 480, (x, y) => pixelFoto(x, y, 640, 480)) });
    t0 = Date.now();
    const avIa = [];
    r = await iaReal.procesar({ op: { fondo: 'ia' } }, (p) => avIa.push(p));
    ok(r.ok && r.alfa, `recorta (${((Date.now() - t0) / 1000).toFixed(1)} s, se fue el ${r.quitado} %)`, JSON.stringify({ ...r, png: undefined }));
    if (r.ok) {
      v = leer(r.png);
      ok(v.px(320, 240)[3] > 230, 'la pelota queda');
      ok(v.px(8, 8)[3] < 25 && v.px(630, 470)[3] < 25, 'el fondo se va');
      ok(r.quitado > 55 && r.quitado < 90, 'en la proporción esperada (la pelota ocupa ~21 %)');
    }
    ok(avIa.some((p) => p.etapa === 'recortar') && !avIa.some((p) => p.etapa === 'bajar'), 'sin volver a bajar nada');
    t0 = Date.now();
    r = await iaReal.procesar({ op: { fondo: 'ia' } });
    ok(r.ok && Date.now() - t0 < 3000, `pedirlo de nuevo no repite el recorte (${Date.now() - t0} ms)`);
    iaReal.cerrar();
  } else {
    console.log('\n6b) (sin PL_MODELO_FONDO: el recorte de fotos con el modelo real se saltea)');
  }

  console.log('\n7) cancelar, cerrar, instalación incompleta');
  r = await ia.procesar({ op: { fondo: 'ia', mejorar: 'x' } });
  ok(!r.ok, 'un pedido imposible da error y no cuelga el motor');
  r = await ia.procesar({ op: { fondo: 'liso' } });
  ok(r.ok, 'y el motor sigue atendiendo');
  if (!sinPlaca) {
    await ia.cargar({ bytes: png(900, 700, (x, y) => pixelFoto(x, y, 900, 700)) });
    const enVuelo = ia.procesar({ op: { mejorar: 'foto', escala: 4 } });
    await espera(1500);
    t0 = Date.now();
    ia.cerrar();
    r = await enVuelo;
    ok(!r.ok && /Cancelado/.test(r.error) && Date.now() - t0 < 3000, `cerrar a mitad de un agrandado lo corta enseguida (${Date.now() - t0} ms)`, JSON.stringify(r));
  } else {
    ia.cerrar();
  }
  ok(ia.abierto() === false, 'el motor queda cerrado');
  await espera(2500);
  ok(fs.readdirSync(TMP).filter((f) => f.startsWith('pl-imagen-') && f !== path.basename(TMP)).length === 0, 'y su carpeta temporal borrada', fs.readdirSync(TMP).join(','));
  r = await ia.guardar({ destino: path.join(TMP, 'x.png') });
  ok(!r.ok && /elegila de nuevo/.test(r.error), 'guardar sin imagen lo dice');

  const rota = crearImagenIA({ pythonBin: PYTHON, pythonDir: path.join(TMP, 'no-existe'), toolsDir: TOOLS, modeloFondo: modeloFalta, fetch: sinRed, tmpBase: TMP });
  ok(rota.disponible().ok === false, 'una instalación sin el motor lo sabe');
  r = await rota.cargar({ bytes: LOGO });
  ok(!r.ok && /Actualizá PrintLayout/.test(r.error), 'y lo dice en vez de reventar');

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* queda para el sistema */ }
  console.log(`\n${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
