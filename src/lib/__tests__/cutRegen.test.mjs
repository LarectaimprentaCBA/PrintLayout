// Corte de la hoja: regenerar (también por hoja) y nombre de corte propio.
// node src/lib/__tests__/cutRegen.test.mjs
import qrcode from 'qrcode-generator';
import {
  regenerateGridCuts, cutSignature, needsOwnCutId, ownCutId, stripCutIdentity, buildCutPages, cutForPaper,
  cutIdConSufijo, esNombrePropioLargo,
} from '../cutRegen.js';

let ok = 0;
let fallas = 0;
function check(nombre, cond, extra = '') {
  if (cond) { ok++; } else { fallas++; console.log(`FALLA: ${nombre} ${extra}`); }
}

const grilla = (n, w = 50, h = 30, x0 = 10) => Array.from({ length: n }, (_, i) => ({ id: i, x: x0 + i * (w + 5), y: 20, w, h }));
const base = { cutShape: 'rect', cutMarginMm: 0, markMarginMm: 10, celdas: grilla(3) };

// --- una hoja
{
  const r = regenerateGridCuts(base);
  check('una hoja: un corte por casillero', r.cortes.length === 3, `(${r.cortes.length})`);
  check('una hoja: sin cortes por hoja', r.cortesPorPagina === undefined);
  const sinMarcas = regenerateGridCuts({ ...base, markMarginMm: 0 });
  check('sin marcas = sin corte', sinMarcas.cortes.length === 0 && sinMarcas.cortesPorPagina === undefined);
  const circ = regenerateGridCuts({ ...base, cutShape: 'circle' });
  check('círculo cambia el corte', JSON.stringify(circ.cortes) !== JSON.stringify(r.cortes));
  const lineal = regenerateGridCuts({ ...base, linearCut: true });
  check('corte lineal arma líneas', lineal.cortes.length > 0 && lineal.cortes.every((p) => p.length === 2));
}

// --- varias hojas DISTINTAS (medidas múltiples): G2.5
{
  const pages = [{ celdas: grilla(3) }, { celdas: grilla(1, 80, 60) }];
  const tpl = { ...base, celdas: pages[0].celdas, pages };
  const r = regenerateGridCuts(tpl);
  check('varias hojas: corte por hoja', Array.isArray(r.cortesPorPagina) && r.cortesPorPagina.length === 2);
  check('varias hojas: hoja 2 con su casillero', r.cortesPorPagina?.[1]?.length === 1);
  check('varias hojas: cortes = hoja 1', JSON.stringify(r.cortes) === JSON.stringify(r.cortesPorPagina?.[0]));
  const r2 = regenerateGridCuts({ ...tpl, cutMarginMm: 2 });
  check('cambiar margen cambia el corte de la hoja 2 (antes quedaba el viejo)',
    JSON.stringify(r2.cortesPorPagina?.[1]) !== JSON.stringify(r.cortesPorPagina?.[1]));
  const r3 = regenerateGridCuts({ ...tpl, markMarginMm: 0 });
  check('sin marcas: tampoco cortes por hoja', r3.cortesPorPagina === undefined && r3.cortes.length === 0);
}

// --- varias hojas IGUALES: un solo corte
{
  const pages = [{ celdas: grilla(3) }, { celdas: grilla(3) }];
  const r = regenerateGridCuts({ ...base, pages });
  check('hojas iguales: sin cortes por hoja', r.cortesPorPagina === undefined && r.cortes.length === 3);
}

// --- nombre de corte compartido / propio (G1.1)
{
  const stored = { ...base, id: 'tpl_1', cutId: 'tarjetas', cortes: regenerateGridCuts(base).cortes };
  const tab = { ...stored, id: 'tab_9', sourceTemplateId: 'tpl_1', temporal: true };
  check('mismo corte → comparte', needsOwnCutId(tab, stored, 'tarjetas') === false);
  const tocada = { ...tab, cutMarginMm: 1, cortes: regenerateGridCuts({ ...base, cutMarginMm: 1 }).cortes };
  check('margen cambiado → nombre propio', needsOwnCutId(tocada, stored, 'tarjetas') === true);
  const marcas = { ...tab, markMarginMm: 7 };
  check('margen de marcas cambiado → nombre propio', needsOwnCutId(marcas, stored, 'tarjetas') === true);
  check('contorno → siempre nombre propio', needsOwnCutId({ ...tab, cutShape: 'contour' }, stored, 'tarjetas') === true);
  check('nombre puesto a mano → se respeta', needsOwnCutId({ ...tocada, cutIdManual: true }, stored, 'tarjetas') === false);
  check('ya tiene uno propio → nada', needsOwnCutId({ ...tocada, cutId: 'tarjetas-261222101010' }, stored, 'tarjetas') === false);
  check('sin plantilla guardada → nada', needsOwnCutId(tocada, null, 'tarjetas') === false);
  check('perforaciones agregadas → nombre propio',
    needsOwnCutId({ ...tab, perforaciones: { lineas: [{ id: 'a', x1: 0, y1: 0, x2: 10, y2: 0 }] } }, stored, 'tarjetas') === true);
  const papel = { widthMm: 300, heightMm: 430 };
  check('otra hoja (marcas de la app) → nombre propio', needsOwnCutId(tab, stored, 'tarjetas', papel) === true);
  const pdfStored = { ...stored, pdfBase64: 'JVBERi0=' };
  const pdfTab = { ...tab, pdfBase64: 'JVBERi0=' };
  check('otra hoja con marcas del PDF → comparte (el corte no se corre)', needsOwnCutId(pdfTab, pdfStored, 'tarjetas', papel) === false);
  const per = { ...tab, cortesPorPagina: [[[[0, 0], [1, 1]]], [[[2, 2], [3, 3]]]] };
  check('cortes por hoja distintos → nombre propio', needsOwnCutId(per, stored, 'tarjetas') === true);
  check('firma estable', cutSignature(tab) === cutSignature({ ...tab }));
}

// --- ownCutId / stripCutIdentity
{
  const d = new Date(2026, 11, 22, 9, 5, 7);
  const suf = d.getTime().toString(36).slice(-4);
  check('nombre propio corto', ownCutId('tarjetas', d) === `tarjetas-${suf}`, ownCutId('tarjetas', d));
  check('saca la fecha larga de 0.1.243/244', ownCutId('tarjetas-261222090507', d) === `tarjetas-${suf}`);
  check('limpia caracteres raros', ownCutId('tar jetas/ñ', d) === `tarjetas-${suf}`, ownCutId('tar jetas/ñ', d));
  // El QR del nombre propio nunca más denso que el de la plantilla (folletos, 23/12).
  const modulos = (t) => { const q = qrcode(0, 'M'); q.addData(t); q.make(); return q.getModuleCount(); };
  const bases = ['folletos-10x15', 'tarjetas-doble-faz', 'circulos-4cm', 'a', 'imanes-10x10-cumpleanos-x', 'sticker-redondo-5cm-mate'];
  for (const base of bases) {
    const p = ownCutId(base, d);
    check(`QR de "${p}" igual de legible que el de "${base}"`, modulos(p) <= modulos(base), `${modulos(p)} vs ${modulos(base)}`);
    check(`"${p}" es único (lleva el sufijo)`, p.endsWith(`-${suf}`) || p === suf);
  }
  check('folletos-10x15 → folletos-<4>', ownCutId('folletos-10x15', d) === `folletos-${suf}`, ownCutId('folletos-10x15', d));
  check('colisión tarjetas (corto) sin cambio', cutIdConSufijo('tarjetas', 'ab12') === 'tarjetas-ab12');
  check('colisión folletos-10x15 entra en el mismo QR', cutIdConSufijo('folletos-10x15', 'ab12') === 'folletos-ab12');
  check('nombre largo de 0.1.243', esNombrePropioLargo('folletos-10x15-261223093334', 'folletos-10x15') === true);
  check('el corto nuevo no se toca', esNombrePropioLargo(`folletos-${suf}`, 'folletos-10x15') === false);
  check('el compartido no se toca', esNombrePropioLargo('folletos-10x15', 'folletos-10x15') === false);
  check('de otra plantilla no se toca', esNombrePropioLargo('otra-261223093334', 'folletos-10x15') === false);
  const s = stripCutIdentity({ name: 'x', cutId: 'a', cutIdManual: true, corteDelPdf: {}, cortes: [1] });
  check('copia sin nombre de corte', !('cutId' in s) && !('cutIdManual' in s) && !('corteDelPdf' in s) && s.cortes.length === 1);
}

// --- acomodo automático con corte (G7.2)
{
  // Alto fijo 50: A es apaisada (75 de ancho), B vertical (35). Hoja 1: A,A,B; hoja 2: B.
  const p1 = [{ x: 10, y: 10, w: 75, h: 50 }, { x: 90, y: 10, w: 75, h: 50 }, { x: 170, y: 10, w: 35, h: 50 }];
  const p2 = [{ x: 10, y: 10, w: 35, h: 50 }];
  const r = buildCutPages([p1, p2], [0, 0, 1, 1]);
  check('mezcladas: NO se fuerza grilla única', r.uniforme === false);
  check('mezcladas: cada hoja con sus casilleros', r.pages[0].celdas.length === 3 && r.pages[1].celdas.length === 1);
  const celdasFoto = (img) => r.cellMapping.map((m, i) => [m, r.pages.flatMap((pg) => pg.celdas)[i]]).filter(([m]) => m === img).map(([, c]) => c);
  check('mezcladas: A cae en casilleros de A', celdasFoto(0).every((c) => c.w === 75));
  check('mezcladas: B cae en casilleros de B', celdasFoto(1).every((c) => c.w === 35), JSON.stringify(celdasFoto(1)));
  const corte = regenerateGridCuts({ ...base, celdas: r.pages[0].celdas, pages: r.pages });
  check('mezcladas: un corte por hoja', corte.cortesPorPagina?.length === 2 && corte.cortesPorPagina[1].length === 1);
  // Todas iguales: grilla única con huecos.
  const q = [{ x: 10, y: 10, w: 50, h: 50 }, { x: 70, y: 10, w: 50, h: 50 }];
  const u = buildCutPages([q, [q[0]]], [0, 0, 1]);
  check('iguales: grilla única', u.uniforme === true && u.pages.every((pg) => pg.celdas.length === 2));
  check('iguales: hueco al final', JSON.stringify(u.cellMapping) === JSON.stringify([0, 0, 1, -1]), JSON.stringify(u.cellMapping));
}

// --- corte para otro papel (G3.2)
{
  const tpl = { pageWidthMm: 320, pageHeightMm: 450 };
  const c = [[[10, 10], [20, 10]]];
  const r = cutForPaper(tpl, c, { widthMm: 330, heightMm: 488 });
  check('otro papel: corre el corte al centro', r.cortes[0][0][0] === 15 && r.cortes[0][0][1] === 29, JSON.stringify(r.cortes[0][0]));
  check('otro papel: con el tamaño del papel', r.pageWidthMm === 330 && r.pageHeightMm === 488);
  const pdf = cutForPaper({ ...tpl, pdfBase64: 'JVBERi0=' }, c, { widthMm: 330, heightMm: 488 });
  check('marcas en el PDF: el corte no se toca', pdf.cortes === c && pdf.pageWidthMm === 320);
  const igual = cutForPaper(tpl, c, null);
  check('sin otro papel: igual', igual.cortes === c && igual.pageHeightMm === 450);
}

console.log(`cutRegen: ${ok} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
