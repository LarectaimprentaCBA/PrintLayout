// Piezas grandes que NO van adentro del instalador y se bajan la primera vez
// que hacen falta (hoy: el modelo que recorta fotos en "Quitar fondo", 223 MB).
// Así el instalador y cada actualización no cargan con ese peso, y la pieza
// queda en la carpeta de datos de la app (las actualizaciones no la borran).
//
// Se baja a un archivo ".part", se comprueba contra su huella (SHA-256) y recién
// entonces toma el nombre definitivo: un corte de luz o de internet a mitad de
// camino nunca deja una pieza a medias con el nombre bueno.
//
// No depende de electron: el `fetch` se recibe de afuera (en la app es el de
// Chromium, que usa los certificados de Windows; en las pruebas, el de node).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// El modelo de recorte: BEN2 (https://huggingface.co/PramaLLC/BEN2), licencia MIT.
// La dirección apunta a una versión fija del archivo y la huella lo confirma.
const MODELO_FONDO = {
  nombre: 'ben2-base.onnx',
  bytes: 222932053,
  sha256: '22cea62108ff53b7ccc20f7a008bf30494228d84b1687f29ecbe76936a998101',
  urls: ['https://huggingface.co/PramaLLC/BEN2/resolve/e48a20765fb421d19dcdb0bf3cc61e802ca5ec8f/BEN2_Base.onnx'],
};

function estaBajada(destino, pieza) {
  try { return fs.statSync(destino).size === pieza.bytes; } catch (_) { return false; }
}

const enCurso = new Map(); // destino -> { promesa, oyentes:Set, corte:AbortController }

/**
 * Deja `pieza` en `destino` (la baja si falta). Varios pedidos a la vez comparten
 * una sola bajada. onProgreso({ pct, mb, totalMb }).
 * -> { ok:true, path } | { ok:false, error, cancelado? }
 */
function asegurar(pieza, destino, { fetch, onProgreso = null } = {}) {
  if (estaBajada(destino, pieza)) return Promise.resolve({ ok: true, path: destino, yaEstaba: true });
  let e = enCurso.get(destino);
  if (!e) {
    e = { oyentes: new Set(), corte: new AbortController() };
    e.promesa = bajar(pieza, destino, fetch, e).finally(() => enCurso.delete(destino));
    enCurso.set(destino, e);
  }
  if (onProgreso) e.oyentes.add(onProgreso);
  return e.promesa;
}

// Un archivo que se va escribiendo. Un error (disco lleno, o cortar con una escritura
// pendiente) queda anotado y sale por `escribir` o `cerrar`: suelto cerraba la app.
function abrirEscritura(ruta) {
  const s = fs.createWriteStream(ruta);
  let error = null; const esperan = new Set();
  const soltar = () => { for (const f of esperan) f(); esperan.clear(); };
  s.on('error', (e) => { error ||= e; soltar(); }); s.on('drain', soltar); s.on('close', soltar);
  return {
    async escribir(trozo) {
      if (error) throw error;
      if (!s.write(trozo) && !error) await new Promise((r) => esperan.add(r));
      if (error) throw error;
    },
    async cerrar() {
      if (!error) await new Promise((r) => { esperan.add(r); s.end(r); });
      if (error) throw error;
    },
    descartar: () => new Promise((r) => { if (s.closed) r(); else { s.once('close', r); s.destroy(); } }),
  };
}

function cancelar(destino) {
  const e = enCurso.get(destino);
  if (e) e.corte.abort();
}

async function bajar(pieza, destino, fetch, estado) {
  const parte = `${destino}.part`;
  const avisar = (p) => { for (const f of estado.oyentes) { try { f(p); } catch (_) { /* pantalla cerrada */ } } };
  let ultimoError = 'No hay de dónde bajar la pieza.';
  for (const url of pieza.urls) {
    let salida = null;
    try {
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      const res = await fetch(url, { redirect: 'follow', signal: estado.corte.signal });
      if (!res.ok || !res.body) throw new Error(`el servidor respondió ${res.status}`);
      salida = abrirEscritura(parte);
      const huella = crypto.createHash('sha256');
      const lector = res.body.getReader();
      let bajado = 0;
      let ultimoAviso = 0;
      avisar({ pct: 0, mb: 0, totalMb: Math.round(pieza.bytes / 1e6) });
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        const trozo = Buffer.from(value);
        huella.update(trozo);
        bajado += trozo.length;
        await salida.escribir(trozo);
        const ahora = Date.now();
        if (ahora - ultimoAviso > 250) {
          ultimoAviso = ahora;
          avisar({ pct: Math.min(99, (bajado / pieza.bytes) * 100), mb: Math.round(bajado / 1e6), totalMb: Math.round(pieza.bytes / 1e6) });
        }
      }
      await salida.cerrar();
      salida = null;
      if (bajado !== pieza.bytes || huella.digest('hex') !== pieza.sha256) {
        throw new Error('el archivo llegó incompleto o cambiado');
      }
      fs.renameSync(parte, destino);
      avisar({ pct: 100, mb: Math.round(pieza.bytes / 1e6), totalMb: Math.round(pieza.bytes / 1e6) });
      return { ok: true, path: destino };
    } catch (err) {
      if (salida) await salida.descartar();
      try { fs.unlinkSync(parte); } catch (_) { /* no llegó a crearse */ }
      if (estado.corte.signal.aborted) return { ok: false, cancelado: true, error: 'Cancelado.' };
      ultimoError = err.message || String(err);
    }
  }
  return {
    ok: false,
    error: `No se pudo bajar la pieza que recorta fotos (${ultimoError}). Revisá la conexión a internet y probá de nuevo.`,
  };
}

module.exports = { MODELO_FONDO, asegurar, cancelar, estaBajada, abrirEscritura };
