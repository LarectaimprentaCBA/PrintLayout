// DÓNDE VIVE LA GALERÍA DE SELLOS y cómo la usan varias PC a la vez.
//
// Con carpeta compartida de rótulos (…\Clientes\Rotulos) la de sellos es su hermana
// (…\Clientes\Sellos); si no hay, es la de esta PC (userData/sellos).
//
// - `galeria.json` se escribe al final de crearla. Si está, las tres listas tienen que
//   estar: que falte una es un problema, no "una galería vacía".
// - Cada PC recuerda (memoria) que ya la vio: si desaparece, no se crea otra vacía.
// - Todo lo que escribe pasa por un candado y vuelve a leer las listas adentro. Publicar
//   tiene su propio candado, para no frenar a quien edita.
// - Lo que esta PC tenía cargado sin compartir se lleva una vez, sin pisar nada.
const fs = require('node:fs');
const path = require('node:path');
const { crearCatalogo, LISTAS } = require('./catalogo.cjs');
const { tomar } = require('../candado.cjs');
const { respaldar, hayDeHoy } = require('./respaldos.cjs');
const { leerJson, escribirJson } = require('../json-safe.cjs');

const MARCA = 'galeria.json';
const RED_MS = 8000;

const aviso = (texto) => Object.assign(new Error(texto), { claro: true });

/** Los errores de disco o de red, dichos en castellano. */
function enCastellano(e, base) {
  if (!e || e.claro || !(e.code && e.syscall)) return e;
  if (e.code === 'ENOSPC') return aviso('No queda lugar en el disco: no se guardó el cambio.');
  if (['EPERM', 'EACCES', 'EBUSY', 'EROFS'].includes(e.code)) return aviso(`Windows no dejó tocar un archivo de ${base} (en uso o sin permiso): no se guardó el cambio. Probá de nuevo.`);
  return aviso(`La carpeta de sellos dejó de responder (${base}): lo que estabas haciendo no se terminó. Revisá la red y probá de nuevo.`);
}

function ubicar(rotulosCompartida, localBase) {
  if (!rotulosCompartida) return { base: localBase, compartida: false };
  const rotulos = path.resolve(rotulosCompartida); const padre = path.dirname(rotulos);
  if (padre === rotulos) throw aviso(`La carpeta compartida de rótulos (${rotulos}) es la raíz del recurso compartido: al lado no entra la de sellos. Compartí la carpeta que la contiene.`);
  return { base: path.join(padre, 'Sellos'), compartida: true, rotulos };
}

async function responde(dir, ms) {
  let reloj;
  const limite = new Promise((_, no) => { reloj = setTimeout(() => no(new Error('tiempo')), ms); });
  try { return (await Promise.race([fs.promises.stat(dir), limite])).isDirectory(); } catch (_) { return false; } finally { clearTimeout(reloj); }
}

const huellaDeListas = (base) => LISTAS.map((f) => { try { const s = fs.statSync(path.join(base, f)); return `${s.size}-${Math.round(s.mtimeMs)}`; } catch (_) { return '-'; } }).join('|');

/**
 * `rotulosCompartida()` → la carpeta compartida de rótulos ('' si no hay)
 * `localBase` = userData/sellos · `memoria` = json de esta PC con lo que ya vio
 */
function crearCarpeta({ rotulosCompartida, localBase, memoria, pc, redMs = RED_MS, candado = {} }) {
  const recordar = () => { const r = leerJson(memoria, { validar: (x) => !!x && typeof x === 'object', etiqueta: 'sellos-memoria' }); return r.datos || {}; };
  const donde = () => ubicar(rotulosCompartida(), localBase);
  const misma = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

  async function conCandado(base, nombre, opciones, cartel, fn) {
    let c;
    try { c = await tomar(base, nombre, { ...(pc ? { pc } : {}), ...opciones, ...candado }); } catch (e) {
      if (e.code === 'OCUPADO') throw aviso(cartel(e.quien));
      throw enCastellano(e, base);
    }
    try { return await fn(c); } catch (e) {
      if (e.code === 'PERDIDO') throw aviso('Otra PC tomó la galería de sellos mientras tanto: no se guardó el cambio. Probá de nuevo.');
      throw enCastellano(e, base);
    } finally { c.soltar(); }
  }
  const guardando = (base, fn) => conCandado(base, '.guardando', {}, (q) => `${q} está guardando en la galería de sellos. Probá de nuevo en un momento.`, fn);

  /** La galería lista para leer. Si no se puede llegar a ella, lanza el motivo. → { cat, base, compartida, traido } */
  async function abrir() {
    const d = donde();
    if (d.compartida && !await responde(d.rotulos, redMs)) throw aviso(`La carpeta compartida no responde (${path.dirname(d.rotulos)}). Hasta que vuelva no se puede ver, cambiar ni publicar la galería de sellos. No se perdió nada.`);
    const marca = path.join(d.base, MARCA); const m = recordar();
    const vistas = Array.isArray(m.vistas) ? m.vistas : [];
    const yaVista = vistas.some((v) => misma(v, d.base));
    let traido = null;
    if (!fs.existsSync(marca)) {
      if (yaVista) throw aviso(`La galería de sellos no está en ${d.base}, y antes estaba. No se creó otra vacía. Fijate si movieron la carpeta o le cambiaron el nombre.`);
      try { fs.mkdirSync(d.base, { recursive: true }); } catch (e) { throw enCastellano(e, d.base); }
      await guardando(d.base, (c) => {
        if (fs.existsSync(marca)) return; // la creó otra PC recién
        if (d.compartida) traido = llevarEntera(d.base, c.pulso);
        crearCatalogo(d.base, { pulso: c.pulso }).iniciar();
        escribirJson(marca, { creada: new Date().toISOString() }, { etiqueta: 'sellos-galeria' });
      });
    }
    if (d.compartida && hayLocal() && m.llevado !== huellaDeListas(localBase)
      && (traido || !crearCatalogo(d.base, { exigir: true }).listasDeCopia().length)) { // con una lista dañada se suma después, cuando esté confirmada
      if (!traido) traido = await guardando(d.base, (c) => sumar(d.base, c.pulso));
      m.llevado = huellaDeListas(localBase);
    }
    if (!yaVista || traido) escribirJson(memoria, { ...m, vistas: yaVista ? vistas : [...vistas, d.base] }, { etiqueta: 'sellos-memoria' });
    return { cat: crearCatalogo(d.base, { exigir: true }), base: d.base, compartida: d.compartida, traido };
  }

  const hayLocal = () => LISTAS.some((f) => fs.existsSync(path.join(localBase, f)));

  // La compartida es nueva: va todo lo de esta PC, tal cual. Los archivos antes que las listas.
  function llevarEntera(base, pulso) {
    if (!hayLocal() || misma(localBase, base)) return null;
    const local = crearCatalogo(localBase); const cuantos = { dibujos: local.listar().length, tipografias: local.tipografias().length, sugeridos: local.sugeridos().length };
    for (const sub of ['dibujos', 'tipografias']) {
      const de = path.join(localBase, sub); if (!fs.existsSync(de)) continue;
      fs.mkdirSync(path.join(base, sub), { recursive: true });
      for (const f of fs.readdirSync(de)) { if (/\.tmp$/.test(f)) continue; pulso(); fs.copyFileSync(path.join(de, f), path.join(base, sub, f)); }
    }
    for (const f of LISTAS) {
      const r = leerJson(path.join(localBase, f), { validar: Array.isArray });
      if (r.datos && !fs.existsSync(path.join(base, f))) { pulso(); escribirJson(path.join(base, f), r.datos, { espacios: 2 }); }
    }
    return cuantos;
  }

  // La compartida ya tenía cosas: sólo entra lo que no está. Lo que está queda como está.
  function sumar(base, pulso) {
    const cat = crearCatalogo(base, { exigir: true, pulso });
    respaldar(base, pulso);
    return cat.sumarDe(crearCatalogo(localBase));
  }

  /** Cambia algo: abre, toma el candado y le da a `fn` la galería. `respaldo` = copia antes, siempre (si no, una por día). */
  async function escribir(fn, { respaldo = false } = {}) {
    const a = await abrir();
    return guardando(a.base, async (c) => {
      if (respaldo || !hayDeHoy(a.base)) respaldar(a.base, c.pulso);
      return fn(crearCatalogo(a.base, { exigir: true, pulso: c.pulso }), a.base, c.pulso);
    });
  }

  /** Publicar: una PC por vez. Los demás pueden seguir editando. */
  async function publicando(fn) {
    const a = await abrir();
    return conCandado(a.base, '.publicando', { esperaMs: 1500 }, (q) => `${q} está publicando los sellos. Cuando termine, probá de nuevo.`, () => fn(a.cat));
  }

  return { abrir, escribir, publicando, donde };
}

module.exports = { crearCarpeta, ubicar, enCastellano };
