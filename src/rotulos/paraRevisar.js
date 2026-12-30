// "Para revisar": los tamaños donde el programa no encontró un lugar claro para
// el nombre (o cambió algo que conviene mirar), a la vista hasta que el
// operador los mire y los acepte o los corrija.
//
// De cada tamaño de cada modelo se guarda `deteccion`:
//   tipo       'recuadro' (placa pintada) | 'libre' (zona libre) | 'suave' (todo
//              el rótulo) | 'nada' (franja por defecto) | 'mano' (puesto a mano)
//              | 'cambio' (el dibujo cambió donde iba el nombre y quedó el de antes)
//              | 'distinto' (al medir el catálogo, el guardado no es el que
//              encuentra el buscador: no se sabe si lo ajustó el operador)
//   confianza  'alta' | 'media' | 'baja'
//   visto      el operador ya lo miró (lo aceptó o lo corrigió)
//   marcaCambiada   al medir el catálogo, a este tamaño se le puso una marca
//              "el arte ya trae el recuadro" distinta a la del modelo
//   fondoDudoso     el fondo que tapa la franja (§16.6) tapa dibujo o deja blanco a
//              la vista: conviene mirarlo
//
// Sin React ni lienzo: se prueba con node.

import { CLAVES_MARCA, cubreDe, esObligatorio, esObligatorioSuelto, incluyeRecuadroDe, marcaDelModelo, marcasSegunBuscador } from './marcaRecuadro.js';

const NOMBRE_TAMANO = { grande: 'grande', intermedio: 'mediano', chico: 'chico' };

// ¿Este tamaño está en la lista "Para revisar"?
export function estaPendiente(d) {
  if (!d || d.visto) return false;
  return d.confianza === 'baja' || d.tipo === 'nada' || d.tipo === 'cambio' || d.tipo === 'distinto' || !!d.marcaCambiada || !!d.fondoDudoso;
}

// Por qué está en la lista, en palabras. `incluye` = la marca de ese tamaño.
export function motivosDe(d, incluye) {
  if (!d) return [];
  const out = [];
  if (d.tipo === 'cambio') out.push('El dibujo cambió donde iba el nombre y quedó el recuadro de antes.');
  else if (d.tipo === 'distinto') out.push('El recuadro guardado no coincide con lo que encuentra el buscador. Si lo acomodaste vos, está bien así.');
  else if (d.tipo === 'nada') out.push('No encontré lugar para el nombre: quedó en la franja de siempre.');
  else if (d.confianza === 'baja') out.push('El lugar que encontré para el nombre es chico.');
  if (d.fondoDudoso) out.push('El fondo que tapa la franja del dibujo tapa una parte del dibujo o deja blanco a la vista: fijate cómo queda en otro color.');
  if (d.marcaCambiada) {
    out.push(incluye
      ? 'En este tamaño el arte sí trae el recuadro (el modelo decía que no): el programa ya no lo dibuja.'
      : 'En este tamaño el arte no trae recuadro (el modelo decía que sí): ahora lo dibuja el programa.');
  }
  return out;
}

const porNombre = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });

// La lista: un renglón por tamaño pendiente, por número de modelo y tamaño.
// → [{ id, nombre, key, tamano, motivos, textBox, arteFile, ext, incluye }]
//
// `rotos` = [{ id, key, motivo }] artes que faltan o no se pueden leer (de main:
// rotulosModelo.artesConProblema, y los que no se pudieron abrir al medir). Van
// primero, con `roto: true`: no se aceptan con un clic, hay que cargar la imagen.
export function pendientes(models, rotos = []) {
  const out = [];
  const rotoDe = new Map(rotos.map((r) => [`${r.id}/${r.key}`, r.motivo]));
  for (const m of models || []) {
    for (const key of CLAVES_MARCA) {
      const s = m?.sizes?.[key];
      if (!s?.arteFile) continue;
      const roto = rotoDe.get(`${m.id}/${key}`);
      if (roto) {
        out.push({
          id: m.id, nombre: m.nombre, key, tamano: NOMBRE_TAMANO[key], roto: true,
          motivos: [`${roto} Los pedidos con este tamaño no salen bien hasta que vuelvas a cargar la imagen.`],
          marcaCambiada: false, textBox: s.textBox || null, arteFile: s.arteFile, ext: s.ext || 'png', incluye: incluyeRecuadroDe(m, key),
        });
        continue;
      }
      if (!s.textBox || !estaPendiente(s.deteccion)) continue;
      const incluye = incluyeRecuadroDe(m, key);
      out.push({
        id: m.id, nombre: m.nombre, key, tamano: NOMBRE_TAMANO[key],
        motivos: motivosDe(s.deteccion, incluye), marcaCambiada: !!s.deteccion.marcaCambiada && !esObligatorio(m, key),
        textBox: s.textBox, arteFile: s.arteFile, ext: s.ext || 'png', incluye,
      });
    }
  }
  return out.sort((a, b) => (Number(!!b.roto) - Number(!!a.roto)) || porNombre(a.nombre, b.nombre) || (CLAVES_MARCA.indexOf(a.key) - CLAVES_MARCA.indexOf(b.key)));
}

// Los tamaños de los que todavía no se sabe nada (modelos cargados antes de que
// existiera esta lista). → [{ id, nombre, key }]
export function sinMedir(models) {
  const out = [];
  for (const m of models || []) {
    for (const key of CLAVES_MARCA) {
      const s = m?.sizes?.[key];
      if (s?.arteFile && s?.textBox && !s.deteccion) out.push({ id: m.id, nombre: m.nombre, key });
    }
  }
  return out;
}

// ¿Falta terminar la medición del primer arranque? `intentados` = "id/tamaño" que
// ya se probaron y no se pudieron leer. Mientras falte no se puede cargar una
// carpeta: sin medir, el reparto de marcas por tamaño no se haría.
export function faltaMedir(models, intentados = new Set()) {
  return sinMedir(models).some((x) => !intentados.has(`${x.id}/${x.key}`));
}

// Aviso de las marcas que el programa cambió solo: las que siguen sin mirar y no
// se avisaron todavía. `avisadas` = las claves "id/tamaño" ya avisadas.
// → null | { claves, titulo, renglones: ['Grande: 15, 23', …] }
export function avisoDeMarcas(models, avisadas = []) {
  const ya = new Set(avisadas);
  const nuevas = pendientes(models).filter((p) => p.marcaCambiada && !ya.has(`${p.id}/${p.key}`));
  if (nuevas.length === 0) return null;
  const renglones = CLAVES_MARCA.map((k) => {
    const suyas = nuevas.filter((p) => p.key === k);
    return suyas.length ? `${NOMBRE_TAMANO[k][0].toUpperCase()}${NOMBRE_TAMANO[k].slice(1)}: ${suyas.map((p) => p.nombre).join(', ')}` : null;
  }).filter(Boolean);
  const n = nuevas.length;
  return {
    claves: nuevas.map((p) => `${p.id}/${p.key}`),
    titulo: `${n === 1 ? 'Cambié 1 marca' : `Cambié ${n} marcas`} de «el arte ya trae el recuadro»: en ${n === 1 ? 'este tamaño' : 'estos tamaños'} no encontré la placa y ahora el recuadro lo dibuja el programa.`,
    renglones,
  };
}

// Deshacer una marca que el programa cambió solo: vuelve la de antes. Si ese
// tamaño tenía otro motivo para mirarlo, sigue en la lista.
export function deshacerMarca(model, key) {
  const d = model?.sizes?.[key]?.deteccion;
  if (!d?.marcaCambiada) return null;
  return {
    id: model.id,
    sizes: { [key]: { arteIncluyeRecuadro: !incluyeRecuadroDe(model, key), deteccion: { tipo: d.tipo, confianza: d.confianza, visto: !!d.visto } } },
  };
}

// ¿Dos recuadros son el mismo? (con 0,35 mm de tolerancia y el mismo giro)
export function mismaCaja(a, b, tol = 0.35) {
  if (!a || !b) return false;
  const giro = (c) => Math.round(c.rotation || 0);
  return giro(a) === giro(b)
    && Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol
    && Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol;
}

// La primera vez, con un modelo ya cargado: se vuelve a pasar el buscador por
// sus artes (SIN mover ningún recuadro) para saber qué confianza tiene cada uno.
//   medidas = { grande: { textBox, tipo, confianza }, ... }  lo que encontraría hoy
// → { id, sizes: { <tamaño>: { deteccion, arteIncluyeRecuadro? } } } o null
//
// - El recuadro guardado es el que encuentra el buscador → es suyo: se anota con
//   su confianza. Si es otro, no se puede saber si lo ajustó el operador o si
//   una versión de antes lo detectó distinto → 'distinto', para mirarlo una vez.
//   (Lo que se acomode a mano de ahora en más queda como 'mano' y visto.)
// - La marca por tamaño. La del modelo salió de la mayoría de sus tamaños; si
//   hoy esa mayoría da lo mismo que tiene guardado, la marca es del buscador y
//   se reparte por tamaño: en un modelo que dice "sí", el tamaño donde no se
//   encuentra placa NO hereda el "sí" (pasa a "no": el recuadro lo dibuja el
//   programa). Nunca al revés (marcaRecuadro.js → marcasSegunBuscador). Si la
//   marca no coincide con el buscador, la puso el operador a mano y no se toca.
//
// "Es el del buscador" con medio milímetro de tolerancia: volver a mirar un arte
// ya guardado puede correr el recuadro un paso de la grilla (0,2 mm por lado).
export const TOLERANCIA_BUSCADOR = 0.5;
export function anotarMedida(model, medidas) {
  const sizes = {};
  const conArte = CLAVES_MARCA.filter((k) => model?.sizes?.[k]?.arteFile && model.sizes[k].textBox);
  const aMedir = conArte.filter((k) => !model.sizes[k].deteccion && medidas?.[k]);
  if (aMedir.length === 0) return null;

  // La que pone hoy, o la que ponían las versiones de antes (sin llenar la placa).
  const suya = (k) => mismaCaja(model.sizes[k].textBox, medidas[k].textBox, TOLERANCIA_BUSCADOR)
    || mismaCaja(model.sizes[k].textBox, medidas[k].cajaBuscador, TOLERANCIA_BUSCADOR);
  const todasMedidas = conArte.every((k) => medidas?.[k]);
  const sinMarcaPropia = conArte.every((k) => typeof model.sizes[k].arteIncluyeRecuadro !== 'boolean');
  const segun = todasMedidas ? marcasSegunBuscador(Object.fromEntries(conArte.map((k) => [k, medidas[k].tipo || 'nada']))) : null;
  const repartir = !!segun && sinMarcaPropia && marcaDelModelo(segun) === !!model.arteIncluyeRecuadro;

  for (const k of aMedir) {
    const m = medidas[k];
    if (!suya(k)) { sizes[k] = { deteccion: { tipo: 'distinto', confianza: m.confianza || 'baja', visto: false } }; continue; }
    const deteccion = { tipo: m.tipo || 'nada', confianza: m.confianza || 'baja', visto: false };
    const entrada = { deteccion };
    if (repartir && segun[k] !== !!model.arteIncluyeRecuadro) { entrada.arteIncluyeRecuadro = segun[k]; deteccion.marcaCambiada = true; }
    sizes[k] = entrada;
  }
  return { id: model.id, sizes };
}

// Marcar un tamaño como visto ("Está bien así"). → lo que se manda a anotar.
export function marcarVisto(model, key) {
  const d = model?.sizes?.[key]?.deteccion;
  return { id: model.id, sizes: { [key]: { deteccion: { tipo: d?.tipo || 'mano', confianza: d?.confianza || 'alta', ...(d?.marcaCambiada ? { marcaCambiada: true } : {}), visto: true } } } };
}

// Dibujos dañados: si se publica, pisarían al bueno que ya está en la web. Los que
// FALTAN no (al publicar, lo que falta queda en la web como estaba).
// → '' o el texto de por qué no se publica.
export function noPublicarPorRotos(models, rotos) {
  const l = pendientes(models, rotos).filter((p) => p.roto && !/^Falta /.test(p.motivos[0]));
  if (l.length === 0) return '';
  return `No se publicó nada: hay ${l.length === 1 ? '1 dibujo dañado' : `${l.length} dibujos dañados`} en esta PC (${l.map((p) => `${p.nombre} ${p.tamano}`).join(', ')}) y en la web ${l.length === 1 ? 'taparía al bueno' : 'taparían a los buenos'}. Volvé a ${l.length === 1 ? 'cargarlo' : 'cargarlos'} desde «Para revisar» y publicá de nuevo.`;
}

// Lo que hay que decir ANTES de volver los recuadros a una copia de la lista.
//   r = { vistos: [{ nombre, key }], otroArte: [{ nombre, key }] } (de main: respaldo-mirar)
export function avisosDeRestaurar(r) {
  const TOPE = 12;
  const lista = (xs) => xs.slice(0, TOPE).map((x) => `${x.nombre} (${NOMBRE_TAMANO[x.key] || x.key})`).join(', ') + (xs.length > TOPE ? ` y ${xs.length - TOPE} más` : '');
  const out = [];
  const v = r?.vistos || []; const o = r?.otroArte || []; const b = r?.blancos || [];
  if (b.length) out.push(`\nOJO: ese día ${b.length === 1 ? '1 tamaño no tenía' : `${b.length} tamaños no tenían`} puesto «Fondo obligatorio» y se destilda: ${lista(b)}.`);
  if (v.length) out.push(`\nOJO: después de esa copia ${v.length === 1 ? 'diste por bueno 1 tamaño' : `diste por buenos ${v.length} tamaños`} («Está bien así» o corregido a mano) y eso se pierde: ${lista(v)}.`);
  if (o.length) out.push(`\n${o.length === 1 ? '1 tamaño no se toca porque su dibujo ya no es' : `${o.length} tamaños no se tocan porque su dibujo ya no es`} el de ese día: ${lista(o)}.`);
  return out;
}

// Lo que cambia si se traen los recuadros de un respaldo: los tamaños de los
// modelos que siguen estando (mismo id) donde el recuadro o la marca de antes
// son distintos a los de hoy.
// → [{ id, nombre, key, tamano, antes: { textBox, incluye }, ahora: { textBox, incluye }, arteFile, ext }]
export function diferenciasConRespaldo(modelosDeHoy, modelosDelRespaldo) {
  const hoy = new Map((modelosDeHoy || []).map((m) => [m.id, m]));
  const out = [];
  for (const viejo of modelosDelRespaldo || []) {
    const m = hoy.get(viejo.id);
    if (!m) continue;
    for (const key of CLAVES_MARCA) {
      const a = viejo.sizes?.[key]; const b = m.sizes?.[key];
      if (!a?.textBox || !b?.textBox || !b.arteFile) continue;
      const como = (mod, s) => {
        const cubre = cubreDe(mod, key);
        return { textBox: s.textBox, incluye: incluyeRecuadroDe(mod, key), obligatorio: esObligatorioSuelto(mod, key), ...(cubre ? { cubre } : {}) };
      };
      const antes = como(viejo, a); const ahora = como(m, b);
      const mismoFondo = JSON.stringify(antes.cubre || null) === JSON.stringify(ahora.cubre || null);
      if (mismaCaja(antes.textBox, ahora.textBox) && antes.incluye === ahora.incluye && antes.obligatorio === ahora.obligatorio && mismoFondo) continue;
      out.push({ id: m.id, nombre: m.nombre, nombreAntes: viejo.nombre, key, tamano: NOMBRE_TAMANO[key], antes, ahora, arteFile: b.arteFile, ext: b.ext || 'png' });
    }
  }
  return out.sort((x, y) => porNombre(x.nombre, y.nombre) || (CLAVES_MARCA.indexOf(x.key) - CLAVES_MARCA.indexOf(y.key)));
}

// Lo que se manda a anotar al traer del respaldo los recuadros elegidos.
//   elegidos = las entradas de diferenciasConRespaldo que el operador tildó
//   modelosDeHoy = el catálogo, para dejar la marca del modelo entero (la que
//   lee la web vieja) como la mayoría de sus tamaños después del cambio.
export function cambiosDesdeRespaldo(elegidos, modelosDeHoy = []) {
  const porId = new Map();
  for (const e of elegidos || []) {
    if (!porId.has(e.id)) porId.set(e.id, { id: e.id, sizes: {} });
    porId.get(e.id).sizes[e.key] = {
      textBox: e.antes.textBox,
      arteIncluyeRecuadro: !!e.antes.incluye,
      ...(!!e.antes.obligatorio !== !!e.ahora?.obligatorio ? { recuadroObligatorio: !!e.antes.obligatorio } : {}),
      ...(JSON.stringify(e.antes.cubre || null) !== JSON.stringify(e.ahora?.cubre || null) ? { recuadroCubre: e.antes.cubre || null, recuadroObligatorio: !!e.antes.obligatorio } : {}),
      deteccion: { tipo: 'mano', confianza: 'alta', visto: true },
    };
  }
  const hoy = new Map((modelosDeHoy || []).map((m) => [m.id, m]));
  for (const c of porId.values()) {
    const m = hoy.get(c.id);
    if (!m) continue;
    const marcas = {};
    for (const key of CLAVES_MARCA) {
      if (!m.sizes?.[key]?.arteFile) continue;
      marcas[key] = c.sizes[key] ? c.sizes[key].arteIncluyeRecuadro : incluyeRecuadroDe(m, key);
    }
    c.arteIncluyeRecuadro = marcaDelModelo(marcas);
  }
  return [...porId.values()];
}

export { NOMBRE_TAMANO };
