// Armado AUTOMÁTICO de un pedido web de TARJETAS (cola `tarjetas`, contrato
// WEB-CRM §12), del lado de la pantalla. Mismo molde que rótulos
// (src/rotulos/intakeOrder.js):
//   1) dibuja la tarjeta en vectores con el motor de TarjetasApp
//      (dibujarTarjetaPedido) o pone el diseño propio;
//   2) la repite en la plancha oficial "Tarjetas web" (322 × 472, 25 por hoja,
//      corte rectangular por tarjeta) en tantas hojas como mandó el main
//      (ceil(cantidad / 25)): UN PDF con todas, cada hoja con sus marcas y el QR
//      del plotter (el mismo corte base para todas);
//   3) deja el corte base tarjetas-web.plt en la carpeta del server QR;
//   4) guarda el PDF sin diálogo ("PR-<n> - Tarjetas <cant>u <papel>[ - LAMINAR] (pedido <id>).pdf");
//   5) confirma al main → recién ahí se marca procesado_printlayout.
// Si algo falla, confirma ok:false (el main NO lo marca y reintenta con backoff)
// y avisa con un código fijo de motivo (una notificación por pedido y motivo).
//
// Sin React ni `window`: todo lo de afuera llega INYECTADO → se prueba en node
// (electron/intake/__tests__/tarjetas.test.cjs).
//
// deps:
//   intake   { getConfig, saveTarjetasPdf, tarjetaOrderBuilt, readFile, tarjetasAsset }
//   qrcut    { getConfig, ensureBaseCut }
//   buildPdf(template, assignments, imageMap, options) → bytes   (src/lib/exportPdf.js)
//   countPdfPages(bytes) → número de hojas
//   markType                 tipo de marca del .plt (círculos, como las grillas)
//   getBladeOffsetMm()
//   aPng(bytes, mime)        opcional: WEBP/GIF → PNG (canvas)
//   toast({kind, text}), notify(title, body), log(...)

import { dibujarTarjetaPedido, fallo } from './dibujarTarjetaPedido.js';
import { tarjetasWebTemplate, asignacionesTarjetas, qrDeLaPlancha, TARJETAS_CATALOGO_ID } from './planchaTarjetas.js';

const motivoDe = (err) => (err && typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code) ? err.code : 'ARMADO');

export function createTarjetasIntakeHandler(deps) {
  const notificados = new Map(); // id → Set(código ya avisado)

  const notifyOnce = (id, motivo, title, body) => {
    const k = String(id);
    const ya = notificados.get(k) || new Set();
    if (ya.has(motivo)) return false;
    ya.add(motivo);
    notificados.set(k, ya);
    try { deps.notify(title, body); } catch (_) { /* sin permiso de notificaciones */ }
    return true;
  };
  const olvidar = (id) => { notificados.delete(String(id)); };

  async function armarTarjetas(order) {
    const id = order?.id;
    const label = `PR-${order?.numero_presupuesto || id}`;
    const resumen = `${order?.cantidad} u. · ${order?.hojas} hoja(s)`;
    try {
      deps.toast({ kind: 'info', text: `Procesando pedido de tarjetas ${label} (${resumen})…` });
      const cfg = await deps.intake.getConfig().catch(() => null);
      const outDir = (cfg?.tarjetasOutputDir || '').replace(/[\\/]+$/, '');
      if (!outDir) throw fallo('SIN_CARPETA', 'No hay carpeta de salida de tarjetas configurada (elegila en Pedidos).');
      const hojas = Number(order.hojas);
      if (!Number.isInteger(hojas) || hojas < 1) throw fallo('CANTIDAD', `cantidad de hojas inválida (${order.hojas})`);

      // 1) La tarjeta (vectores) o el diseño propio.
      const tarjeta = await dibujarTarjetaPedido(order, {
        asset: (rel) => deps.intake.tarjetasAsset(rel),
        readFile: (p) => deps.intake.readFile(p),
        aPng: deps.aPng,
      });

      // 2) La plancha, repetida en todas las hojas.
      const template = tarjetasWebTemplate();
      const imageId = `tarjeta-${id}`;
      const imageMap = new Map([[imageId, {
        id: imageId,
        name: `Tarjeta ${label}`,
        width: tarjeta.medidas.anchoTotalMm,
        height: tarjeta.medidas.altoTotalMm,
        pdfPage: { bytes: tarjeta.frente, pageIndex: 0, key: imageId },
      }]]);
      const qc = await deps.qrcut.getConfig().catch(() => null);
      // El QR va a la altura PROPIA de esta plancha (no pisa el sangrado de la fila de abajo).
      const qrPos = qrDeLaPlancha(qc?.qrSizeMm || 8);
      if (!qrPos) throw fallo('QR', `el QR de ${qc?.qrSizeMm} mm no entra debajo de las tarjetas sin pisarlas`);
      const bytes = await deps.buildPdf(template, asignacionesTarjetas(imageId, hojas), imageMap, {
        face: 'front',
        embedBackground: false,
        layoutFitMode: 'contain',
        qr: {
          text: TARJETAS_CATALOGO_ID,
          sizeMm: qrPos.sizeMm,
          bottomMm: qrPos.bottomMm,
          centered: true,
          showText: true,
        },
      });
      const paginas = await deps.countPdfPages(bytes);
      if (paginas !== hojas) throw fallo('PDF_PAGINAS', `el PDF salió con ${paginas} hoja(s) y tenían que ser ${hojas}`);

      // 3) Corte base (idempotente). Si no se puede dejar, el pedido NO se da por
      // hecho (sin ese .plt el plotter no tiene qué cortar al leer el QR).
      let corte;
      try {
        corte = await deps.qrcut.ensureBaseCut({
          planchaId: TARJETAS_CATALOGO_ID,
          cortes: template.cortes,
          pageWidthMm: template.pageWidthMm,
          pageHeightMm: template.pageHeightMm,
          markMarginMm: template.markMarginMm,
          markType: deps.markType,
          bladeOffsetMm: deps.getBladeOffsetMm(),
        });
      } catch (err) {
        throw fallo('CORTE', `no se pudo dejar el corte base del plotter (${err?.message || err})`);
      }
      if (!corte || corte.ok === false) {
        throw fallo('CORTE', `no se pudo dejar el corte base del plotter (${corte?.error || 'sin respuesta'})`);
      }

      // 4) Guardar. Con el id del pedido: otro pedido del mismo presupuesto,
      // cantidad y papel no pisa este PDF (el main lo pone en el nombre).
      const papel = order.papel || {};
      const saved = await deps.intake.saveTarjetasPdf(outDir, order.numero_presupuesto, order.cantidad, papel.nombre, !!papel.laminado, bytes, id);
      if (!saved?.ok) throw fallo(saved?.code || 'GUARDAR', saved?.error || 'No se pudo guardar el PDF.');
      const fileName = saved.fileName || 'PDF';

      // 5) Confirmar. El PDF ya está guardado: de acá en adelante un error NO es "no se armó".
      let marca;
      try {
        marca = await deps.intake.tarjetaOrderBuilt({ id, ok: true, hojas });
      } catch (e) {
        marca = { ok: false, error: e?.message || String(e) };
      }
      if (marca && marca.ok === false) {
        const t = `${label}: PDF de tarjetas armado (${fileName}) pero no se pudo marcar en la web; se reintenta.`;
        deps.toast({ kind: 'error', text: t });
        notifyOnce(id, 'MARCAR_FALLO', 'Pedido de tarjetas sin marcar', t);
        return { ok: false, armado: true, fileName, code: 'MARCAR_FALLO', error: marca.error || 'no se pudo marcar' };
      }
      const laminar = papel.laminado ? ' · LAMINAR antes de cortar' : '';
      try { deps.notify('Pedido de tarjetas listo', `${label}: ${resumen}${laminar}. ${fileName}`); } catch (_) { /* ignore */ }
      deps.toast({ kind: 'success', text: `${label}: tarjetas listas (${resumen})${laminar} — ${fileName}.` });
      return { ok: true, fileName, bytes };
    } catch (err) {
      try { deps.log?.('[intake-tarjetas] armado falló:', err); } catch (_) { /* ignore */ }
      const code = motivoDe(err);
      try {
        await deps.intake.tarjetaOrderBuilt({ id, ok: false, error: `[${code}] ${err.message}` });
      } catch (_) { /* ignore */ }
      deps.toast({ kind: 'error', text: `Pedido de tarjetas ${label} sin armar: ${err.message}` });
      notifyOnce(id, code, 'Pedido de tarjetas sin armar', `${label}: ${err.message}`);
      return { ok: false, code, error: err.message };
    }
  }

  // Un pedido que YA se está armando acá no se arma dos veces (si el main lo
  // reenvía, se ignora: el armado en curso es el que confirma).
  const armando = new Set();
  async function handleTarjetasOrder(order) {
    const k = String(order?.id);
    if (armando.has(k)) return { ok: false, ignorado: true, code: 'YA_ARMANDO' };
    armando.add(k);
    try {
      return await armarTarjetas(order);
    } finally {
      armando.delete(k);
    }
  }

  // El main avisó que un pedido tiene datos que no sirven (no se armó).
  handleTarjetasOrder.datosInvalidos = (p) => {
    if (!p || p.id == null) return;
    deps.toast({ kind: 'error', text: p.mensaje });
    notifyOnce(p.id, p.code || 'DATOS', 'Pedido de tarjetas sin armar', p.mensaje);
  };
  // Marcado en la web (intake:order-done). Si estaba armado y recién ahora quedó, se anuncia.
  handleTarjetasOrder.ordenHecha = (p) => {
    if (!p || p.id == null) return;
    olvidar(p.id);
    if (p.remarcado) {
      const label = `PR-${p.numero_presupuesto || p.id}`;
      deps.toast({ kind: 'success', text: `${label}: pedido de tarjetas marcado procesado en la web (el PDF ya estaba en la carpeta).` });
    }
  };
  handleTarjetasOrder.ordenesIdas = (ids) => { for (const id of ids || []) olvidar(id); };
  handleTarjetasOrder.avisosRegistrados = () => notificados.size;

  return handleTarjetasOrder;
}
