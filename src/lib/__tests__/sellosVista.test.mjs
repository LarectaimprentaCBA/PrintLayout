// SELLOS, entrega 2: lo que muestran las pantallas (vista previa y textos de publicar).
// Correr: node src/lib/__tests__/sellosVista.test.mjs
import fs from 'node:fs';
import { abrirTipografia } from '../../sellos/pdfSello.js';
import { leerDibujoSvg } from '../../sellos/svgDibujo.js';
import { letrasQueFaltan, nombreDeTipografia, tamanosDelDibujo, vistaDeSugerido } from '../../sellos/vistaSello.js';
import { planDePublicacion, resumenSellos } from '../../sellos/textosPublicar.js';

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const dir = new URL('../../../electron/sellos/tipografias/', import.meta.url);
const abrir = (f) => abrirTipografia(fs.readFileSync(new URL(f, dir)));
const comic = await abrir('ComicNeue-Bold.ttf'); const arimo = await abrir('Arimo-Regular.ttf');
const dibujo = leerDibujoSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="8mm" viewBox="0 0 10 8"><path d="M0 0H10V8H0Z"/><path fill="none" stroke="#000" stroke-width="1" d="M1 1H5"/></svg>');
const S = { aparato: '910', orientacion: 'horizontal', mayusculas: true, datos: [{ texto: 'Hoja', relleno: 'puntos' }, { texto: ' ', relleno: 'puntos' }], dibujo_id: null };
const ver = (c = {}, nombre = 'Ana', d = null) => vistaDeSugerido({ sugerido: { ...S, ...c }, nombre, tipografia: comic, dibujo: d, medidas: d && { ancho: 10, alto: 8 } });

let v = ver();
ok(v.ok && v.ancho === 25 && v.alto === 12 && /^Nombre: \d+,\d pt · Datos: \d+,\d pt$/.test(v.detalle), `se arma con sus medidas; el dato sin escribir no cuenta (${v.detalle})`);
ok(ver({ mayusculas: false }).caminos[1].d !== v.caminos[1].d, 'mayúsculas sí y no dan distinto');
v = ver({ orientacion: 'vertical', dibujo_id: 'x' }, 'Ana', dibujo);
ok(v.ok && v.ancho === 12 && v.alto === 25 && v.caminos[0].fill === '#000' && v.caminos[1].stroke === '#000' && v.caminos[1].strokeWidth > 0 && /Dibujo: 11,0 × 8,8 mm/.test(v.detalle), `vertical con dibujo: relleno y línea (${v.detalle})`);
ok(/a lo ancho.*8 pt/.test(ver({}, 'Wilhelmina Etchegaray Montenegro').motivo), 'si no entra dice por qué');
ok(/nombre de prueba/.test(ver({}, ' ').motivo) && /falta el dibujo/.test(ver({ dibujo_id: 'x' }).motivo) && /no tiene Ж/.test(ver({}, 'Ж').motivo), 'sin nombre, sin dibujo o sin esa letra');
const t = tamanosDelDibujo({ ancho: 10, alto: 8 }, comic.metricas);
ok(t.length === 3 && t[0].alto > t[1].alto && t[2].ancho === 7 && Math.abs(t[2].alto - 5.6) < 1e-9, 'los tamaños en que puede quedar');
ok(letrasQueFaltan(comic.metricas).length === 0 && letrasQueFaltan({ glifo: (c) => (c === 241 ? null : [1]) }).join() === 'ñ', 'letras que faltan');
ok(nombreDeTipografia(comic.font) === 'Comic Neue negrita' && nombreDeTipografia(arimo.font) === 'Arimo' && nombreDeTipografia({}, 'letra') === 'letra', 'el nombre sale del archivo');

const x = (tipo, id, porque) => ({ tipo, id, nombre: id, porque });
const c = { nuevos: [x('dibujos', 'a'), x('dibujos', 'b'), x('tipografias', 't')], cambian: [], prenden: [], arrastran: [], iguales: 1, apagan: [x('dibujos', 'z', 'apagado')], ajenos: [x('dibujos', 'w')], muchos: true, noSePublican: [{ nombre: 'S', porque: 'usa un dibujo apagado' }], faltan: [], sinTipografias: false };
let p = planDePublicacion(c);
ok(/2 dibujos y 1 tipografía/.test(p.lineas[0]) && /«dibujo z»/.test(p.lineas[1]) && !p.lineas.join().includes('dibujo w') && p.ajenos.ids[0] === 'dibujos/w' && p.ajenos.muchos && !p.nada, 'el plan separa lo propio de lo que esta PC no tiene');
p = planDePublicacion({ ...c, prenden: [x('sugeridos', 's')], arrastran: [x('sugeridos', 'q')] });
ok(p.lineas.some((l) => /vuelven a prender.*«sugerido s»/.test(l)) && !p.lineas.join().includes('sugerido q') && /salvo que tildes.*«sugerido q»/.test(p.ajenos.texto), 'lo que se prende, y lo que depende de la casilla, dicho aparte');
p = planDePublicacion({ ...c, nuevos: [], apagan: [], ajenos: [], noSePublican: [], sinTipografias: true });
ok(p.nada && p.bloqueo && p.ajenos === null, 'sin tipografías se frena');
const r = { publicado: true, nuevos: [], cambian: [], prenden: [], apagados: [], noSePublican: [], faltan: [], ajenosActivos: [], avisos: [], archivosSubidos: 0, archivosSinCambios: 85 };
ok(resumenSellos(r).kind === 'ok' && resumenSellos({ ...r, ajenosActivos: [x('dibujos', 'w')] }).kind === 'aviso' && resumenSellos({ ...r, sinApagarPorque: 'muchos' }).kind === 'aviso', 'resumen: bien o para mirar');
const f = resumenSellos({ publicado: false, motivo: 'M.', errores: [{ nombre: 'Q01', error: '500' }] });
ok(f.kind === 'err' && /Q01: 500/.test(f.text) && /como estaba/.test(f.text) && !/como estaba/.test(resumenSellos({ publicado: false, aMedias: true, motivo: 'M.', errores: [] }).text), 'si falló dice qué y cómo quedó la web');
console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
