// "Cargar carpeta" de Rótulos escolares: de la lista de archivos de una carpeta
// a los modelos guardados en el catálogo, pasando por la revisión del operador.
//
//   analizarCarpeta → un "item" por modelo, con el recuadro del nombre ya puesto
//                     en cada tamaño y la marca de si hay que mirarlo.
//   guardarLote     → guarda los modelos (copia de resguardo antes), y deja el
//                     catálogo ordenado por número.
//
// El modelo que ya estaba cargado y es el mismo dibujo conserva su identidad
// (su id): la web y los pedidos lo nombran por ese id. Y conserva lo que se le
// ajustó a mano: de la carpeta entra SOLO el dibujo. El recuadro del nombre, la
// marca "el arte ya trae el recuadro" y los tamaños que no vienen en la carpeta
// quedan como estaban. Si el dibujo cambió justo donde iba el nombre, se
// muestran los dos recuadros (el de antes y el detectado) y elige el operador.
//
// La parte de lienzo (prepararArte) llega por parámetro para poder probar esto
// con node.

import {
  CLAVES_TAMANO, TAMANOS, emparejarModelos, medirBajoCaja, cajaCaeBien,
} from './detectarRecuadro.js';
import { cubreDe, esObligatorio, esObligatorioSuelto, incluyeRecuadroDe, marcaDelModelo, marcasSegunBuscador } from './marcaRecuadro.js';
import { estaPendiente, mismaCaja } from './paraRevisar.js';
import { compararPlaca, cubreSugerido } from './placa.js';

const NOMBRE_TAMANO = { grande: 'grande', intermedio: 'mediano', chico: 'chico' };

// El "slot" de un tamaño dentro de un item: de dónde sale la imagen, cómo quedó
// y dónde va el nombre. `dataUrl` queda vacío hasta que haga falta (se vuelve a
// armar desde el archivo): 273 imágenes en memoria no hacen falta para revisar.
//
//   textBox / incluye   lo que se va a GUARDAR (recuadro y marca de este tamaño)
//   cubre               el fondo que tapa la franja pintada (§16.6), o null
//   cubreRehecho        la franja se corrió un poco: el fondo se rehizo ({ dudoso })
//   sinFranja           el modelo cargado traía la franja pintada y este dibujo ya no
//   detectado           lo que encontró el buscador en este arte
//   anterior            lo que tenía este tamaño en el modelo ya cargado (o null)
//   cambio              cuánto cambió el dibujo bajo el recuadro de antes
//   cambioDeDibujo      el dibujo cambió donde iba el nombre (o no se pudo comparar)
//   duda                hay que elegir entre el de antes y el detectado (porque
//                       cambió el dibujo, o porque el operador pidió "volver a detectar")
//   eleccion            'anterior' | 'detectado' | null (todavía no eligió)
//   aMano               el operador lo acomodó en el editor
function slotDe(p, archivo) {
  // (provisoria: la marca de cada tamaño se termina de decidir con los demás
  // tamaños del modelo a la vista → ponerMarcas)
  const incluye = p.tipo === 'recuadro';
  return {
    rel: archivo.rel,
    archivo: archivo.nombre,
    giro: p.giro,
    vertical: p.vertical || null,
    ext: p.ext,
    wPx: p.wPx,
    hPx: p.hPx,
    textBox: p.textBox,
    incluye,
    tipo: p.tipo,
    confianza: p.confianza,
    notas: p.notas || {},
    thumb: p.thumb || null,
    dataUrl: null,
    cubre: null,
    cubreSug: cubreSugerido(p.placa),
    fondoDudoso: !!p.placa?.motivos?.length,
    detectado: { textBox: p.textBox, incluye, cubre: null },
    anterior: null,
    cambio: null,
    cambioDeDibujo: false,
    duda: false,
    eleccion: null,
    aMano: false,
  };
}

// La marca "el arte ya trae el recuadro" de cada tamaño recién leído, con todos
// los tamaños del modelo a la vista (marcaRecuadro.js → marcasSegunBuscador).
function ponerMarcas(slots) {
  const tipos = {};
  for (const k of CLAVES_TAMANO) if (slots[k]) tipos[k] = slots[k].tipo || 'nada';
  const marcas = marcasSegunBuscador(tipos);
  for (const k of CLAVES_TAMANO) {
    const s = slots[k];
    if (!s) continue;
    s.incluye = !!marcas[k];
    s.cubre = s.incluye ? (s.cubreSug || null) : null;
    s.detectado = { textBox: s.detectado.textBox, incluye: !!marcas[k], cubre: s.cubre };
  }
}

// ¿El recuadro que se guarda en este tamaño es el que encontró el buscador?
export function usaDetectado(slot) {
  return !!slot && !slot.aMano && (!slot.anterior || slot.eleccion === 'detectado');
}

// Falta elegir entre el recuadro de antes y el detectado.
export function faltaElegir(slot) {
  return !!slot && !!slot.anterior && slot.duda && !slot.eleccion && !slot.aMano;
}

// Se tomó como el mismo modelo solo por el NÚMERO (el dibujo no lo confirma): la
// pantalla pregunta. Vale también después de contestar que no, para poder volver.
export function preguntaSiEsElMismo(item) {
  return !!(item.porNumero || item.unido);
}

// Por qué hay que mirar este modelo (lista vacía = quedó listo).
export function motivosDe(item) {
  const motivos = [];
  if (preguntaSiEsElMismo(item) && !item.respondido) motivos.push(`ya hay un modelo «${item.numero}» cargado: ¿es el mismo?`);
  const quedan = item.quedan || [];
  for (const k of CLAVES_TAMANO) {
    const s = item.slots?.[k];
    if (!s) {
      // El tamaño que no vino pero el modelo ya lo tenía se conserva: no falta.
      if (!quedan.includes(k)) motivos.push(`falta el ${NOMBRE_TAMANO[k]}`);
      continue;
    }
    if (s.notas?.rara) motivos.push(`el ${NOMBRE_TAMANO[k]} no tiene la forma del rótulo`);
    if (faltaElegir(s)) {
      motivos.push(s.cambioDeDibujo
        ? `${NOMBRE_TAMANO[k]}: el dibujo cambió donde iba el nombre, elegí qué recuadro queda`
        : `${NOMBRE_TAMANO[k]}: elegí qué recuadro queda (el de antes o el nuevo)`);
    }
    else if (usaDetectado(s) && s.confianza === 'baja') motivos.push(`${NOMBRE_TAMANO[k]}: no encontré un lugar claro para el nombre`);
  }
  return [...motivos, ...(item.fallas || [])];
}

// 'listo' | 'revisar' | 'fuera' (el operador eligió no cargarlo)
export function estadoDe(item) {
  if (!item.incluir) return 'fuera';
  if (item.revisado) return 'listo';
  return motivosDe(item).length === 0 ? 'listo' : 'revisar';
}

// Primero los que hay que mirar; dentro de cada grupo, por número.
export function ordenParaRevisar(items) {
  const peso = { revisar: 0, listo: 1, fuera: 2 };
  return [...items].sort((a, b) => (peso[estadoDe(a)] - peso[estadoDe(b)]) || (Number(a.numero) - Number(b.numero)));
}

// La marca de cada tamaño como va a quedar guardada (los que vienen en la
// carpeta y los que el modelo ya tenía y se conservan).
export function marcasDe(item) {
  const marcas = {};
  for (const k of CLAVES_TAMANO) {
    const s = item.slots?.[k];
    if (s) marcas[k] = !!s.incluye;
    else if ((item.quedan || []).includes(k)) marcas[k] = !!item.marcasQueQuedan?.[k];
  }
  return marcas;
}

// ¿Cambia de nombre? (es el dibujo de un modelo ya cargado con otro número)
export function cambiaDeNombre(item) {
  return !!item.idExistente && item.nombreAnterior != null && String(item.nombreAnterior).trim() !== String(item.numero).trim();
}

export function resumenLote(items) {
  const r = {
    total: items.length, listos: 0, revisar: 0, fuera: 0, yaCargados: 0, girados: [], conSangrado: 0,
    porElegir: 0, // tamaños donde el dibujo cambió bajo el recuadro de antes y falta elegir
    renombrados: [], // [{ de, a }] modelos ya cargados que pasan a llamarse con otro número
    porNumero: [], // números tomados como el mismo modelo solo por el número
    quedan: 0, // tamaños que no vienen en la carpeta y quedan como estaban
  };
  for (const it of items) {
    r[{ listo: 'listos', revisar: 'revisar', fuera: 'fuera' }[estadoDe(it)]] += 1;
    const slots = CLAVES_TAMANO.map((k) => it.slots[k]).filter(Boolean);
    if (slots.some((s) => s.notas?.girada)) r.girados.push(it.numero);
    if (slots.some((s) => s.notas?.sangrado)) r.conSangrado += 1;
    if (!it.idExistente) continue;
    r.yaCargados += 1;
    if (!it.incluir) continue;
    r.porElegir += slots.filter((s) => faltaElegir(s) && s.cambioDeDibujo).length;
    r.quedan += (it.quedan || []).length;
    if (it.porNumero) r.porNumero.push(it.numero);
    if (cambiaDeNombre(it)) r.renombrados.push({ de: String(it.nombreAnterior), a: it.numero });
  }
  return r;
}

// Lo que la pantalla dice arriba de la lista: qué se conserva y qué se cambia
// en los modelos que ya estaban. → renglones de texto.
export function lineasDeLoQueCambia(r) {
  const out = [];
  if (r.yaCargados > 0) {
    out.push(`${r.yaCargados === 1 ? '1 modelo ya estaba cargado' : `${r.yaCargados} modelos ya estaban cargados`} (${r.porNumero.length ? 'mismo dibujo o mismo número' : 'mismo dibujo'}). Se ${r.yaCargados === 1 ? 'le' : 'les'} cambia SOLO el dibujo: el recuadro del nombre, la marca «el arte ya trae el recuadro» y los tamaños que no vienen en la carpeta quedan como estaban. Antes se guarda una copia.`);
  }
  if (r.porNumero.length > 0) {
    out.push(`${r.porNumero.length === 1 ? `El ${r.porNumero[0]} se toma` : `${r.porNumero.join(', ')} se toman`} como el modelo que ya está cargado con ese número, aunque no pude confirmarlo por el dibujo. Si alguno es otro, decilo en su tarjeta.`);
  }
  if (r.porElegir > 0) {
    out.push(`En ${r.porElegir === 1 ? '1 tamaño' : `${r.porElegir} tamaños`} el dibujo cambió justo donde iba el nombre: ahí se ven los dos recuadros (el de antes en azul, el que encontré ahora en verde) y elegís cuál queda. Si no elegís, queda el de antes.`);
  }
  if (r.renombrados.length > 0) {
    const lista = r.renombrados.map((x) => `el «${x.de}» pasa a llamarse «${x.a}»`).join(', ');
    out.push(`${r.renombrados.length === 1 ? 'Un modelo cambia' : `${r.renombrados.length} modelos cambian`} de nombre porque es el mismo dibujo con otro número: ${lista}. Si no es el mismo, tocá “No es el mismo modelo” en su tarjeta.`);
  }
  return out;
}

// Los modelos ya cargados que no vienen en la carpeta.
export function sinParDe(items, modelosCargados = []) {
  const usados = new Set(items.map((i) => i.idExistente).filter(Boolean));
  return modelosCargados.filter((m) => !usados.has(m.id)).map((m) => ({ id: m.id, nombre: m.nombre }));
}

// Los números que quedarían repetidos en el catálogo si se guarda así: los que
// entran, más los ya cargados que se quedan. → ['24', '30']
export function numerosRepetidos(items, modelosCargados = [], borrarLosDemas = false) {
  const entran = items.filter((i) => i.incluir && CLAVES_TAMANO.some((k) => i.slots?.[k]));
  const cambian = new Set(entran.map((i) => i.idExistente).filter(Boolean));
  const deLaCarpeta = new Set(items.map((i) => i.idExistente).filter(Boolean));
  const quedan = modelosCargados.filter((m) => !cambian.has(m.id) && (!borrarLosDemas || deLaCarpeta.has(m.id)));
  const nuevos = new Set(entran.map((i) => String(i.numero).trim()));
  const cuenta = new Map();
  for (const n of [...entran.map((i) => i.numero), ...quedan.map((m) => m.nombre)]) {
    const k = String(n).trim();
    cuenta.set(k, (cuenta.get(k) || 0) + 1);
  }
  // Se nombran los de esta carpeta (un repetido de antes que no viene acá no es de esta carga).
  return [...nuevos].filter((n) => cuenta.get(n) > 1).sort((a, b) => Number(a) - Number(b));
}

// Elegir, en un tamaño, entre el recuadro de antes y el detectado. → item nuevo.
export function elegirRecuadro(item, key, cual) {
  const s = item.slots?.[key];
  if (!s || !s.anterior || (cual !== 'anterior' && cual !== 'detectado')) return item;
  const de = cual === 'anterior' ? s.anterior : s.detectado;
  return {
    ...item,
    slots: { ...item.slots, [key]: { ...s, eleccion: cual, textBox: de.textBox, incluye: !!de.incluye && !s.obligatorio, cubre: de.cubre || null, aMano: false } },
  };
}

// "Volver a detectar": en todos los tamaños que tenían recuadro se muestran los
// dos (el de antes y el detectado) para elegir. Hasta que elija, queda el de antes.
export function pedirElegir(item) {
  const slots = { ...item.slots };
  let alguno = false;
  for (const k of CLAVES_TAMANO) {
    const s = slots[k];
    if (!s || !s.anterior) continue;
    slots[k] = { ...s, duda: true, eleccion: null, aMano: false, textBox: s.anterior.textBox, incluye: !!s.anterior.incluye, cubre: s.anterior.cubre || null };
    alguno = true;
  }
  return alguno ? { ...item, slots, revisado: false } : item;
}

// "No es el mismo modelo": se carga como modelo nuevo, con lo que encontró el
// buscador; el que ya estaba queda como uno de los que no vienen en la carpeta.
export function separarDelCargado(item) {
  if (!item.idExistente) return item;
  const slots = { ...item.slots };
  for (const k of CLAVES_TAMANO) {
    const s = slots[k];
    if (!s) continue;
    slots[k] = { ...s, anterior: null, cambio: null, cambioDeDibujo: false, duda: false, eleccion: null, aMano: false, obligatorio: false, textBox: s.detectado.textBox, incluye: !!s.detectado.incluye, cubre: s.detectado.cubre || null, sinFranja: false };
  }
  return {
    ...item, slots, idExistente: null, nombreAnterior: null, quedan: [], marcasQueQuedan: {}, revisado: false, porNumero: false,
    // El que se unió por el número recuerda cómo estaba, para poder volver al "sí".
    ...(item.porNumero ? { unido: { ...item, respondido: true }, respondido: true } : {}),
  };
}

// "¿Es el mismo modelo?" → sí / no. Vuelve a unir el que se había separado.
export function contestarSiEsElMismo(item, si) {
  if (si) return item.unido ? { ...item.unido, incluir: item.incluir } : { ...item, respondido: true };
  return item.idExistente ? separarDelCargado(item) : { ...item, respondido: true };
}

// Los que el dibujo no emparejó (vino sin el grande, o el dibujo es otro) pero ya
// hay un modelo con ese número: se toman como el mismo, y la pantalla pregunta.
// → Map(numero → id). `usados` = ids ya emparejados por el dibujo.
export function emparejarPorNumero(items, modelosCargados, usados) {
  const out = new Map();
  const tomados = new Set(usados);
  for (const it of items) {
    const m = modelosCargados.find((x) => !tomados.has(x.id) && String(x.nombre).trim() === String(it.numero).trim());
    if (!m || !CLAVES_TAMANO.some((k) => it.slots[k])) continue;
    out.set(it.numero, m.id);
    tomados.add(m.id);
  }
  return out;
}

// Lee y prepara cada imagen de la carpeta. `listado` = lo que devolvió
// rotulos:carpeta-elegir. `modelosCargados` = el catálogo de hoy.
//   sigue(): false = el operador canceló → devuelve null.
// → { items, sinPar: [{ id, nombre }] }  (sinPar = cargados que no vienen en la carpeta)
export async function analizarCarpeta({ api, listado, modelosCargados = [], preparar, onProgreso, sigue = () => true }) {
  let total = listado.modelos.length + modelosCargados.length;
  let hecho = 0;
  const items = [];
  const mapas = new Map(); // numero → { tamaño: mapa del arte nuevo } (no va a la pantalla)
  for (const m of listado.modelos) {
    if (!sigue()) return null;
    onProgreso?.(hecho, total, `Leyendo el modelo ${m.numero}…`);
    const slots = {};
    const fallas = [];
    let firma = null;
    const susMapas = {};
    for (const key of CLAVES_TAMANO) {
      const archivo = m.archivos?.[key];
      slots[key] = null;
      if (!archivo) continue;
      try {
        const r = await api.carpetaLeer(archivo.rel);
        if (!r?.ok) throw new Error(r?.error || 'no se pudo leer');
        const p = await preparar(r.dataUrl, key, { giro: 'auto', ext: r.ext, conMapa: true });
        slots[key] = slotDe(p, archivo);
        susMapas[key] = p.mapa || null;
        if (key === 'grande') firma = p.firma || null;
      } catch (e) {
        fallas.push(`${archivo.nombre}: ${e.message || 'no se pudo leer'}`);
      }
    }
    ponerMarcas(slots);
    mapas.set(String(m.numero), susMapas);
    items.push({
      numero: String(m.numero),
      slots,
      firma,
      fallas,
      incluir: CLAVES_TAMANO.some((k) => slots[k]),
      revisado: false,
      idExistente: null,
      nombreAnterior: null,
      quedan: [],
      marcasQueQuedan: {},
    });
    hecho += 1;
  }

  // ¿Cuáles de los ya cargados son el mismo dibujo? (se compara el grande)
  const viejos = [];
  for (const m of modelosCargados) {
    if (!sigue()) return null;
    onProgreso?.(hecho, total, `Comparando con el modelo ${m.nombre} ya cargado…`);
    try {
      const s = m.sizes?.grande;
      if (s?.arteFile) {
        const r = await api.readImage({ modelId: m.id, arteFile: s.arteFile });
        if (r?.ok) {
          const p = await preparar(r.dataUrl, 'grande', { giro: 'auto', ext: s.ext || 'png' });
          viejos.push({ id: m.id, nombre: m.nombre, firma: p.firma });
        }
      }
    } catch (_) { /* si no se puede comparar, se trata como modelo distinto */ }
    hecho += 1;
  }
  const pares = emparejarModelos(viejos, items.filter((i) => i.firma).map((i) => ({ numero: i.numero, firma: i.firma })));

  const porNumero = emparejarPorNumero(items.filter((i) => !pares.has(i.numero)), modelosCargados, pares.values());
  for (const [numero, id] of porNumero) pares.set(numero, id);

  // Los que ya estaban: conservan recuadro, marca y los tamaños que no vinieron.
  const porId = new Map(modelosCargados.map((m) => [m.id, m]));
  total += pares.size;
  for (const it of items) {
    const id = pares.get(it.numero) || null;
    const m = id ? porId.get(id) : null;
    if (!m) continue;
    if (!sigue()) return null;
    onProgreso?.(hecho, total, `Mirando si el recuadro del modelo ${m.nombre} sigue en su lugar…`);
    it.idExistente = id;
    it.nombreAnterior = m.nombre;
    it.porNumero = porNumero.has(it.numero);
    it.thumbAnterior = m.thumb || null;
    for (const key of CLAVES_TAMANO) {
      const viejo = m.sizes?.[key];
      const slot = it.slots[key];
      if (!slot) {
        if (viejo?.arteFile) { it.quedan.push(key); if (esObligatorio(m, key)) (it.obligatoriosQueQuedan ||= {})[key] = true; it.marcasQueQuedan[key] = incluyeRecuadroDe(m, key); }
        continue;
      }
      slot.obligatorio = esObligatorioSuelto(m, key); // "fondo obligatorio": se conserva siempre
      if (slot.obligatorio) slot.incluye = false;
      if (!viejo?.textBox) continue; // tamaño nuevo en este modelo: va lo que se detectó
      slot.anterior = { textBox: viejo.textBox, incluye: incluyeRecuadroDe(m, key), cubre: cubreDe(m, key), deteccion: viejo.deteccion || null };
      // El arte de antes como se imprimía (tal cual, sin agregarle sangrado).
      let medida = null;
      let franjaDeAntes = null;
      try {
        const r = viejo.arteFile ? await api.readImage({ modelId: m.id, arteFile: viejo.arteFile }) : null;
        if (r?.ok) {
          const p = await preparar(r.dataUrl, key, { giro: 0, ext: viejo.ext || 'png', sangrado: false, conMapa: true, medirEn: viejo.textBox });
          franjaDeAntes = p.placaEn || null;
          medida = medirBajoCaja(p.mapa, mapas.get(it.numero)?.[key], viejo.textBox);
        }
      } catch (_) { /* sin poder comparar: se le pregunta al operador */ }
      // Un recuadro girado (arte vertical) no sirve para un arte apaisado, ni al revés.
      const giradoAntes = Math.abs(Math.round(viejo.textBox.rotation || 0)) % 180 === 90;
      slot.cambio = medida;
      slot.cambioDeDibujo = !cajaCaeBien(medida) || giradoAntes !== !!slot.vertical;
      // Mariano saca a mano el blanco pintado de algunos dibujos y los vuelve a cargar:
      // esos ya no traen el recuadro ni llevan el fondo que lo tapa (§16.6).
      if ((slot.anterior.incluye || slot.anterior.cubre) && franjaDeAntes?.clase === 'placa') {
        let ahora = null;
        try {
          const r = await api.carpetaLeer(slot.rel);
          if (r?.ok) ahora = (await preparar(r.dataUrl, key, { giro: slot.giro, ext: r.ext, medirEn: viejo.textBox })).placaEn || null;
          else ahora = franjaDeAntes; // no se pudo volver a leer: queda como estaba
        } catch (_) { ahora = franjaDeAntes; }
        const como = compararPlaca(franjaDeAntes, ahora);
        if (como === 'corrida' && slot.anterior.cubre) {
          // La franja se corrió un poco: el fondo se rehace con la de ahora. Si el de antes
          // o el lugar del nombre estaban acomodados a mano, o hay dudas, queda para mirar.
          const deAntes = franjaDeAntes.cubre; const c = slot.anterior.cubre;
          const eraSuyo = mismaCaja(c, deAntes, 0.2); const nombreSuyo = mismaCaja(viejo.textBox, franjaDeAntes.textBox, 0.2);
          slot.cubreRehecho = { dudoso: !eraSuyo || !nombreSuyo || ahora.motivos.length > 0 };
          slot.anterior = { ...slot.anterior, cubre: ahora.cubre, ...(nombreSuyo ? { textBox: ahora.textBox } : {}) };
        }
        if (como === 'no') {
          slot.sinFranja = true;
          slot.anterior = { ...slot.anterior, incluye: false, cubre: null };
          // El lugar del nombre sigue siendo ese: el cambio de ahí abajo es el que buscaba.
          if (!it.porNumero && giradoAntes === !!slot.vertical) slot.cambioDeDibujo = false;
        }
      }
      slot.duda = slot.cambioDeDibujo;
      slot.eleccion = slot.duda ? null : 'anterior';
      slot.textBox = slot.anterior.textBox;
      slot.incluye = slot.anterior.incluye;
      slot.cubre = slot.anterior.cubre;
    }
    hecho += 1;
  }
  onProgreso?.(total, total, '');
  return { items, sinPar: sinParDe(items, modelosCargados) };
}

// Vuelve a armar el arte de un slot desde su archivo (mismo giro, mismo
// sangrado). → { dataUrl, ext, wPx, hPx, original: { dataUrl, ext } }
export async function materializarSlot({ api, slot, key, preparar }) {
  const r = await api.carpetaLeer(slot.rel);
  if (!r?.ok) throw new Error(r?.error || `no se pudo leer ${slot.archivo}`);
  const p = await preparar(r.dataUrl, key, { giro: slot.giro, ext: r.ext });
  return { dataUrl: p.dataUrl, ext: p.ext, wPx: p.wPx, hPx: p.hPx, original: { dataUrl: r.dataUrl, ext: r.ext } };
}

// Lo que se anota de la detección de un tamaño al guardarlo (lo usa la vista
// "Para revisar"). null = no se sabe nada nuevo de ese recuadro.
export function deteccionDe(item, slot) {
  if (slot.aMano) return { tipo: 'mano', confianza: 'alta', visto: true };
  if (slot.anterior && slot.eleccion !== 'detectado') {
    // Cambió el dibujo y no eligió: queda el de antes, anotado para mirarlo.
    if (slot.duda && !slot.eleccion && slot.cambioDeDibujo) return { tipo: 'cambio', confianza: 'baja', visto: !!item.revisado };
    // Pidió "volver a detectar" y no eligió: no cambió nada, sigue como estaba.
    if (slot.duda && !slot.eleccion) return slot.anterior.deteccion || null;
    // Eligió el de antes mirándolo.
    if (slot.cubreRehecho?.dudoso && !item.revisado && !slot.duda) return { ...(slot.anterior.deteccion || { tipo: 'mano', confianza: 'alta' }), ...(slot.anterior.deteccion?.visto ? { tipo: 'mano', confianza: 'alta' } : {}), visto: false, fondoDudoso: true };
    if (slot.duda) return { ...(slot.anterior.deteccion || { tipo: 'mano', confianza: 'alta' }), visto: true };
    return slot.anterior.deteccion || null; // se conserva con lo que ya se sabía de él
  }
  return { tipo: slot.tipo || 'nada', confianza: slot.confianza || 'baja', visto: !!item.revisado, ...(slot.cubre && slot.fondoDudoso ? { fondoDudoso: true } : {}) };
}

// Guarda en el catálogo los modelos marcados para cargar.
//   borrarLosDemas: borrar los modelos de antes que NO vienen en la carpeta
//   (solo si todo lo demás se guardó bien).
// → { guardados, errores:[{numero,error}], borrados, respaldo, paraRevisar, error? }
//   paraRevisar = tamaños que quedaron anotados para mirar (vista "Para revisar")
export async function guardarLote({ api, items, modelosCargados = [], borrarLosDemas = false, preparar, onProgreso }) {
  const res = { guardados: 0, errores: [], borrados: 0, respaldo: null, ids: [], paraRevisar: 0 };
  const aGuardar = items.filter((i) => i.incluir && (CLAVES_TAMANO.some((k) => i.slots[k])))
    .sort((a, b) => Number(a.numero) - Number(b.numero));
  if (aGuardar.length === 0) return { ...res, error: 'No hay modelos para guardar.' };

  // Antes de pisar o borrar nada de lo que ya estaba: una copia.
  if (modelosCargados.length > 0) {
    const r = await api.modelsRespaldar();
    if (!r?.ok) return { ...res, error: `No se pudo hacer la copia de resguardo (${r?.error || 'sin detalle'}). No se guardó nada.` };
    res.respaldo = r.carpeta || null;
  }

  for (let n = 0; n < aGuardar.length; n++) {
    const it = aGuardar[n];
    onProgreso?.(n, aGuardar.length, `Guardando el modelo ${it.numero}…`);
    try {
      const sizes = {};
      let thumb = null;
      let pendientes = 0;
      for (const key of CLAVES_TAMANO) {
        const s = it.slots[key];
        if (!s) {
          // El tamaño que no vino y el modelo ya tenía: queda como estaba.
          if (it.idExistente && (it.quedan || []).includes(key)) sizes[key] = { conservar: true };
          continue;
        }
        const arte = s.dataUrl ? s : await materializarSlot({ api, slot: s, key, preparar });
        const t = TAMANOS[key];
        const deteccion = deteccionDe(it, s);
        if (estaPendiente(deteccion)) pendientes += 1;
        sizes[key] = {
          dataUrl: arte.dataUrl,
          ext: arte.ext,
          wPx: arte.wPx,
          hPx: arte.hPx,
          cutMm: { w: t.cutW, h: t.cutH, radius: t.radius },
          textBox: s.textBox,
          arteIncluyeRecuadro: !!s.incluye,
          ...(s.obligatorio && !s.incluye ? { recuadroObligatorio: true } : {}),
          ...(s.cubre ? { recuadroCubre: s.cubre } : {}),
          deteccion,
        };
        if (!thumb) thumb = s.thumb || null;
      }
      // Si el grande no vino y el modelo ya lo tenía, la miniatura sigue siendo la suya.
      if (!it.slots.grande && it.idExistente && (it.quedan || []).includes('grande') && it.thumbAnterior) thumb = it.thumbAnterior;
      const r = await api.modelSave({
        id: it.idExistente || undefined,
        nombre: it.numero,
        // La marca del modelo entero (la que lee la web vieja): la mayoría de sus tamaños.
        arteIncluyeRecuadro: marcaDelModelo(marcasDe(it)),
        thumb,
        sizes,
      });
      if (!r?.ok) throw new Error(r?.error || 'no se pudo guardar');
      res.guardados += 1;
      res.paraRevisar += pendientes;
      res.ids.push({ numero: it.numero, id: r.model.id });
    } catch (e) {
      res.errores.push({ numero: it.numero, error: e.message || 'no se pudo guardar' });
    }
  }
  onProgreso?.(aGuardar.length, aGuardar.length, '');

  // Los de antes que no vienen en la carpeta. Los que son el mismo dibujo de un
  // modelo de la carpeta (aunque ese no se haya cargado) NO se borran.
  if (borrarLosDemas && res.errores.length === 0) {
    const quedan = new Set([...res.ids.map((x) => x.id), ...items.map((i) => i.idExistente).filter(Boolean)]);
    for (const m of modelosCargados) {
      if (quedan.has(m.id)) continue;
      try {
        const r = await api.modelRemove(m.id);
        if (r?.ok !== false) res.borrados += 1;
      } catch (_) { /* queda cargado: no es grave */ }
    }
  }

  // El catálogo (y la web) por número.
  try { await api.modelsOrdenar(res.ids.map((x) => x.id)); } catch (_) { /* el orden no es grave */ }
  return res;
}

export { NOMBRE_TAMANO };
