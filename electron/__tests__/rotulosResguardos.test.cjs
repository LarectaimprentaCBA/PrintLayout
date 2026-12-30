// Resguardos de rótulos (0.1.255): borrar con la red caída, artes con cosas pegadas atrás
// o cortados, un tamaño sin su imagen, y lo que dice de su licencia una tipografía.
// Correr: node electron/__tests__/rotulosResguardos.test.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const Module = require('node:module');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rot-resg-'));
const origLoad = Module._load;
Module._load = function (request, ...resto) { return request === 'electron' ? { app: { getPath: () => TMP } } : origLoad.call(this, request, ...resto); };
const store = require('../rotulos-store.cjs');
const { artesConProblema, escribirTamanos } = require('../rotulos-modelo.cjs');
const { hallazgosDeLicencia, avisoDeTipografia } = require('../licencia-fuente.cjs');

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const lanza = (f) => { try { f(); return null; } catch (e) { return e; } };

(async () => {
  console.log('A. Borrar');
  const CAT = path.join(TMP, 'Rotulos'); fs.mkdirSync(CAT);
  fs.writeFileSync(path.join(TMP, 'rotulos-config.json'), JSON.stringify({ rotulosSharedDir: CAT }));
  for (const id of ['a', 'b', 'c']) store.addFont({ id, familia: id });
  ok(store.removeFont('a').ok && store.listFonts().length === 2, 'normal: sale de la lista');
  fs.renameSync(CAT, `${CAT}-x`);
  ok(/No se pudo leer la lista de tipografías/.test(lanza(() => store.removeFont('b'))?.message) && !fs.existsSync(CAT), 'red caída: lo dice y no crea una lista vacía');
  fs.renameSync(`${CAT}-x`, CAT); ok(store.listFonts().length === 2, 'y al volver está todo');
  const ren = fs.renameSync; fs.renameSync = () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
  const e1 = lanza(() => store.removeFont('b')); fs.renameSync = ren; ok(e1 && store.listFonts().length === 2, 'si no se puede escribir, falla');
  ok(store.estadoFonts() === 'ok', 'lista sana');
  fs.writeFileSync(path.join(CAT, 'fonts-index.json'), '{roto'); ok(store.estadoFonts() === 'bak' && store.listFonts().length >= 2, 'lista rota: avisa que lo leído es la copia anterior');
  store.saveModel({ id: 'm', nombre: '1', sizes: {} }); ok(store.removeModel('m').ok && lanza(() => { fs.renameSync(CAT, `${CAT}-x`); store.removeModel('m'); }), 'los modelos, igual'); fs.renameSync(`${CAT}-x`, CAT);
  const modal = fs.readFileSync(path.join(__dirname, '../../src/components/RotulosManagerModal.jsx'), 'utf8');
  const borrar = modal.slice(modal.indexOf('const removeFont'), modal.indexOf('// --- Modelos ---'));
  ok(/if \(!b\?\.ok\)[\s\S]*return;[\s\S]*fontApagarWeb/.test(borrar), 'la pantalla apaga en la web sólo después de comprobar que se borró');

  console.log('B. Artes');
  const crc = (b) => zlib.crc32 ? zlib.crc32(b) : 0;
  const trozo = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const c = Buffer.concat([Buffer.from(t), d]); const f = Buffer.alloc(4); f.writeUInt32BE(crc(c) >>> 0); return Buffer.concat([l, c, f]); };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), trozo('IHDR', Buffer.alloc(13)), trozo('IDAT', Buffer.alloc(300, 7)), trozo('IDAT', Buffer.alloc(90, 9)), trozo('IEND', Buffer.alloc(0))]);
  const seg = (m, d) => { const l = Buffer.alloc(2); l.writeUInt16BE(d.length + 2); return Buffer.concat([Buffer.from([0xff, m]), l, d]); };
  const mini = Buffer.concat([Buffer.from([0xff, 0xd8, 1, 2]), Buffer.from([0xff, 0xd9])]); // la miniatura de adentro termina como un JPG
  const datos = Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 5, 6, 7, 8]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, mini), seg(0xdb, Buffer.alloc(20)), seg(0xda, Buffer.alloc(6)), datos, seg(0xc4, Buffer.alloc(8)), seg(0xda, Buffer.alloc(6)), datos, Buffer.from([0xff, 0xd9])]);
  const pegado = Buffer.from('algo más que dejó un programa');
  const casos = {
    'png.png': [png, ''], 'png-con-cola.png': [Buffer.concat([png, pegado]), ''], 'png-cortado.png': [png.subarray(0, png.length - 60), 'cortado'], 'png-sin-final.png': [png.subarray(0, png.length - 12), 'cortado'],
    'jpg.jpg': [jpg, ''], 'jpg-con-cola.jpg': [Buffer.concat([jpg, pegado]), ''], 'jpg-cortado.jpg': [jpg.subarray(0, jpg.length - 6), 'cortado'], 'jpg-cortado-antes.jpg': [jpg.subarray(0, 25), 'cortado'], 'jpg-en-la-miniatura.jpg': [jpg.subarray(0, 14), 'cortado'], 'texto.jpg': [Buffer.from('hola hola hola hola'), 'no es una imagen'],
  };
  const D = path.join(TMP, 'artes'); fs.mkdirSync(D);
  const M = Object.entries(casos).map(([n, [b]]) => { fs.writeFileSync(path.join(D, n), b); return { id: n, sizes: { grande: { arteFile: n } } }; });
  const mal = new Map((await artesConProblema(M, () => D)).map((x) => [x.id, x.motivo]));
  for (const [n, [, espera]] of Object.entries(casos)) ok(espera ? (mal.get(n) || '').includes(espera) : !mal.has(n), `${n}: ${mal.get(n) || 'sano'}`);

  console.log('C. Un tamaño sin su imagen');
  const dir = path.join(TMP, 'modelo'); const grande = { arteFile: 'grande.png', textBox: { x: 1 } }; const chico = { arteFile: 'chico.png', textBox: { x: 2 }, recuadroObligatorio: true };
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'grande.png'), png);
  const guardar = async (sizes) => (await escribirTamanos({ dir, previo: { sizes: { grande, chico } }, escribir: async (r, b) => fs.writeFileSync(r, b), aBuffer: () => png, sizes })).savedSizes;
  let r = await guardar({ grande: { conservar: true }, chico: { conservar: true, aunqueFalte: true } });
  ok(r.chico.recuadroObligatorio === true && r.chico.textBox.x === 2, 'se conserva con su recuadro y su fondo obligatorio, para cargarle la imagen después');
  r = await guardar({ grande: { conservar: true }, chico: { conservar: true } }); ok(!r.chico, 'desde "Cargar carpeta" sigue como siempre');

  console.log('D. Licencia de las tipografías');
  const letra = (textos, permiso = 0, plataforma = 3) => {
    const t = textos.map(([id, s]) => [id, plataforma === 3 ? Buffer.from(s, 'utf16le').swap16() : Buffer.from(s, 'latin1')]);
    const name = Buffer.alloc(6 + t.length * 12); name.writeUInt16BE(t.length, 2); name.writeUInt16BE(name.length, 4); let o = 0;
    t.forEach(([id, b], i) => { const k = 6 + i * 12; name.writeUInt16BE(plataforma, k); name.writeUInt16BE(1, k + 2); name.writeUInt16BE(id, k + 6); name.writeUInt16BE(b.length, k + 8); name.writeUInt16BE(o, k + 10); o += b.length; });
    const N = Buffer.concat([name, ...t.map((x) => x[1])]); const os2 = Buffer.alloc(20); os2.writeUInt16BE(permiso, 8);
    const cab = Buffer.alloc(12 + 32); cab.writeUInt32BE(0x00010000, 0); cab.writeUInt16BE(2, 4);
    [['name', cab.length, N.length], ['OS/2', cab.length + N.length, 20]].forEach(([n, d, l], i) => { const k = 12 + i * 16; cab.write(n, k, 'latin1'); cab.writeUInt32BE(d, k + 8); cab.writeUInt32BE(l, k + 12); });
    return Buffer.concat([cab, N, os2]);
  };
  const dice = (...a) => hallazgosDeLicencia(letra(...a)).map((h) => h.motivo).join('|');
  ok(/uso personal/.test(dice([[13, 'Personal Use Only!']])) && /uso personal/.test(dice([[0, 'free for personal use']], 0, 1)), '"personal use", en Windows y en Mac');
  ok(/comercial/.test(dice([[13, 'For non-commercial projects']])) && /comprar/.test(dice([[13, 'Each location must purchase a separate license']])) && /prueba/.test(dice([[4, 'Birds DEMO version']])), 'no comercial, de pago o de prueba');
  ok(dice([[13, 'Free for personal and commercial use']]) === '' && dice([[13, 'This Font Software is licensed under the SIL Open Font License']]) === '' && dice([[1, 'Personal Use']]) === '', 'libre, o dicho en otro campo: nada');
  ok(/restringido/.test(dice([], 2)) && /ver e imprimir/.test(dice([], 4)) && dice([], 0) === '' && dice([], 8) === '', 'permisos de incrustación');
  for (const f of fs.readdirSync(path.join(__dirname, '../sellos/tipografias')).filter((x) => /\.ttf$/.test(x))) ok(hallazgosDeLicencia(fs.readFileSync(path.join(__dirname, '../sellos/tipografias', f))).length === 0, `${f}: libre`);
  ok(hallazgosDeLicencia(Buffer.alloc(3)).length === 0 && hallazgosDeLicencia(Buffer.alloc(400, 255)).length === 0, 'un archivo roto no rompe el aviso');
  const a = avisoDeTipografia('Birds', hallazgosDeLicencia(letra([[13, 'Personal Use Only!']])), 'de rótulos');
  ok(/internet/.test(a) && /también comercial/.test(a) && /OJO: el archivo de «Birds» dice que es de uso personal \(«Personal Use Only!»\)/.test(a) && !/OJO/.test(avisoDeTipografia('X', [], 'de sellos')), 'el cartel lo dice con nombre y cita');
  const main = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8'); const add = main.slice(main.indexOf("'rotulos:font-add'"), main.indexOf("'rotulos:font-remove'"));
  ok(add.indexOf('avisoDeTipografia(familia') > 0 && add.indexOf('avisoDeTipografia(familia') < add.indexOf('copyFileSync'), 'en rótulos se avisa antes de copiarla');

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${oks} OK, ${fallas} fallas`); process.exit(fallas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
