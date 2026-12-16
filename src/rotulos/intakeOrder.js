// Armado AUTOMÁTICO de un pedido de rótulos de la web (sin clic), del lado de la
// pantalla. La receta viene INLINE en la fila (no baja nada del bucket): el arte
// y la fuente ya están en el catálogo local/compartido de esta PC. Mapea la
// receta web → la spec del escritorio, genera el PDF con el MISMO motor probado
// (buildRotulosPdfBytes: raster 600 dpi, marcas L, QR, corte fijo), lo guarda en
// la carpeta sin diálogo y confirma al main → recién ahí el main lo marca
// procesado. Si algo falla, confirma con ok:false → el main NO lo marca y lo
// reintenta (con su backoff).
//
// Vive fuera de App.jsx, sin React ni `window`, con todo lo de afuera
// INYECTADO, para poder probar el camino entero en node
// (electron/intake/__tests__/rotulos-cantidad.test.cjs).

// deps:
//   intake       { getConfig, saveRotuloPdf, rotuloOrderBuilt }  (window.printlayout.intake)
//   qrcut        { ensureBaseCut }                               (window.printlayout.qrcut)
//   buildTemplate(planchaId, spec) → template de la plancha (corte base)
//   buildPdf(spec)                 → bytes del PDF de UNA plancha
//   repeatPdfPage(bytes, n)        → PDF con la plancha n veces
//   markType                       → tipo de marca del .plt (rótulos: L)
//   getBladeOffsetMm()             → compensación de cuchilla actual
//   toast({kind, text})            → aviso en la app (en cada intento)
//   notify(title, body)            → notificación de Windows
//   log(...)                       → opcional, para errores en consola
//
// La notificación de Windows de un armado que FALLA sale una sola vez por
// pedido y motivo: el main reintenta hasta 5 veces (y "Buscar ahora" habilita
// otras 5) y no tiene sentido sonar en cada una. El toast sí sale siempre.
export function createRotuloIntakeHandler(deps) {
  const notificados = new Set(); // `${id}\n${motivo}`

  const notifyOnce = (id, motivo, title, body) => {
    const k = `${id}\n${motivo}`;
    if (notificados.has(k)) return false;
    notificados.add(k);
    try { deps.notify(title, body); } catch (_) { /* sin permiso de notificaciones */ }
    return true;
  };

  return async function handleRotuloIntakeOrder(order) {
    const id = order?.id;
    const label = `PR-${order?.numero_presupuesto || id}`;
    try {
      deps.toast({ kind: 'info', text: `Procesando pedido de rótulos ${label}…` });
      const cfg = await deps.intake.getConfig().catch(() => null);
      const outDir = (cfg?.rotulosOutputDir || '').replace(/[\\/]+$/, '');
      if (!outDir) throw new Error('No hay carpeta de salida de rótulos configurada (elegila en Pedidos).');

      // overrides puede venir como objeto jsonb o como string JSON.
      let ov = order?.overrides ?? {};
      if (typeof ov === 'string') { try { ov = JSON.parse(ov); } catch { ov = {}; } }
      if (!ov || typeof ov !== 'object') ov = {};

      // Receta web → spec del escritorio (la MISMA que arma RotulosPlanchaModal y
      // que consume buildRotulosPdfBytes).
      const spec = {
        planchaId: order.plancha_id,
        modeloId: order.modelo_id,
        fontId: order.tipografia_id,
        text: order.nombre || '',
        color: order.color || '#000000',
        noBox: !!ov.noBox,
        boxColor: ov.boxColor || '#ffffff',
        // objeto {grande,intermedio,chico} o número; padForSize maneja ambos + default 0.8.
        boxPadMm: ov.boxPadMm ?? undefined,
        outline: ov.outline || null,
        lineModes: ov.lineModes || {},
        textScales: ov.textScales || {},
        boxOverrides: ov.boxOverrides || {},
      };
      if (!spec.planchaId) throw new Error('El pedido no trae plancha_id.');
      if (!spec.modeloId) throw new Error('El pedido no trae modelo_id.');
      if (!spec.fontId) throw new Error('El pedido no trae tipografia_id.');

      // Asegurar el corte base .plt de la plancha (idempotente), igual que el
      // flujo manual. best-effort: no bloquea generar el PDF.
      try {
        const tpl = deps.buildTemplate(spec.planchaId, spec);
        await deps.qrcut.ensureBaseCut({
          planchaId: tpl.cutId,
          cortes: tpl.cortes,
          pageWidthMm: tpl.pageWidthMm,
          pageHeightMm: tpl.pageHeightMm,
          markMarginMm: tpl.markMarginMm,
          markType: deps.markType,
          bladeOffsetMm: deps.getBladeOffsetMm(),
        });
      } catch { /* best-effort: el .plt no bloquea generar el PDF */ }

      // Genera con el motor probado. Si el modelo/fuente no están en el catálogo
      // local, buildPdf lanza → catch → NO se marca procesado. Varias planchas
      // iguales: una página por plancha (cada una con marcas y QR); el .plt es
      // el mismo para todas. La cantidad ya viene VALIDADA por el main.
      const cantidad = order.cantidad;
      const bytes = await deps.repeatPdfPage(await deps.buildPdf(spec), cantidad);
      const planchas = cantidad > 1 ? ` · ${cantidad} planchas` : '';

      const saved = await deps.intake.saveRotuloPdf(
        outDir, order.numero_presupuesto, order.nombre, bytes, cantidad,
      );
      if (!saved?.ok) throw new Error(saved?.error || 'No se pudo guardar el PDF.');
      const fileName = saved.fileName || 'PDF';

      await deps.intake.rotuloOrderBuilt({ id, ok: true });
      try {
        deps.notify('Pedido de rótulos procesado', `${label}${planchas}: PDF guardado en la carpeta (${fileName}).`);
      } catch (_) { /* sin permiso de notificaciones */ }
      deps.toast({ kind: 'success', text: `${label}${planchas}: PDF de rótulos guardado (${fileName}).` });
      return { ok: true, fileName };
    } catch (err) {
      try { deps.log?.('[intake-rotulos] armado falló:', err); } catch (_) { /* ignore */ }
      try {
        await deps.intake.rotuloOrderBuilt({ id, ok: false, error: err.message });
      } catch (_) { /* ignore */ }
      deps.toast({ kind: 'error', text: `Error procesando el pedido de rótulos ${label}: ${err.message}` });
      notifyOnce(id, err.message, 'Pedido de rótulos sin armar', `${label}: ${err.message}`);
      return { ok: false, error: err.message };
    }
  };
}
