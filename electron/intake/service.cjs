// Servicio de "entrada automática" de pedidos de fotos (proceso main).
//
// Responsabilidad del MAIN: red (Supabase), descarga de fotos a una carpeta
// temporal, marcar el pedido como procesado y limpiar el bucket. NO arma las
// imágenes (eso necesita canvas/face-api y vive en el renderer): cuando un
// pedido está descargado, emite `intake:order-ready` al renderer, que arma el
// job y avisa de vuelta con `intake:order-built`.
//
// Flujo: poll → bajar fotos a temp → emitir order-ready → (el renderer arma y
// abre el/los job) → order-built → marcar procesado + borrar del bucket + temp.
// Solo se marca procesado DESPUÉS de confirmar el armado, así un cierre a mitad
// reintenta en el próximo poll.

const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const configStore = require('./config-store.cjs');
const supabase = require('./supabase.cjs');
const savePdf = require('./save-pdf.cjs');
const retention = require('./retention-store.cjs');
const tarjetas = require('./tarjetas.cjs');
const { crearAssets } = require('./tarjetas-assets.cjs');
const { crearFuentesFotos } = require('./fuentes-fotos.cjs');
const { bajarFotosPedido } = require('./fotos-bajada.cjs');

let win = null;
let timer = null;
let busy = false;
let busyDobble = false;
let busyRotulos = false;
let busyTarjetas = false;
// id → { sentAt, paths: [objectPath], tmpDir }. Evita reenviar un pedido que ya
// mandamos al renderer y todavía no confirmó. NO vence solo: sigue "en vuelo"
// hasta que la pantalla confirme (bien o mal) o se RECARGUE (pantallaRecargada).
// Antes vencía a los 5 minutos y un armado largo se volvía a mandar (en fotos
// con modo "abrir", pestañas duplicadas).
const inFlight = new Map();
// Igual que inFlight pero para pedidos Dobble (tabla pedido_dobble).
const inFlightDobble = new Map();
// Igual que inFlight pero para pedidos de Rótulos (tabla pedido_rotulo). No hay
// paths de bucket (receta inline): solo { sentAt, numero }.
const inFlightRotulos = new Map();
// Igual para los pedidos de TARJETAS (tabla `pedidos`): { sentAt, numero, tmpDir }.
const inFlightTarjetas = new Map();

const INITIAL_DELAY_MS = 4000; // dar tiempo a que el renderer monte y suscriba

// Cuántos pedidos de cada cola se arman A LA VEZ en la pantalla. Sin tope, una
// vuelta con 10 pedidos de fotos bajaba todo y mandaba a armar los 10 juntos
// (memoria y PC al límite). Los que no entran quedan pendientes y se mandan
// apenas se libera el lugar (no esperan a la vuelta siguiente del timer).
const TOPE_EN_VUELO = { fotos: 1, dobble: 1, rotulos: 2, tarjetas: 2 };
// Colas con pedidos que quedaron esperando lugar → manual de esa vuelta.
const esperandoLugar = new Map();

// Canal de "listo para armar" de cada cola. Si la pantalla todavía no escucha
// cuando sale el aviso (arranque lento, recarga), el aviso se perdía y el
// pedido quedaba "en vuelo" para siempre. Ahora el aviso queda guardado en su
// entrada de vuelo hasta que la pantalla confirma que lo RECIBIÓ (el puente lo
// confirma solo, ver preload.cjs); cuando la pantalla avisa que empezó a
// escuchar un canal, se le reenvían los que no recibió.
const CANAL_LISTO = {
  fotos: 'intake:order-ready',
  dobble: 'intake:dobble-order-ready',
  rotulos: 'intake:rotulo-order-ready',
  tarjetas: 'intake:tarjeta-order-ready',
};
// Un pedido que lleva más que esto armándose se avisa UNA vez (no se reenvía).
let LENTO_MS = 30 * 60 * 1000;
const NOMBRE_COLA = { fotos: 'fotos', dobble: 'busca2', rotulos: 'rótulos', tarjetas: 'tarjetas' };

// --- Reintentos con backoff (evita el loop de re-descarga infinita) ---
// Un pedido que falla siempre (foto corrupta, mazo sin PDF mapeado, etc.) no se
// marca procesado, así que sin control se reintentaría —y en fotos/dobble se
// RE-BAJARÍA todo— en cada ciclo para siempre. Llevamos un contador por id:
// tras cada fallo esperamos un backoff exponencial antes de reintentar, y tras
// MAX_ATTEMPTS el pedido queda "en error": se muestra en el panel (y en el
// contador del botón Pedidos) y se reintenta solo CADA HORA (o ya, con "Buscar
// ahora"). Antes no se reintentaba nunca más hasta reiniciar.
const MAX_ATTEMPTS = 5;
const RETRY_BASE_MS = 60 * 1000;      // 1 min tras el 1er fallo
const RETRY_MAX_MS = 30 * 60 * 1000;  // techo del backoff
let REINTENTO_EN_ERROR_MS = 60 * 60 * 1000; // "en error": una vez por hora

// Las cuatro colas de pedidos de la web. Cada una es una tabla distinta de
// Supabase, así que el mismo id puede existir en dos: todo lo que se recuerda
// por pedido va con la clave `${cola}:${id}`.
const COLAS = ['fotos', 'dobble', 'rotulos', 'tarjetas'];
const clave = (cola, id) => `${cola}:${id}`;

// `${cola}:${id}` → { cola, id, count, nextAt, lastError, poisoned, numero }
const attempts = new Map();

// ¿Saltear este pedido en este ciclo? true si todavía no venció su espera: el
// backoff de los primeros intentos, o la hora de un pedido "en error".
function shouldSkip(cola, id, now) {
  const a = attempts.get(clave(cola, id));
  if (!a) return false;
  return now < a.nextAt;
}

// Código de un error: el que viene al principio entre corchetes ("[CORTE] …").
function codigoDe(error) {
  const m = /^\[([A-Z0-9_]+)\]/.exec(String(error || ''));
  return m ? m[1] : 'ERROR';
}

// Avisos de pedidos que no se pudieron armar: con la app en la bandeja (panel
// cerrado) el log no lo ve nadie. Aviso de Windows + evento a la pantalla, UNA
// vez por pedido, código y etapa ('primer' fallo / 'enError').
// `${cola}:${id}` → Set(`${etapa}:${code}`)
const avisosFallo = new Map();
function avisarFallo(cola, id, numero, error, etapa) {
  const k = clave(cola, id);
  const code = codigoDe(error);
  let ya = avisosFallo.get(k);
  if (!ya) { ya = new Set(); avisosFallo.set(k, ya); }
  const marca = `${etapa}:${code}`;
  if (ya.has(marca)) return;
  ya.add(marca);
  const pr = `PR-${numero || id}`;
  const que = NOMBRE_COLA[cola] || cola;
  const mensaje = etapa === 'enError'
    ? `${pr} (${que}) quedó EN ERROR tras ${MAX_ATTEMPTS} intentos: ${error}. Se reintenta solo cada hora; miralo en Pedidos.`
    : `${pr} (${que}) no se pudo armar: ${error}. Se reintenta solo.`;
  emit('intake:order-failed', { cola, id, numero_presupuesto: numero || null, code, etapa, mensaje });
  avisarAfuera(etapa === 'enError' ? 'Pedido web EN ERROR' : 'Pedido web sin armar', mensaje);
}

// ---- "Tomar" el pedido: dos PCs con la misma cola prendida (M5.8) ----
// APAGADO por defecto (`tomarPedidos` en intake-config.json). Prendido, antes de
// armar un pedido esta PC lo "toma" en la web (columnas tomado_por / tomado_at,
// ver docs/propuesta-cola-dos-pcs.md); si lo tiene otra PC, lo saltea. Si la
// tabla todavía no tiene esas columnas, se trabaja como siempre (sin tomar).
const TABLA_COLA = { fotos: 'pedido_fotos', dobble: 'pedido_dobble', rotulos: 'pedido_rotulo', tarjetas: 'pedidos' };
const TOMA_VENCE_MIN = 30; // una toma más vieja que esto la puede tomar otra PC
const TOMA_RENOVAR_MS = 10 * 60 * 1000; // armados largos / sin marcar: se renueva
const COLUMNA_RECHEQUEO_MS = 10 * 60 * 1000;
const columnaTomado = new Map(); // tabla → { existe, at }
const tomados = new Map(); // `${cola}:${id}` → cuándo se tomó/renovó (lo tiene esta PC)
const avisadoOtraPc = new Set(); // claves ya anotadas en el log como "de otra PC"

function estaMaquina() {
  return os.hostname() || 'PrintLayout';
}

// ¿La tabla tiene las columnas? true / false / null (no se pudo saber). Solo lee.
async function hayColumnaTomado(cfg, tabla) {
  const c = columnaTomado.get(tabla);
  if (c && Date.now() - c.at < COLUMNA_RECHEQUEO_MS) return c.existe;
  let existe;
  try {
    existe = !!(await conTiempo(supabase.hayColumnaTomado(cfg, tabla), MARCA_TIEMPO_MS));
  } catch (err) {
    log(`No se pudo ver si ${tabla} tiene las columnas para tomar pedidos (${err.message}).`, 'warn');
    return null;
  }
  if (!c || c.existe !== existe) {
    log(existe
      ? `Pedidos de ${tabla}: se toman antes de armar (así otra PC no arma el mismo).`
      : `Pedidos de ${tabla}: "tomar pedidos" está prendido pero la tabla no tiene las columnas tomado_por / tomado_at; se arma como siempre.`,
    existe ? 'info' : 'warn');
  }
  columnaTomado.set(tabla, { existe, at: Date.now() });
  return existe;
}

// Antes de armar: true = esta PC puede armarlo; false = lo tiene otra PC (o no
// se pudo tomar: se prueba en la vuelta siguiente, nunca se arma a ciegas).
async function tomarSiCorresponde(cfg, cola, id, numero) {
  if (!cfg.tomarPedidos) return true;
  const tabla = TABLA_COLA[cola];
  if (!tabla) return true;
  const existe = await hayColumnaTomado(cfg, tabla);
  if (existe === false) return true;
  if (existe == null) return false;
  const k = clave(cola, id);
  try {
    const tomado = await conTiempo(supabase.tomarPedido(cfg, tabla, id, estaMaquina(), TOMA_VENCE_MIN), MARCA_TIEMPO_MS);
    if (tomado) {
      tomados.set(k, Date.now());
      avisadoOtraPc.delete(k);
      return true;
    }
    if (!avisadoOtraPc.has(k)) {
      avisadoOtraPc.add(k);
      log(`PR-${numero || id} (${NOMBRE_COLA[cola] || cola}): lo está armando otra PC; esta lo saltea.`);
    }
    return false;
  } catch (err) {
    log(`PR-${numero || id} (${NOMBRE_COLA[cola] || cola}): no se pudo tomar en la web (${err.message}); se prueba en la vuelta siguiente.`, 'warn');
    return false;
  }
}

// Armado largo o armado sin marcar: se renueva la toma (cada 10 min) para que
// no venza y otra PC lo arme de nuevo. Sin esperar (no frena la vuelta).
function renovarTomado(cola, id) {
  const k = clave(cola, id);
  const t = tomados.get(k);
  if (t == null || Date.now() - t < TOMA_RENOVAR_MS) return;
  tomados.set(k, Date.now());
  const cfg = getConfig();
  if (!cfg.tomarPedidos || !TABLA_COLA[cola]) return;
  conTiempo(supabase.tomarPedido(cfg, TABLA_COLA[cola], id, estaMaquina(), TOMA_VENCE_MIN), MARCA_TIEMPO_MS)
    .catch((err) => log(`PR-${id}: no se pudo renovar la toma en la web (${err.message}).`, 'warn'));
}

// Falló el armado: se suelta en la web (solo si lo tiene esta PC).
function liberarTomado(cola, id) {
  const k = clave(cola, id);
  if (!tomados.delete(k)) return;
  const cfg = getConfig();
  const tabla = TABLA_COLA[cola];
  if (!tabla || !cfg.supabaseUrl || !cfg.serviceKey) return;
  conTiempo(supabase.liberarPedido(cfg, tabla, id, estaMaquina()), MARCA_TIEMPO_MS)
    .catch((err) => log(`PR-${id}: no se pudo soltar en la web (${err.message}); vence solo a los ${TOMA_VENCE_MIN} min.`, 'warn'));
}

// Quedó marcado procesado: ya no hace falta soltarlo (la web no lo vuelve a dar).
function soltarTomado(cola, id) {
  tomados.delete(clave(cola, id));
}

// Registra un fallo del pedido: sube el contador, programa el próximo intento
// (backoff) o lo marca "en error" tras MAX_ATTEMPTS (reintento cada hora).
// `avisar: false` = la pantalla ya avisó este fallo (rótulos y tarjetas avisan
// los suyos): no se repite el aviso del primer fallo, sí el de "en error".
function recordFailure(cola, id, numero, error, { avisar = true } = {}) {
  id = String(id);
  // Falló el intento: si esta PC lo había tomado, lo suelta (otra PC puede
  // probar). Si quedó armado sin marcar NO: otra PC lo volvería a armar.
  if (!sinMarcar.has(clave(cola, id))) liberarTomado(cola, id);
  const a = attempts.get(clave(cola, id)) || { cola, id, count: 0, nextAt: 0, poisoned: false, numero: null };
  a.count += 1;
  a.lastError = error;
  if (numero != null) a.numero = numero;
  if (a.count >= MAX_ATTEMPTS) {
    a.nextAt = Date.now() + REINTENTO_EN_ERROR_MS;
    if (!a.poisoned) {
      a.poisoned = true;
      log(`Pedido ${a.numero || id} quedó EN ERROR tras ${a.count} intentos: ${error}. `
        + 'Se reintenta solo cada hora (o ya, con "Buscar ahora").', 'error');
    } else {
      log(`Pedido ${a.numero || id}: sigue en error (${error}). Próximo intento en una hora.`, 'warn');
    }
    avisarFallo(cola, id, a.numero, error, 'enError');
  } else {
    if (a.count === 1 && avisar) avisarFallo(cola, id, a.numero, error, 'primer');
    const backoff = Math.min(RETRY_BASE_MS * (2 ** (a.count - 1)), RETRY_MAX_MS);
    a.nextAt = Date.now() + backoff;
    log(`Pedido ${a.numero || id}: intento ${a.count}/${MAX_ATTEMPTS} falló (${error}). `
      + `Reintenta en ${Math.round(backoff / 1000)}s.`, 'warn');
  }
  attempts.set(clave(cola, id), a);
  emitErrored();
}

// Da una chance limpia a TODOS los pedidos (reconfiguración o "Buscar ahora").
function resetAttempts() {
  if (attempts.size) {
    attempts.clear();
    emitErrored();
  }
}

// Pedidos de rótulos con `cantidad` inválida: NO se arman ni se marcan
// procesados; quedan pendientes y se vuelven a mirar en cada vuelta (si en la
// web corrigen el valor, salen solos). Se avisa UNA vez por pedido y valor:
// id → texto del valor ya avisado. Aparte de `attempts` a propósito: el backoff
// de ahí deja el pedido "en error" tras 5 vueltas y dejaría de mirarlo.
const cantidadInvalida = new Map();
// Lo mismo para TARJETAS con datos que no sirven (cantidad, papel que no está en
// el catálogo, medida del diseño propio, falta la imagen o la plantilla): no se
// arman ni se marcan, se avisa una vez por pedido y motivo, y salen solos si en
// la web los corrigen. id → { codigo, error, numero }.
const tarjetasInvalidas = new Map();

// Pedidos ARMADOS (PDF/hojas ya guardados) que no se pudieron marcar procesados
// en la web. No se vuelven a armar: en las vueltas siguientes solo se reintenta
// marcarlos (con el mismo backoff de `attempts`). Se guarda en disco
// (userData/intake-sin-marcar.json, junto a la config del intake) para que un
// reinicio de la app tampoco los rearme: al arrancar, primero se intenta marcar.
// `${cola}:${id}` → { cola, id, numero, paths, tmpDir, retener, error }
const sinMarcar = new Map();
const TEXTO_SIN_MARCAR = 'PDF armado pero no se pudo marcar en la web; se reintenta';
const SIN_MARCAR_FILE = 'intake-sin-marcar.json';

function sinMarcarPath() {
  return path.join(app.getPath('userData'), SIN_MARCAR_FILE);
}

function guardarSinMarcar() {
  try {
    const file = sinMarcarPath();
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify([...sinMarcar.values()], null, 2));
    fs.renameSync(tmp, file);
  } catch (err) {
    log(`No se pudo guardar la lista de pedidos sin marcar: ${err.message}`, 'warn');
  }
}

function cargarSinMarcar() {
  sinMarcar.clear();
  let lista = [];
  let texto;
  try {
    texto = fs.readFileSync(sinMarcarPath(), 'utf8');
  } catch (_) {
    return; // no hay archivo: lo normal, nada pendiente de marcar
  }
  try {
    lista = JSON.parse(texto);
  } catch (err) {
    // Ilegible: NO se pisa (puede tener pedidos armados sin marcar). Se aparta
    // como .corrupto (sin borrar otro anterior), se avisa y se sigue sin él.
    const destino = apartarCorrupto(sinMarcarPath());
    const aviso = `La lista de pedidos armados sin marcar (${SIN_MARCAR_FILE}) estaba ilegible (${err.message}). `
      + `Se guardó aparte como ${destino ? path.basename(destino) : '(no se pudo apartar)'}: revisá en la web si quedó algún pedido ya armado sin marcar.`;
    avisosServicio.push(aviso);
    log(aviso, 'error');
    avisarAfuera('PrintLayout: pedidos sin marcar', aviso);
    return;
  }
  if (!Array.isArray(lista)) return;
  for (const s of lista) {
    if (!s || !COLAS.includes(s.cola) || s.id == null) continue;
    const id = String(s.id);
    sinMarcar.set(clave(s.cola, id), {
      cola: s.cola, id, numero: s.numero || null,
      paths: Array.isArray(s.paths) ? s.paths : [], tmpDir: s.tmpDir || null,
      retener: !!s.retener, error: String(s.error || ''),
    });
  }
  if (sinMarcar.size) {
    log(`${sinMarcar.size} pedido(s) armado(s) que quedaron sin marcar en la web: se intenta marcarlos (no se rearman).`, 'warn');
  }
}

// Renombra `file` a `file.corrupto` (o `.corrupto-<fecha>` si ya hay uno).
function apartarCorrupto(file) {
  try {
    let destino = `${file}.corrupto`;
    if (fs.existsSync(destino)) destino = `${file}.corrupto-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.renameSync(file, destino);
    return destino;
  } catch (_) {
    return null;
  }
}

// Notificación de Windows desde el main (la ventana puede no estar cargada).
function avisarAfuera(title, body) {
  try {
    const { Notification } = require('electron');
    if (Notification && typeof Notification.isSupported === 'function' && Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  } catch (_) { /* sin notificaciones */ }
}

function ponerSinMarcar(k, v) { sinMarcar.set(k, v); guardarSinMarcar(); }
function sacarSinMarcar(k) {
  if (!sinMarcar.delete(k)) return false;
  guardarSinMarcar();
  return true;
}

// Pedidos cuya marca en la web está EN CURSO (`${cola}:${id}`). Desde que el
// renderer confirma el armado hasta que la marca resuelve (bien o mal), la
// vuelta del poll no lo toca: si no, un pedido con la marca en vuelo se volvía
// a mandar a armar (PDF u hojas duplicados o pisados).
const marcando = new Set();
// Pedidos RECIÉN marcados (`${cola}:${id}` → cuándo). Si la vuelta bajó la lista
// antes de que se marcaran, todavía los trae como pendientes: sin esto, el loop
// los volvía a armar aunque la marca ya hubiera salido bien. Salen cuando dejan
// de venir en la lista (lo normal: la vuelta siguiente) o a los 10 minutos.
const recienMarcados = new Map();
const RECIEN_MS = 10 * 60 * 1000;

// Tope de una marca en la web, por si la llamada se cuelga más allá del timeout
// de supabase.cjs (30 s): vencido, la marca cuenta como fallida (va a "sin
// marcar", en disco) y el pedido no queda trabado en `marcando`.
let MARCA_TIEMPO_MS = 45 * 1000;
let avisoLaminadoPorNombre = false;
function conTiempo(promesa, ms) {
  let timer = null;
  const limite = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`la web no respondió en ${Math.round(ms / 1000)} s (timeout)`), { code: 'TIMEOUT' })), ms);
  });
  return Promise.race([Promise.resolve(promesa), limite]).finally(() => clearTimeout(timer));
}

// Último lote de pendientes visto por cola (ids), para saber cuáles dejaron
// de venir entre una vuelta y la otra.
const ultimosPendientes = new Map(); // cola → Set(id)

// ¿La cola está prendida? (busca2 y rótulos tienen su casilla propia; fotos
// siempre). Sus errores se muestran en el panel; los de una cola apagada no.
function colaPrendida(cfg, cola) {
  if (!cfg) return false;
  if (cola === 'dobble') return !!cfg.dobbleActive;
  if (cola === 'rotulos') return !!cfg.rotulosActive;
  if (cola === 'tarjetas') return !!cfg.tarjetasActive;
  return true;
}

// ¿La cola procesa sola? Prendida y con el servicio activo (no en pausa).
function colaActiva(cfg, cola) {
  return !!cfg && !!cfg.activo && colaPrendida(cfg, cola);
}

// Publica al panel la lista de pedidos "en error" (para mostrarlos, no en el
// log). Solo los de colas prendidas. Con el servicio en PAUSA sí se muestran:
// al pausar se borran los de antes (ver setConfig), así que lo que aparece es
// de un "Buscar ahora" hecho en pausa, que procesa igual.
// Pedidos con error para el panel. `tipo` dice de dónde viene:
//   'datos'     el pedido trae datos que no sirven (cantidad, papel, doble faz…)
//   'fallo'     se intentó armar varias veces y falló (agotó los intentos)
//   'sinMarcar' ya está armado y falta marcarlo en la web (puede venir del disco)
function listaErrores() {
  let cfg = null;
  try { cfg = getConfig(); } catch (_) { /* sin config: no mostrar nada */ }
  const errored = [];
  const vistos = new Set();
  const push = (cola, id, numero, error, tipo) => {
    const k = clave(cola, id);
    if (vistos.has(k) || !colaPrendida(cfg, cola)) return;
    vistos.add(k);
    errored.push({ id, cola, numero, error, tipo });
  };
  for (const s of sinMarcar.values()) push(s.cola, s.id, s.numero, `${TEXTO_SIN_MARCAR} (${s.error})`, 'sinMarcar');
  for (const a of attempts.values()) {
    if (a.poisoned) push(a.cola, a.id, a.numero, a.lastError, 'fallo');
  }
  for (const [id, c] of cantidadInvalida) push('rotulos', id, c.numero, c.error, 'datos');
  for (const [id, c] of tarjetasInvalidas) push('tarjetas', id, c.numero, c.error, 'datos');
  return errored;
}

function emitErrored() {
  status({ errored: listaErrores(), avisos: avisosActuales() });
}

// Avisos del servicio que no son de un pedido (p. ej. la lista de "sin marcar"
// del disco estaba ilegible). Se muestran en el panel hasta reiniciar la app.
const avisosServicio = [];

// Fallos de la VUELTA entera (no de un pedido): no se pudo leer la lista de
// pendientes o el catálogo de papeles. No le suman intentos a ningún pedido.
// Se anotan en el log cada vez; desde la 3ra vuelta seguida fallando se avisan
// en el panel y con un aviso de Windows (una vez por racha). Se borran solos en
// cuanto la vuelta sale bien.
// `${cola}:${que}` → { racha, texto, avisado }
const fallosVuelta = new Map();
const RACHA_AVISO = 3;
function falloDeVuelta(cola, que, err) {
  const k = `${cola}:${que}`;
  const f = fallosVuelta.get(k) || { racha: 0, texto: '', avisado: false };
  f.racha += 1;
  f.texto = `Pedidos de ${NOMBRE_COLA[cola] || cola}: no se pudo leer ${que} (${err.message}). No se arma nada de esta cola hasta que vuelva.`;
  fallosVuelta.set(k, f);
  log(`Error leyendo ${que} (${NOMBRE_COLA[cola] || cola}): ${err.message}`, 'error');
  if (f.racha >= RACHA_AVISO && !f.avisado) {
    f.avisado = true;
    avisarAfuera('PrintLayout: pedidos web sin leer', f.texto);
    emitErrored();
  }
}
function vueltaOk(cola, que) {
  const f = fallosVuelta.get(`${cola}:${que}`);
  if (!f) return;
  fallosVuelta.delete(`${cola}:${que}`);
  if (f.avisado) {
    log(`Pedidos de ${NOMBRE_COLA[cola] || cola}: ${que} se volvió a leer bien.`);
    emitErrored();
  }
}
function avisosActuales() {
  return [...avisosServicio, ...[...fallosVuelta.values()].filter((f) => f.avisado).map((f) => f.texto)];
}

// Lo que el panel (y el contador del botón Pedidos) muestran al abrirse.
function getErrored() {
  let cfg = null;
  try { cfg = getConfig(); } catch (_) { /* sin config */ }
  return { errored: listaErrores(), avisos: avisosActuales(), activo: !!(cfg && cfg.activo) };
}

// ¿Sigue armándose? Un pedido en vuelo NO se reenvía nunca (hasta que la
// pantalla confirme o se recargue); si lleva más de LENTO_MS se avisa una vez.
function sigueEnVuelo(cola, id, entry, now) {
  if (!entry) return false;
  renovarTomado(cola, id); // que la toma no venza mientras se arma
  if (now - entry.sentAt > LENTO_MS && !entry.avisadoLento) {
    entry.avisadoLento = true;
    const texto = `PR-${entry.numero || id} (${NOMBRE_COLA[cola] || cola}) lleva más de ${Math.round(LENTO_MS / 60000)} minutos armándose. `
      + 'No se vuelve a mandar; si la pantalla quedó trabada, recargala o reiniciá PrintLayout.';
    log(texto, 'warn');
    avisarAfuera('Pedido web armándose hace mucho', texto);
  }
  return true;
}

// La pantalla se RECARGÓ (o se cayó): los armados que tenía en curso se
// perdieron, así que esos pedidos se vuelven a mandar en la vuelta siguiente.
function pantallaRecargada() {
  const n = inFlight.size + inFlightDobble.size + inFlightRotulos.size + inFlightTarjetas.size;
  inFlight.clear(); inFlightDobble.clear(); inFlightRotulos.clear(); inFlightTarjetas.clear();
  if (n) log(`La pantalla se recargó: ${n} pedido(s) que se estaban armando se vuelven a mandar.`, 'warn');
  return n;
}

// Manda a la pantalla el aviso "listo para armar" de un pedido y lo deja
// guardado en su entrada de vuelo (sin recibir todavía).
function mandarAArmar(cola, id, entry, payload) {
  entry.canal = CANAL_LISTO[cola];
  entry.payload = payload;
  entry.recibido = false;
  enVueloDe(cola).set(String(id), entry);
  emit(entry.canal, payload);
}

// El puente de la pantalla confirma que le llegó el aviso de un pedido.
function pedidoRecibido({ canal, id } = {}) {
  const cola = Object.keys(CANAL_LISTO).find((c) => CANAL_LISTO[c] === canal);
  if (!cola || id == null) return false;
  const entry = enVueloDe(cola).get(String(id));
  if (!entry) return false;
  entry.recibido = true;
  return true;
}

// La pantalla empezó a escuchar un canal: se le reenvían los avisos de ese
// canal que salieron antes y nunca le llegaron. Los que ya recibió no se
// reenvían (si se re-suscribe, no se arman dos veces).
function pantallaEscucha(canal) {
  const cola = Object.keys(CANAL_LISTO).find((c) => CANAL_LISTO[c] === canal);
  if (!cola) return 0;
  let n = 0;
  for (const [id, entry] of enVueloDe(cola)) {
    if (entry.recibido !== false || !entry.payload) continue;
    emit(canal, entry.payload);
    n += 1;
    log(`PR-${entry.numero || id} (${NOMBRE_COLA[cola] || cola}): la pantalla no había recibido el pedido; se le vuelve a mandar.`, 'warn');
  }
  return n;
}

// ¿Entra otro pedido de esta cola a armarse? Si no, la cola queda anotada como
// "esperando lugar" (con el `manual` de la vuelta) y se retoma al liberarse.
function hayLugar(cola, manual) {
  if (enVueloDe(cola).size < (TOPE_EN_VUELO[cola] || 1)) return true;
  if (!esperandoLugar.has(cola) || manual) esperandoLugar.set(cola, !!manual);
  return false;
}

// Se liberó el lugar de un pedido (la pantalla confirmó el armado, bien o mal):
// si había otros de la cola esperando, se busca de nuevo ya, sin esperar el timer.
function lugarLibre(cola) {
  if (!esperandoLugar.has(cola)) return;
  const manual = esperandoLugar.get(cola);
  esperandoLugar.delete(cola);
  const TICKS = { fotos: tick, dobble: tickDobble, rotulos: tickRotulos, tarjetas: tickTarjetas };
  // Si justo hay una vuelta de esa cola en curso, se prueba de nuevo en un rato
  // (esa vuelta pudo haber pasado ya por los que esperaban).
  const intentar = (n) => {
    TICKS[cola](manual).then((r) => {
      if (r && r.ok === false && /en curso/.test(r.error || '') && n < 30) setTimeout(() => intentar(n + 1), 1000);
      else emitErrored();
    }).catch(() => {});
  };
  setTimeout(() => intentar(0), 0);
}

// "Ya lo resolví a mano" (panel): el operador armó el pedido por su cuenta o
// lo descartó. Se marca procesado en la web (con el tope de tiempo de las
// marcas), se olvidan sus errores y queda en el log. Si la marca falla, el
// pedido sigue como estaba (no pasa a "sin marcar": no hay PDF armado).
async function resolverAMano({ cola, id } = {}) {
  if (!COLAS.includes(cola)) return { ok: false, error: `Cola desconocida: ${cola}` };
  if (id == null || id === '') return { ok: false, error: 'Falta el id del pedido.' };
  id = String(id);
  const k = clave(cola, id);
  if (marcando.has(k)) return { ok: false, error: 'Ese pedido se está marcando en este momento; probá en unos segundos.' };
  if (enVueloDe(cola).has(id)) return { ok: false, error: 'Ese pedido se está armando en este momento; esperá a que termine.' };
  const item = listaErrores().find((e) => e.cola === cola && String(e.id) === id);
  const numero = item ? item.numero : null;
  const motivo = item ? item.error : 'sin error registrado';
  // Si estaba "armado sin marcar" (fotos / busca2), sus originales del bucket se
  // retienen y se borran a los N días como cualquier pedido procesado.
  const pendienteDeMarcar = sinMarcar.get(k) || null;
  marcando.add(k);
  try {
    await conTiempo(MARCAR[cola](getConfig(), id), MARCA_TIEMPO_MS);
  } catch (err) {
    log(`PR-${numero || id}: no se pudo marcar procesado a mano en la web (${err.message}).`, 'error');
    return { ok: false, error: err.message };
  } finally {
    marcando.delete(k);
  }
  if (cola === 'rotulos') cantidadInvalida.delete(id);
  if (cola === 'tarjetas') tarjetasInvalidas.delete(id);
  cerrarMarcado(cola, id, pendienteDeMarcar ? { ...pendienteDeMarcar, numero: numero || pendienteDeMarcar.numero } : { numero }, false);
  log(`PR-${numero || id} (${cola}): marcado procesado A MANO desde el panel ("Ya lo resolví a mano"). Motivo que tenía: ${motivo}.`, 'warn');
  emitErrored();
  return { ok: true };
}

// Resguardo al PRENDER la cola de tarjetas: pedidos pendientes para PrintLayout
// que TarjetasApp (Fase 2) ya imprimió (impreso = true). Si no se marcan, no se
// arman igual (ver tickTarjetas), pero quedan avisando.
async function tarjetasYaImpresas() {
  const cfg = getConfig();
  if (!cfg.supabaseUrl || !cfg.serviceKey) return { ok: false, error: 'Falta URL o service key.' };
  try {
    const orders = await supabase.listPendingTarjetas(cfg);
    const impresos = orders.filter((o) => o.impreso === true)
      .map((o) => ({ id: String(o.id), numero: o.numero_presupuesto || null }));
    return { ok: true, count: impresos.length, pedidos: impresos };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Marca procesados UNO POR UNO (con log de cada uno) exactamente los pedidos
// que se le mostraron al operador y confirmó (no vuelve a listar: entre la
// pregunta y el "sí" pudo cambiar la lista y se marcarían otros).
async function marcarTarjetasYaImpresas(pedidos) {
  if (!Array.isArray(pedidos)) return { ok: false, error: 'Faltan los pedidos a marcar.', marcados: 0, fallidos: [] };
  const lista = pedidos
    .filter((p) => p && p.id != null && String(p.id) !== '')
    .map((p) => ({ id: String(p.id), numero: p.numero || null }));
  const cfg = getConfig();
  let marcados = 0;
  const fallidos = [];
  for (const p of lista) {
    try {
      await conTiempo(MARCAR.tarjetas(cfg, p.id), MARCA_TIEMPO_MS);
      marcados += 1;
      tarjetasInvalidas.delete(p.id);
      recienMarcados.set(clave('tarjetas', p.id), Date.now());
      log(`PR-${p.numero || p.id}: ya lo había impreso TarjetasApp → marcado procesado (no lo arma PrintLayout).`);
    } catch (err) {
      fallidos.push({ ...p, error: err.message });
      log(`PR-${p.numero || p.id}: ya lo había impreso TarjetasApp pero no se pudo marcar (${err.message}).`, 'error');
    }
  }
  log(`Pedidos de tarjetas ya impresos por TarjetasApp: ${marcados} marcado(s)${fallidos.length ? `, ${fallidos.length} con error` : ''}.`, fallidos.length ? 'warn' : 'info');
  emitErrored();
  return { ok: fallidos.length === 0, marcados, fallidos };
}

// Mapa "en vuelo" de cada cola.
function enVueloDe(cola) {
  return { fotos: inFlight, dobble: inFlightDobble, rotulos: inFlightRotulos, tarjetas: inFlightTarjetas }[cola] || new Map();
}

// ---- "Volver a armar" un pedido de tarjetas (panel) ----
// Antes había que tocar la base a mano (procesado_printlayout = false), y si el
// pedido tenía `impreso = true` (lo había impreso TarjetasApp) PrintLayout no lo
// armaba y encima avisaba que la Fase 2 seguía prendida. Ahora: el botón lo
// desmarca en la web, lo anota en `rearmar` y lo arma en la vuelta (sin mirar
// `impreso`). Si se reinicia la app antes, el pedido queda pendiente y se ve
// en el panel con su botón para pedirlo de nuevo.
const rearmar = new Set(); // ids de tarjetas pedidos desde el panel
// Último `impreso` visto de cada pendiente de tarjetas: si un pedido que vimos
// SIN imprimir aparece impreso, es que OTRO sistema (la Fase 2 de TarjetasApp)
// lo está procesando de verdad → alarma. Uno que ya llega impreso (de antes del
// cambio) solo se lista, sin alarma.
const impresoVisto = new Map(); // id → false
const alarmaFase2 = new Set(); // ids ya alarmados

async function volverAArmar({ cola = 'tarjetas', id, numero = null } = {}) {
  if (cola !== 'tarjetas') return { ok: false, error: 'Por ahora "Volver a armar" es solo para tarjetas.' };
  if (id == null || id === '') return { ok: false, error: 'Falta el id del pedido.' };
  id = String(id);
  const k = clave(cola, id);
  if (marcando.has(k)) return { ok: false, error: 'Ese pedido se está marcando en este momento; probá en unos segundos.' };
  if (inFlightTarjetas.has(id)) return { ok: false, error: 'Ese pedido se está armando en este momento.' };
  const cfg = getConfig();
  if (!cfg.supabaseUrl || !cfg.serviceKey) return { ok: false, error: 'Falta URL o service key.' };
  try {
    await conTiempo(supabase.unmarkTarjetas(cfg, id), MARCA_TIEMPO_MS);
  } catch (err) {
    log(`PR-${numero || id}: no se pudo desmarcar en la web para volver a armarlo (${err.message}).`, 'error');
    return { ok: false, error: err.message };
  }
  rearmar.add(id);
  recienMarcados.delete(k);
  attempts.delete(k);
  avisosFallo.delete(k);
  tarjetasInvalidas.delete(id);
  alarmaFase2.delete(id);
  impresoVisto.delete(id);
  sacarSinMarcar(k);
  log(`PR-${numero || id} (tarjetas): VOLVER A ARMAR pedido desde el panel. Se arma en la próxima vuelta aunque figure impreso.`, 'warn');
  emitErrored();
  let nota = null;
  if (!colaActiva(cfg, 'tarjetas')) {
    nota = colaPrendida(cfg, 'tarjetas')
      ? 'El servicio está en pausa: se arma con "Buscar ahora" o al reanudarlo.'
      : 'La cola de tarjetas está apagada: se arma cuando la prendas.';
  } else {
    // Ya: no hace falta esperar la vuelta del timer.
    setTimeout(() => { tickTarjetas(false).then(() => emitErrored()).catch(() => {}); }, 0);
  }
  return { ok: true, nota };
}

// Pedidos de tarjetas ya armados (para elegir cuál volver a armar). Solo lee.
async function tarjetasArmadas({ numero = null, limit = 15 } = {}) {
  const cfg = getConfig();
  if (!cfg.supabaseUrl || !cfg.serviceKey) return { ok: false, error: 'Falta URL o service key.' };
  try {
    const filas = await supabase.listProcessedTarjetas(cfg, { numero, limit });
    return {
      ok: true,
      pedidos: filas.map((o) => ({
        id: String(o.id), numero: o.numero_presupuesto || null, cantidad: o.cantidad ?? null,
        created_at: o.created_at || null, impreso: o.impreso === true,
      })),
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Una cola apagada (o, con `pausa`, el servicio en pausa) no deja errores
// viejos colgados: se olvidan sus fallos y sus cantidades inválidas, y se le
// avisa a la pantalla (`intake:orders-gone`) con todos sus pedidos, para que
// también olvide qué notificaciones ya sonaron. Al volver a encenderla, la
// primera vuelta recalcula todo desde cero (y avisa de nuevo lo que siga mal).
// Lo que NO se olvida es `sinMarcar` (el PDF ya está hecho: al volver solo hay
// que marcarlo, no rehacerlo).
function limpiarColasApagadas(cfg, { pausa = true } = {}) {
  for (const cola of COLAS) {
    if (pausa ? colaActiva(cfg, cola) : colaPrendida(cfg, cola)) continue;
    const ids = new Set(ultimosPendientes.get(cola) || []);
    ultimosPendientes.delete(cola);
    for (const [k, a] of attempts) if (a.cola === cola) { attempts.delete(k); ids.add(a.id); }
    for (const k of [...avisosFallo.keys()]) if (k.startsWith(`${cola}:`)) avisosFallo.delete(k);
    if (cola === 'rotulos') {
      for (const id of cantidadInvalida.keys()) ids.add(id);
      cantidadInvalida.clear();
    }
    if (cola === 'tarjetas') {
      for (const id of tarjetasInvalidas.keys()) ids.add(id);
      tarjetasInvalidas.clear();
    }
    if (ids.size) emit('intake:orders-gone', { cola, ids: [...ids], apagada: true });
  }
  emitErrored();
}

// Pedidos que YA NO vienen entre los pendientes de su cola (los marcaron
// procesados, los borraron en la web, o se marcaron solos tras un fallo): salen
// de los fallos, de las cantidades inválidas y del panel, y se le avisa a la
// pantalla (`intake:orders-gone`) para que olvide qué notificaciones ya
// sonaron. Si un pedido vuelve, se lo trata como nuevo.
// Uno que estaba "armado, sin marcar" y deja de venir es porque la marca SÍ se
// aplicó (se había perdido la respuesta): se avisa "quedó marcado".
function olvidarLosQueYaNoVienen(cola, orders) {
  const vienen = new Set(orders.map((o) => String(o.id)));
  const idos = new Set();
  for (const id of ultimosPendientes.get(cola) || []) if (!vienen.has(id)) idos.add(id);
  ultimosPendientes.set(cola, vienen);
  for (const k of [...recienMarcados.keys()]) {
    if (k.startsWith(`${cola}:`) && !vienen.has(k.slice(cola.length + 1))) recienMarcados.delete(k);
  }
  for (const [k, a] of attempts) {
    if (a.cola === cola && !vienen.has(a.id) && !marcando.has(k)) { attempts.delete(k); idos.add(a.id); }
  }
  for (const k of [...avisadoOtraPc]) {
    if (k.startsWith(`${cola}:`) && !vienen.has(k.slice(cola.length + 1))) avisadoOtraPc.delete(k);
  }
  for (const k of [...avisosFallo.keys()]) {
    if (k.startsWith(`${cola}:`) && !vienen.has(k.slice(cola.length + 1)) && !marcando.has(k)) avisosFallo.delete(k);
  }
  if (cola === 'tarjetas') {
    for (const id of [...impresoVisto.keys()]) if (!vienen.has(id)) impresoVisto.delete(id);
    for (const id of [...alarmaFase2]) if (!vienen.has(id)) alarmaFase2.delete(id);
  }
  for (const [k, s] of [...sinMarcar]) {
    if (s.cola !== cola || vienen.has(s.id) || marcando.has(k)) continue;
    cerrarMarcado(cola, s.id, s, true);
    log(`Pedido ${s.numero || s.id}: ya no está pendiente en la web, quedó marcado (el PDF ya estaba armado).`);
    idos.add(s.id);
  }
  if (cola === 'rotulos') {
    for (const id of [...cantidadInvalida.keys()]) {
      if (!vienen.has(id)) { cantidadInvalida.delete(id); idos.add(id); }
    }
  }
  if (cola === 'tarjetas') {
    for (const id of [...tarjetasInvalidas.keys()]) {
      if (!vienen.has(id)) { tarjetasInvalidas.delete(id); idos.add(id); }
    }
  }
  if (idos.size) {
    emit('intake:orders-gone', { cola, ids: [...idos] });
    emitErrored();
  }
}

// Cómo se marca procesado en cada cola.
const MARCAR = {
  fotos: (cfg, id) => supabase.markProcessed(cfg, id),
  dobble: (cfg, id) => supabase.markProcessedDobble(cfg, id),
  rotulos: (cfg, id) => supabase.markProcessedRotulos(cfg, id),
  tarjetas: (cfg, id) => supabase.markProcessedTarjetas(cfg, id),
};

// Pedido ya marcado en la web: retención de los originales (si corresponde),
// se olvidan sus fallos y su "sin marcar", y se avisa a la pantalla
// (`intake:order-done`; `remarcado` = estaba armado y recién ahora quedó).
function cerrarMarcado(cola, id, info, remarcado) {
  const k = clave(cola, id);
  recienMarcados.set(k, Date.now());
  const estabaSinMarcar = sacarSinMarcar(k);
  // RETENCIÓN (ORDEN 2): los originales del bucket NO se borran en el acto; se
  // anotan para que el barrido los borre recién a los N días.
  if (info.retener) {
    retention.enqueue({ id, kind: cola, paths: info.paths || [], numero: info.numero, processedAt: Date.now() });
  }
  // Fotos: la carpeta temporal del pedido ya no hace falta (las hojas están
  // armadas). Mientras falló, quedaba para reusar lo bajado en el reintento; lo
  // que no llega acá lo borra el barrido de temporales viejos.
  if (cola === 'fotos') borrarTemporalPedido(info.tmpDir);
  soltarTomado(cola, id);
  const teniaFallos = attempts.delete(k);
  avisosFallo.delete(k);
  if (cola === 'tarjetas') { rearmar.delete(String(id)); alarmaFase2.delete(String(id)); }
  if (teniaFallos || estabaSinMarcar) emitErrored();
  emit('intake:order-done', { cola, id, numero_presupuesto: info.numero || null, remarcado: !!remarcado });
}

// Marca un pedido ya ARMADO como procesado en la web. Si sale bien: cerrarMarcado.
// Si falla: queda en `sinMarcar` (la vuelta siguiente SOLO reintenta marcar, no
// rearma) y cuenta como intento fallido. Mientras la marca está en vuelo, el
// pedido figura en `marcando` y el poll no lo toca.
// info: { numero, paths, tmpDir, retener, remarcado }
async function marcarProcesado(cola, id, info) {
  id = String(id);
  const k = clave(cola, id);
  marcando.add(k); // ANTES de cualquier await: sin hueco para el poll
  try {
    const cfg = getConfig();
    try {
      await conTiempo(MARCAR[cola](cfg, id), MARCA_TIEMPO_MS);
    } catch (err) {
      ponerSinMarcar(k, {
        cola, id, numero: info.numero || null, paths: info.paths || [], tmpDir: info.tmpDir || null,
        retener: !!info.retener, error: err.message,
      });
      recordFailure(cola, id, info.numero, `${TEXTO_SIN_MARCAR} (${err.message})`);
      return { ok: false, code: 'MARCAR_FALLO', error: err.message };
    }
    cerrarMarcado(cola, id, info, info.remarcado);
    return { ok: true };
  } finally {
    marcando.delete(k);
  }
}

// Un pedido que quedó armado pero sin marcar: en la vuelta siguiente solo se
// reintenta marcarlo. Devuelve true si el pedido estaba en esa situación (y por
// lo tanto NO hay que volver a armarlo).
async function remarcarSiFalta(cola, id) {
  const s = sinMarcar.get(clave(cola, id));
  if (!s) return false;
  renovarTomado(cola, id); // armado: que otra PC no lo rearme mientras se marca
  const r = await marcarProcesado(cola, id, { ...s, remarcado: true });
  if (r.ok) log(`Pedido ${s.numero || id}: quedó marcado procesado en la web (ya estaba armado, no se rehizo).`);
  return true;
}

// ¿El pedido está ocupado? Su marca está en vuelo, o se acaba de marcar y la
// lista que se está recorriendo es de antes. El poll lo saltea.
function ocupado(cola, id) {
  const k = clave(cola, id);
  if (marcando.has(k)) return true;
  const t = recienMarcados.get(k);
  if (t == null) return false;
  if (Date.now() - t < RECIEN_MS) return true;
  recienMarcados.delete(k);
  return false;
}

function emit(channel, payload) {
  try {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  } catch (_) {
    /* ventana cerrada: ignorar */
  }
}

function log(message, level = 'info') {
  emit('intake:log', { ts: new Date().toISOString(), level, message });
}

function status(patch) {
  emit('intake:status', { busy, ...(patch || {}) });
}

function getConfig() {
  return configStore.load();
}

function setConfig(patch) {
  const cfg = configStore.save(patch);
  // El operador cambió algo (p.ej. mapeó un mazo→PDF que faltaba): dale una
  // chance limpia a los pedidos que estaban en backoff o en error.
  resetAttempts();
  // Si le agregaron las columnas para "tomar pedidos" a la web, se vuelve a mirar.
  columnaTomado.clear();
  // Pausa o cola apagada: sus errores no quedan colgados como si fueran de ahora.
  limpiarColasApagadas(cfg, { pausa: true });
  reschedule(cfg);
  return cfg;
}

function setActive(activo) {
  return setConfig({ activo: !!activo });
}

function isLaRecta() {
  return configStore.isLaRecta();
}

// Raíz de la carpeta temporal donde bajamos las fotos. Usa outputDir si está
// configurada; si no, userData/intake.
function tmpRoot(cfg) {
  const base = cfg.outputDir && cfg.outputDir.trim()
    ? cfg.outputDir.trim()
    : path.join(app.getPath('userData'), 'intake');
  return path.join(base, '.intake-tmp');
}

// Borra la carpeta temporal de un pedido (solo si está DENTRO de la raíz
// temporal: nunca otra cosa del disco). Best-effort.
function borrarTemporalPedido(dir) {
  if (!dir) return;
  try {
    const root = path.resolve(tmpRoot(getConfig()));
    const full = path.resolve(dir);
    if (full === root || !full.startsWith(root + path.sep)) return;
    fs.rmSync(full, { recursive: true, force: true });
  } catch (_) { /* la limpieza de temporales viejos la levanta después */ }
}

function parseItems(order) {
  let items = order && order.items;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items);
    } catch (_) {
      items = [];
    }
  }
  return Array.isArray(items) ? items : [];
}

// Baja todas las fotos de un pedido a temp y emite order-ready. Registra el
// pedido en inFlight con sus paths para poder borrarlos al confirmar.
async function processOrder(cfg, order) {
  const items = parseItems(order);
  const orderDir = path.join(tmpRoot(cfg), String(order.id));

  // Cada foto con su nombre local único ("NNN-<nombre>": dos fotos con el mismo
  // nombre en carpetas distintas del bucket ya no se pisan) y, en un reintento,
  // se reusa lo ya bajado y completo (ver fotos-bajada.cjs).
  const { outItems, paths: allPaths, bajadas, reusadas } = await bajarFotosPedido({
    dir: orderDir,
    items,
    bajar: (objectPath) => supabase.downloadObject(cfg, objectPath),
  });

  mandarAArmar('fotos', order.id, { sentAt: Date.now(), paths: allPaths, tmpDir: orderDir, numero: order.numero_presupuesto || null }, {
    id: order.id,
    numero_presupuesto: order.numero_presupuesto || null,
    created_at: order.created_at || null,
    items: outItems,
  });
  const fotosTxt = reusadas
    ? `${bajadas} foto(s) bajada(s) y ${reusadas} ya bajada(s) de antes`
    : `${bajadas} foto(s) bajada(s)`;
  log(`Pedido ${order.numero_presupuesto || order.id}: ${fotosTxt}, enviado a armar.`);
}

// ---- Pedidos Dobble (exportador TOTALMENTE automático) ----
// Baja <id>/receta.json y —si hay— <id>/caja.jpg del bucket `dobble` a temp y
// emite `intake:dobble-order-ready`. El renderer posa el combo, exporta el PDF
// doble faz, lo guarda SOLO en la carpeta (sin diálogo) y confirma con
// `intake:dobble-order-built` → recién ahí marcamos procesado y limpiamos.
async function processDobbleOrder(cfg, order) {
  const id = String(order.id);
  // Bajo la misma raíz temporal que fotos (subcarpeta 'dobble') para que
  // `readFile` (validación por prefijo) acepte estos paths.
  const orderDir = path.join(tmpRoot(cfg), 'dobble', id);
  fs.mkdirSync(orderDir, { recursive: true });
  const paths = [];

  const recetaObj = order.receta_path;
  if (!recetaObj) throw new Error('El pedido no tiene receta_path.');
  const recetaBuf = await supabase.downloadDobbleObject(cfg, recetaObj);
  const recetaLocal = path.join(orderDir, 'receta.json');
  fs.writeFileSync(recetaLocal, recetaBuf);
  paths.push(recetaObj);

  // caja.jpg es opcional. Si falla la bajada, seguimos sin caja (queda en blanco).
  let cajaLocal = null;
  if (order.caja_path) {
    try {
      const cajaBuf = await supabase.downloadDobbleObject(cfg, order.caja_path);
      cajaLocal = path.join(orderDir, path.basename(order.caja_path));
      fs.writeFileSync(cajaLocal, cajaBuf);
      paths.push(order.caja_path);
    } catch (err) {
      log(`Pedido Dobble ${order.numero_presupuesto || id}: no se pudo bajar la caja (${err.message}); sigo sin caja.`, 'warn');
      cajaLocal = null;
    }
  }

  mandarAArmar('dobble', id, { sentAt: Date.now(), paths, tmpDir: orderDir, numero: order.numero_presupuesto || null }, {
    id: order.id,
    numero_presupuesto: order.numero_presupuesto || null,
    nombre_mazo: order.nombre_mazo || null,
    // La caja de PrintLayout es doble faz por naturaleza; default true salvo
    // que el pedido lo diga explícitamente false.
    doble_faz: order.doble_faz !== false,
    recetaPath: recetaLocal,
    cajaPath: cajaLocal,
  });
  log(`Pedido Dobble ${order.numero_presupuesto || id}: receta${cajaLocal ? ' + caja' : ''} bajada, enviado a armar.`);
}

// Pedido de CATÁLOGO (mazo NUESTRO, ej. el mundialista): el PDF ya está armado.
// NO baja receta/caja ni pasa por el renderer: copia el PDF local mapeado
// (mazo_id → archivo) a la carpeta de salida con el nombre
// "PR-<presupuesto> - <mazo> (pedido <id>).pdf" y marca procesado en el acto. El mapa lo
// configura Mariano en el panel de Pedidos (dobbleMazoPdfMap).
async function processCatalogoOrder(cfg, order) {
  const id = String(order.id);
  const outDir = (cfg.dobbleOutputDir || '').trim();
  if (!outDir) throw new Error('No hay carpeta de salida configurada.');
  const map = (cfg.dobbleMazoPdfMap && typeof cfg.dobbleMazoPdfMap === 'object') ? cfg.dobbleMazoPdfMap : {};
  const src = order.mazo_id != null ? map[String(order.mazo_id)] : null;
  if (!src) throw new Error(`No hay PDF configurado para el mazo "${order.mazo_id}" (mapá mazo→PDF en Pedidos).`);
  if (!fs.existsSync(src)) throw new Error(`El PDF configurado no existe: ${src}`);

  // Con el id del pedido en el nombre: dos pedidos del mismo mazo en el mismo
  // presupuesto son dos PDF (si no, el segundo pisaba al primero).
  const dest = path.join(outDir, savePdf.dobblePdfFileName(order.numero_presupuesto, order.nombre_mazo, id));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  // copyFileSync hereda la fecha del PDF original: la piso con "ahora" para que
  // el archivo generado aparezca como nuevo (sino, ordenado por fecha, queda
  // mezclado con los viejos y parece que no se generó).
  try { const stamp = new Date(); fs.utimesSync(dest, stamp, stamp); } catch (_) { /* best-effort */ }
  // Si la web no deja marcarlo, queda "sin marcar": la vuelta siguiente solo
  // reintenta marcar (no vuelve a copiar el PDF).
  const r = await marcarProcesado('dobble', id, { numero: order.numero_presupuesto || null });
  if (r.ok) {
    log(`Pedido de catálogo ${order.numero_presupuesto || id}: copiado "${path.basename(dest)}" y marcado procesado.`);
  } else {
    log(`Pedido de catálogo ${order.numero_presupuesto || id}: copiado "${path.basename(dest)}" pero no se pudo marcar procesado en la web (${r.error}). Se reintenta marcar, sin volver a copiar.`, 'error');
  }
}

// Un ciclo de poll de pedidos Dobble. Igual que `tick` pero contra pedido_dobble
// y gateado por `dobbleActive` (toggle propio). `manual` ignora el flag activo.
async function tickDobble(manual = false) {
  if (busyDobble) return { ok: false, error: 'Ya hay un ciclo Dobble en curso.' };
  const cfg = getConfig();
  if (!configStore.isLaRecta(cfg)) return { ok: false, error: 'Esta PC no está en modo La Recta.' };
  if (!manual && !cfg.activo) return { ok: false, error: 'Servicio en pausa.' };
  if (!cfg.dobbleActive) { limpiarColasApagadas(cfg, { pausa: false }); return { ok: false, skipped: true }; }
  if (!cfg.supabaseUrl || !cfg.serviceKey) return { ok: false, error: 'Falta URL o service key.' };

  busyDobble = true;
  let found = 0;
  try {
    let orders;
    try {
      orders = await supabase.listPendingDobble(cfg);
    } catch (err) {
      falloDeVuelta('dobble', 'la lista de pedidos busca2', err);
      return { ok: false, error: err.message };
    }
    vueltaOk('dobble', 'la lista de pedidos busca2');
    olvidarLosQueYaNoVienen('dobble', orders);
    const now = Date.now();
    for (const order of orders) {
      const id = String(order.id);
      if (shouldSkip('dobble', id, now)) continue; // en error o esperando backoff
      if (ocupado('dobble', id)) continue; // su marca en la web está en vuelo
      // Ya armado pero sin marcar en la web: solo se reintenta marcar.
      if (await remarcarSiFalta('dobble', id)) continue;
      // Mazo NUESTRO (origen 'catalogo'): copiar el PDF ya armado, sin bajar nada
      // ni renderizar. Se resuelve entero acá y se marca procesado en el acto.
      if (order.origen === 'catalogo') {
        if (!(await tomarSiCorresponde(cfg, 'dobble', id, order.numero_presupuesto))) continue; // lo tiene otra PC
        found += 1;
        try {
          await processCatalogoOrder(cfg, order);
        } catch (err) {
          recordFailure('dobble', id, order.numero_presupuesto, err.message);
          log(`Error copiando el pedido de catálogo ${order.numero_presupuesto || id}: ${err.message}`, 'error');
        }
        continue;
      }
      // Mazo del cliente (origen 'propio' u otro): generar sobre la plantilla
      // combo (baja receta/caja → renderer posa/exporta → confirma).
      if (sigueEnVuelo('dobble', id, inFlightDobble.get(id), now)) continue; // ya en vuelo
      if (!hayLugar('dobble', manual)) continue; // tope de armados a la vez
      if (!(await tomarSiCorresponde(cfg, 'dobble', id, order.numero_presupuesto))) continue; // lo tiene otra PC
      found += 1;
      try {
        await processDobbleOrder(cfg, order);
      } catch (err) {
        recordFailure('dobble', id, order.numero_presupuesto, err.message);
        log(`Error bajando el pedido Dobble ${order.numero_presupuesto || id}: ${err.message}`, 'error');
      }
    }
    if (orders.length > 0) log(`${orders.length} pedido(s) Dobble pendiente(s).`);
    return { ok: true, found, pending: orders.length };
  } catch (err) {
    log(`Error consultando pedidos Dobble: ${err.message}`, 'error');
    return { ok: false, error: err.message };
  } finally {
    busyDobble = false;
  }
}

// ---- Pedidos de Rótulos (exportador automático, receta INLINE) ----
// MÁS SIMPLE que Dobble: el cliente no sube archivos → no hay que bajar nada del
// bucket. La receta viaja en la propia fila; el arte y la fuente ya están en el
// catálogo local/compartido (publicados desde esta PC). Emitimos
// `intake:rotulo-order-ready` con la fila; el renderer mapea a la spec, genera
// el PDF con el MOTOR PROBADO (buildRotulosPdfBytes), lo guarda en la carpeta y
// confirma con `intake:rotulo-order-built` → recién ahí marcamos procesado.
async function processRotuloOrder(cfg, order, manual = false) {
  const id = String(order.id);
  // Planchas iguales del mismo nombre: 1 a 10 (sin dato = 1). Una cantidad
  // inválida NO se arma: se avisa una vez y el pedido queda pendiente.
  const cant = savePdf.validarCantidadRotulo(order.cantidad);
  if (!cant.ok) {
    avisarCantidadInvalida(id, order.numero_presupuesto, cant);
    return false;
  }
  if (cantidadInvalida.delete(id)) emitErrored(); // la corrigieron en la web
  if (!hayLugar('rotulos', manual)) return false; // tope de armados a la vez
  if (!(await tomarSiCorresponde(cfg, 'rotulos', id, order.numero_presupuesto))) return false; // lo tiene otra PC
  const { cantidad } = cant;
  mandarAArmar('rotulos', id, { sentAt: Date.now(), numero: order.numero_presupuesto || null }, {
    id: order.id,
    numero_presupuesto: order.numero_presupuesto || null,
    plancha_id: order.plancha_id || null,
    modelo_id: order.modelo_id || null,
    nombre: order.nombre || '',
    tipografia_id: order.tipografia_id || null,
    // color se transporta tal cual; el default ('#000000') lo pone el renderer
    // al armar la spec (App.jsx), para no tener dos defaults del mismo campo.
    color: order.color ?? null,
    overrides: order.overrides ?? null,
    cantidad,
  });
  log(`Pedido de rótulos ${order.numero_presupuesto || id}${cantidad > 1 ? ` (${cantidad} planchas)` : ''}: enviado a armar.`);
  return true;
}

// Aviso de cantidad inválida: log + evento a la pantalla (toast y notificación),
// una sola vez por pedido y valor. Si el valor cambia por otro también inválido,
// se vuelve a avisar.
function avisarCantidadInvalida(id, numero, cant) {
  if (cantidadInvalida.get(id)?.valor === cant.valor) return;
  const pr = `PR-${numero || id}`;
  const mensaje = `${pr}: cantidad de planchas inválida (${cant.valor}). No se armó; revisalo.`;
  cantidadInvalida.set(id, { valor: cant.valor, numero: numero || null, error: cant.error });
  log(mensaje, 'error');
  emit('intake:rotulo-order-invalid', { id, numero_presupuesto: numero || null, valor: cant.valor, mensaje });
  emitErrored();
}

// Un ciclo de poll de pedidos de Rótulos. Molde de tickDobble pero SIN descarga
// de bucket; gateado por `rotulosActive` (toggle propio). `manual` ignora el
// flag activo.
async function tickRotulos(manual = false) {
  if (busyRotulos) return { ok: false, error: 'Ya hay un ciclo de rótulos en curso.' };
  const cfg = getConfig();
  if (!configStore.isLaRecta(cfg)) return { ok: false, error: 'Esta PC no está en modo La Recta.' };
  if (!manual && !cfg.activo) return { ok: false, error: 'Servicio en pausa.' };
  if (!cfg.rotulosActive) { limpiarColasApagadas(cfg, { pausa: false }); return { ok: false, skipped: true }; }
  if (!cfg.supabaseUrl || !cfg.serviceKey) return { ok: false, error: 'Falta URL o service key.' };

  busyRotulos = true;
  let found = 0;
  try {
    let orders;
    try {
      orders = await supabase.listPendingRotulos(cfg);
    } catch (err) {
      falloDeVuelta('rotulos', 'la lista de pedidos de rótulos', err);
      return { ok: false, error: err.message };
    }
    vueltaOk('rotulos', 'la lista de pedidos de rótulos');
    // Los que dejaron de venir (procesados a mano, borrados en la web) salen
    // del panel y de los avisos. Corre también en "Buscar ahora".
    olvidarLosQueYaNoVienen('rotulos', orders);
    const now = Date.now();
    for (const order of orders) {
      const id = String(order.id);
      if (shouldSkip('rotulos', id, now)) continue; // en error o esperando backoff
      if (ocupado('rotulos', id)) continue; // su marca en la web está en vuelo
      // Ya armado pero sin marcar en la web: solo se reintenta marcar.
      if (await remarcarSiFalta('rotulos', id)) continue;
      if (sigueEnVuelo('rotulos', id, inFlightRotulos.get(id), now)) continue; // ya en vuelo
      try {
        if (await processRotuloOrder(cfg, order, manual)) found += 1;
      } catch (err) {
        recordFailure('rotulos', id, order.numero_presupuesto, err.message);
        log(`Error preparando el pedido de rótulos ${order.numero_presupuesto || id}: ${err.message}`, 'error');
      }
    }
    if (found > 0) log(`${found} pedido(s) de rótulos a procesar.`);
    return { ok: true, found, pending: orders.length };
  } catch (err) {
    log(`Error consultando pedidos de rótulos: ${err.message}`, 'error');
    return { ok: false, error: err.message };
  } finally {
    busyRotulos = false;
  }
}

// ---- Pedidos de TARJETAS (tabla `pedidos`, contrato WEB-CRM §12) ----
// El main valida el pedido con las reglas de tarjetas.cjs (cantidad → hojas,
// papel del catálogo, medida del diseño propio), baja del bucket el diseño propio
// (`disenos`) o el logo (`logos`) a temp y emite `intake:tarjeta-order-ready`.
// La pantalla dibuja la tarjeta con el motor de TarjetasApp (vectores), la
// repite en la plancha oficial, guarda el PDF y confirma con
// `intake:tarjeta-order-built` → recién ahí se marca `procesado_printlayout`.
// Nunca se toca `impreso` (es de TarjetasApp). Los originales NO se borran del
// bucket (la web los guarda; nunca los borró nadie).
async function processTarjetaOrder(cfg, order, catalogo, manual = false) {
  const id = String(order.id);
  let prep;
  try {
    prep = tarjetas.prepararPedidoTarjetas(order, catalogo);
  } catch (err) {
    if (!err.code) throw err;
    avisarTarjetaInvalida(id, order.numero_presupuesto, err);
    return false;
  }
  if (tarjetasInvalidas.delete(id)) emitErrored(); // lo corrigieron en la web
  if (prep.papel.laminadoPorNombre && !avisoLaminadoPorNombre) {
    avisoLaminadoPorNombre = true;
    log('Tarjetas: el catálogo (tarjetas_web) todavía no tiene la columna "laminado"; '
      + 'por ahora se decide por el nombre del papel (Laminado / OPP). Pedile a la web que la publique.', 'warn');
  }
  if (!hayLugar('tarjetas', manual)) return false; // tope de armados a la vez (sin bajar nada)
  if (!(await tomarSiCorresponde(cfg, 'tarjetas', id, order.numero_presupuesto))) return false; // lo tiene otra PC

  const dir = path.join(tmpRoot(cfg), 'tarjetas', id);
  fs.mkdirSync(dir, { recursive: true });
  const bajar = async (bucket, objectPath, nombre, code, queEs) => {
    let buf;
    try {
      buf = await supabase.downloadBucketObject(cfg, bucket, objectPath);
    } catch (err) {
      throw Object.assign(new Error(`no se pudo bajar ${queEs} (${bucket}/${objectPath}): ${err.message}`), { code });
    }
    const local = path.join(dir, nombre);
    fs.writeFileSync(local, buf);
    return local;
  };
  let disenoLocalPath = null;
  let logoLocalPath = null;
  if (prep.disenoPropio) {
    const r = tarjetas.partirRutaBucket(order.diseno_path);
    disenoLocalPath = await bajar(r.bucket || 'disenos', r.path, `diseno${path.extname(r.path) || '.png'}`, 'BAJADA_DISENO', 'el diseño del cliente');
  } else if (order.logo_path) {
    const r = tarjetas.partirRutaBucket(order.logo_path, 'logos');
    logoLocalPath = await bajar(r.bucket, r.path, `logo${path.extname(r.path) || ''}`, 'BAJADA_LOGO', 'el logo del cliente');
  }

  mandarAArmar('tarjetas', id, { sentAt: Date.now(), numero: order.numero_presupuesto || null, tmpDir: dir }, {
    id: order.id,
    numero_presupuesto: order.numero_presupuesto || null,
    cantidad: prep.cantidad,
    hojas: prep.hojas,
    papel: prep.papel,
    disenoPropio: prep.disenoPropio,
    disenoSize: prep.disenoSize,
    disenoLocalPath,
    logoLocalPath,
    template_id: order.template_id || null,
    palette_id: order.palette_id || null,
    values: order.values ?? null,
    client_template: order.client_template ?? null,
    background_override: order.background_override ?? null,
  });
  log(`Pedido de tarjetas ${order.numero_presupuesto || id} (${prep.cantidad} u., ${prep.hojas} hoja/s, ${prep.papel.nombre}${prep.papel.laminado ? ', LAMINAR' : ''}): enviado a armar.`);
  return true;
}

// Aviso de datos inválidos de un pedido de tarjetas: una vez por pedido y
// motivo (si cambia el motivo o el texto, se vuelve a avisar).
function avisarTarjetaInvalida(id, numero, err, mensajePropio = null) {
  const previo = tarjetasInvalidas.get(id);
  const error = `[${err.code}] ${err.message}`;
  if (previo && previo.error === error) return;
  tarjetasInvalidas.set(id, { codigo: err.code, error, numero: numero || null });
  const mensaje = mensajePropio || `PR-${numero || id}: pedido de tarjetas sin armar: ${err.message}. Revisalo en la web.`;
  log(mensaje, 'error');
  emit('intake:tarjeta-order-error', { id, numero_presupuesto: numero || null, code: err.code, mensaje });
  emitErrored();
}

// Un ciclo de poll de pedidos de tarjetas. Gateado por `tarjetasActive`
// (arranca apagada). `manual` ignora la pausa del servicio, no el interruptor.
async function tickTarjetas(manual = false) {
  if (busyTarjetas) return { ok: false, error: 'Ya hay un ciclo de tarjetas en curso.' };
  const cfg = getConfig();
  if (!configStore.isLaRecta(cfg)) return { ok: false, error: 'Esta PC no está en modo La Recta.' };
  if (!manual && !cfg.activo) return { ok: false, error: 'Servicio en pausa.' };
  if (!cfg.tarjetasActive) { limpiarColasApagadas(cfg, { pausa: false }); return { ok: false, skipped: true }; }
  if (!cfg.supabaseUrl || !cfg.serviceKey) return { ok: false, error: 'Falta URL o service key.' };
  // Sin carpeta de salida no se arma nada (cada pedido fallaría 5 veces con
  // SIN_CARPETA hasta quedar en error). La config ya no deja prenderla así.
  if (!String(cfg.tarjetasOutputDir || '').trim()) {
    return { ok: false, error: 'Falta la carpeta de salida de tarjetas (elegila en Pedidos).' };
  }

  busyTarjetas = true;
  let found = 0;
  try {
    let orders;
    try {
      orders = await supabase.listPendingTarjetas(cfg);
    } catch (err) {
      falloDeVuelta('tarjetas', 'la lista de pedidos de tarjetas', err);
      return { ok: false, error: err.message };
    }
    vueltaOk('tarjetas', 'la lista de pedidos de tarjetas');
    olvidarLosQueYaNoVienen('tarjetas', orders);
    // El catálogo de papeles se baja una vez por vuelta (solo si hay pedidos).
    // Si no se puede leer es un fallo de la VUELTA: no le suma un intento a
    // cada pedido (antes, 5 vueltas sin catálogo dejaban todo "en error").
    let catalogo = null;
    const now = Date.now();
    for (const order of orders) {
      const id = String(order.id);
      const numero = order.numero_presupuesto || null;
      const impreso = order.impreso === true;
      // Resguardo contra el DOBLE procesamiento. La Fase 2 de TarjetasApp ya no
      // toma lo que marcó PrintLayout (filtra procesado_printlayout = false),
      // pero si sigue prendida compite por los pendientes. La prueba de que hay
      // OTRO sistema marcando: un pedido que vimos SIN imprimir aparece impreso.
      if (impreso && impresoVisto.get(id) === false && !rearmar.has(id) && !alarmaFase2.has(id)) {
        alarmaFase2.add(id);
        avisarTarjetaInvalida(id, numero,
          Object.assign(new Error('lo imprimió TarjetasApp mientras estaba pendiente acá; no se arma de nuevo'), { code: 'FASE2_ACTIVA' }),
          `TarjetasApp sigue procesando pedidos: apagá su Fase 2. PR-${numero || id} lo acaba de imprimir TarjetasApp.`);
      }
      if (!impreso) impresoVisto.set(id, false);
      if (shouldSkip('tarjetas', id, now)) continue;
      if (ocupado('tarjetas', id)) continue;
      if (await remarcarSiFalta('tarjetas', id)) continue;
      if (sigueEnVuelo('tarjetas', id, inFlightTarjetas.get(id), now)) continue;
      // Ya impreso por TarjetasApp (de antes del cambio): no se arma, salvo que
      // se haya pedido "Volver a armar" desde el panel.
      if (impreso && !rearmar.has(id)) {
        if (!alarmaFase2.has(id)) {
          avisarTarjetaInvalida(id, numero,
            Object.assign(new Error('ya lo imprimió TarjetasApp; PrintLayout no lo arma. Si hay que hacerlo de nuevo: "Volver a armar"'), { code: 'FASE2_IMPRESO' }),
            `PR-${numero || id} ya lo imprimió TarjetasApp: PrintLayout no lo arma. Si hay que hacerlo de nuevo, "Volver a armar" en Pedidos.`);
        }
        continue;
      }
      if (!catalogo) {
        try {
          catalogo = await supabase.listCatalogoTarjetas(cfg);
        } catch (err) {
          falloDeVuelta('tarjetas', 'el catálogo de papeles (tarjetas_web)', err);
          return { ok: false, found, pending: orders.length, error: err.message };
        }
        vueltaOk('tarjetas', 'el catálogo de papeles (tarjetas_web)');
      }
      try {
        if (await processTarjetaOrder(cfg, order, catalogo, manual)) found += 1;
      } catch (err) {
        recordFailure('tarjetas', id, numero, err.code ? `[${err.code}] ${err.message}` : err.message);
        log(`Error preparando el pedido de tarjetas ${numero || id}: ${err.code ? `[${err.code}] ` : ''}${err.message}`, 'error');
      }
    }
    if (found > 0) log(`${found} pedido(s) de tarjetas a procesar.`);
    return { ok: true, found, pending: orders.length };
  } catch (err) {
    log(`Error consultando pedidos de tarjetas: ${err.message}`, 'error');
    return { ok: false, error: err.message };
  } finally {
    busyTarjetas = false;
  }
}

// Recursos de la web para dibujar las tarjetas (fuentes, fondos, plantillas),
// con caché en disco. Ver tarjetas-assets.cjs.
let assetsTarjetas = null;
async function tarjetasAsset(rel) {
  if (!assetsTarjetas) {
    const { net } = require('electron');
    assetsTarjetas = crearAssets({
      cacheDir: path.join(app.getPath('userData'), 'tarjetas-assets'),
      // Con tiempo máximo (si la web no contesta, se usa la copia guardada).
      fetch: (url, opts) => (typeof supabase.fetchConTiempo === 'function'
        ? supabase.fetchConTiempo(url, opts, 60 * 1000)
        : net.fetch(url, opts)),
      userAgent: supabase.SERVER_UA || 'PrintLayout',
      log,
    });
  }
  const r = await assetsTarjetas.get(rel);
  return r.ok ? { ok: true, bytes: r.bytes, origen: r.origen } : r;
}

// Letras del texto debajo de la foto, con copia local. Ver fuentes-fotos.cjs.
let letrasFotos = null;
function letras() {
  if (!letrasFotos) {
    letrasFotos = crearFuentesFotos({
      dir: path.join(app.getPath('userData'), 'fuentes-fotos'),
      listar: () => supabase.listFuentesFotos(getConfig()),
      fetch: (url, opts) => supabase.fetchConTiempo(url, opts, 60 * 1000),
      userAgent: supabase.SERVER_UA || 'PrintLayout',
      log,
    });
  }
  return letrasFotos;
}
const fuenteFoto = (id) => letras().get(id);

// Una vez por hora: guarda las letras nuevas que haya en la web, para tenerlas
// aunque después las apaguen. Si falla no frena nada (se vuelve a probar, y cada
// pedido busca la suya igual).
const LETRAS_CADA_MS = 60 * 60 * 1000;
let letrasVistas = 0;
async function sincronizarLetras() {
  if (typeof supabase.listFuentesFotos !== 'function' || Date.now() - letrasVistas < LETRAS_CADA_MS) return;
  letrasVistas = Date.now();
  try {
    const r = await letras().sincronizar();
    if (r.nuevas.length) log(`Letras para el texto de las fotos guardadas en esta PC: ${r.nuevas.join(', ')}.`);
    for (const e of r.fallidas) log(`Letras de las fotos: ${e}.`, 'warn');
  } catch (err) {
    log(`No se pudo leer la lista de letras para las fotos (${err.message}).`, 'warn');
  }
}

// Barrido de RETENCIÓN (ORDEN 2). Dos partes:
//  1) Bucket: borra los objetos de los pedidos procesados hace más de
//     `retentionDays` (según el ledger). Si el borrado falla, la entrada queda
//     para el próximo barrido (no se pierde).
//  2) Temporal: borra del disco cualquier carpeta de pedido más vieja que el
//     corte (por mtime) —incluye pedidos interrumpidos o a medio bajar—, salvo
//     las que están EN VUELO ahora mismo.
// `now` se puede pasar (tests). "N días" = se borra lo que tiene N días o más:
// con 0, todo lo que ya está hecho (incluido lo de este mismo milisegundo).
async function retentionSweep(cfgArg, { now = Date.now() } = {}) {
  const c = cfgArg || getConfig();
  if (!configStore.isLaRecta(c)) return;
  const days = Number.isFinite(c.retentionDays) ? c.retentionDays : 7;
  const cutoff = now - days * 24 * 60 * 60 * 1000;

  // 1) Bucket (ledger de pedidos procesados).
  const canBucket = !!(c.supabaseUrl && c.serviceKey);
  const ledger = retention.load();
  if (ledger.length) {
    const deleted = new Set(); // `${kind}:${id}` de los que se borraron OK
    let borrados = 0;
    for (const e of ledger) {
      if ((Number(e.processedAt) || 0) > cutoff) continue; // todavía en la ventana de gracia
      if (!canBucket) continue;
      try {
        if (e.paths && e.paths.length) {
          if (e.kind === 'dobble') await supabase.removeDobbleObjects(c, e.paths);
          else await supabase.removeObjects(c, e.paths);
        }
        deleted.add(`${e.kind}:${e.id}`);
        borrados += 1;
      } catch (err) {
        log(`Retención: no se pudo borrar del bucket el pedido ${e.numero || e.id}: ${err.message}. Se reintenta.`, 'warn');
        // No se borró → no lo marcamos borrado → queda en el ledger para reintentar.
      }
    }
    if (deleted.size) {
      // Re-leer el ledger: durante los `await` de arriba un orderBuilt pudo
      // ENCOLAR un pedido nuevo (load+push+save). Si guardáramos la lista vieja
      // filtrada, pisaríamos esa entrada nueva y ese pedido nunca se limpiaría.
      // Releemos y sacamos SOLO las entradas que efectivamente borramos.
      const fresh = retention.load();
      const next = fresh.filter((e) => !deleted.has(`${e.kind}:${e.id}`));
      retention.save(next);
    }
    if (borrados > 0) {
      log(`Retención: ${borrados} pedido(s) borrado(s) del bucket (procesados hace > ${days} día/s).`);
    }
  }

  // 2) Temporal (fotos: <root>/<id>; busca2: <root>/dobble/<id>).
  try {
    const root = tmpRoot(c);
    const dirs = [];
    const pushChildren = (base, isDobbleParent) => {
      let entries = [];
      try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch (_) { return; }
      for (const d of entries) {
        if (!d.isDirectory()) continue;
        const full = path.join(base, d.name);
        if (isDobbleParent) { dirs.push(full); continue; }
        if (d.name === 'dobble' || d.name === 'tarjetas') { pushChildren(full, true); continue; }
        dirs.push(full);
      }
    };
    pushChildren(root, false);
    const enVuelo = [...inFlight.values(), ...inFlightDobble.values(), ...inFlightTarjetas.values(), ...sinMarcar.values()]
      .map((e) => e.tmpDir && path.resolve(e.tmpDir))
      .filter(Boolean);
    let limpiadas = 0;
    for (const dir of dirs) {
      let mtime = 0;
      try { mtime = fs.statSync(dir).mtimeMs; } catch (_) { continue; }
      // mtimeMs trae fracción de milisegundo y Date.now() no: una carpeta escrita
      // en este mismo milisegundo daba "más nueva que ahora" y no se borraba
      // con 0 días. Se compara en milisegundos enteros.
      if (Math.floor(mtime) > cutoff) continue;
      if (enVuelo.includes(path.resolve(dir))) continue; // no tocar lo que está en vuelo
      try { fs.rmSync(dir, { recursive: true, force: true }); limpiadas += 1; } catch (_) { /* ignore */ }
    }
    if (limpiadas > 0) log(`Retención: ${limpiadas} carpeta(s) temporal(es) vieja(s) borrada(s).`);
  } catch (_) { /* best-effort */ }
}

// Un ciclo completo: fotos + Dobble + Rótulos (cada uno gateado por su propio
// flag). Es lo que dispara el timer y el botón "Buscar ahora".
async function pollBoth(manual = false) {
  const photos = await tick(manual).catch((e) => ({ ok: false, error: e.message }));
  const dobble = await tickDobble(manual).catch((e) => ({ ok: false, error: e.message }));
  const rotulos = await tickRotulos(manual).catch((e) => ({ ok: false, error: e.message }));
  const tarjetasR = await tickTarjetas(manual).catch((e) => ({ ok: false, error: e.message }));
  // Barrido de retención al final de cada ciclo (best-effort: no debe tumbar el poll).
  await retentionSweep().catch((e) => log(`Retención: error en el barrido: ${e.message}`, 'warn'));
  // Al final de cada vuelta, el panel recibe la lista de errores al día (si se
  // abrió el panel después de un error, igual lo ve).
  emitErrored();
  return {
    ok: photos.ok || dobble.ok || rotulos.ok || tarjetasR.ok,
    found: (photos.found || 0) + (dobble.found || 0) + (rotulos.found || 0) + (tarjetasR.found || 0),
    photos,
    dobble,
    rotulos,
    tarjetas: tarjetasR,
  };
}

// Un ciclo de poll. `manual` ignora el flag activo (botón "Buscar ahora").
async function tick(manual = false) {
  if (busy) return { ok: false, error: 'Ya hay un ciclo en curso.' };
  const cfg = getConfig();
  // Solo la PC de La Recta baja pedidos (clave + flag presentes).
  if (!configStore.isLaRecta(cfg)) {
    return { ok: false, error: 'Esta PC no está en modo La Recta.' };
  }
  if (!manual && !cfg.activo) return { ok: false, error: 'Servicio en pausa.' };
  if (!cfg.supabaseUrl || !cfg.serviceKey) {
    log('Falta URL o service key.', 'warn');
    return { ok: false, error: 'Falta URL o service key.' };
  }

  busy = true;
  status({ activo: cfg.activo, pollSeconds: cfg.pollSeconds });
  let found = 0;
  try {
    let orders;
    try {
      orders = await supabase.listPendingOrders(cfg);
    } catch (err) {
      falloDeVuelta('fotos', 'la lista de pedidos de fotos', err);
      return { ok: false, error: err.message };
    }
    vueltaOk('fotos', 'la lista de pedidos de fotos');
    olvidarLosQueYaNoVienen('fotos', orders);
    sincronizarLetras().catch(() => {}); // aparte: no frena la vuelta
    const now = Date.now();
    for (const order of orders) {
      const id = String(order.id);
      if (shouldSkip('fotos', id, now)) continue; // en error o esperando backoff
      if (ocupado('fotos', id)) continue; // su marca en la web está en vuelo
      // Ya armado pero sin marcar en la web: solo se reintenta marcar (no se
      // vuelven a bajar las fotos ni a armar las hojas).
      if (await remarcarSiFalta('fotos', id)) continue;
      if (sigueEnVuelo('fotos', id, inFlight.get(id), now)) continue; // ya en vuelo
      // Tope de pedidos armándose a la vez: este espera (sin bajar nada) y sale
      // apenas termine el que se está armando.
      if (!hayLugar('fotos', manual)) continue;
      if (!(await tomarSiCorresponde(cfg, 'fotos', id, order.numero_presupuesto))) continue; // lo tiene otra PC
      found += 1;
      try {
        await processOrder(cfg, order);
      } catch (err) {
        recordFailure('fotos', id, order.numero_presupuesto, err.message);
        log(`Error bajando el pedido ${order.numero_presupuesto || id}: ${err.message}`, 'error');
      }
    }
    if (orders.length === 0) log('Sin pedidos pendientes.');
    return { ok: true, found, pending: orders.length };
  } catch (err) {
    log(`Error consultando pedidos: ${err.message}`, 'error');
    return { ok: false, error: err.message };
  } finally {
    busy = false;
    status({ activo: cfg.activo, pollSeconds: cfg.pollSeconds, lastRun: new Date().toISOString() });
  }
}

function reschedule(cfg) {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  const c = cfg || getConfig();
  const laRecta = configStore.isLaRecta(c);
  status({ activo: c.activo, pollSeconds: c.pollSeconds, laRecta });
  if (!laRecta) {
    // Sin modo La Recta el servicio queda completamente inerte.
    return;
  }
  if (!c.activo) {
    log('Servicio en pausa.');
    return;
  }
  log(`Servicio activo (cada ${c.pollSeconds}s).`);
  setTimeout(() => { pollBoth(false).catch(() => {}); }, INITIAL_DELAY_MS);
  timer = setInterval(() => { pollBoth(false).catch(() => {}); }, c.pollSeconds * 1000);
}

function start(browserWin) {
  win = browserWin;
  // Recarga (o caída) de la pantalla: lo que estaba armando se perdió.
  try {
    const wc = browserWin && browserWin.webContents;
    if (wc && typeof wc.on === 'function') {
      wc.on('did-navigate', () => pantallaRecargada());
      wc.on('render-process-gone', () => pantallaRecargada());
    }
  } catch (_) { /* sin ventana real (tests) */ }
  // Pedidos armados que quedaron sin marcar antes de cerrar la app: la primera
  // vuelta intenta marcarlos (no los rearma).
  cargarSinMarcar();
  const cfg = getConfig();
  status({ activo: cfg.activo, pollSeconds: cfg.pollSeconds });
  emitErrored();
  reschedule(cfg);
}

async function pollNow() {
  // "Buscar ahora" = reintento manual: limpia backoff/errores para que los
  // pedidos que estaban esperando o "en error" se reintenten en el acto.
  resetAttempts();
  return pollBoth(true);
}

async function testConnection() {
  const cfg = getConfig();
  if (!cfg.supabaseUrl || !cfg.serviceKey) {
    return { ok: false, error: 'Falta URL o service key.' };
  }
  try {
    const orders = await supabase.listPendingOrders(cfg, { limit: 1 });
    return { ok: true, pending: orders.length };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Lee los bytes de una foto ya descargada (para que el renderer la procese).
// Valida que el path esté dentro de la carpeta temporal (no leer cualquier
// archivo del disco desde el renderer).
async function readFile(localPath) {
  try {
    if (!localPath) return null;
    const root = path.resolve(tmpRoot(getConfig()));
    const resolved = path.resolve(localPath);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      log(`readFile rechazado (fuera de temp): ${localPath}`, 'warn');
      return null;
    }
    if (!fs.existsSync(resolved)) return null;
    return fs.readFileSync(resolved); // Buffer → Uint8Array en el renderer
  } catch (err) {
    log(`readFile error: ${err.message}`, 'error');
    return null;
  }
}

// El renderer confirma el resultado del armado:
//   { id, ok: true }  → marcar procesado (fotos retenidas N días en el bucket).
//   { id, ok: false } → no marcar (se reintenta), liberar el in-flight.
// Si las hojas quedaron hechas pero la web no deja marcarlo → { ok: false,
// code: 'MARCAR_FALLO' } y la vuelta siguiente solo reintenta marcar.
async function orderBuilt(payload) {
  const id = payload && payload.id != null ? String(payload.id) : null;
  if (!id) return { ok: false, error: 'Falta id.' };
  const entry = inFlight.get(id);

  if (payload.ok === false) {
    inFlight.delete(id);
    lugarLibre('fotos');
    recordFailure('fotos', id, entry?.numero, payload.error || 'sin detalle');
    log(`El armado del pedido ${entry?.numero || id} falló: ${payload.error || 'sin detalle'}. `
      + 'Las fotos siguen en el bucket (se reintenta).', 'error');
    return { ok: true };
  }

  const cfg = getConfig();
  // Fotos retenidas N días antes de borrar del bucket (retener: true). El
  // in-flight se libera recién cuando la marca resolvió (bien o mal): mientras
  // tanto el poll no lo vuelve a mandar a armar.
  const r = await marcarProcesado('fotos', id, {
    numero: entry?.numero, paths: entry?.paths, tmpDir: entry?.tmpDir, retener: true,
  });
  inFlight.delete(id);
  lugarLibre('fotos');
  if (!r.ok) {
    log(`Pedido ${entry?.numero || id}: hojas armadas pero no se pudo marcar procesado en la web (${r.error}). `
      + 'Se reintenta marcar, sin volver a armar.', 'error');
    return r;
  }
  const b = payload.built;
  const d = payload.delivered;
  const nums = (b != null && d != null)
    ? ` (${d}/${b} hoja(s) entregada(s)${payload.skippedCount ? `, ${payload.skippedCount} salteada(s)` : ''})`
    : '';
  log(`Pedido ${entry?.numero || id} procesado${nums}. Fotos retenidas ${cfg.retentionDays} día(s) antes de borrar del bucket.`);
  return { ok: true };
}

// El renderer confirma el resultado del armado del pedido Dobble:
//   { id, ok: true }  → marcar procesado (receta/caja retenidas N días).
//   { id, ok: false } → no marcar (se reintenta), liberar el in-flight.
// Si el PDF quedó hecho pero la web no deja marcarlo → { ok: false, code:
// 'MARCAR_FALLO' } y la vuelta siguiente solo reintenta marcar.
async function dobbleOrderBuilt(payload) {
  const id = payload && payload.id != null ? String(payload.id) : null;
  if (!id) return { ok: false, error: 'Falta id.' };
  const entry = inFlightDobble.get(id);

  if (payload.ok === false) {
    inFlightDobble.delete(id);
    lugarLibre('dobble');
    recordFailure('dobble', id, entry?.numero, payload.error || 'sin detalle');
    log(`El armado del pedido busca2 ${entry?.numero || id} falló: ${payload.error || 'sin detalle'}. `
      + 'La receta sigue en el bucket (se reintenta).', 'error');
    return { ok: true };
  }

  const cfg = getConfig();
  const r = await marcarProcesado('dobble', id, {
    numero: entry?.numero, paths: entry?.paths, tmpDir: entry?.tmpDir, retener: true,
  });
  inFlightDobble.delete(id); // recién ahora: la marca ya resolvió
  lugarLibre('dobble');
  if (!r.ok) {
    log(`Pedido busca2 ${entry?.numero || id}: PDF armado pero no se pudo marcar procesado en la web (${r.error}). `
      + 'Se reintenta marcar, sin volver a armar.', 'error');
    return r;
  }
  const nums = (payload.pages != null && payload.expectedPages != null)
    ? ` (${payload.pages}/${payload.expectedPages} pág.)`
    : '';
  log(`Pedido busca2 ${entry?.numero || id} procesado${nums}. Receta retenida ${cfg.retentionDays} día(s) antes de borrar del bucket.`);
  return { ok: true };
}

// El renderer confirma el resultado del armado del pedido de Rótulos:
//   { id, ok: true }  → marcar procesado (no hay bucket ni temp que limpiar).
//   { id, ok: false } → no marcar (se reintenta con backoff), liberar in-flight.
// Si el PDF quedó guardado pero la web no deja marcarlo → { ok: false, code:
// 'MARCAR_FALLO' } y la vuelta siguiente solo reintenta marcar.
async function rotuloOrderBuilt(payload) {
  const id = payload && payload.id != null ? String(payload.id) : null;
  if (!id) return { ok: false, error: 'Falta id.' };
  const entry = inFlightRotulos.get(id);

  if (payload.ok === false) {
    inFlightRotulos.delete(id);
    lugarLibre('rotulos');
    recordFailure('rotulos', id, entry?.numero, payload.error || 'sin detalle', { avisar: false });
    log(`El armado del pedido de rótulos ${entry?.numero || id} falló: ${payload.error || 'sin detalle'}.`, 'error');
    return { ok: true };
  }

  // Rótulos no baja nada del bucket (receta inline) → no hay original que retener.
  const r = await marcarProcesado('rotulos', id, { numero: entry?.numero });
  inFlightRotulos.delete(id); // recién ahora: la marca ya resolvió
  lugarLibre('rotulos');
  if (!r.ok) {
    log(`Pedido de rótulos ${entry?.numero || id}: PDF armado pero no se pudo marcar procesado en la web (${r.error}). `
      + 'Se reintenta marcar, sin volver a armar.', 'error');
    return r;
  }
  log(`Pedido de rótulos ${entry?.numero || id} procesado (1 PDF entregado).`);
  return { ok: true };
}

// El renderer confirma el armado de un pedido de TARJETAS:
//   { id, ok: true, hojas }  → marcar procesado_printlayout (nunca `impreso`).
//   { id, ok: false, error } → no marcar (se reintenta con backoff).
async function tarjetaOrderBuilt(payload) {
  const id = payload && payload.id != null ? String(payload.id) : null;
  if (!id) return { ok: false, error: 'Falta id.' };
  const entry = inFlightTarjetas.get(id);

  if (payload.ok === false) {
    inFlightTarjetas.delete(id);
    lugarLibre('tarjetas');
    recordFailure('tarjetas', id, entry?.numero, payload.error || 'sin detalle', { avisar: false });
    log(`El armado del pedido de tarjetas ${entry?.numero || id} falló: ${payload.error || 'sin detalle'}.`, 'error');
    return { ok: true };
  }

  const r = await marcarProcesado('tarjetas', id, { numero: entry?.numero, tmpDir: entry?.tmpDir });
  inFlightTarjetas.delete(id); // recién ahora: la marca ya resolvió
  lugarLibre('tarjetas');
  if (!r.ok) {
    log(`Pedido de tarjetas ${entry?.numero || id}: PDF armado pero no se pudo marcar procesado en la web (${r.error}). `
      + 'Se reintenta marcar, sin volver a armar.', 'error');
    return r;
  }
  log(`Pedido de tarjetas ${entry?.numero || id} procesado (${payload.hojas != null ? `${payload.hojas} hoja/s, ` : ''}1 PDF entregado).`);
  return { ok: true };
}

// Publica/quita el catálogo de planchas oficiales (solo modo La Recta).
async function publishCatalog(rows) {
  const cfg = getConfig();
  if (!configStore.isLaRecta(cfg)) return { ok: false, error: 'Esta PC no está en modo La Recta.' };
  try {
    const r = await supabase.upsertCatalog(cfg, rows);
    log(`Catálogo publicado (${Array.isArray(rows) ? rows.length : 0} fila/s).`);
    // Sin las columnas, la web no puede ofrecer el texto debajo de la foto.
    const aviso = r?.sinZonaTexto
      ? 'Falta correr en Supabase el SQL fuentes-fotos.sql de la web: se publicó todo menos la zona del texto debajo de la foto.'
      : null;
    if (aviso) log(aviso, 'warn');
    return { ok: true, count: Array.isArray(rows) ? rows.length : 0, aviso };
  } catch (err) {
    log(`Error publicando catálogo: ${err.message}`, 'error');
    return { ok: false, error: err.message };
  }
}

async function publishConfig(clave, valor) {
  const cfg = getConfig();
  if (!configStore.isLaRecta(cfg)) return { ok: false, error: 'Esta PC no está en modo La Recta.' };
  try {
    await supabase.upsertConfig(cfg, clave, valor);
    log(`Config publicada: ${clave}.`);
    return { ok: true };
  } catch (err) {
    log(`Error publicando config ${clave}: ${err.message}`, 'error');
    return { ok: false, error: err.message };
  }
}

module.exports = {
  start,
  getConfig,
  setConfig,
  setActive,
  isLaRecta,
  pollNow,
  testConnection,
  readFile,
  orderBuilt,
  dobbleOrderBuilt,
  rotuloOrderBuilt,
  tarjetaOrderBuilt,
  tarjetasAsset,
  fuenteFoto,
  getErrored,
  resolverAMano,
  tarjetasYaImpresas,
  marcarTarjetasYaImpresas,
  volverAArmar,
  tarjetasArmadas,
  pantallaRecargada,
  pedidoRecibido,
  pantallaEscucha,
  // Solo para los tests: achicar el tope de las marcas y las esperas.
  __setMarcaTiempoMs: (ms) => { MARCA_TIEMPO_MS = ms; },
  // Solo para los tests: cambiar el tope de pedidos armándose a la vez.
  __setTope: (topes = {}) => { Object.assign(TOPE_EN_VUELO, topes); },
  __setEsperas: ({ enError, lento } = {}) => {
    if (enError != null) REINTENTO_EN_ERROR_MS = enError;
    if (lento != null) LENTO_MS = lento;
  },
  retentionSweep,
  publishCatalog,
  publishConfig,
  // Una vuelta AUTOMÁTICA (la del timer, sin limpiar los reintentos como hace
  // "Buscar ahora"). La usan los tests.
  pollCycle: () => pollBoth(false),
};
