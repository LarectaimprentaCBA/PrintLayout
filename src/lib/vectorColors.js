// VECTORIZAR — los GRUPOS de colores (cuentas puras, sin pantalla → se prueban en node).
//
// El motor (python/vectorize_engine.py) analiza la imagen UNA vez y devuelve sus
// colores "finos": muchos tonos, cada uno con su color Lab, su peso (cuántos
// píxeles de zona plana) y su área. Acá se decide cómo se JUNTAN en los colores
// del vector. Cada cambio (unir, quitar, más/menos colores) es solo una lista
// nueva de grupos: el motor vuelve a trazar sin analizar todo de nuevo.
//
//   fino  = { lab: [L, a, b], peso, px, hex }
//   grupo = { ids: [índices de finos], hex?: '#rrggbb' elegido a mano, oculto?: true }
//
// "Parecido" = distancia en Lab (ΔE): 2 casi no se nota, 10 son colores distintos
// pero vecinos (blanco y crema), 20+ son claramente otros.

export const UMBRAL_AUTO = 9.2; // ΔE con el que arranca (el de la prueba del 28/12)
export const MAX_AUTO = 40;     // una foto daría 100 colores: arranca con 40 como mucho

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Color (Lab) y peso de un conjunto de finos: promedio pesado. */
export function centroDe(ids, finos) {
  let n = 0; const c = [0, 0, 0];
  for (const i of ids) {
    const f = finos[i];
    if (!f) continue;
    const p = f.peso > 0 ? f.peso : 1e-6;
    n += p; c[0] += f.lab[0] * p; c[1] += f.lab[1] * p; c[2] += f.lab[2] * p;
  }
  return n > 0 ? { lab: [c[0] / n, c[1] / n, c[2] / n], peso: n } : { lab: [0, 0, 0], peso: 0 };
}

/** Lab (D65) → '#rrggbb' sRGB. */
export function labAHex(lab) {
  const [L, a, b] = lab;
  const fy = (L + 16) / 116; const fx = fy + a / 500; const fz = fy - b / 200;
  const inv = (t) => (t > 6 / 29 ? t * t * t : 3 * (6 / 29) ** 2 * (t - 4 / 29));
  const X = 0.950456 * inv(fx); const Y = inv(fy); const Z = 1.088754 * inv(fz);
  const lin = [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ];
  return `#${lin.map((v) => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(c * 255))).toString(16).padStart(2, '0');
  }).join('')}`;
}

/** Área (píxeles) de un grupo. */
export function pxDe(grupo, finos) {
  return grupo.ids.reduce((s, i) => s + (finos[i]?.px || 0), 0);
}

/**
 * Un casi-blanco pasa a blanco puro y un casi-negro a negro puro. El promedio
 * de un fondo blanco de JPG da #fefefe: impreso le pide una pizca de tinta a la
 * impresora (sale un velo); en blanco puro se ve el papel. Misma regla que usa
 * la app con las fotos (images.js).
 */
export function colorLimpio(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return hex;
  const c = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  const min = Math.min(...c); const max = Math.max(...c);
  if (min >= 251 && max - min <= 3) return '#ffffff';
  if (max <= 4) return '#000000';
  return hex.toLowerCase();
}

/** Color con que se dibuja un grupo: el elegido a mano o el promedio. */
export function hexDe(grupo, finos) {
  return grupo.hex || colorLimpio(labAHex(centroDe(grupo.ids, finos).lab));
}

// Unión aglomerativa: junta de a pares, el más cercano primero, hasta que
// `parar(distancia, cuántos quedan)` diga basta. Misma cuenta que el motor.
function aglomerar(cumulos, parar) {
  const cs = cumulos.map((c) => ({ ids: [...c.ids], lab: [...c.lab], peso: c.peso }));
  while (cs.length > 1) {
    let mi = -1; let mj = -1; let md = Infinity;
    for (let i = 0; i < cs.length; i++) {
      for (let j = i + 1; j < cs.length; j++) {
        const d = dist(cs[i].lab, cs[j].lab);
        if (d < md) { md = d; mi = i; mj = j; }
      }
    }
    if (parar(md, cs.length)) break;
    const A = cs[mi]; const B = cs[mj];
    const tot = A.peso + B.peso;
    A.lab = A.lab.map((v, k) => (v * A.peso + B.lab[k] * B.peso) / tot);
    A.peso = tot;
    A.ids.push(...B.ids);
    cs.splice(mj, 1);
  }
  return cs;
}

const cumuloDe = (ids, finos) => ({ ids, ...centroDe(ids, finos) });

/**
 * Grupos con que ARRANCA una imagen: se unen los finos más parecidos que
 * `umbral`, y los grupos muy chicos (menos de `minPx` de peso: ruido, restos de
 * bordes) se suman al más parecido. Un color chico pero GRANDE en la imagen
 * (la mejilla rosa de un dibujo) queda. Si aun así quedan más de `maxGrupos`
 * (una foto), se siguen uniendo los más parecidos hasta ese tope.
 */
export function agruparAuto(finos, { umbral = UMBRAL_AUTO, minPx = 0, maxGrupos = MAX_AUTO } = {}) {
  if (!finos?.length) return [];
  let cs = aglomerar(finos.map((_, i) => cumuloDe([i], finos)), (d) => d >= umbral);
  if (cs.length > maxGrupos) {
    // Primero afuera el ruido (si no, el tope se gastaría en manchitas).
    const firmes = cs.filter((c) => c.peso >= minPx);
    if (firmes.length >= maxGrupos) {
      for (const chico of cs.filter((c) => c.peso < minPx)) {
        let mejor = firmes[0];
        for (const g of firmes) if (dist(g.lab, chico.lab) < dist(mejor.lab, chico.lab)) mejor = g;
        mejor.ids.push(...chico.ids);
      }
      cs = firmes;
    }
    cs = aglomerar(cs, (_d, quedan) => quedan <= maxGrupos);
  }
  const grandes = cs.filter((c) => c.peso >= minPx);
  if (grandes.length && grandes.length < cs.length) {
    for (const chico of cs.filter((c) => c.peso < minPx)) {
      let mejor = grandes[0];
      for (const g of grandes) if (dist(g.lab, chico.lab) < dist(mejor.lab, chico.lab)) mejor = g;
      mejor.ids.push(...chico.ids); // no mueve el color del grande: el chico es ruido
    }
    cs = grandes;
  }
  // Cada tono va al color final MÁS CERCANO (la unión de a pares puede dejar un
  // tono intermedio pegado al grupo equivocado: una textura tenue del papel
  // terminaba como manchitas del color de al lado).
  const centros = cs.map((c) => c.lab);
  const repartidos = centros.map(() => []);
  finos.forEach((f, i) => {
    let m = 0;
    for (let k = 1; k < centros.length; k++) if (dist(f.lab, centros[k]) < dist(f.lab, centros[m])) m = k;
    repartidos[m].push(i);
  });
  return ordenar(repartidos.filter((ids) => ids.length).map((ids) => ({ ids })), finos);
}

/**
 * Después del PRIMER trazado: un color que quedó sin área (todos sus píxeles
 * eran borde entre otros dos y se repartieron) no es un color: se suma al más
 * parecido, sin cambiarle el color. `areas[i]` = píxeles trazados del grupo i.
 * → grupos nuevos, o los mismos si no había ninguno vacío.
 */
export function absorberVacios(grupos, areas, finos, minimo = 1) {
  const vacio = grupos.map((g, i) => !g.oculto && !((areas?.[i] ?? 0) >= minimo));
  if (!vacio.some(Boolean) || vacio.every(Boolean)) return grupos;
  const llenos = grupos.map((g, i) => ({ g, i })).filter((x) => !vacio[x.i] && !x.g.oculto);
  if (!llenos.length) return grupos;
  const extra = new Map(llenos.map((x) => [x.i, []]));
  grupos.forEach((g, i) => {
    if (!vacio[i]) return;
    const c = centroDe(g.ids, finos).lab;
    let mejor = llenos[0]; let md = Infinity;
    for (const x of llenos) { const d = dist(c, centroDe(x.g.ids, finos).lab); if (d < md) { md = d; mejor = x; } }
    extra.get(mejor.i).push(...g.ids);
  });
  const out = [];
  grupos.forEach((g, i) => {
    if (vacio[i]) return;
    const suma = extra.get(i);
    if (!suma?.length) { out.push(g); return; }
    // El color del grupo no cambia por sumarle tonos sin área.
    out.push({ ...g, ids: [...g.ids, ...suma].sort((x, y) => x - y), hex: hexDe(g, finos) });
  });
  return out;
}

/** De mayor a menor área (los ocultos al final). */
export function ordenar(grupos, finos) {
  return grupos.slice().sort((a, b) => (!!a.oculto - !!b.oculto) || (pxDe(b, finos) - pxDe(a, finos)));
}

/**
 * UNIR los grupos elegidos (índices) en uno. Toma el color del más grande: al
 * juntar los marrones de un contorno queda el marrón principal, no una mezcla.
 */
export function unir(grupos, indices, finos) {
  const sel = [...new Set(indices)].filter((i) => grupos[i]).sort((a, b) => a - b);
  if (sel.length < 2) return grupos;
  const mayor = sel.reduce((m, i) => (pxDe(grupos[i], finos) > pxDe(grupos[m], finos) ? i : m), sel[0]);
  const unido = {
    ids: sel.flatMap((i) => grupos[i].ids).sort((x, y) => x - y),
    hex: hexDe(grupos[mayor], finos),
  };
  if (sel.every((i) => grupos[i].oculto)) unido.oculto = true;
  return ordenar([...grupos.filter((_, i) => !sel.includes(i)), unido], finos);
}

/** QUITAR (dejar transparente) o volver a poner los grupos elegidos. */
export function ocultar(grupos, indices, oculto = true) {
  const sel = new Set(indices);
  return grupos.map((g, i) => {
    if (!sel.has(i)) return g;
    const n = { ...g };
    if (oculto) n.oculto = true; else delete n.oculto;
    return n;
  });
}

/** Cambiar el color de un grupo (hex), o volver al suyo (hex vacío). */
export function pintar(grupos, indice, hex) {
  return grupos.map((g, i) => {
    if (i !== indice) return g;
    const n = { ...g };
    if (/^#[0-9a-f]{6}$/i.test(hex || '')) n.hex = hex.toLowerCase(); else delete n.hex;
    return n;
  });
}

const visibles = (grupos) => grupos.map((g, i) => ({ g, i })).filter((x) => !x.g.oculto);

/**
 * MENOS colores: une los dos grupos visibles más parecidos. Compara el color
 * REAL de cada grupo (no el elegido a mano). → grupos nuevos, o null si no hay dos.
 */
export function menosColores(grupos, finos) {
  const v = visibles(grupos);
  if (v.length < 2) return null;
  let mejor = null;
  for (let a = 0; a < v.length; a++) {
    for (let b = a + 1; b < v.length; b++) {
      const d = dist(centroDe(v[a].g.ids, finos).lab, centroDe(v[b].g.ids, finos).lab);
      if (!mejor || d < mejor.d) mejor = { d, a: v[a].i, b: v[b].i };
    }
  }
  const A = grupos[mejor.a]; const B = grupos[mejor.b];
  const mayor = pxDe(A, finos) >= pxDe(B, finos) ? A : B;
  const unido = { ids: [...A.ids, ...B.ids].sort((x, y) => x - y) };
  // Si alguno tenía color elegido a mano, manda el del más grande.
  if (A.hex || B.hex) unido.hex = hexDe(mayor, finos);
  return ordenar([...grupos.filter((_, i) => i !== mejor.a && i !== mejor.b), unido], finos);
}

/**
 * MÁS colores: parte en dos el grupo visible cuyos tonos están más separados
 * (el que más se nota). → grupos nuevos, o null si ninguno se puede partir.
 */
export function masColores(grupos, finos) {
  let mejor = null;
  for (const { g, i } of visibles(grupos)) {
    if (g.ids.length < 2) continue;
    const dos = aglomerar(g.ids.map((id) => cumuloDe([id], finos)), (_d, quedan) => quedan <= 2);
    if (dos.length !== 2) continue;
    const d = dist(dos[0].lab, dos[1].lab);
    if (!mejor || d > mejor.d) mejor = { d, i, dos };
  }
  if (!mejor) return null;
  const partes = mejor.dos.map((c) => ({ ids: c.ids.slice().sort((x, y) => x - y) }));
  return ordenar([...grupos.filter((_, i) => i !== mejor.i), ...partes], finos);
}

/**
 * Grupos PARECIDOS a los elegidos (para "Elegir parecidos": los tonos en que se
 * partió un contorno). → índices de los visibles a menos de `umbral` de alguno
 * de los elegidos, del más al menos parecido. No incluye a los elegidos.
 *
 * El umbral es corto a propósito (los que arrancan separados ya están a más de
 * 9,2): con 12 entran los tonos de un mismo color y no, por ejemplo, el relleno
 * con su contorno más oscuro (≈13). Tocando el botón otra vez se suman los
 * parecidos a los recién elegidos, así se avanza de a un paso.
 */
export function parecidos(grupos, indices, finos, umbral = 12) {
  const sel = [...new Set(indices)].filter((i) => grupos[i]);
  if (!sel.length) return [];
  const centro = grupos.map((g) => centroDe(g.ids, finos).lab);
  const out = [];
  grupos.forEach((g, i) => {
    if (g.oculto || sel.includes(i)) return;
    const d = Math.min(...sel.map((j) => dist(centro[i], centro[j])));
    if (d < umbral) out.push({ i, d });
  });
  return out.sort((a, b) => a.d - b.d).map((x) => x.i);
}

/**
 * Ancho (mm) con que arranca el vector: el de la imagen impresa a 300 ppp, pero
 * nunca menos de 80 mm (un logo de WhatsApp de 500 px daría 4 cm) ni más de
 * 190 mm de lado mayor (entra en una A4, parada o acostada). Es solo el valor
 * inicial: se cambia en la ventana.
 */
export function medidaInicial(anchoPx, altoPx) {
  const W = Math.max(1, Number(anchoPx) || 1);
  const H = Math.max(1, Number(altoPx) || 1);
  const mayor = Math.min(190, Math.max(80, (Math.max(W, H) * 25.4) / 300));
  const k = mayor / Math.max(W, H);
  const r = (v) => Math.round(v * 10) / 10;
  return { w: r(W * k), h: r(H * k) };
}

/** ¿Se puede partir algún grupo? (para apagar el botón "+"). */
export function puedeMas(grupos) {
  return grupos.some((g) => !g.oculto && g.ids.length > 1);
}

/** Lo que se le manda al motor. */
export function paraMotor(grupos, finos) {
  return grupos.map((g) => ({ ids: g.ids, hex: hexDe(g, finos), oculto: !!g.oculto }));
}

/** Cuántos colores se ven. */
export function cuantosVisibles(grupos) {
  return grupos.filter((g) => !g.oculto).length;
}
