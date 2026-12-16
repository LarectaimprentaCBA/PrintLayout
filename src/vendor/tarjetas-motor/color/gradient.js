// Geometria y utilidades de degradados lineales, COMPARTIDAS entre el render
// de canvas (Konva) y el de PDF (pdf-lib) para que se vean igual.
//
// Convencion de angulo: grados, sistema de pantalla (y hacia ABAJO).
//   0   = izquierda → derecha (→)
//   90  = arriba → abajo (↓)
//   45  = esquina sup-izq → inf-der (↘)
//   135 = esquina sup-der → inf-izq (↙)
//
// El degradado va de `from` (en p0) a `to` (en p1). Los puntos se calculan
// para cubrir la caja de esquina a esquina segun la direccion.

// Direcciones ofrecidas en la UI (label + angulo en grados).
export const GRADIENT_DIRECTIONS = [
  { angle: 90, arrow: '↓', label: 'Arriba → abajo' },
  { angle: 0, arrow: '→', label: 'Izquierda → derecha' },
  { angle: 45, arrow: '↘', label: 'Diagonal ↘' },
  { angle: 135, arrow: '↙', label: 'Diagonal ↙' },
];

// Endpoints del eje del degradado en coordenadas de la caja (y hacia abajo),
// abarcando de esquina a esquina segun el angulo. Devuelve { x0,y0, x1,y1 }
// donde (x0,y0) es el extremo `from` y (x1,y1) el `to`.
export function gradientEndpoints(W, H, angleDeg) {
  const rad = ((angleDeg || 0) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const cx = W / 2;
  const cy = H / 2;
  const half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
  return {
    x0: cx - dx * half,
    y0: cy - dy * half,
    x1: cx + dx * half,
    y1: cy + dy * half,
  };
}

// Geometria de un degradado RADIAL (circular) centrado en la caja. `from` va
// en el centro y `to` en el borde. El radio llega a las esquinas para cubrir
// toda la caja. Devuelve { cx, cy, r }.
export function radialGeometry(W, H) {
  return { cx: W / 2, cy: H / 2, r: Math.hypot(W, H) / 2 };
}

// Resuelve un "stop" (from/to) a hex: si es #RRGGBB literal lo devuelve; si es
// una clave de paleta (ej "accent") la resuelve; sino, un gris neutro.
export function resolveStop(stop, palette) {
  if (typeof stop === 'string' && /^#[0-9a-fA-F]{6}$/.test(stop)) return stop;
  if (typeof stop === 'string' && palette && palette[stop]) return palette[stop];
  return '#cccccc';
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

// Interpola dos hex (t en [0,1]) y devuelve hex.
export function lerpHex(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const mix = (x, y) => Math.round(x + (y - x) * Math.max(0, Math.min(1, t)));
  const to2 = (n) => n.toString(16).padStart(2, '0');
  return `#${to2(mix(ca.r, cb.r))}${to2(mix(ca.g, cb.g))}${to2(mix(ca.b, cb.b))}`;
}
