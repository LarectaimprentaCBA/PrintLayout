// Lo que tarda (leer archivos, girar fotos, armar imágenes de un PDF) se pide
// desde UNA pestaña. Si mientras tanto se cambió de pestaña, lo cargado caía en
// la que quedó en pantalla: imágenes de un cliente en el trabajo de otro, o en
// la hoja en blanco "falta la imagen" y el PDF las salteaba callado (auditoría
// M9.7 / M6.2 / M4.5). Antes de poner lo cargado se pregunta si la pestaña que
// lo pidió sigue en pantalla; si no, NO se pone y se avisa.
//
//   isCurrent(tplId) → bool   (useLayoutEditor().isCurrentTemplate)
//   tplId                     plantilla de la pestaña que lo pidió (sin id = la de siempre)
//   apply()                   lo que pone lo cargado
//   onLost()                  aviso si ya no está
// → true si se aplicó.

export function applyToTab(isCurrent, tplId, apply, onLost) {
  if (tplId && typeof isCurrent === 'function' && !isCurrent(tplId)) {
    onLost?.();
    return false;
  }
  apply?.();
  return true;
}

export const TAB_CHANGED_TEXT = 'Cambiaste de pestaña mientras se cargaban las imágenes: no se agregaron, para no mezclarlas con otro trabajo. Volvé a esa pestaña y cargalas de nuevo.';
