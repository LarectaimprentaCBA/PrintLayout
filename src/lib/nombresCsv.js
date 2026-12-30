// "Importar nombres y categorías" (contrato web §16.8): la lista que se carga de una
// para los modelos de rótulos o los dibujos de sellos.
//
//   CSV en UTF-8, separado por punto y coma, con encabezado
//   codigo;nombre;categoria;palabras
//
// Acá sólo se lee y se compara; no se guarda nada. Sin React: se prueba con node.
// Lo usa también el proceso principal (electron/sellos, rótulos) para limpiar los datos.

const enUnRenglon = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
const sinTildes = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const CAMPOS = ['nombre', 'categoria', 'palabras'];

/** Las palabras de búsqueda como van publicadas: minúsculas, separadas por coma, sin repetir. */
export function limpiarPalabras(t) {
  const vistas = new Set();
  return String(t ?? '').split(/[,;\n]/).map((p) => enUnRenglon(p).toLowerCase())
    .filter((p) => p && !vistas.has(p) && vistas.add(p)).join(', ');
}
export const limpiarCampo = (campo, t) => (campo === 'palabras' ? limpiarPalabras(t) : enUnRenglon(t));

// El número o el código, para comparar: sin mayúsculas ni ceros adelante ("012" = "12").
export function claveDeCodigo(t) {
  const c = enUnRenglon(t).toUpperCase();
  return /^\d+$/.test(c) ? c.replace(/^0+(?=\d)/, '') : c;
}

/** ¿Alguno de esos textos contiene lo buscado? Sin distinguir tildes ni mayúsculas. */
export const coincide = (buscado, ...textos) => sinTildes(textos.filter(Boolean).join(' ')).includes(sinTildes(String(buscado || '').trim()));

// Parte el texto en renglones de celdas. Entiende las comillas que pone Excel.
function celdas(texto) {
  const filas = [[]]; let celda = ''; let dentro = false; let renglon = 1;
  const donde = [1];
  const cerrarCelda = () => { filas[filas.length - 1].push(celda); celda = ''; };
  const s = String(texto).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\n') renglon += 1;
    if (dentro) {
      if (c !== '"') celda += c;
      else if (s[i + 1] === '"') { celda += '"'; i += 1; } else dentro = false;
    } else if (c === '"' && celda.trim() === '') { dentro = true; celda = ''; }
    else if (c === ';') cerrarCelda();
    else if (c === '\n') { cerrarCelda(); filas.push([]); donde.push(renglon); }
    else celda += c;
  }
  cerrarCelda();
  return { filas: filas.map((f, i) => ({ celdas: f, renglon: donde[i] })), sinCerrar: dentro };
}

/**
 * Lee el archivo. Si no es el que corresponde, lanza el motivo.
 * → { filas: [{ codigo, nombre, categoria, palabras, renglon }], avisos: [texto] }
 */
export function leerNombresCsv(texto) {
  const { filas, sinCerrar } = celdas(texto);
  if (sinCerrar) throw new Error('El archivo tiene unas comillas que no cierran: no se puede leer bien.');
  const conAlgo = filas.filter((f) => f.celdas.some((c) => c.trim() !== ''));
  const titulos = (conAlgo[0]?.celdas || []).map((c) => sinTildes(c.trim()));
  const col = Object.fromEntries(['codigo', ...CAMPOS].map((k) => [k, titulos.indexOf(k)]));
  if (Object.values(col).some((i) => i < 0)) throw new Error('Ese archivo no es una lista de nombres: el primer renglón tiene que decir codigo;nombre;categoria;palabras (separado por punto y coma).');
  const out = []; const avisos = [];
  for (const f of conAlgo.slice(1)) {
    const dato = (k) => enUnRenglon(f.celdas[col[k]]);
    if (!dato('codigo')) { avisos.push(`El renglón ${f.renglon} no tiene código: no se usa.`); continue; }
    if (f.celdas.slice(titulos.length).some((c) => c.trim() !== '')) { avisos.push(`El renglón ${f.renglon} (${dato('codigo')}) tiene más columnas que el encabezado: no se usa.`); continue; }
    out.push({ codigo: dato('codigo'), nombre: dato('nombre'), categoria: dato('categoria'), palabras: limpiarPalabras(f.celdas[col.palabras]), renglon: f.renglon });
  }
  if (!out.length) throw new Error('Ese archivo no tiene ningún código cargado.');
  return { filas: out, avisos };
}

/**
 * Qué cambiaría. No escribe nada.
 *   filas   = las de leerNombresCsv
 *   actuales = [{ id, codigo, nombre, categoria, palabras }] lo que hay hoy
 * Lo que en el archivo está vacío queda como está: no borra lo ya cargado.
 * → { cambian: [{ id, codigo, antes, despues }], iguales, noEstan: [codigo],
 *     repetidos: [codigo] (en el archivo, con datos distintos), dobles: [codigo] (hay más de
 *     uno con ese código en el catálogo), sinDatos: [codigo] (los del catálogo que no vienen) }
 */
export function planDeNombres(filas, actuales) {
  const hay = new Map();
  for (const a of actuales || []) { const k = claveDeCodigo(a.codigo); if (!hay.has(k)) hay.set(k, []); hay.get(k).push(a); }
  const porClave = new Map(); const repetidos = new Map();
  const datos = (f) => JSON.stringify(CAMPOS.map((c) => f[c]));
  for (const f of filas || []) {
    const k = claveDeCodigo(f.codigo);
    if (porClave.has(k) && datos(porClave.get(k)) !== datos(f)) repetidos.set(k, f.codigo);
    if (!porClave.has(k)) porClave.set(k, f);
  }
  const plan = { cambian: [], iguales: 0, noEstan: [], repetidos: [...repetidos.values()], dobles: [], sinDatos: [] };
  for (const [k, f] of porClave) {
    if (repetidos.has(k)) continue;
    const suyos = hay.get(k) || [];
    if (!suyos.length) { plan.noEstan.push(f.codigo); continue; }
    if (suyos.length > 1) { plan.dobles.push(f.codigo); continue; }
    const a = suyos[0];
    const antes = Object.fromEntries(CAMPOS.map((c) => [c, a[c] || '']));
    const despues = Object.fromEntries(CAMPOS.map((c) => [c, f[c] || antes[c]]));
    if (CAMPOS.every((c) => antes[c] === despues[c])) plan.iguales += 1;
    else plan.cambian.push({ id: a.id, codigo: a.codigo, antes, despues });
  }
  for (const [k, l] of hay) if (!porClave.has(k)) plan.sinDatos.push(...l.map((a) => a.codigo));
  const orden = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });
  plan.cambian.sort((a, b) => orden(a.codigo, b.codigo));
  for (const k of ['noEstan', 'repetidos', 'dobles', 'sinDatos']) plan[k].sort(orden);
  return plan;
}

const TOPE = 30;
const enLista = (l) => l.slice(0, TOPE).join(', ') + (l.length > TOPE ? ` y ${l.length - TOPE} más` : '');
/** Los avisos del plan, en palabras. `que` = { uno: 'modelo', varios: 'modelos' } */
export function avisosDelPlan(plan, que, avisos = []) {
  return [
    plan.noEstan.length ? `No encontré ${plan.noEstan.length === 1 ? `ningún ${que.uno} con este código` : `ningún ${que.uno} con estos ${plan.noEstan.length} códigos`}: ${enLista(plan.noEstan)}.` : '',
    plan.repetidos.length ? `Están más de una vez en el archivo con datos distintos, así que no los toco: ${enLista(plan.repetidos)}.` : '',
    plan.dobles.length ? `Hay más de un ${que.uno} con el mismo código, así que no los toco (cargalos a mano): ${enLista(plan.dobles)}.` : '',
    ...avisos,
    plan.sinDatos.length ? `No vienen en el archivo y quedan como están (${plan.sinDatos.length}): ${enLista(plan.sinDatos)}.` : '',
  ].filter(Boolean);
}

/**
 * Pone los cambios en `lista` (modifica las fichas). La usa el proceso principal.
 *   cambios = [{ id, antes?, despues: { nombre?, categoria?, palabras? } }]
 *   leer(ficha) → { nombre, categoria, palabras } de hoy · poner(ficha, campo, valor)
 * Con `antes`, una ficha que ya no está así (la cambió otra PC) no se toca.
 * → { tocados, vencidos: [ficha] }
 */
export function aplicarNombres(lista, cambios, { leer, poner }) {
  const res = { tocados: 0, vencidos: [] };
  for (const c of cambios || []) {
    const x = (lista || []).find((f) => f && f.id === c?.id);
    if (!x || !c.despues) continue;
    const hoy = leer(x);
    if (c.antes && CAMPOS.some((k) => (c.antes[k] || '') !== (hoy[k] || ''))) { res.vencidos.push(x); continue; }
    let algo = false;
    for (const k of CAMPOS) {
      if (typeof c.despues[k] !== 'string') continue;
      const v = limpiarCampo(k, c.despues[k]);
      if (v !== (hoy[k] || '')) { poner(x, k, v); algo = true; }
    }
    if (algo) res.tocados += 1;
  }
  return res;
}
