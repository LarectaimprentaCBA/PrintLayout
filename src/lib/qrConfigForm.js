// Panel "Servidor de corte QR": los números se escriben a mano y en castellano
// se usa coma ("10,5"). Antes "10,5" llegaba como texto, el guardado no lo
// entendía, ponía el valor de fábrica (8 mm) y el panel decía "Guardado"
// (auditoría m9.12). Acá se pasan a número aceptando coma o punto, y si alguno
// no es un número se avisa cuál, sin guardar.

const CAMPOS = [
  ['qrSizeMm', 'Tamaño del QR'],
  ['qrBottomMm', 'Centro desde abajo'],
  ['printScalePct', 'Ajuste de tamaño de impresión'],
  ['plotterSettleMs', 'Asentamiento del plotter'],
];

/** "10,5" / "10.5" / 10.5 → 10.5 ; vacío o letras → NaN */
export function parseDecimal(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().replace(/\s+/g, '').replace(',', '.');
  if (!s || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

/** → { ok: true, cfg } con los números ya convertidos, o { ok: false, error } */
export function normalizeQrConfigNumbers(cfg) {
  const out = { ...(cfg || {}) };
  for (const [k, nombre] of CAMPOS) {
    if (out[k] === undefined || out[k] === null) continue;
    const n = parseDecimal(out[k]);
    if (!Number.isFinite(n)) return { ok: false, error: `"${nombre}" no es un número: ${String(out[k])}` };
    out[k] = n;
  }
  return { ok: true, cfg: out };
}
