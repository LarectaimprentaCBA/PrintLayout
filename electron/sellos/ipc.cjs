// Lo que la pantalla "Sellos escolares" le pide al proceso principal. Los archivos y la
// web se tocan acá; leer y medir los dibujos y las letras lo hace la pantalla (src/sellos).
// La clave de la web no sale nunca hacia la pantalla.
const fs = require('node:fs');
const path = require('node:path');
const { crearCatalogo } = require('./catalogo.cjs');
const { compararSellos, publicarSellos } = require('../intake/publicar-sellos.cjs');

const SVG_TOPE = 2 * 1024 * 1024; // lo que acepta la web por dibujo
const TTF_TOPE = 10 * 1024 * 1024;

function registrar({ ipcMain, dialog, ultimasCarpetas, supabase, ventana, base, config, anotador }) {
  const cat = () => crearCatalogo(base());
  // Todo contesta { ok: true, ... } o { ok: false, error }.
  const atender = (canal, fn) => ipcMain.handle(`sellos:${canal}`, async (_evt, arg) => {
    try { return { ok: true, ...(await fn(arg || {}, cat())) }; } catch (err) { return { ok: false, error: err.message }; }
  });
  const conWeb = () => {
    const cfg = config();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) throw new Error('Configurá Supabase (URL + service key) en el panel de entrada de pedidos.');
    return cfg;
  };
  const estado = (c) => ({ dibujos: c.listar(), tipografias: c.tipografias(), sugeridos: c.sugeridos() });

  atender('estado', (_a, c) => { c.iniciar(); return estado(c); });
  atender('svgs', (_a, c) => {
    const svgs = {};
    for (const d of c.listar()) { try { svgs[d.id] = c.leerSvg(d); } catch (_) { svgs[d.id] = null; } }
    return { svgs };
  });
  atender('carpeta-elegir', async (_a, c) => {
    const r = await ultimasCarpetas.abrir(dialog, ventana(), 'carpeta-sellos', { title: 'Carpeta con los dibujos de sellos (.svg)', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
    const archivos = c.leerCarpeta(r.filePaths[0]);
    if (!archivos.length) throw new Error('En esa carpeta no hay ningún archivo .svg.');
    const grandes = archivos.filter((a) => Buffer.byteLength(a.texto) > SVG_TOPE);
    return { carpeta: r.filePaths[0], ...c.comparar(archivos.filter((a) => !grandes.includes(a))), grandes: grandes.map((a) => a.archivo) };
  });
  atender('dibujos-aplicar', ({ entradas, apagar }, c) => ({ ...c.aplicar({ entradas, apagar }), estado: estado(c) }));
  atender('dibujo-editar', ({ id, cambios }, c) => { c.editar(String(id), cambios || {}); return estado(c); });
  atender('tipografia-elegir', async () => {
    const r = await ultimasCarpetas.abrir(dialog, ventana(), 'tipografia', { title: 'Elegir tipografía (.ttf)', properties: ['openFile'], filters: [{ name: 'Tipografías .ttf', extensions: ['ttf'] }] });
    if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
    if (fs.statSync(r.filePaths[0]).size > TTF_TOPE) throw new Error('El archivo pesa más de 10 MB: la web no lo acepta.');
    return { nombre: path.basename(r.filePaths[0], path.extname(r.filePaths[0])), bytes: new Uint8Array(fs.readFileSync(r.filePaths[0])) };
  });
  atender('tipografia-agregar', (t, c) => ({ tipografia: c.agregarTipografia(t), ...estado(c) }));
  atender('tipografia-editar', ({ id, cambios }, c) => { c.editarTipografia(String(id), cambios || {}); return estado(c); });
  atender('tipografia-leer', (id, c) => {
    const t = c.tipografias().find((x) => x.id === String(id));
    if (!t) throw new Error('esa tipografía ya no está');
    return { bytes: new Uint8Array(fs.readFileSync(c.rutaDeTipografia(t))) };
  });
  atender('sugerido-guardar', (s, c) => ({ sugerido: c.guardarSugerido(s), ...estado(c) }));
  atender('sugerido-borrar', (id, c) => { c.borrarSugerido(String(id)); return estado(c); });

  atender('web-comparar', async (_a, c) => compararSellos({ supabase, cfg: conWeb(), catalogo: c }));
  let publicando = false;
  atender('publicar', async ({ apagar, confirmaMuchos }, c) => {
    const cfg = conWeb();
    if (publicando) throw new Error('Ya se está publicando.');
    publicando = true;
    try {
      return { resultado: await publicarSellos({ supabase, cfg, catalogo: c, anotador: anotador(), apagar: Array.isArray(apagar) ? apagar : [], confirmaMuchos: confirmaMuchos === true }) };
    } finally { publicando = false; }
  });
}

module.exports = { registrar };
