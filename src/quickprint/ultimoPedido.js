// "Solo vale la respuesta del ÚLTIMO pedido". Al cambiar de impresora se pide
// su papel; si la respuesta de la impresora ANTERIOR llegaba después (o mientras
// llegaba la nueva), quedaban sus datos de papel en pantalla y las fotos se
// armaban con ese tamaño (auditoría M8.8).
//
//   const pedidos = crearUltimoPedido();
//   const vigente = pedidos.nuevo();       // al pedir
//   ...then((r) => { if (vigente()) usar(r); });

export function crearUltimoPedido() {
  let actual = 0;
  return {
    nuevo() {
      const mio = ++actual;
      return () => mio === actual;
    },
  };
}

/**
 * Pide papel y corrección de color de una impresora para la ventana de imprimir.
 * Al CAMBIAR de impresora borra ya los datos de la anterior (mientras llegan los
 * nuevos no se puede imprimir con el papel equivocado); al reconfigurar la misma
 * no borra nada (que no parpadee la vista previa).
 * @param {object} op
 * @param {string} op.dev  impresora
 * @param {boolean} [op.cambioDeImpresora]
 * @param {{nuevo:()=>()=>boolean}} op.pedidos  de crearUltimoPedido()
 * @param {(dev:string)=>Promise<object>} op.pedirPapel
 * @param {(dev:string)=>Promise<object>} [op.pedirColor]
 * @param {(v:object|null)=>void} op.setPageInfo
 * @param {(v:boolean)=>void} op.setColorActive
 */
export function refrescarImpresora({ dev, cambioDeImpresora = false, pedidos, pedirPapel, pedirColor, setPageInfo, setColorActive }) {
  const vigente = pedidos.nuevo();
  if (cambioDeImpresora || !dev) { setPageInfo(null); setColorActive(false); }
  if (!dev) return;
  Promise.resolve().then(() => pedirPapel(dev))
    .then((r) => { if (vigente()) setPageInfo(r && r.ok ? r : null); })
    .catch(() => { if (vigente()) setPageInfo(null); });
  if (pedirColor) {
    Promise.resolve().then(() => pedirColor(dev))
      .then((r) => { if (vigente()) setColorActive(!!(r && r.active)); })
      .catch(() => { if (vigente()) setColorActive(false); });
  }
}
