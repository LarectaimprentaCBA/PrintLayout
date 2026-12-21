// Copiar y pegar imágenes entre pestañas: las cuentas.
//   node src/lib/__tests__/imageClipboard.test.mjs
import {
  copyImages, copyImage, clipboardImage, hasClipboardImage, subscribeClipboard, clearClipboard, bakePlan, physicalAfter, plainCopy,
} from '../imageClipboard.js';
import { compositePlan, pastedFiles, esImagenOPdf } from '../systemClipboard.js';

let ok = 0; let mal = 0;
const t = (nombre, cond, extra = '') => { if (cond) ok++; else { mal++; console.log('  FALLA:', nombre, extra); } };
const cerca = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
const foto = { id: 'img_a', name: 'foto.jpg', dataUrl: 'data:image/png;base64,AAAA', width: 1200, height: 800, physicalSizeMm: { w: 101.6, h: 67.7 }, faces: [{ x: 1 }] };

clearClipboard();
t('arranca vacío', !hasClipboardImage() && clipboardImage() === null);
t('sin imagen no copia', copyImage(null) === false && copyImage({ id: 'x' }) === false && !hasClipboardImage());
let avisos = 0; const soltar = subscribeClipboard(() => { avisos++; });
t('copia', copyImage(foto, { w: 60, h: 40, rot: 90, x: 5, y: 7, id: 'obj' }) === true && hasClipboardImage());
t('avisa a los que escuchan', avisos === 1);
const c = clipboardImage();
t('guarda la caja (solo tamaño y giro)', c.box.w === 60 && c.box.h === 40 && c.box.rot === 90 && !('x' in c.box));
t('guarda una copia, no la misma imagen', c.image !== foto && c.image.dataUrl === foto.dataUrl);
copyImage(foto, { w: 60, h: 40, rot: 45 });
t('giro raro → 0', clipboardImage().box.rot === 0);
copyImage(foto, null);
t('desde una plantilla: sin caja', clipboardImage().box === null);
copyImage(foto, { w: 0, h: 40, rot: 0 });
t('caja sin tamaño → sin caja', clipboardImage().box === null);
soltar(); copyImage(foto); t('deja de avisar al soltar', avisos === 4);
const p = plainCopy();
t('copia tal cual con id nuevo', p.id !== foto.id && /^img_/.test(p.id) && p.dataUrl === foto.dataUrl && p.width === 1200);
t('dos pegadas, dos ids', plainCopy().id !== plainCopy().id);

// ---- Qué hay que hornear ----  (foto de 1200 × 800 → proporción 1,5)
let b = bakePlan(foto, null);
t('sin caja: nada', b.ratio === 1 && b.giros === 0);
b = bakePlan(foto, { w: 60, h: 40, rot: 0 });
t('misma proporción, sin giro: nada', b.ratio === 1 && b.giros === 0);
b = bakePlan(foto, { w: 150, h: 100, rot: 0 });
t('agrandada pareja: nada (el tamaño no cambia los píxeles)', b.ratio === 1 && b.giros === 0);
b = bakePlan(foto, { w: 40, h: 60, rot: 90 });
t('girada 90 sin deformar: solo gira', b.ratio === 1 && b.giros === 1, JSON.stringify(b));
b = bakePlan(foto, { w: 60, h: 40, rot: 180 });
t('girada 180: dos giros', b.ratio === 1 && b.giros === 2);
b = bakePlan(foto, { w: 40, h: 60, rot: 270 });
t('girada 270: tres giros', b.ratio === 1 && b.giros === 3);
b = bakePlan(foto, { w: 90, h: 40, rot: 0 });
t('estirada a lo ancho 50 %', cerca(b.ratio, 1.5) && b.giros === 0, JSON.stringify(b));
b = bakePlan(foto, { w: 60, h: 80, rot: 0 });
t('estirada a lo alto', cerca(b.ratio, 0.5), JSON.stringify(b));
b = bakePlan(foto, { w: 40, h: 90, rot: 90 });
t('girada y estirada: se estira ANTES de girar (queda 1,5 más larga)', cerca(b.ratio, 1.5) && b.giros === 1, JSON.stringify(b));
b = bakePlan(foto, { w: 60.05, h: 40, rot: 0 });
t('diferencia mínima no cuenta como deformar', b.ratio === 1);

// ---- Tamaño real con que queda ----
t('queda del tamaño que tenía en la hoja', physicalAfter(foto, { w: 90, h: 40 }).w === 90 && physicalAfter(foto, { w: 90, h: 40 }).h === 40);
t('sin caja: el suyo', physicalAfter(foto, null).w === 101.6);
t('sin caja ni tamaño propio: nada', physicalAfter({ width: 10, height: 10 }, null) === null);

// ---- Varias juntas ----
const partes = [
  { image: foto, box: { x: 10, y: 10, w: 60, h: 40, rot: 0 } },
  { image: { ...foto, id: 'img_b' }, box: { x: 100, y: 10, w: 40, h: 60, rot: 90 } },
];
t('copia varias', copyImages(partes) && clipboardImage().items.length === 2 && clipboardImage().items[1].box.x === 100);
t('lo que mira una sola ve la primera', clipboardImage().image.id === 'img_a' && clipboardImage().box.w === 60);
t('sin nada para copiar no pisa lo anterior', copyImages([]) === false && clipboardImage().items.length === 2);
copyImage(foto); t('copiar una sola borra las varias', !clipboardImage().items);

// ---- Con otros programas ----
let pl = compositePlan([{ image: foto, box: null }]);
t('una sola sin caja: sus píxeles', pl.width === 1200 && pl.height === 800);
pl = compositePlan([{ image: foto, box: { x: 33, y: 5, w: 40, h: 60, rot: 90 } }]);
t('girada: se dan vuelta los píxeles, sin perder', pl.width === 800 && pl.height === 1200 && pl.partes[0].x === 0, JSON.stringify(pl));
pl = compositePlan(partes);
t('varias: el recuadro de todas, a la resolución más fina', pl.width === 2600 && pl.height === 1200 && pl.partes[1].x === 1800, JSON.stringify(pl));
pl = compositePlan([{ image: { width: 20000, height: 10000 }, box: null }]);
t('gigante: con tope', pl.width === 5000 && pl.height === 2500);
t('qué archivos sirven', esImagenOPdf({ name: 'a.PDF', type: '' }) && esImagenOPdf({ name: 'x', type: 'image/png' }) && esImagenOPdf({ name: 'f.heic' })
  && !esImagenOPdf({ name: 'a.docx', type: 'application/msword' }));
const pf = pastedFiles({ clipboardData: { files: [new File(['x'], 'image.png', { type: 'image/png' }), new File(['x'], 'foto.jpg', { type: 'image/jpeg' }), new File(['x'], 'a.txt', { type: 'text/plain' })] } });
t('pegado: solo imágenes, con nombre entendible', pf.length === 2 && pf[0].name === 'Imagen pegada.png' && pf[1].name === 'foto.jpg');
t('pegado sin nada', pastedFiles({}).length === 0);

console.log(`${ok} OK, ${mal} fallas`);
process.exit(mal ? 1 : 0);
