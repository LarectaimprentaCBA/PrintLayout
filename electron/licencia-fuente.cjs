// Lo que el propio archivo de una tipografía dice de su licencia, para avisar antes de
// agregar una que después se publica en internet. Avisa; no decide.
const fs = require('node:fs');

const NO_LIBRE = [
  [/personal[ -]*use|uso personal|for personal|personal only/i, 'dice que es de uso personal'],
  [/non[- ]?commercial|not (?:for|be used for) commercial|no commercial|(?:uso )?no comercial|sin fines comerciales/i, 'dice que no es para uso comercial'],
  [/\b(?:demo|trial|evaluation|shareware)\b(?: (?:version|font|only|use|copy|purposes?))|versi[oó]n (?:de prueba|demo)/i, 'dice que es una versión de prueba'],
  [/(?:commercial|desktop|web) (?:use|licen[cs]e)[^.]{0,40}(?:requires?|must|purchase|contact|buy|donat)|(?:purchase|buy)[^.]{0,30}licen[cs]e/i, 'dice que para uso comercial hay que comprar una licencia'],
];
const LIBRE = /(?:personal|non[- ]?commercial) (?:and|&|or|\/|y|as well as) commercial|commercial (?:and|&|or|\/) (?:personal|non[- ]?commercial)|SIL Open Font|Open Font License|Apache License|Creative Commons Zero|public domain/i;

function leerTablas(buf) {
  let ini = 0;
  if (buf.readUInt32BE(0) === 0x74746366) ini = buf.readUInt32BE(12); // .ttc: la primera
  const t = {};
  for (let i = 0, n = buf.readUInt16BE(ini + 4); i < n; i += 1) {
    const o = ini + 12 + i * 16;
    t[buf.toString('latin1', o, o + 4)] = { donde: buf.readUInt32BE(o + 8), largo: buf.readUInt32BE(o + 12) };
  }
  return t;
}

/** Los textos del archivo: derechos (0), nombre completo (4), marca (7), descripción (10), licencia (13) y su dirección (14). */
function leerTextos(buf, tabla) {
  const base = tabla.donde; const n = buf.readUInt16BE(base + 2); const textos = base + buf.readUInt16BE(base + 4);
  const out = new Set();
  for (let i = 0; i < n; i += 1) {
    const o = base + 6 + i * 12; const plataforma = buf.readUInt16BE(o);
    if (![0, 4, 7, 10, 13, 14].includes(buf.readUInt16BE(o + 6))) continue;
    const ini = textos + buf.readUInt16BE(o + 10); const trozo = Buffer.from(buf.subarray(ini, ini + buf.readUInt16BE(o + 8)));
    const s = plataforma === 1 ? trozo.toString('latin1') : trozo.subarray(0, trozo.length & ~1).swap16().toString('utf16le');
    if (s.trim()) out.add(s.replace(/\s+/g, ' ').trim());
  }
  return [...out];
}

/** → [{ motivo, cita? }] con lo que indica que NO es de uso libre. Vacío: el archivo no dice nada en contra. */
function hallazgosDeLicencia(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes); const out = [];
  let tablas; try { tablas = leerTablas(buf); } catch (_) { return out; }
  try {
    for (const s of tablas.name ? leerTextos(buf, tablas.name) : []) {
      if (LIBRE.test(s)) continue;
      for (const [forma, motivo] of NO_LIBRE) {
        const m = forma.exec(s);
        if (!m || out.some((h) => h.motivo === motivo)) continue;
        const ini = Math.max(0, m.index - 60);
        out.push({ motivo, cita: `${ini ? '…' : ''}${s.slice(ini, m.index + 100)}${s.length > m.index + 100 ? '…' : ''}` });
      }
    }
  } catch (_) { /* textos dañados */ }
  try {
    const permiso = tablas['OS/2'] ? buf.readUInt16BE(tablas['OS/2'].donde + 8) : 0;
    if (permiso & 0x2) out.push({ motivo: 'tiene prohibido incrustarse en documentos (permiso restringido)' });
    else if (permiso & 0x4) out.push({ motivo: 'sólo permite incrustarse para ver e imprimir' });
  } catch (_) { /* sin permisos anotados */ }
  return out;
}

/** El cartel antes de agregarla. `donde` = 'de rótulos' | 'de sellos'. */
function avisoDeTipografia(familia, hallazgos, donde) {
  return [
    `Las tipografías ${donde} se suben a internet al publicar: cualquiera puede bajar el archivo. Por eso «${familia}» tiene que ser de uso libre, también comercial.`,
    ...(hallazgos.length ? [`OJO: el archivo de «${familia}» ${hallazgos.map((h) => h.motivo + (h.cita ? ` («${h.cita}»)` : '')).join('; y ')}.`] : []),
    '¿Agregarla?',
  ].join('\n\n');
}

const hallazgosDeArchivo = (ruta) => { try { return hallazgosDeLicencia(fs.readFileSync(ruta)); } catch (_) { return []; } };

module.exports = { hallazgosDeLicencia, hallazgosDeArchivo, avisoDeTipografia };
