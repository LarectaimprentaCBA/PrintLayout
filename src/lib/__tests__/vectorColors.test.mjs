// Vectorizar: los GRUPOS de colores (unir parecidos, quitar, más/menos colores).
// Corre con: node src/lib/__tests__/vectorColors.test.mjs
import {
  agruparAuto, unir, ocultar, pintar, menosColores, masColores, puedeMas, paraMotor,
  cuantosVisibles, labAHex, centroDe, hexDe, pxDe, ordenar, UMBRAL_AUTO,
  colorLimpio, parecidos, medidaInicial, absorberVacios, MAX_AUTO,
} from '../vectorColors.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const fino = (L, a, b, peso, px = peso) => ({ lab: [L, a, b], peso, px, hex: labAHex([L, a, b]) });
const idsDe = (grupos) => grupos.map((g) => g.ids.join(',')).join(' | ');
const todos = (grupos) => grupos.flatMap((g) => g.ids).sort((x, y) => x - y).join(',');

// --- color ---
check('Lab blanco → #ffffff', labAHex([100, 0, 0]) === '#ffffff', labAHex([100, 0, 0]));
check('Lab negro → #000000', labAHex([0, 0, 0]) === '#000000', labAHex([0, 0, 0]));
check('Lab rojo puro → #ff0000', labAHex([53.2408, 80.0925, 67.2032]) === '#ff0000', labAHex([53.2408, 80.0925, 67.2032]));
check('Lab gris medio → #777777', labAHex([50, 0, 0]) === '#777777', labAHex([50, 0, 0]));
check('fuera de gama no rompe', /^#[0-9a-f]{6}$/.test(labAHex([50, 200, -200])));

// Un dibujo: fondo blanco, contorno marrón partido en 3 tonos parecidos, un
// rojo, y una mejilla rosa chica.
const finos = [
  fino(98, 0, 2, 500000),    // 0 blanco
  fino(30, 12, 20, 60000),   // 1 marrón
  fino(33, 13, 22, 20000),   // 2 marrón (dE ~3,7)
  fino(27, 10, 17, 9000),    // 3 marrón (dE ~4,7)
  fino(50, 65, 45, 40000),   // 4 rojo
  fino(75, 30, 5, 3000),     // 5 rosa (chico pero distinto)
  fino(96, 1, 6, 30000),     // 6 crema casi blanco (dE ~4,6 del blanco)
  fino(60, 5, 5, 40),        // 7 gris suelto: ruido (peso 40)
];

// --- arranque ---
{
  const g = agruparAuto(finos, { minPx: 700 });
  check('auto: todos los finos quedan en algún grupo, una sola vez', todos(g) === '0,1,2,3,4,5,6,7', todos(g));
  check('auto: los 3 marrones quedan juntos', g.some((x) => [1, 2, 3].every((i) => x.ids.includes(i))), idsDe(g));
  check('auto: blanco y crema juntos', g.some((x) => x.ids.includes(0) && x.ids.includes(6)), idsDe(g));
  check('auto: el rosa chico queda como color propio', g.some((x) => x.ids.includes(5) && ![0, 1, 2, 3, 4, 6].some((i) => x.ids.includes(i))), idsDe(g));
  check('auto: el rojo queda aparte', g.some((x) => x.ids.join() === '4'), idsDe(g));
  check('auto: el ruido se suma a otro (no es un color más)', g.length === 4, `${g.length}: ${idsDe(g)}`);
  check('auto: ordenados de mayor a menor', g[0].ids.includes(0) && pxDe(g[0], finos) >= pxDe(g[1], finos));
  const sinMin = agruparAuto(finos);
  check('auto sin mínimo: el ruido queda como color', sinMin.length === 5, idsDe(sinMin));
  check('auto: umbral más fino separa más', agruparAuto(finos, { umbral: 2 }).length > sinMin.length);
  check('auto: umbral enorme → un solo color', agruparAuto(finos, { umbral: 500 }).length === 1);
  check('auto: sin finos → nada', agruparAuto([]).length === 0 && agruparAuto(null).length === 0);
  check('auto: un solo fino', agruparAuto([fino(50, 0, 0, 10)]).length === 1);
  check('auto: todo ruido no deja la lista vacía', agruparAuto([fino(50, 0, 0, 10), fino(10, 0, 0, 5)], { minPx: 1000 }).length >= 1);
  check('umbral de arranque = 9,2', UMBRAL_AUTO === 9.2);
}

// --- una foto: muchísimos tonos → arranca con un tope de colores ---
{
  // 200 tonos bien repartidos (un degradé por toda la gama), todos con peso.
  const foto = [];
  for (let i = 0; i < 200; i++) foto.push(fino(5 + (i % 20) * 4.7, -60 + Math.floor(i / 20) * 13, -50 + ((i * 7) % 20) * 5.5, 2000 + i));
  const g = agruparAuto(foto, { minPx: 100 });
  check(`foto: arranca con ${MAX_AUTO} colores como mucho`, g.length <= MAX_AUTO && g.length >= MAX_AUTO - 5, `${g.length}`);
  check('foto: no pierde ni repite tonos', g.flatMap((x) => x.ids).sort((a, b) => a - b).join() === foto.map((_, i) => i).join());
  check('foto: con tope más alto deja más', agruparAuto(foto, { minPx: 100, maxGrupos: 80 }).length > g.length);
  check('foto: el dibujo de 8 tonos no cambia por el tope', agruparAuto(finos, { minPx: 700 }).length === 4);
}

// --- unir (el botón estrella) ---
{
  const base = finos.map((_, i) => ({ ids: [i] }));
  const u = unir(base, [1, 2, 3], finos);
  check('unir: quedan 6 grupos', u.length === 6, idsDe(u));
  const marron = u.find((g) => g.ids.includes(1));
  check('unir: el grupo trae los tres', marron.ids.join() === '1,2,3', marron.ids.join());
  check('unir: toma el color del MÁS GRANDE (no una mezcla)', marron.hex === labAHex(finos[1].lab), marron.hex);
  check('unir: no pierde ni repite finos', todos(u) === '0,1,2,3,4,5,6,7');
  check('unir: no toca la lista original', base.length === 8 && !base[1].hex);
  check('unir: uno solo → no cambia', unir(base, [2], finos) === base);
  check('unir: índices repetidos o que no existen', unir(base, [1, 1, 99], finos) === base);
  const pintado = pintar(base, 2, '#00ff00');
  const u2 = unir(pintado, [1, 2], finos);
  check('unir: si el grande no tiene color a mano, gana el suyo', u2.find((g) => g.ids.includes(1)).hex === labAHex(finos[1].lab));
  const u3 = unir(pintar(base, 1, '#00ff00'), [1, 2], finos);
  check('unir: respeta el color elegido a mano del grande', u3.find((g) => g.ids.includes(1)).hex === '#00ff00');
  const oc = ocultar(base, [1, 2]);
  check('unir: dos quitados siguen quitados', unir(oc, [1, 2], finos).find((g) => g.ids.includes(1)).oculto === true);
  check('unir: quitado + visible → visible', !unir(oc, [1, 4], finos).find((g) => g.ids.includes(1)).oculto);
}

// --- quitar / restaurar / pintar ---
{
  const base = agruparAuto(finos, { minPx: 700 });
  const q = ocultar(base, [0]);
  check('quitar: marca el grupo', q[0].oculto === true && !q[1].oculto);
  check('quitar: se ven uno menos', cuantosVisibles(q) === cuantosVisibles(base) - 1);
  check('quitar: no toca la original', !base[0].oculto);
  const r = ocultar(q, [0], false);
  check('restaurar: vuelve', !r[0].oculto && !('oculto' in r[0]));
  check('ordenar: los quitados van al final', ordenar(q, finos).at(-1).oculto === true);
  const p = pintar(base, 1, '#12AB34');
  check('pintar: guarda el color en minúsculas', p[1].hex === '#12ab34');
  check('pintar: color inválido → vuelve al suyo', !('hex' in pintar(p, 1, 'rojo')[1]));
  check('hexDe: elegido a mano o promedio', hexDe(p[1], finos) === '#12ab34' && hexDe(base[1], finos) === labAHex(centroDe(base[1].ids, finos).lab));
}

// --- más / menos colores ---
{
  const base = finos.map((_, i) => ({ ids: [i] }));
  const m = menosColores(base, finos);
  check('menos: un grupo menos', m.length === 7, idsDe(m));
  check('menos: une los dos MÁS parecidos (los marrones 1 y 2)', m.some((g) => g.ids.join() === '1,2'), idsDe(m));
  check('menos: sin color a mano no inventa uno', !m.find((g) => g.ids.join() === '1,2').hex);
  let g = base;
  for (let i = 0; i < 20 && g; i++) { const s = menosColores(g, finos); if (!s) break; g = s; }
  check('menos: hasta quedar en uno, después no hace nada', g.length === 1 && menosColores(g, finos) === null);
  check('menos: no pierde finos', todos(g) === '0,1,2,3,4,5,6,7');
  const conOculto = ocultar(base, [1]);
  const m2 = menosColores(conOculto, finos);
  check('menos: no toca los quitados', m2.some((x) => x.oculto && x.ids.join() === '1'), idsDe(m2));
  check('menos: con color a mano en el grande lo respeta', menosColores(pintar(base, 1, '#00ff00'), finos).find((x) => x.ids.includes(1)).hex === '#00ff00');

  const auto = agruparAuto(finos, { minPx: 700 });
  check('más: se puede (hay grupos con varios tonos)', puedeMas(auto) === true);
  const mas = masColores(auto, finos);
  check('más: un grupo más', mas.length === auto.length + 1, idsDe(mas));
  check('más: no pierde finos', todos(mas) === '0,1,2,3,4,5,6,7');
  let h = auto;
  for (let i = 0; i < 20; i++) { const s = masColores(h, finos); if (!s) break; h = s; }
  check('más: hasta un grupo por tono, después no hace nada', h.length === 8 && masColores(h, finos) === null && puedeMas(h) === false);
  const ida = menosColores(masColores(auto, finos), finos);
  check('más y después menos → vuelve a lo mismo', idsDe(ida) === idsDe(auto), `${idsDe(ida)} vs ${idsDe(auto)}`);
  check('más: no parte los quitados', masColores(ocultar([{ ids: [0, 4] }], [0]), finos) === null);
}

// --- blanco y negro puros ---
check('casi blanco → blanco puro', colorLimpio('#fefefe') === '#ffffff' && colorLimpio('#FBFCFD') === '#ffffff');
check('crema NO es blanco', colorLimpio('#fbfcf8') === '#fbfcf8' && colorLimpio('#f4ebde') === '#f4ebde');
check('casi negro → negro puro', colorLimpio('#030201') === '#000000');
check('gris oscuro NO es negro', colorLimpio('#0b0705') === '#0b0705');
check('color inválido queda igual', colorLimpio('rojo') === 'rojo');
check('hexDe limpia el promedio', hexDe({ ids: [0] }, [fino(99.6, 0, 0, 10)]) === '#ffffff', hexDe({ ids: [0] }, [fino(99.6, 0, 0, 10)]));
check('hexDe no toca el color elegido a mano', hexDe({ ids: [0], hex: '#fefefe' }, [fino(50, 0, 0, 10)]) === '#fefefe');

// --- reparto al color más cercano ---
{
  // Un degradé de tonos entre el blanco y el beige: la unión de a pares los
  // encadena; al final cada tono tiene que quedar con el color más cercano.
  const f = [fino(98, 0, 2, 900000), fino(90, 2, 14, 20000), fino(95.5, 0.6, 5, 300), fino(92.5, 1.5, 10, 5000), fino(94, 1, 7.5, 200)];
  const d = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  for (const umbral of [3, 5, 9.2]) {
    const g = agruparAuto(f, { umbral });
    check(`reparto (umbral ${umbral}): no pierde ni repite tonos`, todos(g) === '0,1,2,3,4', idsDe(g));
    check(`reparto (umbral ${umbral}): cada tono queda con el color más cercano`,
      g.every((x) => x.ids.every((i) => g.every((y) => d(f[i].lab, centroDe(x.ids, f).lab) <= d(f[i].lab, centroDe(y.ids, f).lab) + 1.5))),
      idsDe(g));
  }
}

// --- colores que quedaron sin área al trazar ---
{
  const base = finos.map((_, i) => ({ ids: [i] }));
  const areas = [500000, 60000, 0, 9000, 40000, 3000, 30000, 0];
  const a = absorberVacios(base, areas, finos);
  check('vacíos: desaparecen de la lista', a.length === 6, idsDe(a));
  check('vacíos: no se pierde ningún tono', todos(a) === '0,1,2,3,4,5,6,7');
  check('vacíos: el marrón sin área va con el marrón más parecido', a.some((g) => g.ids.join() === '1,2'), idsDe(a));
  check('vacíos: el que recibe NO cambia de color', a.find((g) => g.ids.join() === '1,2').hex === hexDe(base[1], finos));
  check('vacíos: los demás quedan intactos', a.find((g) => g.ids.join() === '4') === base[4]);
  check('vacíos: si no hay ninguno, devuelve lo mismo', absorberVacios(base, areas.map(() => 5), finos) === base);
  check('vacíos: si TODOS están vacíos no toca nada', absorberVacios(base, areas.map(() => 0), finos) === base);
  check('vacíos: un quitado (sin área a propósito) no se toca', absorberVacios(ocultar(base, [4]), [500000, 60000, 1, 9000, 0, 3000, 30000, 1], finos).some((g) => g.oculto && g.ids.join() === '4'));
  check('vacíos: sin áreas no rompe', Array.isArray(absorberVacios(base, null, finos)));
}

// --- elegir parecidos ---
{
  const base = finos.map((_, i) => ({ ids: [i] }));
  check('parecidos: de un marrón, los otros dos marrones', parecidos(base, [1], finos).join() === '2,3', parecidos(base, [1], finos).join());
  check('parecidos: del blanco, el crema', parecidos(base, [0], finos).join() === '6', parecidos(base, [0], finos).join());
  check('parecidos: del rojo, ninguno', parecidos(base, [4], finos).length === 0);
  check('parecidos: sin elegidos → nada', parecidos(base, [], finos).length === 0);
  check('parecidos: no devuelve quitados', parecidos(ocultar(base, [2]), [1], finos).join() === '3');
  check('parecidos: no devuelve los ya elegidos', !parecidos(base, [1, 2], finos).includes(1) && !parecidos(base, [1, 2], finos).includes(2));
}

// --- medida inicial ---
{
  const a = medidaInicial(1024, 1024);
  check('medida: 1024 px a 300 ppp = 86,7 mm', a.w === 86.7 && a.h === 86.7, JSON.stringify(a));
  const b = medidaInicial(500, 250);
  check('medida: imagen chica → 80 mm de lado mayor', b.w === 80 && b.h === 40, JSON.stringify(b));
  const c = medidaInicial(3000, 6000);
  check('medida: imagen enorme → tope 190 mm (entra en A4)', c.h === 190 && c.w === 95, JSON.stringify(c));
  check('medida: datos rotos no rompen', medidaInicial(0, null).w > 0);
}

// --- lo que va al motor ---
{
  const g = pintar(ocultar(agruparAuto(finos, { minPx: 700 }), [0]), 1, '#abcdef');
  const m = paraMotor(g, finos);
  check('motor: un pedido por grupo', m.length === g.length);
  check('motor: cada uno con ids, color y si está quitado', m.every((x) => Array.isArray(x.ids) && /^#[0-9a-f]{6}$/.test(x.hex) && typeof x.oculto === 'boolean'));
  check('motor: respeta quitado y color a mano', m[0].oculto === true && m[1].hex === '#abcdef');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
