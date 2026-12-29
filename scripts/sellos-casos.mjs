// Genera docs/sellos-armado: la copia de las reglas para la web y la tabla de casos.
//
//   node scripts/sellos-casos.mjs
//
// Lee las tipografías de electron/sellos/tipografias (son libres y están en el repo).
// De los dibujos sólo usa código y medida en mm (los archivos del fabricante no van
// al repo, que es público): están anotados abajo, tal como los declara cada SVG.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as R from '../src/sellos/armadoSello.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(raiz, 'docs', 'sellos-armado');
const FUENTES = path.join(raiz, 'electron', 'sellos', 'tipografias');

// Código → medida original en mm (ancho × alto). Los seis de más de 1,6 de ancho por
// alto (Q05, Q08, Q10, Q12, Q33, Q64) tienen que estar: a pleno no caben en el 910.
export const DIBUJOS = {
  Q01: { ancho: 8.065, alto: 7.426 },
  Q05: { ancho: 13.622, alto: 5.971 },
  Q08: { ancho: 12.255, alto: 6.301 },
  Q09: { ancho: 9.807, alto: 9.785 },
  Q10: { ancho: 11.637, alto: 6.742 },
  Q12: { ancho: 11.196, alto: 6.566 },
  Q17: { ancho: 6.478, alto: 10.27 },
  Q25: { ancho: 9.476, alto: 9.476 },
  Q33: { ancho: 12.078, alto: 5.155 },
  Q59: { ancho: 5.728, alto: 11.174 },
  Q64: { ancho: 12.607, alto: 7.823 },
};
const ANCHOS = ['Q05', 'Q08', 'Q10', 'Q12', 'Q33', 'Q64'];
const FORMATOS = [['910', 'horizontal'], ['910', 'vertical'], ['901', 'horizontal'], ['901', 'vertical']];

const NOMBRES = [
  'Ana', 'Lu', 'Mariano', 'MARIANO', 'Valentina', 'VALENTINA', 'Juan Cruz', 'Ángel Ñandú', 'ÁNGEL ÑANDÚ',
  'María José\nGómez', 'Magaly\nÁlvarez', 'Valentina Rodríguez', 'VALENTINA RODRÍGUEZ',
  'Maximiliano Fernández Etchegaray', 'MAXIMILIANO FERNÁNDEZ ETCHEGARAY', 'Juan Ignacio\nPérez\nGarcía',
];
const HOJA = [{ texto: 'Hoja N°', relleno: 'puntos' }];
const GRADO_BLANCO = [{ texto: 'Grado', relleno: 'blanco' }];
const GRADO_SOLO = [{ texto: '2do B', relleno: 'ninguno' }];
const TRES = [{ texto: 'Grado', relleno: 'puntos' }, { texto: 'Mat.', relleno: 'puntos' }, { texto: 'Hoja', relleno: 'puntos' }];
const TRES_MIXTO = [{ texto: 'Grado', relleno: 'blanco' }, { texto: 'Mat.', relleno: 'puntos' }, { texto: 'Turno tarde', relleno: 'ninguno' }];

function casos(ids) {
  const lista = [];
  const mas = (entrada) => lista.push(entrada);
  // 1. Sólo el nombre: todos los formatos, todas las tipografías, todos los nombres.
  for (const [aparato, orientacion] of FORMATOS) for (const tipografia of ids) for (const nombre of NOMBRES) {
    mas({ aparato, orientacion, tipografia, nombre, datos: [], dibujo: null });
  }
  // 2. Con datos y con dibujo (uno casi cuadrado y uno alto).
  for (const [aparato, orientacion] of FORMATOS) for (const tipografia of ['comic-neue-negrita', 'arimo']) {
    for (const nombre of ['Mariano', 'VALENTINA', 'Juan Cruz', 'Valentina Rodríguez']) {
      for (const datos of [[], HOJA, GRADO_BLANCO, GRADO_SOLO, TRES]) for (const dibujo of [null, 'Q01', 'Q59']) {
        if (!datos.length && !dibujo) continue; // ya está en el bloque 1
        mas({ aparato, orientacion, tipografia, nombre, datos, dibujo });
      }
    }
  }
  // 3. Los seis dibujos anchos.
  for (const dibujo of ANCHOS) for (const [aparato, orientacion] of FORMATOS) {
    for (const nombre of ['Mariano', 'VALENTINA', 'Juan Cruz Pérez']) for (const datos of [[], HOJA]) {
      mas({ aparato, orientacion, tipografia: 'comic-neue-negrita', nombre, datos, dibujo });
    }
  }
  // 4. Los siete sugeridos de años anteriores, con cuatro nombres.
  const sugeridos = [
    ['910', 'comic-neue-negrita', true, []],
    ['910', 'comic-neue-negrita', false, []],
    ['910', 'arimo', null, HOJA],
    ['910', 'tinos-cursiva', null, GRADO_BLANCO],
    ['901', 'chewy', false, HOJA],
    ['901', 'chewy', true, TRES],
    ['901', 'comic-neue-negrita', true, TRES],
  ];
  for (const [aparato, tipografia, mayusculas, datos] of sugeridos) {
    for (const escrito of ['Mariano', 'Valentina Rodríguez', 'Juan Cruz', 'María de los Ángeles Fernández']) {
      const nombre = mayusculas === true ? R.enMayusculas(escrito) : mayusculas === false ? R.enMinusculas(escrito) : escrito;
      for (const dibujo of [null, 'Q25']) mas({ aparato, orientacion: 'horizontal', tipografia, nombre, datos, dibujo });
    }
  }
  // 5. Casos sueltos: los bordes de las reglas.
  const b = { aparato: '901', orientacion: 'horizontal', tipografia: 'arimo-negrita', datos: [], dibujo: null };
  mas({ ...b, nombre: '' });
  mas({ ...b, nombre: '  \n ' });
  mas({ ...b, nombre: 'Zoé 😀' });
  mas({ ...b, nombre: 'Ana', datos: [...TRES, { texto: 'Turno', relleno: 'blanco' }] });
  mas({ ...b, aparato: '910', nombre: 'Ana', datos: TRES });
  mas({ ...b, aparato: '910', nombre: 'María\nJosé Gómez', datos: TRES });
  mas({ ...b, nombre: 'María\nJosé Gómez', datos: TRES });
  mas({ ...b, nombre: 'María José Gómez', datos: TRES_MIXTO });
  mas({ ...b, nombre: '  Juan   Cruz  \n\n  Pérez ' });
  mas({ ...b, nombre: 'Juan Cruz', datos: [{ texto: '   ', relleno: 'puntos' }, { texto: 'Hoja', relleno: 'puntos' }] });
  mas({ ...b, nombre: 'Mariano', dibujo: 'Q17', config: { letra_min_pt: 8, dibujo_min_mm: 7 } });
  mas({ ...b, nombre: 'Mariano López', dibujo: 'Q17', config: { letra_min_pt: 10, dibujo_min_mm: 7 } });
  mas({ ...b, aparato: '910', nombre: 'WILHELMINA', dibujo: 'Q09', config: { letra_min_pt: 8, dibujo_min_mm: 7 } });
  mas({ ...b, aparato: '910', nombre: 'WILHELMINA', dibujo: 'Q09', config: { letra_min_pt: 8, dibujo_min_mm: 4 } });
  mas({ ...b, aparato: '910', nombre: 'WILHELMINA', dibujo: 'Q09', config: { letra_min_pt: 6, dibujo_min_mm: 7 } });
  mas({ ...b, aparato: '910', orientacion: 'vertical', nombre: 'VALENTINA', dibujo: 'Q09' });
  mas({ ...b, aparato: '910', orientacion: 'vertical', nombre: 'MARIANO', tipografia: 'comic-neue-negrita' });
  mas({ ...b, aparato: '910', orientacion: 'vertical', nombre: "D'ANGELO", tipografia: 'comic-neue-negrita' });
  mas({ ...b, aparato: '910', nombre: 'Guadalupe Etchegaray', dibujo: 'Q01', datos: HOJA, tipografia: 'comic-neue-negrita' });
  // 6. Lugar para escribir, cortes del nombre y salidas combinadas.
  for (const [aparato, orientacion] of FORMATOS) for (const tipografia of ['chewy', 'tinos-cursiva']) for (const dibujo of [null, 'Q05', 'Q64', 'Q17']) {
    mas({ aparato, orientacion, tipografia, nombre: 'Rosa', datos: aparato === '901' ? TRES : HOJA, dibujo });
    mas({ aparato, orientacion, tipografia, nombre: 'Juan Ignacio Paz', datos: [], dibujo });
    mas({ aparato, orientacion, tipografia, nombre: 'MARÍA DE LOS\nÁNGELES PAZ', datos: GRADO_BLANCO, dibujo });
  }
  mas({ ...b, aparato: '910', nombre: 'Ana', datos: [{ texto: 'Hoja número', relleno: 'puntos' }], dibujo: 'Q01' });
  mas({ ...b, aparato: '910', orientacion: 'vertical', nombre: 'WILHELMINA\nETCHEGARAY', datos: HOJA, dibujo: 'Q01' });
  return lista;
}

function generar() {
  const inicial = JSON.parse(fs.readFileSync(path.join(FUENTES, 'iniciales.json'), 'utf8')).tipografias;
  const leidas = {};
  for (const t of inicial) {
    const bytes = fs.readFileSync(path.join(FUENTES, t.archivo));
    leidas[t.id] = { ...t, bytes, metricas: R.leerMetricas(bytes) };
  }
  const entradas = casos(inicial.map((t) => t.id));

  // Los caracteres que van al JSON de tipografías: todo lo que se escribe en la tabla,
  // más el teclado corriente en castellano (para que la web pruebe otros textos).
  let letras = ' .';
  for (let c = 0x20; c <= 0x7e; c++) letras += String.fromCharCode(c);
  letras += 'ÁÉÍÓÚÜÑáéíóúüñ°ºª¿¡';
  for (const e of entradas) {
    letras += e.nombre + R.enMinusculas(e.nombre) + R.enMayusculas(e.nombre);
    for (const d of e.datos) letras += d.texto;
  }

  const tipografias = {};
  for (const t of inicial) {
    const l = leidas[t.id];
    tipografias[t.id] = {
      familia: t.familia,
      archivo: t.archivo,
      sha256: crypto.createHash('sha256').update(l.bytes).digest('hex'),
      ...R.metricasEnDatos(l.metricas, letras),
    };
  }

  const lista = entradas.map((entrada, i) => {
    const resultado = R.armarSello({
      aparato: entrada.aparato,
      orientacion: entrada.orientacion,
      nombre: entrada.nombre,
      datos: entrada.datos,
      dibujo: entrada.dibujo ? DIBUJOS[entrada.dibujo] : null,
      tipografia: leidas[entrada.tipografia].metricas,
      config: entrada.config,
    });
    return { id: i + 1, entrada, resultado, resuelto: R.resueltoDe(resultado) };
  });

  fs.mkdirSync(DOCS, { recursive: true });
  fs.copyFileSync(path.join(raiz, 'src', 'sellos', 'armadoSello.js'), path.join(DOCS, 'armadoSello.js'));
  const reglas = fs.readFileSync(path.join(DOCS, 'armadoSello.js'), 'utf8').replace(/\r\n/g, '\n');
  const cabeza = {
    motor: R.MOTOR_SELLOS,
    reglas_sha256: crypto.createHash('sha256').update(reglas).digest('hex'),
    config: R.CONFIG_INICIAL,
    dibujos: DIBUJOS,
  };
  const texto = `{\n${Object.entries(cabeza).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')},\n  "casos": [\n${lista.map((c) => `    ${JSON.stringify(c)}`).join(',\n')}\n  ]\n}\n`;
  fs.writeFileSync(path.join(DOCS, 'casos.json'), texto);
  fs.writeFileSync(path.join(DOCS, 'tipografias.json'), `{\n${Object.entries(tipografias).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);

  const cuenta = {};
  for (const c of lista) {
    const k = c.resultado.entra ? 'entra' : `${c.resultado.motivo}${c.resultado.falla ? ':' + c.resultado.falla : ''}`;
    cuenta[k] = (cuenta[k] || 0) + 1;
  }
  const conSalidas = lista.filter((c) => !c.resultado.entra && c.resultado.salidas.length).length;
  const conCombinacion = lista.filter((c) => c.resultado.combinacion).length;
  console.log(`casos: ${lista.length}`, cuenta, `| no entran con alguna salida: ${conSalidas}, con combinación: ${conCombinacion}`);
  console.log(`casos.json ${(fs.statSync(path.join(DOCS, 'casos.json')).size / 1024).toFixed(0)} KB · tipografias.json ${(fs.statSync(path.join(DOCS, 'tipografias.json')).size / 1024).toFixed(0)} KB`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) generar();
