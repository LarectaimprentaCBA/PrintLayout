// Arma docs/rotulos-renglones/: la copia del archivo que reparte el nombre en
// renglones (la que la web copia tal cual) y la tabla de casos que tiene que dar.
//
//   npx electron scripts/rotulos-renglones-casos.cjs [carpeta del catálogo de rótulos]
//
// Corre dentro de Chromium porque las tipografías se miden igual que en la app
// (canvas). Con la carpeta del catálogo (la que tiene fonts-index.json) rehace
// también los casos con las tipografías reales; sin ella, deja los que había.
// No publica ni escribe nada fuera de docs/rotulos-renglones/.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const RAIZ = path.join(__dirname, '..');
const DOCS = path.join(RAIZ, 'docs', 'rotulos-renglones');
const CATALOGO = process.argv.slice(2).find((a) => !a.startsWith('-') && fs.existsSync(path.join(a, 'fonts-index.json'))) || null;
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'renglones-')));

// Lo que se copia (la web necesita los tres: el primero importa a los otros dos).
const COPIAS = [
  ['src/rotulos/textLayout.js', 'textLayout.js'],
  ['src/rotulos/vendor/fitText.js', 'vendor/fitText.js'],
  ['src/rotulos/boxEditing.js', 'boxEditing.js'],
];
const lf = (s) => s.replace(/\r\n/g, '\n');
const huella = (s) => crypto.createHash('sha256').update(lf(s), 'utf8').digest('hex');

// ---- los casos ------------------------------------------------------------
const AJUSTE = { minPt: 3, maxPt: 120, lineHeightFactor: 1.15 }; // los de la app
const TEXTOS = [
  'Juan Pérez',
  'Valentina Rodríguez Gómez',
  'Sofía\nMartínez',
  'Juan Pérez\n3ro B\nColegio San José',
  'Emma López\n2do A\nTurno mañana\nColegio del Sol',
  'Mateo\nFernández\n4to C\nTurno tarde\nEscuela Belgrano',
  'Benjamín Álvarez Sala de 5 Jardín Arco Iris',
  'Lucía Gómez\n\n1ro A',
  'Ana',
  'Thiago Núñez\nSala verde',
];
// Recuadro útil del nombre (mm), ya descontado el aire. Medidas típicas del catálogo.
const RECUADROS = [
  { nombre: 'grande típico', w: 46, h: 6 },
  { nombre: 'grande alto', w: 34, h: 20 },
  { nombre: 'intermedio típico', w: 30, h: 3.4 },
  { nombre: 'chico típico', w: 26, h: 2.8 },
];
const MODOS = ['auto', '1', '2', '3', '4'];
const casosDe = (textos, modos) => textos.flatMap((texto) => RECUADROS.flatMap((r) => modos.map((modo) => ({ texto, recuadro: r.nombre, anchoMm: r.w, altoMm: r.h, modo }))));
const CASOS_REGLA = casosDe(TEXTOS, MODOS);
const TEXTOS_TIPOGRAFIAS = [3, 4, 5, 6, 7, 9].map((i) => TEXTOS[i]);
// Una tipografía que no trae tildes ni ñ (PrintLayout no arma un pedido con una
// letra que la tipografía no tiene) se prueba con los mismos nombres sin tildes.
const sinTildes = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// ---- lo que corre dentro de la página ---------------------------------------
const CORREDOR = `
  import { resolveSizeLayout, MOTOR_TEXTO } from './docs/rotulos-renglones/textLayout.js';
  import { medidaDePrueba } from './docs/rotulos-renglones/medidaDePrueba.js';
  import { makeCanvasMeasure } from './src/rotulos/drawOverlay.js';
  window.__correr = async (casos, ajuste, tipografia) => {
    let medir = medidaDePrueba;
    const anchos10 = {};
    if (tipografia) {
      const bytes = Uint8Array.from(atob(tipografia.base64), (c) => c.charCodeAt(0));
      const cara = new FontFace(tipografia.familia, bytes.buffer);
      await cara.load(); document.fonts.add(cara); await document.fonts.ready;
      const delCanvas = makeCanvasMeasure(tipografia.familia);
      medir = (s, pt) => { const a = delCanvas(s, pt); if (pt === 10) anchos10[s] = a; return a; };
    }
    const filas = casos.map((c) => {
      const r = resolveSizeLayout({ ...ajuste, text: c.texto, mode: c.modo, boxWmm: c.anchoMm, boxHmm: c.altoMm, measurePt: medir, motor: MOTOR_TEXTO });
      return { ...c, renglones: r.lines, cuerpoPt: r.fontSizePt };
    });
    return { filas, anchos10 };
  };
`;

// ---- el LÉEME ---------------------------------------------------------------
const celda = (s) => String(s).replace(/\|/g, '\\|');
const enUnaLinea = (t) => t.split('\n').map((s) => s.trim()).join(' ⏎ ');
const pt = (n) => String(n).replace('.', ',');
function tabla(filas, conTipografia) {
  const cab = conTipografia
    ? ['Texto (⏎ = Enter)', 'Recuadro útil (mm)', 'Tipografía', 'Renglones pedidos', 'Renglones que salen', 'Cuerpo (pt)']
    : ['Texto (⏎ = Enter)', 'Recuadro útil (mm)', 'Renglones pedidos', 'Renglones que salen', 'Cuerpo (pt)'];
  const out = [`| ${cab.join(' | ')} |`, `|${cab.map(() => '---').join('|')}|`];
  for (const f of filas) {
    const c = [celda(enUnaLinea(f.texto)), `${pt(f.anchoMm)} × ${pt(f.altoMm)} (${f.recuadro})`];
    if (conTipografia) c.push(f.tipografia);
    c.push(f.modo === 'auto' ? 'automático' : f.modo, `${f.renglones.length}: ${f.renglones.map(celda).join(' / ')}`, pt(f.cuerpoPt));
    out.push(`| ${c.join(' | ')} |`);
  }
  return out.join('\n');
}
function leeme(datos) {
  const hayTipos = datos.casosTipografias.length > 0;
  return `# Nombre del rótulo en hasta 4 renglones: archivo y tabla de casos

Esta carpeta es lo que la web tiene que copiar para repartir el nombre de un rótulo escolar en renglones igual que PrintLayout (contrato web–CRM, sección 16.2). La arma \`scripts/rotulos-renglones-casos.cjs\`; no se edita a mano.

## Qué hay

| Archivo | Para qué |
|---|---|
| \`textLayout.js\` | El reparto. Es copia exacta de \`src/rotulos/textLayout.js\`. **Se copia tal cual.** |
| \`vendor/fitText.js\` y \`boxEditing.js\` | Los dos archivos que \`textLayout.js\` importa. Copias exactas; van en esas mismas rutas al lado de \`textLayout.js\`. |
| \`medidaDePrueba.js\` | Una medida de letra inventada y fija, solo para los casos de regla. |
| \`casos.json\` | Los casos de las dos tablas de abajo, para comprobarlos por programa. Trae la huella (sha256) de cada archivo copiado. |

## Cómo se llama

\`\`\`js
import { resolveSizeLayout, MOTOR_TEXTO } from './textLayout.js';

const { lines, fontSizePt } = resolveSizeLayout({
  text,                // el nombre como lo escribió el cliente, con sus Enter
  mode,                // overrides.lineModes[tamaño]: 'auto' | '1' | '2' | '3' | '4'
  boxWmm, boxHmm,      // recuadro útil del nombre en mm (el recuadro menos el aire)
  minPt: ${datos.ajuste.minPt}, maxPt: ${datos.ajuste.maxPt}, lineHeightFactor: ${datos.ajuste.lineHeightFactor},
  measurePt,           // (texto, cuerpo) => ancho en puntos con la tipografía elegida
  motor: MOTOR_TEXTO,  // 2. Sin este dato valen las reglas viejas (1 o 2 renglones)
});
\`\`\`

En la app \`measurePt\` es el ancho que da el canvas: \`ctx.font = cuerpo + 'px "Familia"'\` y \`ctx.measureText(texto).width\`.

La receta del pedido tiene que traer \`overrides.motorTexto = 2\`. PrintLayout usa el reparto nuevo **solo** si ese dato viene; sin él imprime con las reglas de antes, para que un pedido viejo salga con los mismos renglones que vio el cliente.

## Las reglas

1. Un renglón escrito es lo que hay entre dos Enter. Los renglones vacíos no cuentan y los espacios de más se sacan.
2. **Automático**: se prueban 1 y 2 renglones como siempre; 3 solo si el cliente escribió al menos dos Enter (3 renglones) y 4 solo si escribió al menos tres. Gana el que deja la letra más grande; a igual letra, el de menos renglones.
3. **Cantidad fija** (\`'1'\` a \`'4'\`): sale esa cantidad, salvo que haya menos palabras que renglones.
4. Si el cliente escribió tantos renglones como se piden, o más, se corta **solo en sus Enter**; los que sobran se juntan (más de 4 renglones se agrupan en 4).
5. Si escribió menos renglones de los que se piden, sus Enter se respetan y los cortes que faltan van entre palabras.
6. Entre los repartos posibles gana el que deja el renglón más ancho lo más corto posible; si empatan, se mira el segundo más ancho, y así. Si siguen iguales, gana el que corta antes.
7. Para 1 y 2 renglones el resultado es el mismo que con las reglas viejas.

## Tabla 1 — casos de regla (${datos.casosRegla.length})

Medidos con \`medidaDePrueba.js\`, que da lo mismo en cualquier máquina. **Tienen que dar exactamente esto**: los mismos renglones y el mismo cuerpo.

${tabla(datos.casosRegla, false)}

## Tabla 2 — con las tipografías del catálogo (${datos.casosTipografias.length})

${hayTipos ? `Medidos en Chromium con las tipografías que la web ya tiene publicadas (${datos.tipografias.map((t) => `${t.familia}, archivo \`${t.archivo}\``).join('; ')}). Los renglones tienen que ser los mismos.${datos.tipografias.filter((t) => t.noTiene).map((t) => ` ${t.familia} no trae estas letras: ${[...t.noTiene].join(' ')}; sus casos van con los mismos nombres sin tildes, porque PrintLayout no arma un pedido con una letra que la tipografía no tiene.`).join('')} El cuerpo puede variar en la segunda decimal de un navegador a otro: se acepta una diferencia de hasta 0,05 pt.` : 'Todavía no se generaron (hace falta la carpeta del catálogo con las tipografías).'}

${hayTipos ? tabla(datos.casosTipografias, true) : ''}

## Cómo se rehace

\`\`\`
npx electron scripts/rotulos-renglones-casos.cjs "<carpeta del catálogo de rótulos>"
npm run test:rotulos-renglones
\`\`\`

El test comprueba que las copias de esta carpeta sean iguales a los archivos de la app y que la tabla 1 siga dando lo mismo.
`;
}

// ---- principal --------------------------------------------------------------
app.whenReady().then(async () => {
  let codigo = 0;
  try {
    fs.mkdirSync(path.join(DOCS, 'vendor'), { recursive: true });
    const archivos = [];
    for (const [de, a] of COPIAS) {
      const src = lf(fs.readFileSync(path.join(RAIZ, de), 'utf8'));
      fs.writeFileSync(path.join(DOCS, a), src);
      archivos.push({ archivo: a, origen: de, sha256: huella(src) });
    }
    const bundle = require('esbuild').buildSync({ stdin: { contents: CORREDOR, resolveDir: RAIZ, loader: 'js' }, bundle: true, format: 'iife', write: false }).outputFiles[0].text;
    const win = new BrowserWindow({ show: false, webPreferences: { offscreen: false } });
    await win.loadURL('about:blank');
    await win.webContents.executeJavaScript(bundle + '; true');
    const correr = (casos, tipografia) => win.webContents.executeJavaScript(`window.__correr(${JSON.stringify(casos)}, ${JSON.stringify(AJUSTE)}, ${JSON.stringify(tipografia || null)})`);

    const { leerCmap, caracteresFaltantes } = await import(pathToFileURL(path.join(RAIZ, 'src', 'vendor', 'tarjetas-motor', 'pdf', 'glifos.js')).href);
    const regla = (await correr(CASOS_REGLA)).filas;
    const salida = path.join(DOCS, 'casos.json');
    const previo = fs.existsSync(salida) ? JSON.parse(fs.readFileSync(salida, 'utf8')) : {};
    let tipografias = previo.tipografias || [];
    let casosTipografias = previo.casosTipografias || [];
    if (CATALOGO) {
      tipografias = []; casosTipografias = [];
      const indice = JSON.parse(fs.readFileSync(path.join(CATALOGO, 'fonts-index.json'), 'utf8'));
      for (const f of indice) {
        const archivo = `${f.id}.${f.ext}`;
        const base64 = fs.readFileSync(path.join(CATALOGO, 'fonts', archivo)).toString('base64');
        const cmap = leerCmap(new Uint8Array(fs.readFileSync(path.join(CATALOGO, 'fonts', archivo))));
        const noTiene = [...new Set(caracteresFaltantes(TEXTOS_TIPOGRAFIAS.join(' '), cmap))].join('');
        const textos = (noTiene ? TEXTOS_TIPOGRAFIAS.map(sinTildes) : TEXTOS_TIPOGRAFIAS).filter((t) => caracteresFaltantes(t, cmap).length === 0);
        const r = await correr(casosDe(textos, ['auto', '3', '4']), { familia: f.familia, base64 });
        tipografias.push({ familia: f.familia, archivo, noTiene, anchos10: r.anchos10 });
        casosTipografias.push(...r.filas.map((x) => ({ ...x, tipografia: f.familia })));
      }
    }
    const datos = {
      que: 'Casos del reparto del nombre de un rótulo en renglones (contrato web §16.2). Ver LEEME.md.',
      motorTexto: 2,
      ajuste: AJUSTE,
      archivos,
      casosRegla: regla,
      tipografias,
      casosTipografias,
    };
    fs.writeFileSync(salida, JSON.stringify(datos, null, 1) + '\n');
    fs.writeFileSync(path.join(DOCS, 'LEEME.md'), leeme(datos));
    console.log(`casos de regla: ${regla.length} · con tipografías: ${casosTipografias.length} (${tipografias.map((t) => t.familia).join(', ') || 'ninguna'})`);
  } catch (e) { console.error('ERROR', e?.stack || e); codigo = 1; }
  app.exit(codigo);
});
