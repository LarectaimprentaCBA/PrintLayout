// Orden de las copias en "Imprimir con PrintLayout" (PDF). Función pura (sin
// Electron ni disco) para poder testearla sola con node.
'use strict';

/**
 * Decide en qué orden salen las hojas y cuántas copias le pedimos al driver.
 *
 * Intercalado (lo de siempre): el driver repite el documento entero, así que le
 * mandamos las hojas una vez y COPIES=N.
 * Sin intercalar: repetimos cada hoja N veces y le pedimos UNA copia. Lo
 * armamos nosotros porque cada driver intercala a su manera; así sale igual en
 * todas las máquinas. Las hojas repetidas apuntan al MISMO PNG, de modo que no
 * se rasteriza ni se corrige el color de más (ver `corregidas` en print-core).
 *
 * Doble faz + sin intercalar: el driver arma cada hoja con dos páginas SEGUIDAS
 * del trabajo. Repetir cada página (1,1,1,2,2,2) ponía la misma de los dos lados
 * (1|1, 1|2, 2|2). Ahí se repite el PAR: 1,2,1,2 … 3,4,3,4 … Si la cantidad es
 * impar, la última va en un trabajo aparte de UNA página con COPIES=N (sale de
 * un solo lado): repetirla en el mismo trabajo la volvería a juntar consigo
 * misma, y meterle un dorso en blanco no sirve si el driver saltea las blancas.
 *
 * @param {number[]} paginas  páginas elegidas, en orden
 * @param {number}   copies   copias pedidas
 * @param {boolean} [collate] false = hoja por hoja; cualquier otra cosa = juegos
 * @param {boolean} [duplex]  la impresora está en doble faz
 * @returns {{paginas:number[], copias:number, trabajos:{paginas:number[], copias:number}[]}}
 *   `trabajos` = lo que se manda, en orden (uno o dos). `paginas` = todas las que
 *   se usan (para saber qué rasterizar); `copias` = las del primer trabajo.
 */
function ordenarCopias(paginas, copies, collate, duplex) {
  const n = Math.max(1, Math.floor(Number(copies) || 1));
  const lista = Array.isArray(paginas) ? paginas.slice() : [];
  const armar = (trabajos) => ({
    paginas: trabajos.flatMap((t) => t.paginas),
    copias: trabajos.length ? trabajos[0].copias : n,
    trabajos,
  });
  if (collate === false && n > 1 && lista.length) {
    if (duplex === true) {
      const trabajos = [];
      const pares = lista.length - (lista.length % 2);
      const cuerpo = [];
      for (let k = 0; k < pares; k += 2) {
        for (let i = 0; i < n; i++) cuerpo.push(lista[k], lista[k + 1]);
      }
      if (cuerpo.length) trabajos.push({ paginas: cuerpo, copias: 1 });
      if (pares < lista.length) trabajos.push({ paginas: [lista[pares]], copias: n });
      return armar(trabajos);
    }
    const out = [];
    for (const p of lista) for (let i = 0; i < n; i++) out.push(p);
    return armar([{ paginas: out, copias: 1 }]);
  }
  return armar([{ paginas: lista, copias: n }]);
}

/**
 * Lo mismo para las FOTOS en doble faz. Las hojas de fotos salen con las
 * copias de cada foto juntas (1,1,1,2,2,2 — "hoja por hoja" por naturaleza), y
 * con la impresora en doble faz el driver junta las hojas de a dos: la misma
 * hoja quedaba de los dos lados del papel (1|1, 1|2, 2|2). Igual que con el PDF
 * se arman los pares con hojas DISTINTAS (1|2, 1|2 …), y lo que sobra de una
 * sola hoja (no tiene con qué emparejarse) va en un trabajo aparte de UNA
 * página con COPIES = cuántas: sale de un solo lado.
 *
 * @param {number[]} orden  qué hoja distinta va en cada lugar (planSheets)
 * @returns {{orden:number[], copias:number}[]}  los trabajos a mandar, en orden
 */
function ordenarHojasDobleFaz(orden) {
  const resto = Array.isArray(orden) ? orden.slice() : [];
  const cuerpo = [];
  while (resto.length >= 2) {
    const frente = resto.shift();
    const j = resto.findIndex((x) => x !== frente);
    if (j < 0) { resto.unshift(frente); break; } // quedan todas iguales
    const [dorso] = resto.splice(j, 1);
    cuerpo.push(frente, dorso);
  }
  // Una sola que sobra puede ir al final del mismo trabajo: queda sola en su papel.
  if (resto.length === 1) { cuerpo.push(resto[0]); resto.length = 0; }
  const trabajos = [];
  if (cuerpo.length) trabajos.push({ orden: cuerpo, copias: 1 });
  if (resto.length) trabajos.push({ orden: [resto[0]], copias: resto.length });
  return trabajos;
}

// Los trabajos de un pedido de fotos en doble faz, con las rutas de las hojas.
// null = no hay la misma hoja dos veces seguidas: se manda como siempre.
//   paths: las hojas distintas armadas; order: cuál va en cada lugar; copies: del pedido
function trabajosFotosDobleFaz(paths, order, copies) {
  const hojas = Array.isArray(paths) ? paths : [];
  const orden = (Array.isArray(order) && order.length) ? order : hojas.map((_, i) => i);
  const n = Math.max(1, Math.floor(Number(copies) || 1));
  const conCopias = [];
  for (let c = 0; c < n; c++) conCopias.push(...orden);
  if (!conCopias.some((x, i) => i > 0 && x === conCopias[i - 1])) return null;
  const trabajos = ordenarHojasDobleFaz(conCopias)
    .map((t) => ({ paths: t.orden.map((i) => hojas[i]).filter(Boolean), copias: t.copias }))
    .filter((t) => t.paths.length);
  return trabajos.length ? trabajos : null;
}

module.exports = { ordenarCopias, ordenarHojasDobleFaz, trabajosFotosDobleFaz };
