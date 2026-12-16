// Conversion entre milimetros y puntos PostScript.
// 1 pt = 1/72 inch; 1 inch = 25.4 mm; entonces 1 mm = 72/25.4 = 2.8346456... pt
export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;
export const PT_PER_MM = PT_PER_INCH / MM_PER_INCH;

export function mmToPt(mm) {
  return mm * PT_PER_MM;
}

export function ptToMm(pt) {
  return pt / PT_PER_MM;
}

// Convierte un color hex (#RGB, #RRGGBB, #RRGGBBAA) a {r,g,b} en rango 0..1
// para pdf-lib (que espera componentes normalizados).
export function hexToRgb01(hex) {
  if (typeof hex !== 'string') return { r: 0, g: 0, b: 0 };
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (h.length === 8) h = h.substring(0, 6); // ignoramos alpha en pdf-lib basico
  const num = parseInt(h, 16);
  if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 };
  return {
    r: ((num >> 16) & 0xff) / 255,
    g: ((num >> 8) & 0xff) / 255,
    b: (num & 0xff) / 255,
  };
}
