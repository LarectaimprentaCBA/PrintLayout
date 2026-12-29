// LECTOR DE DIBUJOS SVG PARA SELLOS.
//
// Convierte el texto de un .svg en trazos listos para escribir en el PDF: curvas en
// milímetros dentro de la caja del dibujo (origen arriba a la izquierda, Y hacia
// abajo). No pasa nada a imagen: lo que entra como vector sale como vector.
//
// Puro JS, sin DOM: corre igual en la app, en el proceso principal y en los tests.
// Un sello es de un solo color, así que todo lo pintado sale en negro. Lo que no se
// puede llevar a un sello se rechaza con un Error que trae `codigo` DIBUJO_NO_SIRVE
// y una frase para mostrar (imágenes adentro, texto sin convertir a curvas,
// degradados, recortes, partes pintadas de blanco, trazos que se salen de la caja,
// estilos que no se saben leer). Un archivo que no es un SVG
// sano da DIBUJO_ILEGIBLE.

const PX_POR_PULGADA = 96;
const MM_POR_UNIDAD = {
  mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / PX_POR_PULGADA, '': 25.4 / PX_POR_PULGADA,
};

function fallo(codigo, mensaje) {
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}
const noSirve = (m) => fallo('DIBUJO_NO_SIRVE', m);
const ilegible = (m) => fallo('DIBUJO_ILEGIBLE', m);

// --- XML mínimo -------------------------------------------------------------------

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const sinEntidades = (t) => t.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (todo, n) => {
  if (n[0] === '#') return String.fromCodePoint(n[1] === 'x' ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10));
  return ENTIDADES[n] ?? todo;
});

// Recorre el SVG y llama a `abre(nombre, atributos, seCierraSolo)`, `cierra(nombre)`
// y `texto(contenido)`.
function recorrer(svg, { abre, cierra, texto }) {
  const limpio = svg
    .replace(/^\uFEFF/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[^>\[]*(\[[\s\S]*?\])?[^>]*>/gi, '');
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  let ultimo = 0;
  while ((m = re.exec(limpio))) {
    if (m.index !== ultimo) throw ilegible('el archivo no es un SVG bien formado');
    ultimo = re.lastIndex;
    if (m[1] !== undefined) texto(m[1]);
    else if (m[2]) cierra(m[2].replace(/^.*:/, '').toLowerCase());
    else if (m[3]) {
      const atributos = {};
      const reA = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let a;
      while ((a = reA.exec(m[4]))) atributos[a[1].replace(/^.*:/, '')] = sinEntidades(a[2] ?? a[3]);
      abre(m[3].replace(/^.*:/, ''), atributos, m[5] === '/');
    } else if (m[6] !== undefined) texto(sinEntidades(m[6]));
  }
  if (ultimo !== limpio.length) throw ilegible('el archivo no es un SVG bien formado');
}

// --- Números, medidas y colores -------------------------------------------------

const NUMERO = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;
const numeros = (t) => (String(t ?? '').match(NUMERO) || []).map(Number);

function medida(valor) {
  const m = /^\s*([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(String(valor ?? ''));
  if (!m) return null;
  const unidad = m[2].toLowerCase();
  if (!(unidad in MM_POR_UNIDAD)) return null;
  return { numero: Number(m[1]), mm: Number(m[1]) * MM_POR_UNIDAD[unidad], unidad };
}

// Los colores con nombre, separados por cómo quedan en un sello.
const CLAROS = new Set(('white aliceblue antiquewhite azure beige bisque blanchedalmond cornsilk floralwhite ghostwhite '
  + 'honeydew ivory lavender lavenderblush lemonchiffon lightcyan lightgoldenrodyellow lightyellow linen mintcream '
  + 'mistyrose moccasin oldlace papayawhip seashell snow whitesmoke').split(' '));
const OSCUROS = new Set(('aqua aquamarine blue blueviolet brown burlywood cadetblue chartreuse chocolate coral '
  + 'cornflowerblue crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta '
  + 'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey '
  + 'darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick forestgreen fuchsia gainsboro '
  + 'gold goldenrod gray green greenyellow grey hotpink indianred indigo khaki lawngreen lightblue lightcoral lightgray '
  + 'lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue '
  + 'lime limegreen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue '
  + 'mediumspringgreen mediumturquoise mediumvioletred midnightblue navajowhite navy olive olivedrab orange orangered '
  + 'orchid palegoldenrod palegreen paleturquoise palevioletred peachpuff peru pink plum powderblue purple rebeccapurple '
  + 'red rosybrown royalblue saddlebrown salmon sandybrown seagreen sienna silver skyblue slateblue slategray slategrey '
  + 'springgreen steelblue tan teal thistle tomato turquoise violet wheat yellow yellowgreen').split(' '));

// Un número suelto o en porcentaje → 0 a 1 (con `tope` = lo que vale 1 sin el %).
function fraccion(t, tope = 1) {
  const m = /^([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)(%?)$/i.exec(String(t).trim());
  if (!m) return null;
  return Math.min(1, Math.max(0, m[2] ? Number(m[1]) / 100 : Number(m[1]) / tope));
}

// Un color escrito con números → [rojo, verde, azul, opacidad] de 0 a 1; null si no se entiende.
function leerColor(v) {
  let m;
  if ((m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v))) {
    const h = m[1].length < 6 ? [...m[1]].map((c) => c + c).join('') : m[1];
    const c = [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) / 255 : 1));
    return c;
  }
  if (!(m = /^(rgb|hsl)a?\(([^()]*)\)$/.exec(v))) return null;
  const p = m[2].split(/[\s,/]+/).filter(Boolean);
  if (p.length !== 3 && p.length !== 4) return null;
  const opacidad = p.length === 4 ? fraccion(p[3]) : 1;
  let rgb;
  if (m[1] === 'rgb') rgb = p.slice(0, 3).map((x) => fraccion(x, 255));
  else {
    const tono = /^([-+]?[\d.]+)(deg)?$/.exec(p[0]);
    const [s, l] = [fraccion(p[1], 100), fraccion(p[2], 100)];
    if (!tono || s === null || l === null) return null;
    const f = (n) => { const k = (((n + Number(tono[1]) / 30) % 12) + 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    rgb = [f(0), f(8), f(4)];
  }
  return [...rgb, opacidad].some((x) => x === null || !Number.isFinite(x)) ? null : [...rgb, opacidad];
}

// Cómo queda un color en el sello, con la opacidad que le toca:
// → 'nada' | 'blanco' | 'negro' | 'color' | 'raro' (degradados) | 'tenue' (casi transparente)
function tipoDeColor(valor, opacidad, colorActual) {
  let v = String(valor ?? '').trim().toLowerCase().replace(/\s*icc-color\([^)]*\)$/, '');
  if (v === 'currentcolor') v = String(colorActual ?? 'black').trim().toLowerCase();
  if (v === 'none' || v === 'transparent' || opacidad <= 0) return 'nada';
  if (v.startsWith('url(')) return 'raro';
  let color = null;
  if (v === 'black') color = [0, 0, 0, 1];
  else if (CLAROS.has(v)) return 'blanco';
  else if (OSCUROS.has(v)) color = [0.4, 0.4, 0.4, 1];
  else color = leerColor(v);
  if (!color) throw noSirve(`usa un color que no se entiende ("${v.slice(0, 40)}")`);
  const visible = color[3] * opacidad;
  if (visible <= 0) return 'nada';
  const luz = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2];
  if (luz >= 0.9) return 'blanco';
  if (visible * (1 - luz) <= 0.1) return 'tenue';
  return luz <= 0.02 && visible === 1 ? 'negro' : 'color';
}

// --- Estilos (CSS) ------------------------------------------------------------------

// Un número o una medida de una figura, en unidades del dibujo ("1mm" son 3,78 unidades).
// Lo que no está puesto vale `falta`; lo que no se entiende ("2em", "50%") se rechaza.
function enUnidades(valor, falta) {
  if (valor === undefined || /^\s*(auto)?\s*$/i.test(valor)) return falta;
  const m = medida(valor);
  if (!m) throw noSirve(`trae una medida que no se puede leer ("${String(valor).trim().slice(0, 20)}"): hay que exportarlo en milímetros`);
  return m.unidad === '' ? m.numero : m.mm / MM_POR_UNIDAD.px;
}

// ¿La transformación agranda parejo para todos lados? Si no, una línea sale más gruesa
// de un lado que del otro y eso no se puede escribir como una línea con un grosor.
function escalaPareja([a, b, c, d]) {
  const suma = (a * a + b * b + c * c + d * d) / 2;
  const det = Math.abs(a * d - b * c);
  const mayor = Math.sqrt(suma + Math.sqrt(Math.max(0, suma * suma - det * det)));
  return det > 0 && mayor * mayor <= det * 1.01;
}

function declaraciones(texto) {
  const out = [];
  for (const par of texto.split(';')) {
    const j = par.indexOf(':');
    if (j < 1) continue;
    const valor = par.slice(j + 1).trim();
    out.push({ prop: par.slice(0, j).trim().toLowerCase(), valor: valor.replace(/\s*!\s*important$/i, ''), importante: /!\s*important$/i.test(valor) });
  }
  return out;
}

// Lo que un estilo puede cambiar del dibujo. Una regla que no toca nada de esto da igual.
const IMPORTAN = /^(fill|stroke|opacity|display|visibility|color$|clip|mask|filter|transform|vector-effect|rotate$|scale$|translate$|zoom$|d$|r$|r[xy]$|c[xy]$|[xy]$|width$|height$)/;

// Las reglas de un <style>, con a qué se aplican: etiqueta, .clase, #id o juntas
// ("path.st0"). Lo que no se sabe leer y cambiaría el dibujo se rechaza.
function leerCss(css) {
  const reglas = [];
  let limpio = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(charset|namespace)[^;]*;/gi, '').replace(/@font-face\s*\{[^}]*\}/gi, '');
  if (/@/.test(limpio.replace(/"[^"]*"|'[^']*'/g, ''))) throw noSirve('usa estilos que no se pueden leer (reglas "@"): hay que exportarlo con el color en cada trazo');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(limpio))) {
    const props = declaraciones(m[2]);
    if (!props.some((p) => IMPORTAN.test(p.prop))) continue;
    for (const crudo of m[1].split(',')) {
      const sel = crudo.trim();
      const s = /^(\*|[a-zA-Z][\w-]*)?((?:[.#][\w-]+)*)$/.exec(sel);
      if (!s || !sel) throw noSirve(`usa un estilo que no se puede leer ("${sel.slice(0, 40)}"): hay que exportarlo con el color en cada trazo`);
      const partes = s[2].match(/[.#][\w-]+/g) || [];
      const etiqueta = s[1] && s[1] !== '*' ? s[1] : null; // en un SVG, "PATH" no es "path"
      const ids = partes.filter((p) => p[0] === '#').map((p) => p.slice(1));
      const clases = partes.filter((p) => p[0] === '.').map((p) => p.slice(1));
      reglas.push({ etiqueta, ids, clases, peso: ids.length * 1e6 + clases.length * 1e3 + (etiqueta ? 1 : 0), props });
    }
  }
  // De la que menos pesa a la que más; a igual peso, manda la última (sort es estable).
  return reglas.sort((a, b) => a.peso - b.peso);
}

// --- Transformaciones: [a b c d e f] → x' = a·x + c·y + e, y' = b·x + d·y + f ------

const IDENTIDAD = [1, 0, 0, 1, 0, 0];
const por = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const aplicar = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const grados = (g) => (g * Math.PI) / 180;

function leerTransform(valor) {
  let total = IDENTIDAD;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let m;
  const sobra = String(valor ?? '').replace(re, '').replace(/[\s,]/g, '');
  if (sobra && sobra !== 'none') throw ilegible(`trae una transformación que no se entiende: ${sobra.slice(0, 40)}`);
  while ((m = re.exec(String(valor ?? '')))) {
    if (/[^\d\s,.+\-eE]/.test(m[2])) throw ilegible(`trae una transformación que no se entiende: ${m[0]}`);
    const n = numeros(m[2]);
    let t = null;
    switch (m[1]) {
      case 'matrix': if (n.length === 6) t = n; break;
      case 'translate': t = [1, 0, 0, 1, n[0] || 0, n[1] || 0]; break;
      case 'scale': t = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]; break;
      case 'rotate': {
        const c = Math.cos(grados(n[0] || 0));
        const s = Math.sin(grados(n[0] || 0));
        t = [c, s, -s, c, 0, 0];
        if (n.length >= 3) t = por(por([1, 0, 0, 1, n[1], n[2]], t), [1, 0, 0, 1, -n[1], -n[2]]);
        break;
      }
      case 'skewX': t = [1, 0, Math.tan(grados(n[0] || 0)), 1, 0, 0]; break;
      case 'skewY': t = [1, Math.tan(grados(n[0] || 0)), 0, 1, 0, 0]; break;
      default: break;
    }
    if (!t) throw ilegible(`trae una transformación que no se entiende: ${m[0]}`);
    total = por(total, t);
  }
  return total;
}

// --- Trazos: todo termina en M, L, C y Z con coordenadas absolutas -------------

// Un arco de elipse (como lo escribe SVG) partido en curvas.
function arcoACurvas(x1, y1, rx, ry, giro, grande, horario, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [['L', x2, y2]];
  const phi = grados(giro);
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cosP * dx + sinP * dy;
  const y1p = -sinP * dx + cosP * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { const r = Math.sqrt(lambda); rx *= r; ry *= r; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const k = (grande !== horario ? 1 : -1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (k * rx * y1p) / ry;
  const cyp = (-k * ry * x1p) / rx;
  const cx = cosP * cxp - sinP * cyp + (x1 + x2) / 2;
  const cy = sinP * cxp + cosP * cyp + (y1 + y2) / 2;
  const angulo = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = angulo(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = angulo((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!horario && dt > 0) dt -= 2 * Math.PI;
  if (horario && dt < 0) dt += 2 * Math.PI;
  const partes = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const paso = dt / partes;
  const alfa = (4 / 3) * Math.tan(paso / 4);
  const punto = (t) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [cx + rx * c * cosP - ry * s * sinP, cy + rx * c * sinP + ry * s * cosP, -rx * s * cosP - ry * c * sinP, -rx * s * sinP + ry * c * cosP];
  };
  const out = [];
  let [px, py, dpx, dpy] = punto(t1);
  for (let i = 1; i <= partes; i++) {
    const [qx, qy, dqx, dqy] = punto(t1 + paso * i);
    out.push(['C', px + alfa * dpx, py + alfa * dpy, qx - alfa * dqx, qy - alfa * dqy, i === partes ? x2 : qx, i === partes ? y2 : qy]);
    [px, py, dpx, dpy] = [qx, qy, dqx, dqy];
  }
  return out;
}

const CUANTOS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Un atributo `d` de SVG → lista de [op, ...números] sólo con M, L, C y Z absolutos. */
export function leerTrazo(d) {
  const texto = String(d ?? '');
  const out = [];
  let i = 0;
  let orden = null;
  let x = 0; let y = 0;       // punto actual
  let x0 = 0; let y0 = 0;     // inicio del subtrazo
  let cx = null; let cy = null; // último punto de control (para S y T)
  let antes = '';
  const saltar = () => { while (i < texto.length && /[\s,]/.test(texto[i])) i += 1; };
  const numero = () => {
    saltar();
    NUMERO.lastIndex = i;
    const m = NUMERO.exec(texto);
    if (!m || m.index !== i) throw ilegible('un trazo del dibujo trae números que no se entienden');
    i = NUMERO.lastIndex;
    return Number(m[0]);
  };
  const bandera = () => {
    saltar();
    const c = texto[i];
    if (c !== '0' && c !== '1') throw ilegible('un trazo del dibujo trae un arco mal escrito');
    i += 1;
    return c === '1';
  };
  for (;;) {
    saltar();
    if (i >= texto.length) break;
    const c = texto[i];
    if (/[a-zA-Z]/.test(c)) {
      if (!(c.toUpperCase() in CUANTOS)) throw ilegible(`un trazo del dibujo trae una orden que no existe: "${c}"`);
      orden = c;
      i += 1;
      if (c === 'Z' || c === 'z') {
        out.push(['Z']);
        x = x0; y = y0; cx = null; cy = null; antes = 'Z';
        continue;
      }
    } else if (!orden || orden === 'Z' || orden === 'z') {
      throw ilegible('un trazo del dibujo no empieza con una orden');
    }
    const rel = orden === orden.toLowerCase();
    const O = orden.toUpperCase();
    const bx = rel ? x : 0;
    const by = rel ? y : 0;
    if (!out.length && O !== 'M') throw ilegible('un trazo del dibujo no empieza con "M"');
    if (O === 'M') {
      x = bx + numero(); y = by + numero();
      x0 = x; y0 = y;
      out.push(['M', x, y]);
      orden = rel ? 'l' : 'L'; // lo que sigue sin orden son líneas
      cx = null; cy = null;
    } else if (O === 'L') {
      x = bx + numero(); y = by + numero();
      out.push(['L', x, y]); cx = null; cy = null;
    } else if (O === 'H') {
      x = bx + numero();
      out.push(['L', x, y]); cx = null; cy = null;
    } else if (O === 'V') {
      y = by + numero();
      out.push(['L', x, y]); cx = null; cy = null;
    } else if (O === 'C') {
      const a = [bx + numero(), by + numero(), bx + numero(), by + numero(), bx + numero(), by + numero()];
      out.push(['C', ...a]);
      cx = a[2]; cy = a[3]; x = a[4]; y = a[5];
    } else if (O === 'S') {
      const p1x = antes === 'C' && cx !== null ? 2 * x - cx : x;
      const p1y = antes === 'C' && cy !== null ? 2 * y - cy : y;
      const a = [bx + numero(), by + numero(), bx + numero(), by + numero()];
      out.push(['C', p1x, p1y, ...a]);
      cx = a[0]; cy = a[1]; x = a[2]; y = a[3];
    } else if (O === 'Q' || O === 'T') {
      let qx; let qy;
      if (O === 'Q') { qx = bx + numero(); qy = by + numero(); } else {
        qx = antes === 'Q' && cx !== null ? 2 * x - cx : x;
        qy = antes === 'Q' && cy !== null ? 2 * y - cy : y;
      }
      const ex = bx + numero();
      const ey = by + numero();
      out.push(['C', x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]);
      cx = qx; cy = qy; x = ex; y = ey;
    } else if (O === 'A') {
      const rx = numero(); const ry = numero(); const giro = numero();
      const grande = bandera(); const horario = bandera();
      const ex = bx + numero(); const ey = by + numero();
      out.push(...arcoACurvas(x, y, rx, ry, giro, grande, horario, ex, ey));
      x = ex; y = ey; cx = null; cy = null;
    }
    antes = O === 'S' ? 'C' : O === 'T' ? 'Q' : O;
  }
  return out;
}

const K = 0.5522847498307936; // para dibujar un cuarto de círculo con una curva

function elipse(cx, cy, rx, ry) {
  return [
    ['M', cx + rx, cy],
    ['C', cx + rx, cy + K * ry, cx + K * rx, cy + ry, cx, cy + ry],
    ['C', cx - K * rx, cy + ry, cx - rx, cy + K * ry, cx - rx, cy],
    ['C', cx - rx, cy - K * ry, cx - K * rx, cy - ry, cx, cy - ry],
    ['C', cx + K * rx, cy - ry, cx + rx, cy - K * ry, cx + rx, cy],
    ['Z'],
  ];
}

function rectangulo(x, y, w, h, rx, ry) {
  if (!(rx > 0) && !(ry > 0)) return [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
  rx = Math.min(rx > 0 ? rx : ry, w / 2);
  ry = Math.min(ry > 0 ? ry : rx, h / 2);
  const kx = K * rx; const ky = K * ry;
  return [
    ['M', x + rx, y], ['L', x + w - rx, y],
    ['C', x + w - rx + kx, y, x + w, y + ry - ky, x + w, y + ry], ['L', x + w, y + h - ry],
    ['C', x + w, y + h - ry + ky, x + w - rx + kx, y + h, x + w - rx, y + h], ['L', x + rx, y + h],
    ['C', x + rx - kx, y + h, x, y + h - ry + ky, x, y + h - ry], ['L', x, y + ry],
    ['C', x, y + ry - ky, x + rx - kx, y, x + rx, y], ['Z'],
  ];
}

function poligono(puntos, cerrado) {
  const n = numeros(puntos);
  const out = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([i ? 'L' : 'M', n[i], n[i + 1]]);
  if (cerrado && out.length) out.push(['Z']);
  return out;
}

const FIGURAS = {
  path: (a) => leerTrazo(a.d),
  rect: (a, n) => (n('width') > 0 && n('height') > 0 ? rectangulo(n('x'), n('y'), n('width'), n('height'), n('rx'), n('ry')) : []),
  circle: (a, n) => (n('r') > 0 ? elipse(n('cx'), n('cy'), n('r'), n('r')) : []),
  ellipse: (a, n) => (n('rx') > 0 && n('ry') > 0 ? elipse(n('cx'), n('cy'), n('rx'), n('ry')) : []),
  polygon: (a) => poligono(a.points, true),
  polyline: (a) => poligono(a.points, false),
  line: (a, n) => [['M', n('x1'), n('y1')], ['L', n('x2'), n('y2')]],
};

// Cosas que no se dibujan y cuyo contenido se saltea.
// (Las definiciones de degradados, recortes y efectos se saltean: lo que se rechaza
// es que un trazo las USE.)
const SE_SALTEAN = new Set([
  'defs', 'metadata', 'title', 'desc', 'namedview', 'symbol', 'marker', 'script',
  'lineargradient', 'radialgradient', 'pattern', 'clippath', 'mask', 'filter',
]);
const RECHAZOS = {
  image: 'trae una imagen adentro: un sello necesita el dibujo en trazos',
  text: 'trae texto sin convertir a curvas',
  tspan: 'trae texto sin convertir a curvas',
  foreignobject: 'trae contenido que no es un dibujo',
  use: 'usa copias de un mismo trazo ("use"): hay que exportarlo con los trazos sueltos',
};
const CONOCIDAS = new Set(['svg', 'g', 'switch', ...Object.keys(FIGURAS), ...Object.keys(RECHAZOS)]);
const puesto = (v) => v !== undefined && !/^\s*(none|normal|)\s*$/i.test(v);
const HEREDADOS = ['fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'visibility', 'color'];
// Lo que se lee de cada etiqueta, venga de un atributo, de un <style> o de style="".
const SE_LEEN = new Set([...HEREDADOS, 'opacity', 'display', 'clip-path', 'mask', 'filter', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'vector-effect']);
const DE_FORMA = ['transform', 'rotate', 'scale', 'translate', 'zoom', 'd', 'r', 'rx', 'ry', 'cx', 'cy', 'x', 'y', 'width', 'height'];

// La opacidad escrita (número o porcentaje); lo que no se entiende vale 1, como en el navegador.
const opacidadDe = (v) => (v === undefined ? 1 : fraccion(v) ?? 1);

// Todo lo que hay en los <style>, estén donde estén: valen para el dibujo entero.
function textoDeEstilos(svg) {
  let css = ''; let adentro = false;
  recorrer(svg, {
    abre(nombre, a, solo) { adentro = nombre.toLowerCase() === 'style' && !solo; },
    cierra() { adentro = false; },
    texto(t) { if (adentro) css += `${t}\n`; },
  });
  return css;
}

/**
 * Lee un dibujo SVG.
 * @returns {{ ancho_mm:number, alto_mm:number, trazos:Array, avisos:string[] }}
 *   Cada trazo: `{ pasos:[[op,...]], pinta:'relleno', regla:'evenodd'|'nonzero' }` o
 *   `{ pasos, pinta:'linea', grosor_mm, punta, union, inglete }`, con las coordenadas
 *   en mm dentro de la caja `ancho_mm` × `alto_mm`. `avisos`: cosas que conviene
 *   mirar (colores que pasaron a negro).
 */
export function leerDibujoSvg(svg) {
  if (typeof svg !== 'string' || !/<svg[\s>]/i.test(svg)) throw ilegible('el archivo no es un SVG');
  const reglas = leerCss(textoDeEstilos(svg));
  const pila = []; // { nombre, estilo, matriz, saltea }
  const trazos = [];
  const avisos = new Set();
  let raiz = null;

  // El orden de siempre: atributo < <style> (por peso) < style="" < lo marcado !important.
  const estiloDe = (nombre, a, crudo) => {
    const propio = {};
    for (const k of Object.keys(a)) if (SE_LEEN.has(k)) propio[k] = a[k];
    const suyas = String(a.class || '').split(/\s+/).filter(Boolean);
    const tocan = reglas.filter((r) => (!r.etiqueta || r.etiqueta === crudo) && r.ids.every((i) => i === a.id) && r.clases.every((c) => suyas.includes(c)));
    const todas = [...tocan.flatMap((r) => r.props), ...declaraciones(String(a.style || ''))];
    for (const p of [...todas.filter((x) => !x.importante), ...todas.filter((x) => x.importante)]) {
      const deLaRaiz = nombre === 'svg' && (['x', 'y'].includes(p.prop) || (['width', 'height'].includes(p.prop) && /^(auto|100%)$/i.test(p.valor)));
      if (DE_FORMA.includes(p.prop) && puesto(p.valor) && !deLaRaiz) throw noSirve(`cambia la forma desde un estilo ("${p.prop}"): hay que exportarlo con los trazos sueltos`);
      propio[p.prop] = p.valor;
    }
    return propio;
  };

  recorrer(svg, {
    texto() {},
    abre(nombreCrudo, a, solo) {
      const nombre = nombreCrudo.toLowerCase();
      const padre = pila[pila.length - 1];
      let saltea = !!(padre && padre.saltea) || SE_SALTEAN.has(nombre);
      // Lo que se muestra sólo si el programa tiene cierta extensión (Illustrator deja ahí
      // sus datos propios) no se muestra nunca. De un <switch> vale sólo el primero que sirve.
      if (!saltea && a.requiredExtensions !== undefined) saltea = true;
      if (!saltea && a.systemLanguage !== undefined) throw noSirve('cambia según el idioma de la computadora ("systemLanguage"): hay que exportarlo con los trazos sueltos');
      if (!saltea && nombre !== 'style' && padre && padre.nombre === 'switch') { if (padre.eligio) saltea = true; else padre.eligio = true; }
      if (!saltea && nombreCrudo !== nombre && CONOCIDAS.has(nombre)) throw ilegible(`trae una etiqueta mal escrita ("${nombreCrudo}")`);
      if (nombre === 'style') { if (!solo) pila.push({ nombre, saltea: true }); return; }
      if (!saltea && RECHAZOS[nombre]) throw noSirve(RECHAZOS[nombre]);
      const propio = saltea ? {} : estiloDe(nombre, a, nombreCrudo);
      if (['clip-path', 'mask', 'filter'].some((k) => puesto(propio[k]))) throw noSirve('usa recortes o efectos: hay que exportarlo con los trazos ya recortados');
      if (['marker', 'marker-start', 'marker-mid', 'marker-end'].some((k) => puesto(propio[k]))) throw noSirve('usa puntas de flecha o marcas en las líneas: hay que exportarlo con los trazos sueltos');
      const estilo = { ...(padre ? padre.estilo : {}) };
      for (const k of HEREDADOS) if (propio[k] !== undefined && propio[k] !== 'inherit') estilo[k] = propio[k];
      let matriz = padre ? padre.matriz : IDENTIDAD;
      if (nombre === 'svg') {
        if (raiz) throw noSirve('trae un SVG adentro de otro');
        if (puesto(a.transform)) throw noSirve('está girado o escalado entero desde afuera ("transform" en la raíz): hay que exportarlo derecho y en su medida');
        const ancho = medida(a.width);
        const alto = medida(a.height);
        for (const [v, m] of [[a.width, ancho], [a.height, alto]]) if (v !== undefined && !m && !/^\s*(auto|100%)?\s*$/i.test(v)) throw ilegible(`la medida del dibujo no se entiende ("${String(v).slice(0, 20)}")`);
        const vb = a.viewBox ? numeros(a.viewBox) : null;
        if (vb && (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0))) throw ilegible('la caja del dibujo (viewBox) no se entiende');
        if ((ancho && ancho.unidad === '%') || (alto && alto.unidad === '%')) throw ilegible('el dibujo no dice cuánto mide');
        let w = ancho ? ancho.mm : null;
        let h = alto ? alto.mm : null;
        if (w === null && h === null) {
          if (!vb) throw ilegible('el dibujo no dice cuánto mide');
          w = vb[2] * MM_POR_UNIDAD.px; h = vb[3] * MM_POR_UNIDAD.px;
        } else if (w === null) w = vb ? (h * vb[2]) / vb[3] : h;
        else if (h === null) h = vb ? (w * vb[3]) / vb[2] : w;
        if (!(w > 0) || !(h > 0)) throw ilegible('el dibujo mide cero');
        const caja = vb || [0, 0, w / MM_POR_UNIDAD.px, h / MM_POR_UNIDAD.px];
        if (a.preserveAspectRatio && !/^\s*xMidYMid(\s+meet)?\s*$/.test(a.preserveAspectRatio) && Math.abs((w / h) / (caja[2] / caja[3]) - 1) > 0.001) throw noSirve('está estirado o corrido dentro de su medida: hay que exportarlo con la medida justa');
        // Como el navegador por defecto: entero, sin deformar y centrado.
        const esc = Math.min(w / caja[2], h / caja[3]);
        matriz = [esc, 0, 0, esc, (w - caja[2] * esc) / 2 - caja[0] * esc, (h - caja[3] * esc) / 2 - caja[1] * esc];
        raiz = { ancho_mm: w, alto_mm: h };
      } else if (!raiz) {
        throw ilegible('el archivo no empieza con <svg>');
      }
      if (!saltea && puesto(a.transform) && puesto(a['transform-origin'])) throw noSirve('gira o escala desde un punto propio ("transform-origin"): hay que exportarlo con los trazos sueltos');
      if (!saltea && a.transform) matriz = por(matriz, leerTransform(a.transform));
      const opacidad = (padre ? padre.opacidad ?? 1 : 1) * opacidadDe(propio.opacity);
      const oculto = !!(padre && padre.oculto) || String(propio.display || '').trim() === 'none';
      const nodo = { nombre, estilo, matriz, saltea, opacidad, oculto };

      if (!saltea && FIGURAS[nombre] && !oculto && !/^\s*(hidden|collapse)\s*$/.test(estilo.visibility || '')) {
        const n = (k) => enUnidades(a[k], 0);
        const pasosCrudos = FIGURAS[nombre](a, n);
        if (pasosCrudos.length) {
          const pasos = pasosCrudos.map((p) => {
            const q = [p[0]];
            for (let i = 1; i < p.length; i += 2) q.push(...aplicar(matriz, p[i], p[i + 1]));
            return q;
          });
          const grosorPropio = estilo.stroke === undefined ? 1 : enUnidades(estilo['stroke-width'], 1);
          // Una recta no tiene adentro, y una línea de grosor cero no se ve.
          const relleno = nombre === 'line' ? 'nada' : tipoDeColor(estilo.fill ?? 'black', opacidad * opacidadDe(estilo['fill-opacity']), estilo.color);
          const linea = !(grosorPropio > 0) ? 'nada' : tipoDeColor(estilo.stroke ?? 'none', opacidad * opacidadDe(estilo['stroke-opacity']), estilo.color);
          if (relleno === 'raro' || linea === 'raro') throw noSirve('usa degradados o tramas: un sello es de un solo color');
          if (relleno === 'blanco' || linea === 'blanco') throw noSirve('tiene partes pintadas de blanco: en un sello el blanco no se imprime, hay que restarlas del dibujo');
          if (relleno === 'tenue' || linea === 'tenue') throw noSirve('tiene partes casi transparentes: en un sello salen en negro lleno o no salen, hay que sacarlas o pintarlas');
          if (linea !== 'nada' && numeros(estilo['stroke-dasharray']).some((x) => x > 0)) throw noSirve('tiene líneas cortadas (de guiones o puntos): hay que exportarlo con los trazos sueltos');
          if (linea !== 'nada' && /non-scaling-stroke/.test(propio['vector-effect'] || '')) throw noSirve('tiene líneas que no cambian de grosor al achicar el dibujo ("non-scaling-stroke"): hay que exportarlo sin esa opción');
          if (linea !== 'nada' && !escalaPareja(matriz)) throw noSirve('tiene líneas estiradas más de un lado que del otro: hay que exportarlo con las líneas convertidas en trazos');
          if (relleno === 'color' || linea === 'color') avisos.add('Tenía colores: todo pasó a negro.');
          if (relleno !== 'nada') {
            trazos.push({ pasos, pinta: 'relleno', regla: String(estilo['fill-rule'] || '').trim() === 'evenodd' ? 'evenodd' : 'nonzero' });
          }
          if (linea !== 'nada') {
            const grosor = grosorPropio * Math.sqrt(Math.abs(matriz[0] * matriz[3] - matriz[1] * matriz[2]));
            if (grosor > 0) {
              trazos.push({
                pasos,
                pinta: 'linea',
                grosor_mm: grosor,
                punta: { butt: 0, round: 1, square: 2 }[String(estilo['stroke-linecap'] || 'butt').trim()] ?? 0,
                union: { miter: 0, round: 1, bevel: 2 }[String(estilo['stroke-linejoin'] || 'miter').trim()] ?? 0,
                inglete: Number(estilo['stroke-miterlimit']) > 0 ? Number(estilo['stroke-miterlimit']) : 4,
              });
            }
          }
        }
      }
      if (!solo) pila.push(nodo);
    },
    cierra(nombre) {
      const tope = pila[pila.length - 1];
      if (!tope || tope.nombre !== nombre) throw ilegible('el archivo no es un SVG bien formado');
      pila.pop();
    },
  });
  if (!raiz) throw ilegible('el archivo no es un SVG');
  if (pila.length) throw ilegible('el archivo está cortado');
  for (const t of trazos) for (const p of t.pasos) for (let i = 1; i < p.length; i++) if (!Number.isFinite(p[i])) throw ilegible('un trazo del dibujo trae números que no se entienden');
  // Lo que cae fuera de la caja del dibujo no se ve en el original: si está todo afuera
  // no se imprime; si asoma, hay que recortarlo antes (en el sello pisaría el nombre).
  const { ancho_mm: ancho, alto_mm: alto } = raiz;
  const aire = 0.005 * Math.max(ancho, alto);
  const visibles = trazos.filter((t) => {
    const c = cajaDelDibujo({ trazos: [t] });
    if (c.x1 <= 0 || c.y1 <= 0 || c.x0 >= ancho || c.y0 >= alto) return false;
    if (c.x0 < -aire || c.y0 < -aire || c.x1 > ancho + aire || c.y1 > alto + aire) throw noSirve('tiene trazos que se salen de la caja del dibujo: hay que recortarlos o agrandar la caja');
    return true;
  });
  if (!visibles.length) throw noSirve('no trae ningún trazo para imprimir');
  return { ancho_mm: ancho, alto_mm: alto, trazos: visibles, avisos: [...avisos] };
}

// Menor y mayor valor de una curva (en una coordenada): los extremos y donde se da vuelta.
function rangoDeCurva(a, b, c, d) {
  const v = [a, d];
  const A = -a + 3 * b - 3 * c + d;
  const B = 2 * (a - 2 * b + c);
  const C = b - a;
  const ts = [];
  if (Math.abs(A) < 1e-12) { if (Math.abs(B) > 1e-12) ts.push(-C / B); } else {
    const disc = B * B - 4 * A * C;
    if (disc >= 0) { const r = Math.sqrt(disc); ts.push((-B + r) / (2 * A), (-B - r) / (2 * A)); }
  }
  for (const t of ts) {
    if (t > 0 && t < 1) { const s = 1 - t; v.push(s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d); }
  }
  return [Math.min(...v), Math.max(...v)];
}

/** La caja que ocupa la tinta del dibujo (mm). */
export function cajaDelDibujo(dibujo) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const t of dibujo.trazos) {
    const medio = t.pinta === 'linea' ? t.grosor_mm / 2 : 0;
    let px = 0; let py = 0;
    for (const p of t.pasos) {
      if (p[0] === 'Z') continue;
      const n = p.length;
      const rx = p[0] === 'C' ? rangoDeCurva(px, p[1], p[3], p[5]) : [p[1], p[1]];
      const ry = p[0] === 'C' ? rangoDeCurva(py, p[2], p[4], p[6]) : [p[2], p[2]];
      x0 = Math.min(x0, rx[0] - medio); x1 = Math.max(x1, rx[1] + medio);
      y0 = Math.min(y0, ry[0] - medio); y1 = Math.max(y1, ry[1] + medio);
      px = p[n - 2]; py = p[n - 1];
    }
  }
  return { x0, y0, x1, y1 };
}
