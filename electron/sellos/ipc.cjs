// Lo que la pantalla "Sellos escolares" le pide al proceso principal. Los archivos y la
// web se tocan acá; leer y medir los dibujos y las letras lo hace la pantalla (src/sellos).
// La clave de la web no sale nunca hacia la pantalla.
const fs = require('node:fs');
const path = require('node:path');
const { crearCarpeta, enCastellano } = require('./carpeta.cjs');
const { listarRespaldos, restaurar } = require('./respaldos.cjs');
const { cargarMotor } = require('./motor.cjs');
const nombresCsv = require('../nombres-csv.cjs');
const { hallazgosDeLicencia, avisoDeTipografia } = require('../licencia-fuente.cjs');
const { compararSellos, publicarSellos } = require('../intake/publicar-sellos.cjs');

const SVG_TOPE = 2 * 1024 * 1024; // lo que acepta la web por dibujo
const TTF_TOPE = 10 * 1024 * 1024;

function registrar({ ipcMain, dialog, ultimasCarpetas, supabase, ventana, rotulosCompartida, localBase, memoria, config, anotador }) {
  const carpeta = crearCarpeta({ rotulosCompartida, localBase, memoria });
  // Todo contesta { ok: true, ... } o { ok: false, error }.
  const atender = (canal, fn) => ipcMain.handle(`sellos:${canal}`, async (_evt, arg) => {
    try { return { ok: true, ...(await fn(arg ?? {})) }; } catch (err) {
      let base = ''; try { base = carpeta.donde().base; } catch (_) { /* el mensaje ya lo dice */ }
      return { ok: false, error: enCastellano(err, base).message };
    }
  });
  // Leer: la galería ya abierta. Cambiar: con el candado, para que dos PC no se pisen.
  const leyendo = (canal, fn) => atender(canal, async (arg) => fn(arg, (await carpeta.abrir()).cat));
  const cambiando = (canal, fn, opciones) => atender(canal, async (arg) => {
    const motor = await cargarMotor();
    return carpeta.escribir((c) => fn(arg, c, motor), opciones);
  });
  const conWeb = () => {
    const cfg = config();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) throw new Error('Configurá Supabase (URL + service key) en el panel de entrada de pedidos.');
    return cfg;
  };
  const estado = (c) => ({ dibujos: c.listar(), tipografias: c.tipografias(), sugeridos: c.sugeridos(), deCopia: c.listasDeCopia() });

  atender('estado', async () => {
    const a = await carpeta.abrir();
    return { ...estado(a.cat), base: a.base, compartida: a.compartida, traido: a.traido };
  });
  leyendo('svgs', async (_a, c) => {
    const svgs = {};
    for (const d of c.listar()) { try { svgs[d.id] = c.leerSvg(d); } catch (_) { svgs[d.id] = null; } }
    if (Object.values(svgs).includes(null)) await carpeta.abrir(); // ¿falta un archivo, o se fue la red?
    return { svgs };
  });
  leyendo('carpeta-elegir', async (_a, c) => {
    const r = await ultimasCarpetas.abrir(dialog, ventana(), 'carpeta-sellos', { title: 'Carpeta con los dibujos de sellos (.svg)', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
    const archivos = c.leerCarpeta(r.filePaths[0]);
    if (!archivos.length) throw new Error('En esa carpeta no hay ningún archivo .svg.');
    const x = c.comparar(archivos, SVG_TOPE);
    return { carpeta: r.filePaths[0], ...x, grandes: x.grandes.map((a) => a.archivo) };
  });
  cambiando('dibujos-aplicar', ({ entradas, apagar }, c) => ({ ...c.aplicar({ entradas, apagar }), estado: estado(c) }), { respaldo: true });
  cambiando('dibujo-editar', ({ id, cambios }, c) => { c.editar(String(id), cambios || {}); return estado(c); });
  atender('nombres-elegir', () => nombresCsv.elegirArchivo({ ultimasCarpetas, dialog, ventana: ventana(), clave: 'nombres-csv' }));
  // Uno a mano o muchos de una lista. De una lista, con respaldo antes.
  const nombrar = async ({ cambios }, c) => ({ ...c.nombrar(Array.isArray(cambios) ? cambios : [], await nombresCsv.cargarReglas()), ...estado(c) });
  atender('nombres-guardar', (cambios) => carpeta.escribir((c) => nombrar({ cambios }, c), { respaldo: Array.isArray(cambios) && cambios.length > 1 }));
  atender('tipografia-elegir', async () => {
    const r = await ultimasCarpetas.abrir(dialog, ventana(), 'tipografia', { title: 'Elegir tipografía (.ttf)', properties: ['openFile'], filters: [{ name: 'Tipografías .ttf', extensions: ['ttf'] }] });
    if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
    if (fs.statSync(r.filePaths[0]).size > TTF_TOPE) throw new Error('El archivo pesa más de 10 MB: la web no lo acepta.');
    return { nombre: path.basename(r.filePaths[0], path.extname(r.filePaths[0])), bytes: new Uint8Array(fs.readFileSync(r.filePaths[0])) };
  });
  atender('tipografia-aviso', ({ familia, bytes }) => ({ aviso: avisoDeTipografia(String(familia), hallazgosDeLicencia(bytes), 'de sellos') }));
  cambiando('tipografia-agregar', (t, c) => ({ tipografia: c.agregarTipografia(t), ...estado(c) }));
  cambiando('tipografia-editar', ({ id, cambios }, c) => { c.editarTipografia(String(id), cambios || {}); return estado(c); });
  leyendo('tipografia-leer', (id, c) => {
    const t = c.tipografias().find((x) => x.id === String(id));
    if (!t) throw new Error('esa tipografía ya no está');
    return { bytes: new Uint8Array(fs.readFileSync(c.rutaDeTipografia(t))) };
  });
  cambiando('sugerido-guardar', (s, c, motor) => ({ sugerido: c.guardarSugerido(s, motor), ...estado(c) }));
  cambiando('sugerido-borrar', (id, c) => { c.borrarSugerido(String(id)); return estado(c); });

  // Una lista dañada se lee de su copia anterior: quien la revisó la da por buena.
  cambiando('listas-confirmar', (_a, c) => { c.darPorBuenas(); return estado(c); });

  atender('respaldos', async () => ({ respaldos: listarRespaldos((await carpeta.abrir()).base) }));
  atender('respaldo-volver', (nombre) => carpeta.escribir((c, base, pulso) => {
    const r = restaurar(base, String(nombre), pulso);
    return { ...r, estado: estado(c) };
  }));

  // Con lo que hay ahora en la carpeta: otra PC pudo cambiar algo desde que se abrió la ventana.
  leyendo('web-comparar', async (_a, c) => ({ ...await compararSellos({ supabase, cfg: conWeb(), catalogo: c }), estado: estado(c) }));
  let publicando = false;
  atender('publicar', async ({ apagar, confirmaMuchos }) => {
    const cfg = conWeb();
    if (publicando) throw new Error('Ya se está publicando.');
    publicando = true;
    try {
      return await carpeta.publicando(async (c) => ({ resultado: await publicarSellos({ supabase, cfg, catalogo: c, anotador: anotador(), apagar: Array.isArray(apagar) ? apagar : [], confirmaMuchos: confirmaMuchos === true }) }));
    } finally { publicando = false; }
  });
}

module.exports = { registrar };
