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

module.exports = { ordenarCopias };
