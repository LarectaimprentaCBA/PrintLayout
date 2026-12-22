// Armado AUTOMÁTICO de un pedido de FOTOS de la web, del lado de la pantalla.
// El main bajó las fotos a una carpeta temporal y avisó (intake:order-ready);
// acá se arma UNA hoja (job) por tamaño con buildOrderJobs y se entrega:
//   - modo 'carpeta': un .pljob por hoja en <salida>/Pedidos y, en las planchas
//     fijas (presets), el PDF listo para imprimir CON el QR en <salida>;
//   - modo 'abrir': cada hoja queda abierta en una pestaña para revisar.
// Al terminar se le confirma al main (orderBuilt) para que marque procesado.
// Nunca imprime ni corta solo.
//
// Vive fuera de App.jsx, sin React ni `window`, con todo lo de afuera
// INYECTADO, para poder probar el camino entero en node
// (src/lib/__tests__/pedidosFotos.test.mjs).
//
// deps:
//   intake        { getConfig, readFile, fuenteFoto, savePhotoPdf, orderBuilt }
//   qrcut         { getConfig, ensureBaseCut }
//   jobs          { saveToPath(filePath, payload) }      (modo carpeta)
//   saveJobToDisk(payload) → { ok, job }                 (modo abrir)
//   openInTab(template, opts) → tabId                    (modo abrir)
//   tabAbierta(tabId) → bool                             (modo abrir)
//   buildOrderJobs(order, { templates, readFileBytes, leerLetra })
//   getTemplates() → plantillas guardadas
//   buildPdf(template, assignments, imageMap, opts) → bytes
//   cutForPaper(template, cortes, customPaper) → { cortes, pageWidthMm, pageHeightMm }
//   plotterMarkType(template)
//   getBladeOffsetMm()
//   toast({ kind, text }), notify(title, body), log(...)
//   maxCharsParte  (opcional; tope de una hoja guardada, ver partirSpecPorPeso)

// ---------------------------------------------------------------------------
// Pedidos GRANDES: un .pljob es UN texto (JSON) con todas las fotos adentro. Con
// ~35-50 fotos de un tamaño ese texto pasaba los ~512 millones de letras que
// aguanta JavaScript y guardar fallaba SIEMPRE ("Invalid string length"): el
// pedido nunca se podía armar. Tampoco se podría volver a abrir un archivo así.
// Ahora, si las fotos de una hoja pesan más que el tope, la hoja se parte en
// varias ("parte 1 de 3"…), cada una con sus páginas y solo las fotos que usa.
// Los pedidos normales no cambian (una sola parte, mismo nombre de siempre).
// ---------------------------------------------------------------------------
export const MAX_CHARS_PARTE = 250 * 1000 * 1000;

// Lo que ocupa una foto dentro del .pljob (su dataUrl manda; el resto es poco).
export function pesoImagen(im) {
  return (typeof im?.dataUrl === 'string' ? im.dataUrl.length : 0) + 4096;
}

// spec: { name, template, images, assignmentsFront, assignmentsBack, minPages, ... }
// → [spec] si entra, o varias specs con `parte: { i, n }` (páginas enteras,
// en orden; una página sola que pase el tope va sola en su parte).
export function partirSpecPorPeso(spec, maxChars = MAX_CHARS_PARTE) {
  const images = Array.isArray(spec?.images) ? spec.images : [];
  const total = images.reduce((s, im) => s + pesoImagen(im), 0);
  const cpp = Array.isArray(spec?.template?.celdas) ? spec.template.celdas.length : 0;
  const front = Array.isArray(spec?.assignmentsFront) ? spec.assignmentsFront : [];
  if (total <= maxChars || cpp <= 0 || front.length <= cpp) return [spec];
  const back = Array.isArray(spec.assignmentsBack) ? spec.assignmentsBack : [];
  const porId = new Map(images.map((im) => [im.id, im]));
  const nPages = Math.max(Number(spec.minPages) || 1, Math.ceil(front.length / cpp));
  const grupos = [];
  let cur = null;
  for (let p = 0; p < nPages; p++) {
    const ids = new Set();
    for (const id of front.slice(p * cpp, (p + 1) * cpp)) if (id != null) ids.add(id);
    for (const id of back.slice(p * cpp, (p + 1) * cpp)) if (id != null) ids.add(id);
    let suma = 0;
    if (cur) for (const id of ids) if (!cur.ids.has(id)) suma += pesoImagen(porId.get(id));
    if (!cur || (cur.pages.length > 0 && cur.peso + suma > maxChars)) {
      cur = { pages: [], ids: new Set(), peso: 0 };
      grupos.push(cur);
      suma = 0;
      for (const id of ids) suma += pesoImagen(porId.get(id));
    }
    cur.pages.push(p);
    for (const id of ids) cur.ids.add(id);
    cur.peso += suma;
  }
  if (grupos.length <= 1) return [spec];
  return grupos.map((g, i) => {
    const desde = g.pages[0] * cpp;
    const hasta = (g.pages[g.pages.length - 1] + 1) * cpp;
    const f = front.slice(desde, hasta);
    while (f.length < g.pages.length * cpp) f.push(null);
    return {
      ...spec,
      images: images.filter((im) => g.ids.has(im.id)),
      assignmentsFront: f,
      assignmentsBack: back.length ? back.slice(desde, hasta) : [],
      minPages: g.pages.length,
      parte: { i: i + 1, n: grupos.length },
    };
  });
}

// ---------------------------------------------------------------------------
// Nombres. " (pedido <id>)": el id del pedido en la web, que es único. Va en el
// nombre de la hoja/archivo porque el presupuesto se repite (dos pedidos del
// mismo cliente en el mismo presupuesto): sin el id, el segundo pisaba el .pljob
// y el PDF del primero sin avisar. Misma regla que los PDF de rótulos, busca2 y
// tarjetas (electron/intake/save-pdf.cjs): va siempre al final y nunca se corta.
// ---------------------------------------------------------------------------
const INVALID_WIN = /[<>:"/\\|?*]/g;
export function sufijoPedido(pedidoId) {
  const t = String(pedidoId == null ? '' : pedidoId).replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
  return t ? ` (pedido ${t})` : '';
}

// Nombre seguro para Windows (saca < > : " / \ | ? *), máx. 120 letras, sin
// cortar el sufijo del pedido.
export function nombreArchivoSeguro(base, sufijo = '') {
  const limpio = (s) => String(s || '').replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
  const suf = limpio(sufijo) ? ` ${limpio(sufijo)}` : '';
  const cuerpo = limpio(base).slice(0, Math.max(1, 120 - suf.length)).trim() || 'pedido';
  return `${cuerpo}${suf}`;
}

// Nombre de la hoja: el de buildOrderJobs + la parte (si se partió) + el pedido.
export function nombreHoja(spec, pedidoId) {
  const parte = spec?.parte && spec.parte.n > 1 ? ` (parte ${spec.parte.i} de ${spec.parte.n})` : '';
  return { base: `${spec?.name || 'pedido'}${parte}`, sufijo: sufijoPedido(pedidoId).trim() };
}

// Firma del CONTENIDO de una hoja (sin los ids de imagen, que cambian en cada
// armado): misma firma = la misma hoja que ya se abrió en un intento anterior.
export function firmaHoja(spec) {
  const idx = new Map((spec.images || []).map((im, i) => [im.id, i]));
  return JSON.stringify({
    t: spec.template?.cutId || spec.template?.name || '',
    c: Array.isArray(spec.template?.celdas) ? spec.template.celdas.length : 0,
    i: (spec.images || []).map((im) => [im.name || '', im.width || 0, im.height || 0, pesoImagen(im)]),
    a: (spec.assignmentsFront || []).map((id) => (id == null ? -1 : idx.get(id) ?? -2)),
    p: spec.minPages || 1,
  });
}

export function createFotosIntakeHandler(deps) {
  const maxChars = deps.maxCharsParte || MAX_CHARS_PARTE;
  // Modo 'abrir': hojas de cada pedido ya abiertas en esta sesión. Un pedido
  // INCOMPLETO (p. ej. un tamaño sin plantilla) se reintenta solo; sin esto, en
  // cada reintento se volvían a abrir las hojas que sí se habían armado
  // (pestañas duplicadas). `${id}|${nombre}` → { tabId, firma }.
  const abiertas = new Map();

  async function armarPedidoFotos(order) {
    const id = order?.id;
    const label = `P-${order?.numero_presupuesto || id}`;
    try {
      deps.toast({ kind: 'info', text: `Procesando pedido de fotos ${label}…` });

      // Modo de entrega (config del intake): 'carpeta' guarda un .pljob por hoja
      // SIN abrir pestañas; 'abrir' deja cada hoja abierta para revisar.
      const cfg = await Promise.resolve(deps.intake.getConfig()).catch(() => null);
      let modo = cfg?.modoEntrega === 'abrir' ? 'abrir' : 'carpeta';
      const outputDir = (cfg?.outputDir || '').replace(/[\\/]+$/, '');
      if (modo === 'carpeta' && !outputDir) {
        // Sin carpeta no podemos guardar: avisamos y caemos a 'abrir' (no perder el pedido).
        deps.toast({ kind: 'error', text: 'No hay carpeta de salida configurada: abro las hojas para revisar.' });
        modo = 'abrir';
      }

      const { specs: armadas, skipped } = await deps.buildOrderJobs(order, {
        templates: deps.getTemplates(),
        readFileBytes: (p) => deps.intake.readFile(p),
        leerLetra: (lid) => deps.intake.fuenteFoto(lid),
      });
      // Hojas que pesan demasiado para UN archivo: en partes.
      const specs = armadas.flatMap((s) => partirSpecPorPeso(s, maxChars));

      // Config del server QR (posición del QR para el PDF).
      const qrcutCfg = await Promise.resolve(deps.qrcut?.getConfig?.()).catch(() => null);

      let delivered = 0;
      // Red de seguridad: ningún spec puede escribir sobre la ruta de otro del
      // mismo pedido en esta corrida. Si pasa, se sufija ((2), (3)…) para NO
      // pisar el archivo y se marca colisión (el pedido no queda ok).
      const usedNames = new Set();
      let collisions = 0;
      const sinPdf = []; // hojas cuyo PDF listo-para-imprimir no se pudo hacer
      const sinCorte = []; // planchas cuyo corte base (.plt) no se pudo dejar
      const cortesHechos = new Map(); // planchaId → null (ok) | mensaje de error
      const yaAbiertas = []; // modo abrir: hojas que ya estaban abiertas de antes
      for (const spec of specs) {
        const { base, sufijo } = nombreHoja(spec, id);
        let nombre = base;
        if (usedNames.has(nombre)) {
          collisions += 1;
          let n = 2;
          while (usedNames.has(`${base} (${n})`)) n += 1;
          nombre = `${base} (${n})`;
        }
        usedNames.add(nombre);
        const specName = sufijo ? `${nombre} ${sufijo}` : nombre;
        const fileBase = nombreArchivoSeguro(nombre, sufijo);
        const payload = {
          name: specName,
          template: spec.template,
          images: spec.images,
          assignmentsFront: spec.assignmentsFront,
          assignmentsBack: spec.assignmentsBack,
          minPages: spec.minPages,
        };
        // Corte por QR de planchas FIJAS (presets): en AMBOS modos se asegura el
        // corte base <planchaId>.plt (reusable, no se regenera si ya está). Sin
        // él, el QR de la hoja impresa no tiene qué cortar: el pedido NO se da
        // por hecho (antes el error se tragaba y se marcaba procesado igual).
        if (spec.planchaId) {
          if (!cortesHechos.has(spec.planchaId)) {
            let error = null;
            try {
              // Con "Tamaño de hoja" fijado en la plantilla, el PDF sale en ese
              // papel y las marcas en su borde → el corte base va corrido igual.
              const hoja = deps.cutForPaper(spec.template, spec.template.cortes, spec.template.customPaper);
              const r = await deps.qrcut.ensureBaseCut({
                planchaId: spec.planchaId,
                cortes: hoja.cortes,
                pageWidthMm: hoja.pageWidthMm,
                pageHeightMm: hoja.pageHeightMm,
                markMarginMm: spec.template.markMarginMm ?? 10,
                markType: deps.plotterMarkType(spec.template),
                bladeOffsetMm: deps.getBladeOffsetMm(),
              });
              if (!r || r.ok === false) error = r?.error || 'sin respuesta';
            } catch (err) {
              error = err?.message || String(err);
            }
            cortesHechos.set(spec.planchaId, error);
            if (error) sinCorte.push(`${spec.planchaId}: ${error}`);
          }
        }
        if (modo === 'carpeta') {
          // <outputDir>/Pedidos/<nombre seguro>.pljob (autocontenido). El main
          // crea la subcarpeta "Pedidos" si no existe.
          const filePath = `${outputDir}/Pedidos/${fileBase}.pljob`;
          try {
            const r = await deps.jobs.saveToPath(filePath, payload);
            if (r?.ok) delivered += 1;
          } catch (_) { /* si falla, queda sin entregar y el pedido se reintenta */ }
          // Además: PDF listo para imprimir CON el QR de la plancha dibujado
          // (camino rápido; el .pljob queda para retocar). Solo presets. Si no se
          // puede hacer, el pedido no se da por hecho (se reintenta).
          if (spec.planchaId) {
            try {
              if (!qrcutCfg) throw new Error('no se pudo leer la configuración del corte por QR');
              const imageMap = new Map(spec.images.map((im) => [im.id, im]));
              const bytes = await deps.buildPdf(spec.template, spec.assignmentsFront, imageMap, {
                // Frente explícito (mismo que imprimir): con singlePage sin este
                // face buildPdf lo inferiría como 'back'.
                face: 'front',
                embedBackground: !spec.template.singlePage,
                // "Tamaño de hoja" fijado en la plantilla (customPaper).
                paperWidthMm: spec.template.customPaper?.widthMm,
                paperHeightMm: spec.template.customPaper?.heightMm,
                qr: {
                  text: spec.planchaId,
                  sizeMm: qrcutCfg.qrSizeMm,
                  bottomMm: qrcutCfg.qrBottomMm,
                  centered: qrcutCfg.qrCentered,
                  showText: true,
                },
              });
              // El PDF va a la RAÍZ de la carpeta de entrega (a la vista).
              const pdfPath = `${outputDir}/${fileBase}.pdf`;
              const guardado = await deps.intake.savePhotoPdf(pdfPath, bytes);
              if (guardado?.ok === false) throw new Error(guardado.error || 'no se pudo guardar el PDF');
            } catch (err) {
              sinPdf.push(`${specName}: ${err?.message || err}`);
            }
          }
        } else {
          // ¿Ya se abrió esta misma hoja en un intento anterior y sigue abierta?
          const k = `${id}|${specName}`;
          const firma = firmaHoja(spec);
          const previa = abiertas.get(k);
          if (previa && previa.firma === firma && deps.tabAbierta(previa.tabId)) {
            delivered += 1;
            yaAbiertas.push(specName);
            continue;
          }
          let jobId = null;
          try {
            const r = await deps.saveJobToDisk(payload);
            if (r?.ok && r.job) jobId = r.job.id;
          } catch (_) { /* si falla guardar, igual abrimos la tab para revisar */ }
          const tabId = deps.openInTab(spec.template, {
            name: specName,
            jobId,
            forceNew: true,
            initialLayout: {
              images: spec.images,
              assignmentsFront: spec.assignmentsFront,
              assignmentsBack: spec.assignmentsBack,
              minPages: spec.minPages,
            },
          });
          abiertas.set(k, { tabId, firma });
          delivered += 1;
        }
      }

      // Solo damos el pedido por ENTREGADO si se escribieron TODAS las hojas,
      // ninguna colisionó, no se salteó ningún tamaño/foto, todos los PDF y los
      // cortes base salieron. Si no, NO se marca ok: el pedido queda pendiente/en
      // error, se reintenta y las fotos NO se borran del bucket. Nunca incompleto
      // en silencio.
      const built = specs.length;
      const ok = built > 0 && delivered === built && collisions === 0 && skipped.length === 0
        && sinPdf.length === 0 && sinCorte.length === 0;

      const problems = [];
      if (built > 0 && delivered < built) {
        problems.push(`faltaron ${built - delivered} de ${built} hoja(s) por un error al guardar`);
      }
      if (collisions > 0) {
        problems.push(`${collisions} hoja(s) con nombre repetido (se guardaron aparte para no pisarse)`);
      }
      if (sinCorte.length) problems.push(`no se pudo dejar el corte base del plotter (${sinCorte.join('; ')})`);
      if (sinPdf.length) problems.push(`no se pudo hacer el PDF de ${sinPdf.join('; ')}`);
      // Código de motivo (para el panel y el aviso de Windows).
      const codigo = skipped.find((s) => s.code)?.code
        || (sinCorte.length ? 'CORTE' : null)
        || (sinPdf.length ? 'PDF' : null)
        || (built > 0 && delivered < built ? 'GUARDAR' : null)
        || (collisions > 0 ? 'NOMBRE_REPETIDO' : null);
      const skippedMsg = skipped.map((s) => `${s.label}: ${s.reason}`).join('; ');
      const detalle = [...problems, skippedMsg].filter(Boolean).join('; ');

      // `marca`: lo que contestó el main al marcar procesado en la web. Si las
      // hojas quedaron hechas pero la marca falló, NO se anuncia "llegó/listo":
      // el main reintenta solo la marca (sin rearmar) y avisa cuando la logra.
      const marca = await deps.intake.orderBuilt({
        id,
        ok,
        // Números para el log del main (qué se esperaba vs qué se entregó).
        built,
        delivered,
        skippedCount: skipped.length,
        error: ok ? undefined : `${codigo ? `[${codigo}] ` : ''}${detalle || 'nada para armar'}`,
      });

      const partes = specs.length > armadas.length ? ` (en ${specs.length} partes: eran muy pesadas para un solo archivo)` : '';
      if (ok && marca?.ok === false) {
        deps.toast({
          kind: 'error',
          text: `${label}: ${delivered} hoja(s) armada(s) pero no se pudo marcar el pedido en la web; se reintenta (no se vuelve a armar).`,
        });
      } else if (ok) {
        const enCarpeta = modo === 'carpeta';
        try {
          deps.notify('Llegó un pedido de fotos', `${label}: ${delivered} hoja(s) ${enCarpeta ? 'guardada(s) en la carpeta' : 'lista(s) para revisar'}${partes}.`);
        } catch (_) { /* sin permiso de notificaciones: el toast alcanza */ }
        deps.toast({
          kind: 'success',
          text: `${label}: ${delivered} hoja(s) ${enCarpeta ? 'guardada(s) en la carpeta (\\Pedidos)' : 'abiertas para revisar'}${partes}.`,
        });
      } else if (delivered > 0 || problems.length) {
        // Se entregó algo pero NO todo: no marcamos ok. Las fotos siguen en el
        // bucket (no se borran) hasta poder completar el pedido.
        const yaEstaban = yaAbiertas.length ? ` (${yaAbiertas.length} hoja(s) ya estaban abiertas de antes: no se duplicaron)` : '';
        deps.toast({
          kind: 'error',
          text: `${label}: pedido INCOMPLETO — ${detalle || 'faltan hojas'}. Las fotos NO se borran hasta completarlo${yaEstaban}.`,
        });
      } else {
        deps.toast({
          kind: 'error',
          text: `${label}: no se pudo armar (${skippedMsg || 'sin tamaños válidos'}).`,
        });
      }
      return { ok, code: ok ? null : codigo, built, delivered, yaAbiertas: yaAbiertas.length, partes: specs.length, marca };
    } catch (err) {
      try { deps.log?.('[intake] armado falló:', err); } catch (_) { /* ignore */ }
      const code = err && typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code) ? err.code : null;
      try {
        await deps.intake.orderBuilt({ id, ok: false, error: `${code ? `[${code}] ` : ''}${err?.message || err}` });
      } catch (_) { /* ignore */ }
      deps.toast({ kind: 'error', text: `Error armando el pedido ${label}: ${err?.message || err}` });
      return { ok: false, code, error: err?.message || String(err) };
    }
  }

  // El main avisó que estos pedidos ya no vienen entre los pendientes (o se
  // marcaron): se olvidan sus hojas abiertas.
  armarPedidoFotos.ordenesIdas = (ids) => {
    const set = new Set((ids || []).map(String));
    for (const k of [...abiertas.keys()]) if (set.has(k.slice(0, k.indexOf('|')))) abiertas.delete(k);
  };
  // El main avisó que el pedido quedó marcado procesado (intake:order-done).
  armarPedidoFotos.ordenHecha = (p) => {
    if (p && p.id != null) armarPedidoFotos.ordenesIdas([p.id]);
  };
  return armarPedidoFotos;
}
