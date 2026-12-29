// REGLAS DE ARMADO DE UN SELLO ESCOLAR — motor 1.
//
// Este archivo es LA FUENTE de cómo se arma un sello: qué tamaño toma el dibujo, en
// cuántos renglones va el nombre, qué cuerpo de letra lleva cada renglón y dónde cae
// cada cosa. PrintLayout lo usa para generar el PDF y la web lo copia TAL CUAL para la
// vista previa del cliente (contrato web-CRM, sección 17). Los dos tienen que dar
// exactamente lo mismo, así que:
//
//   - No depende de la pantalla: no usa canvas, DOM ni nada del navegador. Las letras
//     se miden con los números que trae el archivo de la tipografía (leerMetricas).
//   - No usa funciones que puedan dar distinto según el motor de JavaScript: sólo
//     sumas, restas, multiplicaciones, divisiones, Math.floor/ceil/round/min/max.
//   - No importa nada. Un solo archivo.
//
// Cambiar una regla o una constante de acá cambia los resultados: hay que subir
// MOTOR_SELLOS y regenerar la tabla de casos (docs/sellos-armado).
//
// Medidas: milímetros, con el origen arriba a la izquierda del diseño y la Y hacia
// abajo. Cuerpos de letra en puntos, siempre en décimas enteras (8, 8.1, 8.2...).

export const MOTOR_SELLOS = 1;

export const PT_A_MM = 25.4 / 72;

/** Los aparatos: medida del diseño en horizontal y cuántos datos admite además del nombre. */
export const APARATOS = Object.freeze({
  910: Object.freeze({ ancho: 25, alto: 12, datos: 1 }),
  901: Object.freeze({ ancho: 36, alto: 15, datos: 3 }),
});
export const ORIENTACIONES = Object.freeze(['horizontal', 'vertical']);
export const RELLENOS = Object.freeze(['puntos', 'blanco', 'ninguno']);

/** Lo que publica el CRM en `config_sellos` (valores de arranque). */
export const CONFIG_INICIAL = Object.freeze({ letra_min_pt: 8, dibujo_min_mm: 7 });

// --- Constantes del motor ---------------------------------------------------------
export const MARGEN_MM = 0.5;          // margen interior, parejo en los cuatro lados
export const SEPARACION_MM = 0.8;      // aire entre el dibujo y el texto
// Un renglón, de arriba a abajo, mide 1,134 veces su cuerpo (3,2 mm a 8 pt): 0,82 por
// encima de la línea de base y 0,314 por debajo. Es la distancia entre renglones.
export const SOBRE_LA_BASE = 0.82;
export const BAJO_LA_BASE = 0.314;
export const AIRE_ENTRE_RENGLONES = 0.05; // mínimo entre la tinta de dos renglones, en cuerpos del de abajo
export const DATOS_SOBRE_NOMBRE = 0.75;   // cuerpo de los datos respecto del nombre (nunca menos que el mínimo)
export const PUNTOS_MINIMOS = 3;          // con relleno `puntos` o `blanco` tiene que quedar lugar para tantos puntos
export const RENGLONES_NOMBRE = 2;

const EPS = 1e-7;
const CUERPO_TOPE_10 = 6000; // 600 pt: más grande que cualquier diseño; sólo acota la búsqueda

// --- Mayúsculas y minúsculas ------------------------------------------------------

/** "mariano lópez" → "MARIANO LÓPEZ". Es lo que hace un sugerido con mayúsculas. */
export function enMayusculas(texto) {
  return String(texto ?? '').toUpperCase();
}

/**
 * "MARIANO LÓPEZ" → "Mariano López": la primera letra de cada palabra en mayúscula y
 * el resto en minúscula. Es la salida "pasar a minúsculas".
 */
export function enMinusculas(texto) {
  return String(texto ?? '').toLowerCase().replace(/(^|[\s\-'’])(\p{L})/gu, (_, antes, letra) => antes + letra.toUpperCase());
}

// --- Texto -------------------------------------------------------------------------

function limpiar(texto) {
  return String(texto ?? '').normalize('NFC').replace(/[\t\u00a0]/g, ' ').replace(/ +/g, ' ').trim();
}

/** Los renglones que escribió el cliente: uno por Enter, sin los vacíos y sin espacios de más. */
export function renglonesEscritos(nombre) {
  return String(nombre ?? '').split(/\r\n|\r|\n/).map(limpiar).filter(Boolean);
}

// --- Tipografía: los números del archivo -----------------------------------------
//
// Una tipografía, para estas reglas, es `{ unidadesPorEm, glifo(cp) }`, donde
// `glifo(codePoint)` devuelve [avance, xMin, yMin, xMax, yMax] en unidades de la
// tipografía (Y hacia arriba) o null si no tiene ese carácter. También vale la forma
// en datos `{ unidadesPorEm, glifos: { "65": [avance, xMin, yMin, xMax, yMax], ... } }`,
// que es como viaja en la tabla de casos.

function fallo(codigo, mensaje) {
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}

function aBytes(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  throw fallo('TIPOGRAFIA_ILEGIBLE', 'leerMetricas: se esperaban los bytes del archivo .ttf');
}

// Subtablas Unicode de `cmap`, de la más completa a la más básica.
const CMAP_PREFERIDAS = [[3, 10], [0, 6], [0, 4], [3, 1], [0, 3], [0, 2], [0, 1], [0, 0]];

function lectorDeCmap(dv, off) {
  const formato = dv.getUint16(off);
  if (formato === 4) {
    const segmentos = dv.getUint16(off + 6) / 2;
    const fines = off + 14;
    const inicios = fines + segmentos * 2 + 2;
    const deltas = inicios + segmentos * 2;
    const rangos = deltas + segmentos * 2;
    return (cp) => {
      if (cp > 0xffff) return 0;
      let a = 0;
      let b = segmentos - 1;
      while (a <= b) {
        const m = (a + b) >> 1;
        const inicio = dv.getUint16(inicios + m * 2);
        if (cp < inicio) { b = m - 1; continue; }
        if (cp > dv.getUint16(fines + m * 2)) { a = m + 1; continue; }
        const delta = dv.getUint16(deltas + m * 2);
        const rango = dv.getUint16(rangos + m * 2);
        if (rango === 0) return (cp + delta) & 0xffff;
        const donde = rangos + m * 2 + rango + (cp - inicio) * 2;
        if (donde + 2 > dv.byteLength) return 0;
        const g = dv.getUint16(donde);
        return g === 0 ? 0 : (g + delta) & 0xffff;
      }
      return 0;
    };
  }
  if (formato === 12) {
    const grupos = dv.getUint32(off + 12);
    const base = off + 16;
    return (cp) => {
      let a = 0;
      let b = grupos - 1;
      while (a <= b) {
        const m = (a + b) >> 1;
        const inicio = dv.getUint32(base + m * 12);
        if (cp < inicio) { b = m - 1; continue; }
        if (cp > dv.getUint32(base + m * 12 + 4)) { a = m + 1; continue; }
        return dv.getUint32(base + m * 12 + 8) + (cp - inicio);
      }
      return 0;
    };
  }
  return null;
}

/**
 * Lee de un archivo .ttf (contornos TrueType) lo que estas reglas necesitan: cuánto
 * avanza cada letra y qué caja ocupa su tinta. Lanza un Error con `codigo`
 * TIPOGRAFIA_ILEGIBLE (no es un .ttf sano) o TIPOGRAFIA_NO_SIRVE (es una tipografía,
 * pero no de las que sirven para sellos: .otf con contornos CFF, colecciones .ttc).
 */
export function leerMetricas(bytes) {
  const u8 = aBytes(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.byteLength < 12) throw fallo('TIPOGRAFIA_ILEGIBLE', 'el archivo está vacío o cortado');
  const firma = dv.getUint32(0);
  if (firma === 0x4f54544f) throw fallo('TIPOGRAFIA_NO_SIRVE', 'es una tipografía .otf (CFF): para sellos tiene que ser .ttf');
  if (firma === 0x74746366) throw fallo('TIPOGRAFIA_NO_SIRVE', 'es una colección de tipografías (.ttc): para sellos tiene que ser un .ttf suelto');
  if (firma !== 0x00010000 && firma !== 0x74727565) throw fallo('TIPOGRAFIA_ILEGIBLE', 'no es un archivo .ttf');

  const tablas = {};
  const cuantas = dv.getUint16(4);
  if (12 + cuantas * 16 > dv.byteLength) throw fallo('TIPOGRAFIA_ILEGIBLE', 'el archivo está cortado');
  for (let i = 0; i < cuantas; i++) {
    const o = 12 + i * 16;
    const nombre = String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    const donde = dv.getUint32(o + 8);
    const largo = dv.getUint32(o + 12);
    if (donde + largo > dv.byteLength) throw fallo('TIPOGRAFIA_ILEGIBLE', `la tabla ${nombre} se sale del archivo`);
    tablas[nombre] = { donde, largo };
  }
  for (const t of ['head', 'hhea', 'maxp', 'hmtx', 'cmap']) {
    if (!tablas[t]) throw fallo('TIPOGRAFIA_ILEGIBLE', `le falta la tabla ${t}`);
  }
  if (!tablas.glyf || !tablas.loca) throw fallo('TIPOGRAFIA_NO_SIRVE', 'no trae contornos TrueType: para sellos tiene que ser .ttf');

  const unidadesPorEm = dv.getUint16(tablas.head.donde + 18);
  const locaLarga = dv.getInt16(tablas.head.donde + 50) === 1;
  const conAvance = dv.getUint16(tablas.hhea.donde + 34);
  const cantidad = dv.getUint16(tablas.maxp.donde + 4);
  if (!(unidadesPorEm > 0) || !(conAvance > 0) || !(cantidad > 0)) throw fallo('TIPOGRAFIA_ILEGIBLE', 'trae datos que no pueden ser');

  // cmap: la mejor subtabla Unicode que sepamos leer.
  let buscar = null;
  const cmap = tablas.cmap.donde;
  const subtablas = dv.getUint16(cmap + 2);
  for (const [plataforma, codificacion] of CMAP_PREFERIDAS) {
    for (let i = 0; i < subtablas && !buscar; i++) {
      const o = cmap + 4 + i * 8;
      if (dv.getUint16(o) === plataforma && dv.getUint16(o + 2) === codificacion) {
        buscar = lectorDeCmap(dv, cmap + dv.getUint32(o + 4));
      }
    }
    if (buscar) break;
  }
  if (!buscar) throw fallo('TIPOGRAFIA_NO_SIRVE', 'no trae una tabla de caracteres Unicode que se pueda leer');

  const hmtx = tablas.hmtx.donde;
  const loca = tablas.loca.donde;
  const glyf = tablas.glyf.donde;
  const lugar = (g) => (locaLarga ? dv.getUint32(loca + g * 4) : dv.getUint16(loca + g * 2) * 2);
  const memo = new Map();

  const glifo = (cp) => {
    if (memo.has(cp)) return memo.get(cp);
    let r = null;
    const g = buscar(cp);
    if (g > 0 && g < cantidad) {
      const avance = dv.getUint16(hmtx + Math.min(g, conAvance - 1) * 4);
      const desde = lugar(g);
      const hasta = lugar(g + 1);
      if (hasta - desde >= 10) {
        const o = glyf + desde;
        r = [avance, dv.getInt16(o + 2), dv.getInt16(o + 4), dv.getInt16(o + 6), dv.getInt16(o + 8)];
      } else {
        r = [avance, 0, 0, 0, 0]; // sin tinta (el espacio)
      }
    }
    memo.set(cp, r);
    return r;
  };
  return { unidadesPorEm, glifo };
}

/**
 * La misma tipografía en datos, sólo con los caracteres de `texto`:
 * `{ unidadesPorEm, glifos: { "65": [...] } }`. Sirve para guardarla en un JSON.
 */
export function metricasEnDatos(tipografia, texto) {
  const de = lectorDeGlifos(tipografia);
  const glifos = {};
  const cps = [...new Set([...String(texto)].map((c) => c.codePointAt(0)))].sort((a, b) => a - b);
  for (const cp of cps) {
    const g = de(cp);
    if (g) glifos[cp] = g.slice();
  }
  return { unidadesPorEm: tipografia.unidadesPorEm, glifos };
}

function lectorDeGlifos(tipografia) {
  if (!tipografia || !(tipografia.unidadesPorEm > 0)) throw fallo('TIPOGRAFIA_ILEGIBLE', 'armarSello: falta la tipografía (lo que devuelve leerMetricas)');
  if (typeof tipografia.glifo === 'function') return tipografia.glifo;
  const mapa = tipografia.glifos || {};
  return (cp) => mapa[cp] || null;
}

// Un renglón medido, en unidades de la tipografía. `izq`/`der`: lo que ocupa a lo
// ancho contando el avance de las letras y cualquier tinta que se salga de él (las
// cursivas). `sube`/`baja`: hasta dónde llega la tinta sobre y bajo la línea de base.
function medirRenglon(de, texto, faltan) {
  let pluma = 0;
  let izq = 0;
  let der = 0;
  let sube = 0;
  let baja = 0;
  for (const letra of texto) {
    const g = de(letra.codePointAt(0));
    if (!g) {
      if (!faltan.includes(letra)) faltan.push(letra);
      continue;
    }
    if (g[3] > g[1] || g[4] > g[2]) {
      izq = Math.min(izq, pluma + g[1]);
      der = Math.max(der, pluma + g[3]);
      sube = Math.max(sube, g[4]);
      baja = Math.max(baja, -g[2]);
    }
    pluma += g[0];
  }
  return { texto, avance: pluma, izq, der: Math.max(der, pluma), sube, baja };
}

// --- El bloque de texto -----------------------------------------------------------

const mmDeCuerpo = (c10) => (c10 * PT_A_MM) / 10;
const cuerpoDeDatos = (n10, min10) => Math.max(min10, Math.floor(n10 * DATOS_SOBRE_NOMBRE));

// Ancho y alto (de tinta) del bloque con el nombre a `n10` décimas de punto, y dónde
// cae la línea de base de cada renglón contando desde arriba del bloque.
function bloque(ctx, nombre, n10) {
  const d10 = cuerpoDeDatos(n10, ctx.min10);
  const renglones = [];
  for (const m of nombre) renglones.push({ m, c10: n10, tipo: 'nombre' });
  for (const dato of ctx.datos) renglones.push({ m: dato.m, c10: d10, tipo: 'dato', dato });

  let ancho = 0;
  let base = 0;
  let abajo = 0;
  let anterior = null;
  for (const r of renglones) {
    const cuerpo = mmDeCuerpo(r.c10);
    const esc = cuerpo / ctx.upm;
    r.esc = esc;
    const der = r.tipo === 'dato' ? Math.max(r.m.der, r.dato.derConReserva) : r.m.der;
    ancho = Math.max(ancho, (der - r.m.izq) * esc);
    if (!anterior) {
      base = r.m.sube * esc;
    } else {
      const normal = BAJO_LA_BASE * mmDeCuerpo(anterior.c10) + SOBRE_LA_BASE * cuerpo;
      const sinPisarse = anterior.m.baja * anterior.esc + r.m.sube * esc + AIRE_ENTRE_RENGLONES * cuerpo;
      base += Math.max(normal, sinPisarse);
    }
    r.base = base;
    abajo = base + r.m.baja * esc;
    anterior = r;
  }
  return { ancho, alto: abajo, renglones, d10 };
}

function entraElBloque(ctx, nombre, n10, anchoCaja, altoCaja) {
  const b = bloque(ctx, nombre, n10);
  return b.ancho <= anchoCaja + EPS && b.alto <= altoCaja + EPS;
}

// El cuerpo más grande del nombre (en décimas de punto) con el que el bloque entra en
// la caja; 0 si no entra ni al mínimo. Vale buscar por mitades: si entra a un cuerpo,
// entra a cualquiera más chico.
function mayorCuerpo(ctx, nombre, anchoCaja, altoCaja) {
  if (!entraElBloque(ctx, nombre, ctx.min10, anchoCaja, altoCaja)) return 0;
  let si = ctx.min10;
  let no = CUERPO_TOPE_10;
  while (no - si > 1) {
    const medio = (si + no) >> 1;
    if (entraElBloque(ctx, nombre, medio, anchoCaja, altoCaja)) si = medio; else no = medio;
  }
  return si;
}

// --- El dibujo ---------------------------------------------------------------------

// Medidas del dibujo cuando su lado mayor mide `l100` centésimas de milímetro.
function medidasDelDibujo(proporcion, l100) {
  const lado = l100 / 100;
  return proporcion >= 1 ? [lado, lado / proporcion] : [lado * proporcion, lado];
}

// El lado mayor más grande (en centésimas de mm) con el que el dibujo no pasa de
// `anchoMax` × `altoMax`.
function mayorDibujo(proporcion, anchoMax, altoMax) {
  if (!(anchoMax > 0) || !(altoMax > 0)) return 0;
  const lado = proporcion >= 1 ? Math.min(anchoMax, altoMax * proporcion) : Math.min(anchoMax / proporcion, altoMax);
  let l100 = Math.floor(lado * 100 + EPS);
  while (l100 > 0) {
    const [w, h] = medidasDelDibujo(proporcion, l100);
    if (w <= anchoMax + EPS && h <= altoMax + EPS) break;
    l100 -= 1;
  }
  return Math.max(0, l100);
}

// --- Un candidato: el nombre en ciertos renglones ---------------------------------

function probar(ctx, nombre) {
  const anchoArea = ctx.ancho - 2 * MARGEN_MM;
  const altoArea = ctx.alto - 2 * MARGEN_MM;
  const minimo = bloque(ctx, nombre, ctx.min10);
  if (minimo.ancho > anchoArea + EPS) return { entra: false, falla: 'ancho' };
  if (minimo.alto > altoArea + EPS) return { entra: false, falla: 'alto' };

  let dibujo = null;
  let caja = { x: MARGEN_MM, y: MARGEN_MM, ancho: anchoArea, alto: altoArea };
  let l100 = 0;
  if (ctx.proporcion) {
    // A pleno: todo el alto del área (horizontal) o todo el ancho (vertical). Y de
    // ahí para abajo, lo justo para que el texto entre a la letra mínima.
    l100 = ctx.horizontal
      ? mayorDibujo(ctx.proporcion, anchoArea - SEPARACION_MM - minimo.ancho, altoArea)
      : mayorDibujo(ctx.proporcion, anchoArea, altoArea - SEPARACION_MM - minimo.alto);
    if (l100 < ctx.dibujoMin100) return { entra: false, falla: 'dibujo' };
    const [w, h] = medidasDelDibujo(ctx.proporcion, l100);
    if (ctx.horizontal) {
      dibujo = { x: MARGEN_MM, y: (ctx.alto - h) / 2, ancho: w, alto: h };
      caja = { x: MARGEN_MM + w + SEPARACION_MM, y: MARGEN_MM, ancho: anchoArea - w - SEPARACION_MM, alto: altoArea };
    } else {
      dibujo = { x: (ctx.ancho - w) / 2, y: MARGEN_MM, ancho: w, alto: h };
      caja = { x: MARGEN_MM, y: MARGEN_MM + h + SEPARACION_MM, ancho: anchoArea, alto: altoArea - h - SEPARACION_MM };
    }
  }
  const n10 = mayorCuerpo(ctx, nombre, caja.ancho, caja.alto);
  if (!n10) return { entra: false, falla: 'dibujo' }; // no debería pasar: el dibujo ya dejó lugar
  return { entra: true, nombre, dibujo, caja, l100, n10 };
}

// Dónde cortar las `palabras` en dos renglones para que el más ancho sea lo más corto
// posible (a igual ancho, el primer corte). Devuelve los dos renglones medidos.
function mejorCorte(ctx, palabras, faltan) {
  let mejor = null;
  for (let i = 1; i < palabras.length; i++) {
    const a = medirRenglon(ctx.de, palabras.slice(0, i).join(' '), faltan);
    const b = medirRenglon(ctx.de, palabras.slice(i).join(' '), faltan);
    const ancho = Math.max(a.der - a.izq, b.der - b.izq);
    if (!mejor || ancho < mejor.ancho) mejor = { ancho, renglones: [a, b] };
  }
  return mejor.renglones;
}

const redondear = (v) => Math.round(v * 10000) / 10000;

function armado(ctx, c) {
  const b = bloque(ctx, c.nombre, c.n10);
  const arriba = c.caja.y + (c.caja.alto - b.alto) / 2;
  const derecha = c.caja.x + c.caja.ancho;
  const renglones = b.renglones.map((r) => {
    const cuerpo = r.c10 / 10;
    const salida = { tipo: r.tipo, texto: r.m.texto, cuerpo_pt: cuerpo };
    if (r.tipo === 'nombre') {
      // Centrado: lo que ocupa el renglón (de izq a der), al medio de la caja.
      salida.x = redondear(c.caja.x + c.caja.ancho / 2 - ((r.m.izq + r.m.der) / 2) * r.esc);
    } else {
      salida.x = redondear(c.caja.x - r.m.izq * r.esc);
    }
    salida.base_y = redondear(arriba + r.base);
    salida.ancho = redondear(r.m.avance * r.esc);
    if (r.tipo === 'dato') {
      salida.relleno = r.dato.relleno;
      salida.puntos = 0;
      if (r.dato.relleno === 'puntos') {
        // Puntos hasta el final del renglón: tantos como entren después de un espacio.
        const desde = c.caja.x - r.m.izq * r.esc + (r.m.avance + ctx.espacio[0]) * r.esc;
        const paso = ctx.punto[0] * r.esc;
        const ultimo = Math.max(ctx.punto[0], ctx.punto[3]) * r.esc;
        let n = Math.floor((derecha - desde - ultimo) / paso + EPS) + 1;
        while (n > 0 && desde + (n - 1) * paso + ultimo > derecha + EPS) n -= 1;
        salida.puntos = Math.max(0, n);
        salida.puntos_x = redondear(desde);
      }
    }
    return salida;
  });
  return {
    entra: true,
    motor: MOTOR_SELLOS,
    aparato: ctx.aparato,
    orientacion: ctx.orientacion,
    ancho_mm: ctx.ancho,
    alto_mm: ctx.alto,
    dibujo: c.dibujo ? {
      x: redondear(c.dibujo.x), y: redondear(c.dibujo.y), ancho: redondear(c.dibujo.ancho), alto: redondear(c.dibujo.alto),
    } : null,
    renglones,
  };
}

const noEntra = (motivo, extra = {}) => ({ entra: false, motor: MOTOR_SELLOS, motivo, salidas: [], ...extra });

/**
 * Arma un sello.
 *
 * @param {object} p
 * @param {'910'|'901'|number} p.aparato
 * @param {'horizontal'|'vertical'} p.orientacion
 * @param {string} p.nombre           Tal como se imprime, con sus Enter.
 * @param {Array<{texto:string, relleno:'puntos'|'blanco'|'ninguno'}>} [p.datos]
 * @param {{ancho:number, alto:number}|null} [p.dibujo]  Medidas del dibujo (sólo importa la proporción).
 * @param {object} p.tipografia       Lo que devuelve leerMetricas (o su forma en datos).
 * @param {{letra_min_pt?:number, dibujo_min_mm?:number}} [p.config]  `config_sellos`.
 *
 * @returns Si entra: `{ entra:true, motor, aparato, orientacion, ancho_mm, alto_mm, dibujo, renglones }`,
 *   con `dibujo` = `{x, y, ancho, alto}` o null y cada renglón
 *   `{ tipo:'nombre'|'dato', texto, cuerpo_pt, x, base_y, ancho, relleno?, puntos?, puntos_x? }`
 *   (`x`, `base_y`: dónde arranca la primera letra, sobre la línea de base).
 *   Si no entra: `{ entra:false, motor, motivo, salidas, ... }` con `motivo` =
 *   'sin_nombre' | 'letra_que_falta' (+ `faltan`) | 'datos_de_mas' | 'no_entra' (+ `falla`:
 *   'ancho' | 'alto' | 'dibujo') y `salidas` = las de ['aparato_901', 'minusculas',
 *   'sin_dibujo'] que por sí solas lo hacen entrar.
 *   Lanza un Error sólo si la llamada está mal hecha (aparato u orientación que no existen...).
 */
export function armarSello(p) {
  return armar(p || {}, true);
}

function armar(p, conSalidas) {
  const aparato = String(p.aparato);
  const medida = APARATOS[aparato];
  if (!medida) throw fallo('LLAMADA_MAL', `armarSello: el aparato "${p.aparato}" no existe (910 o 901)`);
  if (!ORIENTACIONES.includes(p.orientacion)) throw fallo('LLAMADA_MAL', `armarSello: la orientación "${p.orientacion}" no existe`);
  const horizontal = p.orientacion === 'horizontal';
  const config = { ...CONFIG_INICIAL, ...(p.config || {}) };
  const letraMin = Number(config.letra_min_pt);
  const dibujoMin = Number(config.dibujo_min_mm);
  if (!(letraMin > 0) || !(dibujoMin >= 0)) throw fallo('LLAMADA_MAL', 'armarSello: la letra mínima o el dibujo mínimo no son números');
  const datosPedidos = Array.isArray(p.datos) ? p.datos : [];
  for (const d of datosPedidos) {
    if (!d || !RELLENOS.includes(d.relleno)) throw fallo('LLAMADA_MAL', `armarSello: el relleno "${d && d.relleno}" no existe`);
  }
  let proporcion = 0;
  if (p.dibujo) {
    const w = Number(p.dibujo.ancho);
    const h = Number(p.dibujo.alto);
    if (!(w > 0) || !(h > 0)) throw fallo('LLAMADA_MAL', 'armarSello: el dibujo no trae ancho y alto');
    proporcion = w / h;
  }
  const de = lectorDeGlifos(p.tipografia);

  const ctx = {
    aparato,
    orientacion: p.orientacion,
    horizontal,
    ancho: horizontal ? medida.ancho : medida.alto,
    alto: horizontal ? medida.alto : medida.ancho,
    upm: p.tipografia.unidadesPorEm,
    de,
    min10: Math.max(1, Math.ceil(letraMin * 10 - EPS)),
    dibujoMin100: Math.ceil(dibujoMin * 100 - EPS),
    proporcion,
    datos: [],
    espacio: de(32),
    punto: de(46),
  };

  // Las salidas se prueban de a una, sobre el mismo pedido.
  const salidas = () => {
    if (!conSalidas) return [];
    const lista = [];
    if (aparato === '910' && armar({ ...p, aparato: '901' }, false).entra) lista.push('aparato_901');
    const minusculas = enMinusculas(String(p.nombre ?? ''));
    if (minusculas !== String(p.nombre ?? '') && armar({ ...p, nombre: minusculas }, false).entra) lista.push('minusculas');
    if (p.dibujo && armar({ ...p, dibujo: null }, false).entra) lista.push('sin_dibujo');
    return lista;
  };

  const escritos = renglonesEscritos(p.nombre);
  if (!escritos.length) return noEntra('sin_nombre');

  const faltan = [];
  const datos = datosPedidos.map((d) => ({ texto: limpiar(d.texto), relleno: d.relleno })).filter((d) => d.texto);
  const hayRelleno = datos.some((d) => d.relleno !== 'ninguno');
  if (hayRelleno) {
    if (!ctx.espacio) faltan.push(' ');
    if (!ctx.punto) faltan.push('.');
  }
  for (const d of datos) {
    d.m = medirRenglon(de, d.texto, faltan);
    // Con puntos o en blanco tiene que quedar lugar para PUNTOS_MINIMOS puntos.
    d.derConReserva = d.relleno !== 'ninguno' && ctx.espacio && ctx.punto
      ? d.m.avance + ctx.espacio[0] + (PUNTOS_MINIMOS - 1) * ctx.punto[0] + Math.max(ctx.punto[0], ctx.punto[3])
      : d.m.der;
  }
  ctx.datos = datos;

  // El nombre: 1 o 2 renglones. Con Enter, se corta en el Enter (si hay más de uno,
  // se agrupan en dos). Sin Enter, se prueba entero y cortado entre palabras.
  const candidatos = [];
  if (escritos.length >= RENGLONES_NOMBRE) {
    candidatos.push(escritos.length === 2
      ? escritos.map((t) => medirRenglon(de, t, faltan))
      : mejorCorte(ctx, escritos, faltan));
  } else {
    candidatos.push([medirRenglon(de, escritos[0], faltan)]);
    const palabras = escritos[0].split(' ');
    if (palabras.length >= 2) candidatos.push(mejorCorte(ctx, palabras, faltan));
  }
  if (faltan.length) return noEntra('letra_que_falta', { faltan });

  if (datos.length > medida.datos) return noEntra('datos_de_mas', { admite: medida.datos, salidas: salidas() });

  // Gana el dibujo más grande; a igual dibujo, la letra más grande; a igual letra,
  // menos renglones.
  let mejor = null;
  let falla = null;
  for (const nombre of candidatos) {
    const c = probar(ctx, nombre);
    if (!c.entra) {
      // De los motivos, el más "arreglable": primero el dibujo, después el alto, después el ancho.
      const peso = { dibujo: 3, alto: 2, ancho: 1 };
      if (!falla || peso[c.falla] > peso[falla]) falla = c.falla;
      continue;
    }
    if (!mejor || c.l100 > mejor.l100 || (c.l100 === mejor.l100 && c.n10 > mejor.n10)) mejor = c;
  }
  if (!mejor) return noEntra('no_entra', { falla, salidas: salidas() });
  return armado(ctx, mejor);
}

// --- Lo que se guarda en el pedido (`resuelto`) y cómo se compara -----------------

/**
 * Lo que la web guarda en `resuelto` cuando el cliente aprueba el sello: los
 * renglones con su cuerpo y la medida del dibujo. Null si el sello no entra.
 */
export function resueltoDe(resultado) {
  if (!resultado || !resultado.entra) return null;
  return {
    motor: resultado.motor,
    renglones: resultado.renglones.map((r) => ({ tipo: r.tipo, texto: r.texto, cuerpo_pt: r.cuerpo_pt, puntos: r.puntos || 0 })),
    dibujo_mm: resultado.dibujo ? [Math.round(resultado.dibujo.ancho * 100) / 100, Math.round(resultado.dibujo.alto * 100) / 100] : null,
  };
}

/**
 * En qué se diferencia lo que arma PrintLayout (`armado`, un resultado de armarSello)
 * de lo que aprobó el cliente (`resuelto`, lo guardado). Lista de frases; vacía si es
 * el mismo sello.
 */
export function diferenciasDeResuelto(armadoAhora, resuelto) {
  const a = resueltoDe(armadoAhora);
  const dif = [];
  if (!a) return ['ahora el sello no entra'];
  if (!resuelto || !Array.isArray(resuelto.renglones)) return ['el pedido no trae lo que vio el cliente'];
  if (Number(resuelto.motor) !== a.motor) dif.push(`el pedido se armó con las reglas ${resuelto.motor} y esta versión usa las ${a.motor}`);
  if (resuelto.renglones.length !== a.renglones.length) {
    dif.push(`el cliente vio ${resuelto.renglones.length} renglones y ahora salen ${a.renglones.length}`);
  } else {
    a.renglones.forEach((r, i) => {
      const v = resuelto.renglones[i] || {};
      if (String(v.texto) !== r.texto) dif.push(`renglón ${i + 1}: el cliente vio «${v.texto}» y ahora sale «${r.texto}»`);
      if (Math.round(Number(v.cuerpo_pt) * 10) !== Math.round(r.cuerpo_pt * 10)) dif.push(`renglón ${i + 1}: el cliente lo vio a ${v.cuerpo_pt} pt y ahora sale a ${r.cuerpo_pt} pt`);
      if (Number(v.puntos || 0) !== r.puntos) dif.push(`renglón ${i + 1}: el cliente vio ${v.puntos || 0} puntos y ahora salen ${r.puntos}`);
    });
  }
  const d1 = Array.isArray(resuelto.dibujo_mm) ? resuelto.dibujo_mm : null;
  const d2 = a.dibujo_mm;
  if (!d1 !== !d2) dif.push(d2 ? 'el cliente lo vio sin dibujo y ahora sale con dibujo' : 'el cliente lo vio con dibujo y ahora sale sin dibujo');
  else if (d1 && (Math.round(Number(d1[0]) * 100) !== Math.round(d2[0] * 100) || Math.round(Number(d1[1]) * 100) !== Math.round(d2[1] * 100))) {
    dif.push(`el dibujo medía ${d1[0]} × ${d1[1]} mm y ahora mide ${d2[0]} × ${d2[1]} mm`);
  }
  return dif;
}
