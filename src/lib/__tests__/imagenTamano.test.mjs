// Cuentas de "Mejorar imagen" / "Quitar fondo" (src/lib/imagenTamano.js).
// Correr:  node src/lib/__tests__/imagenTamano.test.mjs
import {
  escalaReal, tamanoMejorado, puedeMejorar, tamanoImpresion, textoImpresion,
  tiempoEstimado, nombreSalida, pasoTolerancia, MAX_SALIDA_PX,
} from '../imagenTamano.js';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg + (extra ? '  ' + extra : '')); } };

console.log('\n1) cuánto se agranda');
ok(escalaReal(800, 600, 4) === 4 && escalaReal(800, 600, 2) === 2, 'una imagen chica se agranda lo pedido');
let t = tamanoMejorado(800, 600, 4);
ok(t.w === 3200 && t.h === 2400, '800×600 ×4 = 3200×2400');
t = tamanoMejorado(2400, 2400, 4);
ok(t.w * t.h <= MAX_SALIDA_PX * 1.001 && t.escala < 4 && t.escala > 2, `2400×2400 ×4 se frena en el tope (×${t.escala.toFixed(2)} → ${t.w}×${t.h})`);
ok(Math.abs(t.w / t.h - 1) < 0.001, 'sin deformar');
ok(escalaReal(9000, 9000, 4) === 1, 'algo enorme no se agranda (nunca achica)');
ok(puedeMejorar(1000, 1000, 'foto') && puedeMejorar(2000, 2000, 'foto'), 'una foto de hasta 4 MP se puede mejorar');
ok(!puedeMejorar(2100, 2000, 'foto') && puedeMejorar(2100, 2000, 'dibujo'), '4,2 MP: como foto no, como dibujo sí');
ok(!puedeMejorar(3000, 2100, 'dibujo'), '6,3 MP: tampoco como dibujo');
ok(puedeMejorar(2100, 2000, 'foto', { foto: 5e6 }), 'los topes los manda el motor');

console.log('\n2) hasta qué tamaño imprime bien');
const i = tamanoImpresion(3543, 2362);
ok(Math.abs(i.w - 30) < 0.05 && Math.abs(i.h - 20) < 0.05, `3543×2362 px = 30 × 20 cm a 300 ppp (${i.w} × ${i.h})`);
ok(textoImpresion(3543, 2362) === '30 × 20 cm', 'en palabras, sin decimales cuando es grande');
ok(textoImpresion(800, 600) === '6,8 × 5,1 cm', `con un decimal y coma cuando es chico (${textoImpresion(800, 600)})`);

console.log('\n3) cuánto tarda');
ok(tiempoEstimado(200, 200, 'dibujo') === 'unos segundos', 'un ícono: unos segundos');
ok(/^unos \d0 segundos$/.test(tiempoEstimado(1000, 1000, 'dibujo')), `un logo de 1 MP (${tiempoEstimado(1000, 1000, 'dibujo')})`);
ok(tiempoEstimado(1000, 1000, 'foto') === 'cerca de 1 minuto', `una foto de 1 MP (${tiempoEstimado(1000, 1000, 'foto')})`);
ok(/^unos [2-5] minutos$/.test(tiempoEstimado(2000, 1800, 'foto')), `una foto de 3,6 MP (${tiempoEstimado(2000, 1800, 'foto')})`);

console.log('\n4) nombre del archivo');
ok(nombreSalida('logo.jpeg', { fondo: 'liso' }) === 'logo (sin fondo).png', 'sin fondo');
ok(nombreSalida('foto de ana.JPG', { mejorar: 'foto', escala: 4 }, 'jpg') === 'foto de ana (mejorada ×4).jpg', 'mejorada');
ok(nombreSalida('a.b.png', { fondo: 'ia', mejorar: 'dibujo', escala: 2 }) === 'a.b (sin fondo, mejorada ×2).png', 'las dos cosas');
ok(nombreSalida('x.png', { mejorar: 'foto', escala: 2.58 }) === 'x (mejorada ×2,6).png', 'la escala real, con coma');
ok(nombreSalida('', {}) === 'imagen.png' && nombreSalida('a/b:c?.png', {}) === 'a_b_c_.png', 'sin nombre o con caracteres prohibidos');

console.log('\n5) sensibilidad del fondo de un color');
ok(pasoTolerancia(8, 1) === 10 && pasoTolerancia(8, -1) === 6, 'de a 2 cuando es baja');
ok(pasoTolerancia(20, 1) === 24 && pasoTolerancia(24, -1) === 20, 'de a 4 cuando es alta');
ok(pasoTolerancia(2, -1) === 2 && pasoTolerancia(60, 1) === 60, 'con piso y techo');

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
