// Registro de iconos VECTORIALES. Cada icono es un path SVG (atributo `d`) en
// su viewBox nativo cuadrado (`vb`). Se dibujan con Konva.Path en el canvas y
// con page.drawSvgPath en el PDF — el MISMO path en ambos motores, asi la
// paridad es por construccion. No hay dependencia externa: los paths estan
// embebidos aca.
//
// Fuentes de los paths:
// - Genericos (mail, telefono, direccion, web): Bootstrap Icons (MIT),
//   viewBox 16, de relleno.
// - Logos de marca (WhatsApp, Instagram, Facebook, LinkedIn): Simple Icons
//   (CC0), viewBox 24, de relleno.
// Todos usan winding "nonzero" (el default tanto del canvas 2d que usa Konva
// como del operador de relleno de pdf-lib), por eso los huecos (ej. el centro
// del pin, el lente de Instagram) se renderizan igual en canvas y PDF.

const ICONS = {
  email: {
    vb: 16,
    path: 'M.05 3.555A2 2 0 0 1 2 2h12a2 2 0 0 1 1.95 1.555L8 8.414zM0 4.697v7.104l5.803-3.558zM6.761 8.83l-6.57 4.027A2 2 0 0 0 2 14h12a2 2 0 0 0 1.808-1.144l-6.57-4.027L8 9.586zm3.436-.586L16 11.801V4.697z',
  },
  phone: {
    vb: 16,
    path: 'M1.885.511a1.745 1.745 0 0 1 2.61.163L6.29 2.98c.329.423.445.974.315 1.494l-.547 2.19a.68.68 0 0 0 .178.643l2.457 2.457a.68.68 0 0 0 .644.178l2.189-.547a1.75 1.75 0 0 1 1.494.315l2.306 1.794c.829.645.905 1.87.163 2.611l-1.034 1.034c-.74.74-1.846 1.065-2.877.702a18.6 18.6 0 0 1-7.01-4.42 18.6 18.6 0 0 1-4.42-7.009c-.362-1.03-.037-2.137.703-2.877z',
  },
  location: {
    vb: 16,
    path: 'M8 16s6-5.686 6-10A6 6 0 0 0 2 6c0 4.314 6 10 6 10m0-7a3 3 0 1 1 0-6 3 3 0 0 1 0 6',
  },
  web: {
    vb: 16,
    path: 'M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8m7.5-6.923c-.67.204-1.335.82-1.887 1.855A8 8 0 0 0 5.145 4H7.5zM4.09 4a9.3 9.3 0 0 1 .64-1.539 7 7 0 0 1 .597-.933A7.03 7.03 0 0 0 2.255 4zm-.582 3.5c.03-.877.138-1.718.312-2.5H1.674a7 7 0 0 0-.656 2.5zM4.847 5a12.5 12.5 0 0 0-.338 2.5H7.5V5zM8.5 5v2.5h2.99a12.5 12.5 0 0 0-.337-2.5zM4.51 8.5a12.5 12.5 0 0 0 .337 2.5H7.5V8.5zm3.99 0V11h2.653c.187-.765.306-1.608.338-2.5zM5.145 12q.208.58.468 1.068c.552 1.035 1.218 1.65 1.887 1.855V12zm.182 2.472a7 7 0 0 1-.597-.933A9.3 9.3 0 0 1 4.09 12H2.255a7 7 0 0 0 3.072 2.472M3.82 11a13.7 13.7 0 0 1-.312-2.5h-2.49c.062.89.291 1.733.656 2.5zm6.853 3.472A7 7 0 0 0 13.745 12H11.91a9.3 9.3 0 0 1-.64 1.539 7 7 0 0 1-.597.933M8.5 12v2.923c.67-.204 1.335-.82 1.887-1.855q.26-.487.468-1.068zm3.68-1h2.146c.365-.767.594-1.61.656-2.5h-2.49a13.7 13.7 0 0 1-.312 2.5m2.802-3.5a7 7 0 0 0-.656-2.5H12.18c.174.782.282 1.623.312 2.5zM11.27 2.461c.247.464.462.98.64 1.539h1.835a7 7 0 0 0-3.072-2.472c.218.284.418.598.597.933M10.855 4a8 8 0 0 0-.468-1.068C9.835 1.897 9.17 1.282 8.5 1.077V4z',
  },
  whatsapp: {
    // Bootstrap Icons (no Simple Icons): este path usa flags de arco separados
    // por espacio (ej "6.6 6.6 0 0 1"), que el parser de Konva entiende. El de
    // Simple Icons los empaqueta ("0 01-5.031") y Konva los colapsa.
    vb: 16,
    path: 'M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.9 7.9 0 0 0 13.6 2.326zM7.994 14.521a6.6 6.6 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.56 6.56 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592m3.615-4.934c-.197-.099-1.17-.578-1.353-.646-.182-.065-.315-.099-.445.099-.133.197-.513.646-.627.775-.114.133-.232.148-.43.05-.197-.1-.836-.308-1.592-.985-.59-.525-.985-1.175-1.103-1.372-.114-.198-.011-.304.088-.403.087-.088.197-.232.296-.346.1-.114.133-.198.198-.33.065-.134.034-.248-.015-.347-.05-.099-.445-1.076-.612-1.47-.16-.389-.323-.335-.445-.34-.114-.007-.247-.007-.38-.007a.73.73 0 0 0-.529.247c-.182.198-.691.677-.691 1.654s.71 1.916.81 2.049c.098.133 1.394 2.132 3.383 2.992.47.205.84.326 1.129.418.475.152.904.129 1.246.08.38-.058 1.171-.48 1.338-.943.164-.464.164-.86.114-.943-.049-.084-.182-.133-.38-.232',
  },
  instagram: {
    // Bootstrap Icons (no Simple Icons): numeros/flags separados por espacio que
    // el parser de Konva entiende. La version de Simple Icons (vb 24) traia
    // numeros pegados ("7.0301.084") que Konva colapsaba y deformaban el icono.
    vb: 16,
    path: 'M8 0C5.829 0 5.556.01 4.703.048 3.85.088 3.269.222 2.76.42a3.9 3.9 0 0 0-1.417.923A3.9 3.9 0 0 0 .42 2.76C.222 3.268.087 3.85.048 4.7.01 5.555 0 5.827 0 8.001c0 2.172.01 2.444.048 3.297.04.852.174 1.433.372 1.942.205.526.478.972.923 1.417.444.445.89.719 1.416.923.51.198 1.09.333 1.942.372C5.555 15.99 5.827 16 8 16s2.444-.01 3.298-.048c.851-.04 1.434-.174 1.943-.372a3.9 3.9 0 0 0 1.416-.923c.445-.445.718-.891.923-1.417.197-.509.332-1.09.372-1.942C15.99 10.445 16 10.173 16 8s-.01-2.445-.048-3.299c-.04-.851-.175-1.433-.372-1.941a3.9 3.9 0 0 0-.923-1.417A3.9 3.9 0 0 0 13.24.42c-.51-.198-1.092-.333-1.943-.372C10.443.01 10.172 0 7.998 0zm-.717 1.442h.718c2.136 0 2.389.007 3.232.046.78.035 1.204.166 1.486.275.373.145.64.319.92.599s.453.546.598.92c.11.281.24.705.275 1.485.039.843.047 1.096.047 3.231s-.008 2.389-.047 3.232c-.035.78-.166 1.203-.275 1.485a2.5 2.5 0 0 1-.599.919c-.28.28-.546.453-.92.598-.28.11-.704.24-1.485.276-.843.038-1.096.047-3.232.047s-2.39-.009-3.233-.047c-.78-.036-1.203-.166-1.485-.276a2.5 2.5 0 0 1-.92-.598 2.5 2.5 0 0 1-.6-.92c-.109-.281-.24-.705-.275-1.485-.038-.843-.046-1.096-.046-3.233s.008-2.388.046-3.231c.036-.78.166-1.204.276-1.486.145-.373.319-.64.599-.92s.546-.453.92-.598c.282-.11.705-.24 1.485-.276.738-.034 1.024-.044 2.515-.045zm4.988 1.328a.96.96 0 1 0 0 1.92.96.96 0 0 0 0-1.92m-4.27 1.122a4.109 4.109 0 1 0 0 8.217 4.109 4.109 0 0 0 0-8.217m0 1.441a2.667 2.667 0 1 1 0 5.334 2.667 2.667 0 0 1 0-5.334',
  },
  facebook: {
    vb: 24,
    path: 'M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z',
  },
  linkedin: {
    vb: 24,
    path: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  },
  twitter: {
    vb: 16,
    path: 'M12.6.75h2.454l-5.36 6.142L16 15.25h-4.937l-3.867-5.07-4.425 5.07H.316l5.733-6.57L0 .75h5.063l3.495 4.633L12.601.75Zm-.86 13.028h1.36L4.323 2.145H2.865z',
  },
  youtube: {
    vb: 16,
    path: 'M8.051 1.999h.089c.822.003 4.987.033 6.11.335a2.01 2.01 0 0 1 1.415 1.42c.101.38.172.883.22 1.402l.01.104.022.26.008.104c.065.914.073 1.77.074 1.957v.075c-.001.194-.01 1.108-.082 2.06l-.008.105-.009.104c-.05.572-.124 1.14-.235 1.558a2.01 2.01 0 0 1-1.415 1.42c-1.16.312-5.569.334-6.18.335h-.142c-.309 0-1.587-.006-2.927-.052l-.17-.006-.087-.004-.171-.007-.171-.007c-1.11-.049-2.167-.128-2.654-.26a2.01 2.01 0 0 1-1.415-1.419c-.111-.417-.185-.986-.235-1.558L.09 9.82l-.008-.104A31 31 0 0 1 0 7.68v-.123c.002-.215.01-.958.064-1.778l.007-.103.003-.052.008-.104.022-.26.01-.104c.048-.519.119-1.023.22-1.402a2.01 2.01 0 0 1 1.415-1.42c.487-.13 1.544-.21 2.654-.26l.17-.007.172-.006.086-.003.171-.007A100 100 0 0 1 7.858 2zM6.4 5.209v4.818l4.157-2.408z',
  },
  telegram: {
    vb: 16,
    path: 'M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0M8.287 5.906q-1.168.486-4.666 2.01-.567.225-.595.442c-.03.243.275.339.69.47l.175.055c.408.133.958.288 1.243.294q.39.01.868-.32 3.269-2.206 3.374-2.23c.05-.012.12-.026.166.016s.042.12.037.141c-.03.129-1.227 1.241-1.846 1.817-.193.18-.33.307-.358.336a8 8 0 0 1-.188.186c-.38.366-.664.64.015 1.088.327.216.589.393.85.571.284.194.568.387.936.629q.14.092.27.187c.331.236.63.448.997.414.214-.02.435-.22.547-.82.265-1.417.786-4.486.906-5.751a1.4 1.4 0 0 0-.013-.315.34.34 0 0 0-.114-.217.53.53 0 0 0-.31-.093c-.3.005-.763.166-2.984 1.09',
  },
  tiktok: {
    vb: 16,
    path: 'M9 0h1.98c.144.715.54 1.617 1.235 2.512C12.895 3.389 13.797 4 15 4v2c-1.753 0-3.07-.814-4-1.829V11a5 5 0 1 1-5-5v2a3 3 0 1 0 3 3z',
  },
  github: {
    vb: 16,
    path: 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8',
  },
  star: {
    vb: 16,
    path: 'M3.612 15.443c-.386.198-.824-.149-.746-.592l.83-4.73L.173 6.765c-.329-.314-.158-.888.283-.95l4.898-.696L7.538.792c.197-.39.73-.39.927 0l2.184 4.327 4.898.696c.441.062.612.636.282.95l-3.522 3.356.83 4.73c.078.443-.36.79-.746.592L8 13.187l-4.389 2.256z',
  },
  heart: {
    vb: 16,
    path: 'M8 1.314C12.438-3.248 23.534 4.735 8 15-7.534 4.736 3.562-3.248 8 1.314',
  },
  calendar: {
    vb: 16,
    path: 'M4 .5a.5.5 0 0 0-1 0V1H2a2 2 0 0 0-2 2v1h16V3a2 2 0 0 0-2-2h-1V.5a.5.5 0 0 0-1 0V1H4zM16 14V5H0v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2m-3.5-7h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5',
  },
  clock: {
    vb: 16,
    path: 'M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0M8 3.5a.5.5 0 0 0-1 0V9a.5.5 0 0 0 .252.434l3.5 2a.5.5 0 0 0 .496-.868L8 8.71z',
  },
  check: {
    vb: 16,
    path: 'M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0m-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-.01-1.05z',
  },
  triangle: {
    vb: 16,
    path: 'M8 2 L14.5 13.5 L1.5 13.5 Z',
  },
  diamond: {
    vb: 16,
    path: 'M8 1.5 L14.5 8 L8 14.5 L1.5 8 Z',
  },
  hexagon: {
    vb: 16,
    path: 'M15 8 L11.5 14.06 L4.5 14.06 L1 8 L4.5 1.94 L11.5 1.94 Z',
  },
};

// Aliases → key canonica. Permiten que las plantillas viejas y las que escribe
// Claude via MCP sigan funcionando con sinonimos en español/inglés.
const ALIASES = {
  mail: 'email', correo: 'email', 'e-mail': 'email', gmail: 'email',
  tel: 'phone', telefono: 'phone', 'teléfono': 'phone', celular: 'phone', cel: 'phone', movil: 'phone', 'móvil': 'phone',
  wa: 'whatsapp', wsp: 'whatsapp',
  url: 'web', link: 'web', sitio: 'web', website: 'web', globe: 'web', pagina: 'web', 'página': 'web',
  address: 'location', direccion: 'location', 'dirección': 'location', map: 'location', ubicacion: 'location', 'ubicación': 'location', home: 'location', casa: 'location', pin: 'location',
  ig: 'instagram', insta: 'instagram',
  fb: 'facebook', face: 'facebook',
  'in': 'linkedin', linked: 'linkedin',
  x: 'twitter', 'twitter-x': 'twitter', tw: 'twitter', equis: 'twitter',
  yt: 'youtube',
  tg: 'telegram',
  tt: 'tiktok',
  gh: 'github',
  estrella: 'star', favorito: 'star',
  corazon: 'heart', 'corazón': 'heart', like: 'heart',
  fecha: 'calendar', calendario: 'calendar', agenda: 'calendar',
  hora: 'clock', reloj: 'clock',
  ok: 'check', tick: 'check', listo: 'check',
};

// Keys canonicas (las que el motor dibuja) y aliases aceptados. Se exportan para
// que get_schema_info las derive del registro real en vez de hardcodear una
// lista que se desincroniza. Si agregas un icono a ICONS/ALIASES, aparece solo.
export const ICON_KEYS = Object.keys(ICONS);
export const ICON_ALIASES = Object.keys(ALIASES);

function canonicalKey(key) {
  if (!key) return null;
  const k = String(key).toLowerCase().trim();
  if (ICONS[k]) return k;
  if (ALIASES[k]) return ALIASES[k];
  return null;
}

// Devuelve { path, vb } del icono, o null si la key no existe. Los motores
// (CanvasPreview / pdfExport) lo usan para dibujar.
export function getIcon(key) {
  const k = canonicalKey(key);
  return k ? ICONS[k] : null;
}

export function hasIcon(key) {
  return !!getIcon(key);
}

// Opciones para los selectores de la UI: [{ key, label }]. Solo keys canonicas.
export const ICON_OPTIONS = [
  { key: 'email', label: 'Mail' },
  { key: 'phone', label: 'Teléfono' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'web', label: 'Web' },
  { key: 'location', label: 'Dirección' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'twitter', label: 'X / Twitter' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'github', label: 'GitHub' },
  { key: 'star', label: 'Estrella' },
  { key: 'heart', label: 'Corazón' },
  { key: 'calendar', label: 'Calendario' },
  { key: 'clock', label: 'Reloj' },
  { key: 'check', label: 'Check' },
];

// Geometria de la "caja" del icono relativa al fontSize. El icono es un
// cuadrado de lado `size`; despues viene un `gap` y arranca el texto. Mismas
// proporciones en canvas y PDF -> alineacion identica por construccion. Las
// unidades son las que reciba (px-en-canvas o pt-en-pdf): es proporcional.
const ICON_RATIO = 0.92; // lado del icono como fraccion del fontSize
const GAP_RATIO = 0.4;   // separacion icono→texto como fraccion del fontSize

export function iconBoxMetrics(fontSize) {
  const size = fontSize * ICON_RATIO;
  const gap = fontSize * GAP_RATIO;
  return { size, gap, columnWidth: size + gap };
}

// Ancho de la columna de iconos para un set de lineas. Si NINGUNA linea tiene
// un icono reconocido, devuelve { hasIcons:false, widthPt:0 } y el caller
// dibuja en single-column. El ancho ya no depende del glyph (el icono es
// vectorial de tamaño fijo), solo del fontSize.
export function measureIconColumn({ lines, fontSize }) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { hasIcons: false, widthPt: 0 };
  }
  const any = lines.some((l) => hasIcon(l?.icon));
  if (!any) return { hasIcons: false, widthPt: 0 };
  return { hasIcons: true, widthPt: iconBoxMetrics(fontSize).columnWidth };
}
