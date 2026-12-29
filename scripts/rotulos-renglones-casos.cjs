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
  // Los Enter se respetan mientras la letra quede en 6 pt o más (contrato §16.2).
  'Mariano\nSajoza\n4b',
  // Nada entra: a igual letra (3 pt), el que menos se pasa.
  'María de los Ángeles Fernández\n4to B Turno tarde\nColegio Nuestra Señora del Rosario',
  // Espacios de más: con y sin Enter.
  'Juan   Pérez  López',
  'Juan  Pérez\n3ro   B',
  // Retornos: el de Windows (\r\n) es un Enter; un \r suelto se saca y no separa.
  'Juan Pérez\r\n3ro B\r\nColegio San José',
  'Juan\rPérez',
  // Dos repartos igual de anchos: gana el que corta antes.
  'Ana Ema Ivo Noa',
];
// Recuadro útil del nombre (mm), ya descontado el aire. Medidas típicas del catálogo.
const RECUADROS = [
  { nombre: 'grande típico', w: 46, h: 6 },
  { nombre: 'grande medio', w: 46, h: 11 },
  { nombre: 'grande alto', w: 34, h: 20 },
  { nombre: 'intermedio típico', w: 30, h: 3.4 },
  { nombre: 'chico típico', w: 26, h: 2.8 },
];
const MODOS = ['auto', '1', '2', '3', '4'];
const casosDe = (textos, modos) => textos.flatMap((texto) => RECUADROS.flatMap((r) => modos.map((modo) => ({ texto, recuadro: r.nombre, anchoMm: r.w, altoMm: r.h, modo }))));
const CASOS_REGLA = casosDe(TEXTOS, MODOS);
const TEXTOS_TIPOGRAFIAS = [3, 4, 5, 6, 7, 9, 10, 11].map((i) => TEXTOS[i]);
// Tabla 3: el recuadro que se dibuja. Zonas del nombre como las del catálogo.
const ZONAS = [
  { tamano: 'chico, zona de lado a lado', corte: { w: 40, h: 7 }, zona: { x: 1.3, y: 1.3, w: 37.4, h: 4.4, rotation: 0 } },
  { tamano: 'chico, zona a la derecha', corte: { w: 40, h: 7 }, zona: { x: 13.1, y: 1.5, w: 24.6, h: 4, rotation: 0 } },
  { tamano: 'intermedio', corte: { w: 40, h: 20 }, zona: { x: 4, y: 12, w: 32, h: 6, rotation: 0 } },
  { tamano: 'grande', corte: { w: 60, h: 40 }, zona: { x: 6, y: 20, w: 48, h: 16, rotation: 0 } },
  { tamano: 'grande, zona girada', corte: { w: 60, h: 40 }, zona: { x: 8, y: 22, w: 40, h: 12, rotation: -8 } },
];
const TEXTOS_RECUADRO = [TEXTOS[8], TEXTOS[0], TEXTOS[3], TEXTOS[11]];
const AJUSTES_RECUADRO = [
  { modo: 'auto', aireMm: 0.8, contornoMm: 0, escala: 1 },
  { modo: 'auto', aireMm: 0.8, contornoMm: 0.3, escala: 1 },
  { modo: 'auto', aireMm: 0.8, contornoMm: 0, escala: 1.5 },
  { modo: '1', aireMm: 0.8, contornoMm: 0.3, escala: 1 },
  { modo: '3', aireMm: 2, contornoMm: 0, escala: 0.8 },
];
const CASOS_RECUADRO = ZONAS.flatMap((z) => TEXTOS_RECUADRO.flatMap((texto) => AJUSTES_RECUADRO.map((a) => ({ texto, ...z, ...a }))));
// Una tipografía que no trae tildes ni ñ (PrintLayout no arma un pedido con una
// letra que la tipografía no tiene) se prueba con los mismos nombres sin tildes.
const sinTildes = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// ---- lo que corre dentro de la página ---------------------------------------
const CORREDOR = `
  import { resolveSizeLayout, resolveScaledOverlay, effectivePad, MOTOR_TEXTO } from './docs/rotulos-renglones/textLayout.js';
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
      return { ...c, renglones: r.lines, cuerpoPt: r.fontSizePt, entra: r.entra, seSaleMm: r4(r.seSaleMm) };
    });
    return { filas, anchos10 };
  };
  const r4 = (n) => Math.round(n * 10000) / 10000;
  window.__recuadros = async (casos, ajuste) => ({ filas: casos.map((c) => {
    const aire = effectivePad(c.aireMm, c.contornoMm, c.zona);
    const layout = resolveSizeLayout({
      ...ajuste, text: c.texto, mode: c.modo, measurePt: medidaDePrueba, motor: MOTOR_TEXTO,
      boxWmm: Math.max(1, c.zona.w - 2 * aire), boxHmm: Math.max(1, c.zona.h - 2 * aire),
      zone: c.zona, cutW: c.corte.w, cutH: c.corte.h, outlineMm: c.contornoMm,
    });
    const o = resolveScaledOverlay({
      zone: c.zona, layout, scale: c.escala, padMm: aire, cutW: c.corte.w, cutH: c.corte.h,
      measurePt: medidaDePrueba, lineHeightFactor: ajuste.lineHeightFactor, maxPt: ajuste.maxPt, outlineMm: c.contornoMm,
    });
    return {
      ...c, aireEfectivoMm: r4(aire), renglones: o.drawLayout.lines, cuerpoPt: r4(o.drawLayout.fontSizePt),
      recuadro: { w: r4(o.box.w), h: r4(o.box.h), radius: r4(o.box.radius) },
      centro: { x: r4(o.drawZone.x + o.drawZone.w / 2), y: r4(o.drawZone.y + o.drawZone.h / 2) },
      entra: layout.entra, pasaCorte: o.pasaCorte, pasaCorteMm: r4(o.pasaCorteMm),
    };
  }) });
`;

// ---- el LÉEME ---------------------------------------------------------------
const celda = (s) => String(s).replace(/\|/g, '\\|');
const enUnaLinea = (t) => t.replace(/\r/g, '␍').split('\n').map((s) => s.trim().replace(/ {2,}/g, (e) => '·'.repeat(e.length))).join(' ⏎ ');
const pt = (n) => String(n).replace('.', ',');
// En una tabla los espacios seguidos se ven como uno solo: van con punto medio.
const renglon = (s) => celda(s).replace(/ {2,}/g, (e) => '·'.repeat(e.length));
function tablaRecuadro(filas) {
  const cab = ['Etiqueta (mm)', 'Zona x, y, ancho × alto, giro', 'Texto (⏎ = Enter)', 'Renglones pedidos', 'Aire / contorno / letra', 'Renglones que salen', 'Cuerpo (pt)', 'Recuadro ancho × alto (mm)', 'Entra en la zona', 'Se corta'];
  const out = [`| ${cab.join(' | ')} |`, `|${cab.map(() => '---').join('|')}|`];
  for (const f of filas) {
    out.push(`| ${[`${pt(f.corte.w)} × ${pt(f.corte.h)} (${f.tamano})`, `${pt(f.zona.x)}; ${pt(f.zona.y)}; ${pt(f.zona.w)} × ${pt(f.zona.h)}; ${pt(f.zona.rotation)}°`,
      celda(enUnaLinea(f.texto)), f.modo === 'auto' ? 'automático' : f.modo, `${pt(f.aireMm)} / ${pt(f.contornoMm)} / ${Math.round(f.escala * 100)} %`,
      `${f.renglones.length}: ${f.renglones.map(renglon).join(' / ')}`, pt(f.cuerpoPt), `${pt(f.recuadro.w)} × ${pt(f.recuadro.h)}`, f.entra ? 'sí' : 'no', f.pasaCorte ? `sí, ${pt(f.pasaCorteMm)} mm` : 'no'].join(' | ')} |`);
  }
  return out.join('\n');
}
function tabla(filas, conTipografia) {
  const cab = conTipografia
    ? ['Texto (⏎ = Enter)', 'Recuadro útil (mm)', 'Tipografía', 'Renglones pedidos', 'Renglones que salen', 'Cuerpo (pt)', 'Entra']
    : ['Texto (⏎ = Enter)', 'Recuadro útil (mm)', 'Renglones pedidos', 'Renglones que salen', 'Cuerpo (pt)', 'Entra'];
  const out = [`| ${cab.join(' | ')} |`, `|${cab.map(() => '---').join('|')}|`];
  for (const f of filas) {
    const c = [celda(enUnaLinea(f.texto)), `${pt(f.anchoMm)} × ${pt(f.altoMm)} (${f.recuadro})`];
    if (conTipografia) c.push(f.tipografia);
    c.push(f.modo === 'auto' ? 'automático' : f.modo, `${f.renglones.length}: ${f.renglones.map(renglon).join(' / ')}`, pt(f.cuerpoPt), f.entra ? 'sí' : `no, se sale ${pt(f.seSaleMm)} mm`);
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
| \`casos.json\` | Los casos de las tres tablas de abajo, para comprobarlos por programa. Trae la huella (sha256) de cada archivo copiado. |

## Cómo se llama

\`\`\`js
import { resolveSizeLayout, MOTOR_TEXTO } from './textLayout.js';

const { lines, fontSizePt, entra, seSaleMm, pasaCorte, pasaCorteMm } = resolveSizeLayout({
  text,                // el nombre como lo escribió el cliente, con sus Enter
  mode,                // overrides.lineModes[tamaño]: 'auto' | '1' | '2' | '3' | '4'
  boxWmm, boxHmm,      // recuadro útil del nombre en mm (el recuadro menos el aire)
  minPt: ${datos.ajuste.minPt}, maxPt: ${datos.ajuste.maxPt}, lineHeightFactor: ${datos.ajuste.lineHeightFactor},
  measurePt,           // (texto, cuerpo) => ancho en puntos con la tipografía elegida
  motor: MOTOR_TEXTO,  // 2. Sin este dato valen las reglas viejas (1 o 2 renglones)
  zone, cutW, cutH,    // opcionales: la zona del nombre y la etiqueta, en mm, para saber si se corta
  outlineMm,           // opcional: grosor del contorno de la letra, en mm
});
\`\`\`

Además de los renglones y el cuerpo, dice si hay que avisar:

- \`entra\`: el texto entra en el recuadro útil. Si no entra ni con la letra mínima (3 pt), sale a 3 pt y se pasa \`seSaleMm\` milímetros (de ancho o de alto, lo que sea más).
- \`pasaCorte\` y \`pasaCorteMm\`: se pasa del borde de la etiqueta, o sea que sale cortado. Solo vienen si se le dieron \`zone\`, \`cutW\` y \`cutH\`.

Valen para todos los modos, también los fijos \`'3'\` y \`'4'\`.

En la app \`measurePt\` es el ancho que da el canvas: \`ctx.font = cuerpo + 'px "Familia"'\` y \`ctx.measureText(texto).width\`.

La receta del pedido tiene que traer \`overrides.motorTexto = 2\`. PrintLayout usa el reparto nuevo **solo** si ese dato viene; sin él imprime con las reglas de antes, para que un pedido viejo salga con los mismos renglones que vio el cliente.

## El recuadro del nombre

La zona del modelo es el **máximo**: el recuadro que se imprime se achica alrededor del nombre. Lo resuelven dos funciones de \`textLayout.js\`:

- \`hugBoxToText(zona, reparto, aire, measurePt, 1.15)\` da el recuadro: el ancho del renglón más largo y el alto de los renglones (cuerpo × 1,15 por renglón) más el aire de cada lado, sin pasarse de la zona. El radio de las esquinas es el 20 % del lado más corto.
- \`resolveScaledOverlay\` es la que hay que llamar: aplica el tamaño de letra que eligió el cliente (\`overrides.textScales[tamaño]\`), frena la letra 0,5 mm antes del borde de la etiqueta y llama a \`hugBoxToText\`.

\`\`\`js
import { resolveSizeLayout, resolveScaledOverlay, effectivePad, padForSize, motorDe, motorPara } from './textLayout.js';

const contorno = outline?.enabled ? outline.widthMm : 0;
// Si el recuadro no se dibuja (sin recuadro, o el arte ya lo trae), el aire pedido es 0.
const aire = effectivePad(dibujaRecuadro ? padForSize(overrides.boxPadMm, tamano) : 0, contorno, zona);
const modo = overrides.lineModes?.[tamano] || 'auto';
const reparto = resolveSizeLayout({
  text, mode: modo, motor: motorPara(modo, motorDe(overrides)), measurePt,
  boxWmm: Math.max(1, zona.w - 2 * aire), boxHmm: Math.max(1, zona.h - 2 * aire),
  minPt: ${datos.ajuste.minPt}, maxPt: ${datos.ajuste.maxPt}, lineHeightFactor: ${datos.ajuste.lineHeightFactor},
});
const { drawLayout, box, drawZone, pasaCorte, pasaCorteMm } = resolveScaledOverlay({
  zone: zona, layout: reparto, scale: overrides.textScales?.[tamano] || 1, padMm: aire,
  cutW, cutH, measurePt, lineHeightFactor: ${datos.ajuste.lineHeightFactor}, maxPt: ${datos.ajuste.maxPt}, outlineMm: contorno,
});
\`\`\`

Se dibuja así: el recuadro \`box.w × box.h\` con esquinas de \`box.radius\`, **centrado en el centro de \`drawZone\`** y girado con ella; encima, los renglones de \`drawLayout.lines\` a \`drawLayout.fontSizePt\`, centrados en ese mismo punto. Cuando la letra está agrandada, \`drawZone\` puede venir corrida para que el recuadro no se salga de la etiqueta: hay que usar esa y no la zona del modelo. Para avisar que se corta, mirá el \`pasaCorte\` que devuelve esta función: cuenta también la letra agrandada.

## Las reglas

1. Un renglón escrito es lo que hay entre dos Enter. Los renglones vacíos no cuentan. El retorno de Windows (\`\\r\\n\`) es un Enter; un \`\\r\` suelto se saca y no separa palabras. Los espacios de más se sacan, **menos en 2 renglones cuando el cliente escribió Enter**: ahí los espacios repetidos de adentro de un renglón quedan (es la regla vieja y se conserva).
2. **Automático**:
   - Sin Enter: 1 o 2 renglones, gana la letra más grande.
   - Con Enter: se prueba primero con todos los renglones que escribió (hasta 4; si hay más, se agrupan en 4). Si la letra queda en **${datos.letraLegiblePt} pt o más** y el texto entra en la zona, va así. Si no, con un renglón menos (juntando en un Enter), y así hasta 2, con el mismo mínimo. Si ninguno llega, gana la letra más grande, contando también 1 renglón.
   - A igual letra: primero el que entra en la zona; después el que menos se pasa; después el de menos renglones.
3. **Cantidad fija** (\`'1'\` a \`'4'\`): sale esa cantidad, salvo que haya menos palabras que renglones.
4. Si el cliente escribió tantos renglones como se piden, o más, se corta **solo en sus Enter**; los que sobran se juntan (más de 4 renglones se agrupan en 4).
5. Si escribió menos renglones de los que se piden, sus Enter se respetan y los cortes que faltan van entre palabras.
6. Entre los repartos posibles gana el que deja el renglón más ancho lo más corto posible; si empatan, se mira el segundo más ancho, y así. Si siguen iguales, gana el que corta antes.
7. Para 1 y 2 renglones el resultado es el mismo que con las reglas viejas.

## Tabla 1 — casos de regla (${datos.casosRegla.length})

Medidos con \`medidaDePrueba.js\`, que da lo mismo en cualquier máquina. En los textos, \`··\` son dos espacios seguidos y \`␍\` es un retorno (\`\\r\`); el texto exacto está en \`casos.json\`. **Tienen que dar exactamente esto**: los mismos renglones y el mismo cuerpo.

${tabla(datos.casosRegla, false)}

## Tabla 2 — con las tipografías del catálogo (${datos.casosTipografias.length})

${hayTipos ? `Medidos en Chromium con las tipografías que la web ya tiene publicadas (${datos.tipografias.map((t) => `${t.familia}, archivo \`${t.archivo}\``).join('; ')}). Los renglones tienen que ser los mismos.${datos.tipografias.filter((t) => t.noTiene).map((t) => ` ${t.familia} no trae estas letras: ${[...t.noTiene].join(' ')}; sus casos van con los mismos nombres sin tildes, porque PrintLayout no arma un pedido con una letra que la tipografía no tiene.`).join('')} El cuerpo puede variar en la segunda decimal de un navegador a otro: se acepta una diferencia de hasta 0,05 pt.` : 'Todavía no se generaron (hace falta la carpeta del catálogo con las tipografías).'}

${hayTipos ? tabla(datos.casosTipografias, true) : ''}

## Tabla 3 — el recuadro que se dibuja (${datos.casosRecuadro.length})

Medidos con \`medidaDePrueba.js\`, llamando a las funciones como en "El recuadro del nombre". Tienen que dar lo mismo con una diferencia de hasta 0,001. En \`casos.json\` cada caso trae además el aire efectivo, el radio y el centro donde se dibuja.

${tablaRecuadro(datos.casosRecuadro)}

## Cómo se rehace

\`\`\`
npx electron scripts/rotulos-renglones-casos.cjs "<carpeta del catálogo de rótulos>"
npm run test:rotulos-renglones
\`\`\`

El test comprueba que las copias de esta carpeta sean iguales a los archivos de la app y que las tablas 1 y 3 sigan dando lo mismo.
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
    const recuadros = (await win.webContents.executeJavaScript(`window.__recuadros(${JSON.stringify(CASOS_RECUADRO)}, ${JSON.stringify(AJUSTE)})`)).filas;
    const { LETRA_LEGIBLE_PT } = await import(pathToFileURL(path.join(RAIZ, 'src', 'rotulos', 'textLayout.js')).href);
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
      letraLegiblePt: LETRA_LEGIBLE_PT,
      casosRegla: regla,
      casosRecuadro: recuadros,
      tipografias,
      casosTipografias,
    };
    fs.writeFileSync(salida, JSON.stringify(datos, null, 1) + '\n');
    fs.writeFileSync(path.join(DOCS, 'LEEME.md'), leeme(datos));
    console.log(`casos de regla: ${regla.length} · con tipografías: ${casosTipografias.length} (${tipografias.map((t) => t.familia).join(', ') || 'ninguna'})`);
  } catch (e) { console.error('ERROR', e?.stack || e); codigo = 1; }
  app.exit(codigo);
});
