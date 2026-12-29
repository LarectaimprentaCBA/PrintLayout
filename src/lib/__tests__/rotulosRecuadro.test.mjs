// "Cargar carpeta" de rótulos: el buscador del recuadro del nombre
// (src/rotulos/detectarRecuadro.js). Imágenes armadas acá mismo, píxel por
// píxel (no hay arte de clientes en el repo): un fondo "ocupado" (ruido), un
// fondo liso, un recuadro pintado, un dibujo.
// Correr: node src/lib/__tests__/rotulosRecuadro.test.mjs

import {
  PPM, SANGRADO_MM, TAMANOS, medidaDeTrabajo, formaDeImagen, mayorRectangulo, detectarRecuadro,
  firmaDeArte, distanciaFirmas, emparejarModelos, arteIncluyeRecuadroDe, motivosParaRevisar,
  mapaDeArte, medirBajoCaja, cajaCaeBien, CAMBIO_DE_COLOR, MAS_DIBUJO,
} from '../../rotulos/detectarRecuadro.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const cerca = (a, b, tol) => Math.abs(a - b) <= tol;
const cajaCerca = (b, e, tol = 0.6) => cerca(b.x, e.x, tol) && cerca(b.y, e.y, tol) && cerca(b.x + b.w, e.x + e.w, tol) && cerca(b.y + b.h, e.y + e.h, tol);
const ver = (b) => `(${b.x}, ${b.y}, ${b.w}×${b.h}, ${b.rotation}°)`;
// La caja queda DENTRO del recuadro pintado `e`, con un aire parejo: el que el
// programa le deja al nombre cuando dibuja él el recuadro (0,8 mm; menos en el
// chico). Con el arte que ya trae el recuadro ese aire lo tiene que dar la caja.
const conAire = (b, e, min = 0.3, max = 1.0) => [b.x - e.x, b.y - e.y, e.x + e.w - b.x - b.w, e.y + e.h - b.y - b.h]
  .every((d) => d >= min - 1e-9 && d <= max + 1e-9);

// ---- armado de imágenes de prueba (coordenadas en mm del CORTE) ----
function azar(semilla) { let s = semilla >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function nueva(W, H, color = [255, 255, 255]) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { d[i * 4] = color[0]; d[i * 4 + 1] = color[1]; d[i * 4 + 2] = color[2]; d[i * 4 + 3] = 255; }
  return { W, H, d };
}
const px = (mm) => Math.round((mm + SANGRADO_MM) * PPM);
function rect(img, x, y, w, h, color) {
  for (let j = Math.max(0, px(y)); j < Math.min(img.H, px(y + h)); j++) {
    for (let i = Math.max(0, px(x)); i < Math.min(img.W, px(x + w)); i++) {
      const k = (j * img.W + i) * 4; img.d[k] = color[0]; img.d[k + 1] = color[1]; img.d[k + 2] = color[2];
    }
  }
}
// Dibujo "ocupado": cuadraditos de 4 px de colores al azar.
function ruido(img, x, y, w, h, semilla = 7) {
  const r = azar(semilla);
  const x0 = Math.max(0, px(x)); const y0 = Math.max(0, px(y));
  const x1 = Math.min(img.W, px(x + w)); const y1 = Math.min(img.H, px(y + h));
  for (let j = y0; j < y1; j += 4) {
    for (let i = x0; i < x1; i += 4) {
      const c = [Math.floor(r() * 256), Math.floor(r() * 256), Math.floor(r() * 256)];
      for (let dj = 0; dj < 4 && j + dj < y1; dj++) for (let di = 0; di < 4 && i + di < x1; di++) {
        const k = ((j + dj) * img.W + i + di) * 4; img.d[k] = c[0]; img.d[k + 1] = c[1]; img.d[k + 2] = c[2];
      }
    }
  }
}
const base = (key, color) => { const { W, H } = medidaDeTrabajo(key); return nueva(W, H, color); };
const todo = (key) => [-SANGRADO_MM, -SANGRADO_MM, TAMANOS[key].cutW + 2 * SANGRADO_MM, TAMANOS[key].cutH + 2 * SANGRADO_MM];
const buscar = (img, key, op) => detectarRecuadro(img.d, img.W, img.H, key, op);

console.log('A. Recuadro blanco pintado sobre una foto (grande)');
{
  const img = base('grande'); ruido(img, ...todo('grande'));
  rect(img, 6, 26, 48, 10, [255, 255, 255]);
  const r = buscar(img, 'grande');
  ok(r.tipo === 'recuadro' && r.confianza === 'alta', `lo reconoce como recuadro pintado, seguro (${r.tipo}/${r.confianza})`);
  ok(r.incluyeRecuadro === true, 'marca "el arte ya incluye el recuadro"');
  ok(conAire(r.textBox, { x: 6, y: 26, w: 48, h: 10 }), `la caja es el recuadro, con un aire de 0,3 a 1 mm por lado ${ver(r.textBox)}`);
}

console.log('B. Fondo liso con el dibujo a un costado (grande)');
{
  const img = base('grande', [240, 208, 216]); ruido(img, 3, 5, 22, 30);
  const r = buscar(img, 'grande');
  ok(r.tipo === 'libre' && r.confianza === 'media', `zona libre (${r.tipo}/${r.confianza})`);
  ok(r.incluyeRecuadro === false, 'el recuadro lo dibuja el programa');
  ok(r.textBox.x >= 25 && r.textBox.x + r.textBox.w <= 58.01 && r.textBox.y >= 1.99 && r.textBox.y + r.textBox.h <= 38.01, `queda al lado del dibujo y en la zona segura ${ver(r.textBox)}`);
  ok(r.textBox.w * r.textBox.h > 0.7 * 32 * 36, 'aprovecha casi todo el lugar libre');
}

console.log('C. Todo dibujo, sin lugar');
for (const key of ['grande', 'intermedio', 'chico']) {
  const img = base(key); ruido(img, ...todo(key));
  const r = buscar(img, key);
  const t = TAMANOS[key];
  ok(r.tipo === 'nada' && r.confianza === 'baja', `${key}: queda para revisar (${r.tipo}/${r.confianza})`);
  ok(r.textBox.x >= 0 && r.textBox.y >= 0 && r.textBox.x + r.textBox.w <= t.cutW && r.textBox.y + r.textBox.h <= t.cutH && r.textBox.w > 10, `${key}: con una caja por defecto dentro del rótulo ${ver(r.textBox)}`);
  ok(motivosParaRevisar({ grande: { confianza: 'alta' }, intermedio: { confianza: 'alta' }, chico: { confianza: 'alta' }, [key]: { confianza: r.confianza } }).length === 1, `${key}: y el modelo queda con un motivo para revisar`);
}

console.log('D. Fondo suave (acuarela): todo el rótulo');
{
  const img = base('grande');
  for (let j = 0; j < img.H; j++) for (let i = 0; i < img.W; i++) { const k = (j * img.W + i) * 4; img.d[k] = 200 + Math.round(40 * i / img.W); img.d[k + 1] = 230 - Math.round(30 * j / img.H); img.d[k + 2] = 240; }
  const r = buscar(img, 'grande');
  ok(r.tipo === 'suave', `lo toma como fondo suave (${r.tipo})`);
  ok(cajaCerca(r.textBox, { x: 2, y: 2, w: 56, h: 36 }, 0.01), `usa toda la zona segura ${ver(r.textBox)}`);
}

console.log('E. Chico: dibujo a la izquierda + recuadro blanco');
{
  const img = base('chico', [30, 60, 140]); ruido(img, -1, -1, 9, 9);
  rect(img, 10, 1.5, 28, 4, [255, 255, 255]);
  const r = buscar(img, 'chico');
  ok(r.tipo === 'recuadro' && r.incluyeRecuadro, `recuadro pintado (${r.tipo})`);
  ok(conAire(r.textBox, { x: 10, y: 1.5, w: 28, h: 4 }, 0.2, 0.8), `la caja es el recuadro, con menos aire porque es bajito ${ver(r.textBox)}`);
  ok(r.textBox.h >= 2.6, `y le queda alto para la letra (${r.textBox.h} mm de 4)`);
}

console.log('F. Mediano: el recuadro pintado está pegado al borde de abajo');
{
  const img = base('intermedio'); ruido(img, ...todo('intermedio'));
  rect(img, 4, 14.2, 32, 4.8, [255, 255, 255]); // llega a 19 mm de un rótulo de 20
  const r = buscar(img, 'intermedio');
  ok(r.tipo === 'recuadro', `igual lo toma (${r.tipo}/${r.confianza})`);
  ok(r.textBox.y + r.textBox.h > 18.05 && r.textBox.y + r.textBox.h <= 18.81, `baja más que la zona segura (18 mm), sin pasar de 1,2 mm del corte ${ver(r.textBox)}`);
  ok(r.textBox.h >= 3.2, `y usa casi todo el alto del recuadro (${r.textBox.h} mm de 4,8)`);
}

console.log('G. Recuadro de color pintado, sobre fondo blanco con un dibujo');
{
  const img = base('grande'); ruido(img, 3, 4, 18, 32);
  rect(img, 26, 12, 30, 22, [236, 64, 150]);
  const r = buscar(img, 'grande');
  ok(r.tipo === 'recuadro' && r.incluyeRecuadro, `recuadro pintado (${r.tipo}/${r.confianza})`);
  ok(conAire(r.textBox, { x: 26, y: 12, w: 30, h: 22 }), `la caja es el recuadro rosa ${ver(r.textBox)}`);
}

console.log('H. Arte vertical (el rótulo se lee parado)');
{
  // El diseño parado: 40 de ancho × 60 de alto, recuadro blanco abajo.
  const Wp = Math.round((40 + 2) * PPM); const Hp = Math.round((60 + 2) * PPM);
  const parado = nueva(Wp, Hp); ruido(parado, -1, -1, 42, 62, 11);
  rect(parado, 4, 48, 32, 8, [255, 255, 255]);
  // Girado a la IZQUIERDA (lo de arriba queda a la izquierda): (x,y) → (y, Wp-1-x)
  const girar = (aIzq) => {
    const g = nueva(Hp, Wp);
    for (let y = 0; y < Hp; y++) for (let x = 0; x < Wp; x++) {
      const gx = aIzq ? y : Hp - 1 - y; const gy = aIzq ? Wp - 1 - x : x;
      for (let c = 0; c < 4; c++) g.d[(gy * Hp + gx) * 4 + c] = parado.d[(y * Wp + x) * 4 + c];
    }
    return g;
  };
  const izq = buscar(girar(true), 'grande', { vertical: 'izq' });
  ok(izq.tipo === 'recuadro' && izq.textBox.rotation === -90, `girado a la izquierda: recuadro, caja a -90° (${izq.tipo}, ${izq.textBox.rotation}°)`);
  ok(izq.textBox.w > 30 && izq.textBox.w < 31.5 && izq.textBox.h > 6 && izq.textBox.h < 7.5, `la caja mide como el recuadro menos el aire (${izq.textBox.w}×${izq.textBox.h} de 32×8)`);
  ok(cerca(izq.textBox.x + izq.textBox.w / 2, 52, 0.6) && cerca(izq.textBox.y + izq.textBox.h / 2, 20, 0.6), `y su centro cae donde quedó el recuadro ${ver(izq.textBox)}`);
  const der = buscar(girar(false), 'grande', { vertical: 'der' });
  ok(der.tipo === 'recuadro' && der.textBox.rotation === 90, `girado a la derecha: caja a 90° (${der.textBox.rotation}°)`);
  ok(cerca(der.textBox.x + der.textBox.w / 2, 8, 0.6) && cerca(der.textBox.y + der.textBox.h / 2, 20, 0.6), `centro del otro lado ${ver(der.textBox)}`);
  const sinSaber = buscar(girar(true), 'grande');
  ok(sinSaber.tipo !== 'recuadro' || sinSaber.textBox.rotation === 0, 'sin saber que es vertical, no inventa una caja girada');
}

console.log('I. Forma de la imagen');
{
  ok(formaDeImagen(474, 83, 'chico').sinSangrado && !formaDeImagen(474, 83, 'chico').rara, 'chico 474×83: viene sin sangrado');
  ok(!formaDeImagen(497, 107, 'chico').sinSangrado, 'chico 497×107: trae sangrado');
  ok(formaDeImagen(710, 474, 'grande').sinSangrado && !formaDeImagen(733, 497, 'grande').sinSangrado, 'grande 710×474 sin sangrado, 733×497 con sangrado');
  ok(formaDeImagen(402, 594, 'grande').vertical && !formaDeImagen(594, 402, 'grande').vertical, '402×594 es vertical');
  ok(!formaDeImagen(594, 402, 'grande').rara, 'y girada (594×402) tiene la forma del rótulo');
  ok(formaDeImagen(800, 800, 'grande').rara, 'una cuadrada no tiene la forma del rótulo');
}

console.log('J. ¿Es el mismo dibujo?');
{
  const a = base('grande', [240, 208, 216]); ruido(a, 3, 5, 22, 30, 3);
  const corrida = base('grande', [240, 208, 216]); ruido(corrida, 3.3, 5.2, 22, 30, 3);
  const otra = base('grande'); ruido(otra, ...todo('grande'), 99); rect(otra, 6, 26, 48, 10, [255, 255, 255]);
  const fa = firmaDeArte(a.d, a.W, a.H); const fc = firmaDeArte(corrida.d, corrida.W, corrida.H); const fo = firmaDeArte(otra.d, otra.W, otra.H);
  ok(fa.length === 16 * 10 * 3, 'la firma son 160 colores');
  ok(distanciaFirmas(fa, fa) === 0, 'la misma imagen: diferencia 0');
  ok(distanciaFirmas(fa, fc) < 10, `la misma corrida 0,3 mm: casi igual (${distanciaFirmas(fa, fc).toFixed(1)})`);
  ok(distanciaFirmas(fa, fo) > 30, `otro dibujo: muy distinta (${distanciaFirmas(fa, fo).toFixed(1)})`);
  ok(distanciaFirmas(fa, null) === Infinity, 'sin firma no se parece a nada');

  const medio = fa.map((v, i) => Math.max(0, Math.min(255, v + (i % 2 ? 18 : -18)))); // parecido (18), no idéntico
  let m = emparejarModelos([{ id: 'v86', nombre: '86', firma: fa }], [{ numero: '86', firma: fo }, { numero: '92', firma: fc }]);
  ok(m.get('92') === 'v86' && !m.has('86'), 'el "86" viejo es el "92" nuevo (mismo dibujo, otro número)');
  m = emparejarModelos([{ id: 'v23', nombre: '23', firma: fa }], [{ numero: '23', firma: medio }]);
  ok(m.get('23') === 'v23', 'mismo número y dibujo parecido: es el mismo');
  m = emparejarModelos([{ id: 'v23', nombre: '23', firma: fa }], [{ numero: '55', firma: medio }]);
  ok(m.size === 0, 'otro número y solo parecido: NO es el mismo');
  m = emparejarModelos([{ id: 'v1', nombre: '1', firma: fa }, { id: 'v2', nombre: '2', firma: fa }], [{ numero: '1', firma: fa }]);
  ok(m.size === 1 && m.get('1') === 'v1', 'cada modelo nuevo toma un solo viejo');
  m = emparejarModelos([{ id: 'v1', nombre: '1', firma: fa }], [{ numero: '1', firma: fa }, { numero: '7', firma: fa }]);
  ok(m.size === 1, 'y cada viejo se usa una sola vez');
  ok(emparejarModelos([], [{ numero: '1', firma: fa }]).size === 0, 'catálogo vacío: nada que emparejar');
}

console.log('K. El modelo entero');
{
  ok(arteIncluyeRecuadroDe({ grande: { tipo: 'recuadro' }, intermedio: { tipo: 'recuadro' }, chico: { tipo: 'libre' } }) === true, 'recuadro pintado en 2 de 3 tamaños → el arte incluye el recuadro');
  ok(arteIncluyeRecuadroDe({ grande: { tipo: 'libre' }, intermedio: { tipo: 'libre' }, chico: { tipo: 'recuadro' } }) === false, 'en 1 de 3 → lo dibuja el programa');
  ok(arteIncluyeRecuadroDe({ grande: null, intermedio: null, chico: null }) === false, 'sin imágenes → no');
  const mot = motivosParaRevisar({ grande: { confianza: 'alta', notas: { rara: true } }, intermedio: null, chico: { confianza: 'baja' } });
  ok(mot.length === 3 && /forma/.test(mot[0]) && /falta el mediano/.test(mot[1]) && /chico/.test(mot[2]), `dice qué mirar: ${mot.join(' | ')}`);
  ok(motivosParaRevisar({ grande: { confianza: 'alta' }, intermedio: { confianza: 'media' }, chico: { confianza: 'alta' } }).length === 0, 'todo claro → listo');
}

console.log('L. Rectángulo más grande');
{
  const W = 8; const H = 5;
  const m = new Uint8Array(W * H).fill(1);
  m[2 * W + 3] = 0; // un hueco
  const r = mayorRectangulo(m, W, H);
  ok(r.area === 20 && r.w === 4 && r.h === 5 && r.x === 4 && r.y === 0, `esquiva el hueco: el costado derecho entero (${r.w}×${r.h} en ${r.x},${r.y})`);
  ok(mayorRectangulo(new Uint8Array(W * H), W, H).area === 0, 'máscara vacía: nada');
  ok(mayorRectangulo(new Uint8Array(W * H).fill(1), W, H).area === 40, 'máscara llena: todo');
}

console.log('Z. ¿El recuadro de antes sigue cayendo bien en el dibujo nuevo? (orden del 29/12, punto 3)');
{
  const mapa = (img) => mapaDeArte(img.d, img.W, img.H);
  const caja = { x: 6, y: 26, w: 48, h: 10, rotation: 0 };
  // El arte de antes: foto con una placa blanca donde va el nombre.
  const antes = base('grande'); ruido(antes, ...todo('grande'), 7); rect(antes, 6, 26, 48, 10, [255, 255, 255]);
  const mAntes = mapa(antes);
  ok(mAntes.nx === 62 && mAntes.ny === 42 && mAntes.dibujo.length === 62 * 42 && mAntes.color.length === 62 * 42 * 3, 'el mapa del arte: una celda por milímetro (62×42 en el grande, con el sangrado)');

  // El mismo arte vuelto a exportar (un píxel corrido): nada cambió bajo el recuadro.
  const igualito = base('grande'); ruido(igualito, ...todo('grande'), 7); rect(igualito, 6.1, 26.1, 48, 10, [255, 255, 255]);
  let m = medirBajoCaja(mAntes, mapa(igualito), caja);
  ok(m.color < 3 && m.dibujoAntes < 0.1 && Math.abs(m.dibujoAhora - m.dibujoAntes) < 0.03 && cajaCaeBien(m), `mismo arte vuelto a exportar: no cambió (color ${m.color}, dibujo ${m.dibujoAntes} → ${m.dibujoAhora}) → el recuadro de antes queda sin preguntar`);

  // Cambió el dibujo de alrededor pero la placa sigue ahí: el recuadro sigue cayendo bien.
  const otroFondo = base('grande'); ruido(otroFondo, ...todo('grande'), 99); rect(otroFondo, 6, 26, 48, 10, [255, 255, 255]);
  m = medirBajoCaja(mAntes, mapa(otroFondo), caja);
  ok(cajaCaeBien(m), `cambió el dibujo de alrededor, la placa sigue en su lugar: queda (color ${m.color})`);

  // La placa se mudó arriba: bajo el recuadro de antes ahora hay dibujo.
  const mudada = base('grande'); ruido(mudada, ...todo('grande'), 7); rect(mudada, 6, 4, 48, 10, [255, 255, 255]);
  m = medirBajoCaja(mAntes, mapa(mudada), caja);
  ok(!cajaCaeBien(m) && m.dibujoAhora - m.dibujoAntes > MAS_DIBUJO && m.color > CAMBIO_DE_COLOR, `la placa se mudó: bajo el recuadro de antes ahora hay dibujo (${m.dibujoAntes} → ${m.dibujoAhora}, color ${m.color}) → se pregunta`);

  // La placa se achicó (el arte ya no viene agrandado): el recuadro de antes pisa el borde del dibujo.
  const chica = base('grande'); ruido(chica, ...todo('grande'), 7); rect(chica, 9, 28.5, 42, 5, [255, 255, 255]);
  m = medirBajoCaja(mAntes, mapa(chica), caja);
  ok(!cajaCaeBien(m), `la placa quedó más chica que el recuadro de antes: se pregunta (dibujo ${m.dibujoAhora}, color ${m.color})`);

  // Sigue liso pero de otro color (placa blanca → azul oscuro): se pregunta.
  const azul = base('grande'); ruido(azul, ...todo('grande'), 7); rect(azul, 6, 26, 48, 10, [20, 40, 120]);
  m = medirBajoCaja(mAntes, mapa(azul), caja);
  ok(!cajaCaeBien(m) && m.dibujoAhora < 0.1 && m.color > 100, `la placa cambió de color: se pregunta aunque no haya dibujo (color ${m.color})`);

  // Recuadro girado (arte vertical): se mide su lugar real, no el del recuadro sin girar.
  const vert = base('grande'); ruido(vert, ...todo('grande'), 7); rect(vert, 46, 4, 8, 32, [255, 255, 255]);
  const girada = { x: 34, y: 16, w: 32, h: 8, rotation: -90 }; // parada: ocupa x 46..54, y 4..36
  m = medirBajoCaja(mapa(vert), mapa(vert), girada);
  ok(m.dibujoAntes < 0.1 && m.color === 0, `recuadro girado 90°: mide la franja parada donde está (dibujo ${m.dibujoAntes})`);
  ok(medirBajoCaja(mapa(vert), mapa(vert), { ...girada, rotation: 0 }).dibujoAntes > 0.5, 'el mismo recuadro sin girar caería sobre el dibujo');

  // Lo que no se puede medir no se da por bueno.
  const mediano = base('intermedio');
  ok(medirBajoCaja(mAntes, mapa(mediano), caja) === null && medirBajoCaja(null, mAntes, caja) === null && medirBajoCaja(mAntes, mAntes, { x: 0, y: 0, w: 0.6, h: 0.6 }) === null, 'mapas de distinto tamaño, sin mapa o recuadro sin lugar: no se puede medir');
  ok(!cajaCaeBien({ color: 3, dibujoAntes: 0.02, dibujoAhora: 0.3 }) && cajaCaeBien({ color: 3, dibujoAntes: 0.3, dibujoAhora: 0.32 }) && cajaCaeBien({ color: 3, dibujoAntes: 0.4, dibujoAhora: 0.1 }), 'mismo color pero ahora hay dibujo donde antes no: se pregunta; si el dibujo ya estaba (o hay menos), no');
  ok(cajaCaeBien(null) === false && cajaCaeBien({ color: 7.7, dibujoAntes: 0, dibujoAhora: 0 }) && !cajaCaeBien({ color: 17.3, dibujoAntes: 0, dibujoAhora: 0.14 }), 'sin medida se pregunta; con las medidas del catálogo real (23 mediano: 7,7 queda; 50 mediano: 17,3 se pregunta)');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
