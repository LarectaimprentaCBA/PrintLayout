// Volver a cargar la imagen de un tamaño sin perder lo que tenía.
// Correr: node src/lib/__tests__/rotulosImagenQueVuelve.test.mjs
import fs from 'node:fs';
import { mismaProporcion, ponerImagen, preguntaPorLosSinImagen, tamanoSinImagen } from '../../rotulos/imagenQueVuelve.js';

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const caja = { x: 1, y: 2, w: 28.1, h: 4, rotation: 0 }; const hallada = { x: 5, y: 3, w: 18.6, h: 2.8, rotation: 0 };
const s = { arteFile: 'chico.png', wPx: 1000, hPx: 500, textBox: caja, deteccion: { tipo: 'mano', confianza: 'alta', visto: true } };
const antes = tamanoSinImagen(s, { incluye: false, obligatorio: true, cajaPorDefecto: hallada });
const p = (wPx, hPx) => ({ dataUrl: 'data:n', ext: 'png', wPx, hPx, textBox: hallada, tipo: 'libre', confianza: 'media', giro: 0 });
const poner = (a, q) => ponerImagen({ key: 'chico', antes: a, p: q, original: { dataUrl: 'data:o', ext: 'png' }, nombreNuevo: 'nuevo' });

let r = poner(antes, p(1000, 500));
ok(r.slot.textBox === caja && r.slot.obligatorio === true && r.slot.incluye === false && r.aviso === '' && r.slot.alterna === null && r.slot.dataUrl === 'data:n', 'la misma imagen (el 83 chico): quedan 28,1 × 4,0 y el fondo obligatorio');
r = poner(antes, p(2010, 1000)); ok(r.slot.textBox === caja && r.slot.obligatorio && r.aviso === '', 'la misma en otra medida, igual');
r = poner(antes, p(1000, 700)); ok(r.slot.textBox === caja && r.slot.obligatorio && /proporción/.test(r.aviso) && /recuadro del nombre y «Fondo obligatorio»/.test(r.aviso) && r.slot.alterna.textBox === hallada, 'otra proporción: se conserva, se avisa y el nuevo queda para elegir');
r = poner({ ...antes, ...poner(antes, p(1000, 700)).slot }, p(1000, 500)); ok(r.aviso === '' && r.slot.textBox === caja && r.slot.obligatorio, 'después de probar una equivocada, la correcta entra sin aviso');
r = poner(tamanoSinImagen({ ...s, wPx: null }, { incluye: false, obligatorio: false }), p(1000, 500)); ok(/no se pudo comparar/.test(r.aviso) && r.slot.textBox === caja, 'sin la medida de antes: avisa');
r = poner(null, p(1000, 500)); ok(r.slot.textBox === hallada && !r.slot.obligatorio && r.aviso === '', 'un tamaño nuevo: el que encuentra el programa, sin avisos');
r = poner({ ...antes, incluye: true, obligatorio: false, guardado: { textBox: caja, incluye: true } }, p(1000, 500)); ok(r.slot.incluye === true, 'también la marca "el arte ya trae el recuadro"');
ok(tamanoSinImagen({}, { cajaPorDefecto: hallada }).textBox === hallada && mismaProporcion({}, p(1, 1)) === null, 'fichas viejas sin datos');

let q = preguntaPorLosSinImagen({ slots: { grande: {} }, sinImagen: { chico: antes } });
ok(q.claves.join() === 'chico' && /^Al chico le sigue faltando la imagen\./.test(q.pregunta) && /Cancelar: queda como está/.test(q.pregunta), 'guardar sin cargarla pregunta');
q = preguntaPorLosSinImagen({ slots: { chico: {} }, sinImagen: { chico: antes, grande: antes } }); ok(q.claves.join() === 'grande', 'la que ya se cargó no cuenta');
ok(preguntaPorLosSinImagen({ slots: {} }).pregunta === '' && preguntaPorLosSinImagen(null).claves.length === 0, 'si están todas no pregunta');

const modal = fs.readFileSync(new URL('../../components/RotulosManagerModal.jsx', import.meta.url), 'utf8');
ok(/!window\.confirm\(sin\.pregunta\)\) \{\s*for \(const key of sin\.claves\) \{ sizes\[key\] = \{ conservar: true, aunqueFalte: true \}/.test(modal), 'si se cancela, el tamaño se guarda como estaba');
console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
