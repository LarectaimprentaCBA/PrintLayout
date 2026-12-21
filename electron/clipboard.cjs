// Portapapeles de WINDOWS: lo que se copia en la app se puede pegar en otro
// programa (Corel, WhatsApp, Word…) y al revés.
//
// Pegar entra por el evento 'paste' de la ventana (trae la imagen o los archivos
// copiados). Acá se hace lo que la ventana no puede: escribir la imagen y saber
// si lo que hay ahora en Windows es lo ÚLTIMO que copió la app. Si lo es, la app
// pega su propia copia, que además recuerda el tamaño en mm y el giro.

const { createHash } = require('node:crypto');

function huellaDe(img) {
  if (!img || img.isEmpty()) return null;
  const { width, height } = img.getSize();
  return `${width}x${height}:${createHash('sha1').update(img.toBitmap()).digest('hex')}`;
}

function registerClipboard({ ipcMain, clipboard, nativeImage }) {
  let huella = null; // lo que quedó en Windows después de copiar desde la app

  ipcMain.handle('clipboard:write-image', (_evt, bytes) => {
    try {
      const img = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (img.isEmpty()) return { ok: false, error: 'imagen vacía' };
      clipboard.writeImage(img);
      // Se guarda lo que Windows devuelve (puede cambiar algún detalle al pasar).
      huella = huellaDe(clipboard.readImage());
      return { ok: !!huella };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('clipboard:is-own', () => {
    try { return !!huella && huellaDe(clipboard.readImage()) === huella; } catch { return false; }
  });

  // Botón "Pegar": lo mismo que Ctrl+V (dispara el evento 'paste' en la ventana).
  ipcMain.handle('clipboard:paste', (evt) => { evt.sender.paste(); return true; });
}

module.exports = { registerClipboard, huellaDe };
