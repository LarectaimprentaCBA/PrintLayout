// Panel de Pedidos: la config que se edita y cómo saber si hay cambios sin
// guardar. Puro (sin pantalla) → se prueba en node.

export const CONFIG_VACIA = {
  supabaseUrl: '', serviceKey: '', pollSeconds: 60, outputDir: '', activo: false, modoEntrega: 'carpeta',
  dobbleActive: false, dobbleComboTemplateId: '', dobbleOutputDir: '', dobbleMazoPdfMap: {},
  dobbleBackMirror: 'x', dobbleBackRotate180: false,
  rotulosActive: false, rotulosOutputDir: '',
  tarjetasActive: false, tarjetasOutputDir: '',
  retentionDays: 7,
};

// Firma de la config para saber si hay cambios sin guardar. Compara como texto
// (en pantalla los números quedan como texto al editarlos: "60" = 60) y el mapa
// mazo → PDF sin importar el orden de las filas (las vacías no cuentan).
export function firmaCfg(c, filasMazo) {
  return JSON.stringify(Object.keys(CONFIG_VACIA).sort().map((k) => {
    if (k === 'dobbleMazoPdfMap') {
      const filas = filasMazo || Object.entries(c?.dobbleMazoPdfMap || {}).map(([mazoId, pdfPath]) => ({ mazoId, pdfPath }));
      return [k, filas
        .map((r) => `${String(r.mazoId || '').trim()}=${String(r.pdfPath || '').trim()}`)
        .filter((x) => x !== '=')
        .sort()];
    }
    const v = c?.[k];
    return [k, v == null ? '' : (typeof v === 'boolean' ? v : String(v))];
  }));
}

// ¿La config guardada (su firma) tiene la cola de tarjetas prendida?
export function tarjetasPrendidaEn(firma) {
  try {
    return JSON.parse(firma).some(([k, v]) => k === 'tarjetasActive' && v === true);
  } catch (_) {
    return false;
  }
}
