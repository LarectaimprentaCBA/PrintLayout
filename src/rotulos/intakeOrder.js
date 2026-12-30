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
// pedido y MOTIVO: el main reintenta hasta 5 veces (y "Buscar ahora" habilita
// otras 5) y no tiene sentido sonar en cada una. El toast sí sale siempre. El
// motivo es un CÓDIGO FIJO (err.code: PDF_PAGINAS, PDF_INCOMPLETO,
// FALTA_TIPOGRAFIA…), nunca el texto, que puede traer números que cambian en
// cada intento ("PDF guardado incompleto: X de Y bytes").
//
// El registro de "ya avisado" se limpia cuando el pedido se procesa bien o deja
// de venir entre los pendientes. Quién decide eso es el main (única fuente):
// App.jsx le pasa al manejador sus eventos con `ordenHecha` (intake:order-done)
// y `ordenesIdas` (intake:orders-gone). Si después el pedido vuelve a fallar,
// se vuelve a notificar.
//
// "Procesado" se anuncia SOLO si el main pudo marcarlo en la web. Si el PDF se
// guardó pero la marca falló, se avisa eso; el main no lo vuelve a mandar a
// armar: solo reintenta marcarlo, y cuando lo logra llega `ordenHecha` con
// remarcado:true → recién ahí "procesado".

import { existePlancha } from './planchas.js';
import { limpiarCubres, limpiarObligatorios } from './marcaRecuadro.js';
import { MOTOR_TEXTO, motorDe } from './textLayout.js';
import { limpiarTextos } from './textoPorTamano.js';

// Renglones por tamaño que pide la receta. Una receta SIN motorTexto = 2 es de
// las reglas de antes: ahí "3" y "4" no existían y todo lo que no era "1" o "2"
// se armaba en automático. Se deja así, para que el pedido salga con los mismos
// renglones que vio el cliente (contrato web §16.2).
export function modosDeLaReceta(ov) {
  const modos = (ov && ov.lineModes && typeof ov.lineModes === 'object') ? ov.lineModes : {};
  if (motorDe(ov) === MOTOR_TEXTO) return modos;
  return Object.fromEntries(Object.entries(modos).map(([k, v]) => [k, (v === '1' || v === '2') ? v : 'auto']));
}

// Error con código fijo de motivo.
const fallo = (code, message) => Object.assign(new Error(message), { code });
// Código del motivo de un error: el suyo si lo trae; si no, uno genérico.
const motivoDe = (err) => (err && typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code) ? err.code : 'ARMADO');

export function createRotuloIntakeHandler(deps) {
  const notificados = new Map(); // id → Set(código de motivo ya avisado)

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

  const avisarProcesado = (label, detalle) => {
    try {
      deps.notify('Pedido de rótulos procesado', `${label}${detalle}`);
    } catch (_) { /* sin permiso de notificaciones */ }
  };

  async function armarRotulo(order) {
    const id = order?.id;
    const label = `PR-${order?.numero_presupuesto || id}`;
    try {
      deps.toast({ kind: 'info', text: `Procesando pedido de rótulos ${label}…` });
      const cfg = await deps.intake.getConfig().catch(() => null);
      const outDir = (cfg?.rotulosOutputDir || '').replace(/[\\/]+$/, '');
      if (!outDir) throw fallo('SIN_CARPETA', 'No hay carpeta de salida de rótulos configurada (elegila en Pedidos).');

      // overrides puede venir como objeto jsonb o como string JSON.
      let ov = order?.overrides ?? {};
      if (typeof ov === 'string') { try { ov = JSON.parse(ov); } catch { ov = {}; } }
      if (!ov || typeof ov !== 'object') ov = {};

      // Receta web → spec del escritorio (la MISMA que arma RotulosPlanchaModal y
      // que consume buildRotulosPdfBytes).
      const obligatorios = limpiarObligatorios(ov.recuadroObligatorio); // §16.5: el de la receta, no el del catálogo
      const cubres = limpiarCubres(ov.recuadroCubre); // §16.6: igual
      const textos = limpiarTextos(ov.nombrePorTamano); // §16.7: el texto propio de algún tamaño
      const spec = {
        planchaId: order.plancha_id,
        modeloId: order.modelo_id,
        fontId: order.tipografia_id,
        text: order.nombre || '',
        ...(textos ? { nombrePorTamano: textos } : {}),
        color: order.color || '#000000',
        noBox: !!ov.noBox,
        boxColor: ov.boxColor || '#ffffff',
        ...(obligatorios ? { recuadroObligatorio: obligatorios } : {}),
        ...(cubres ? { recuadroCubre: cubres } : {}),
        // objeto {grande,intermedio,chico} o número; padForSize maneja ambos + default 0.8.
        boxPadMm: ov.boxPadMm ?? undefined,
        outline: ov.outline || null,
        lineModes: modosDeLaReceta(ov),
        motorTexto: motorDe(ov), // 2 solo si la receta lo trae
        textScales: ov.textScales || {},
        boxOverrides: ov.boxOverrides || {},
      };
      if (!spec.planchaId) throw fallo('FALTA_PLANCHA', 'El pedido no trae plancha_id.');
      if (!spec.modeloId) throw fallo('FALTA_MODELO', 'El pedido no trae modelo_id.');
      if (!spec.fontId) throw fallo('FALTA_TIPOGRAFIA', 'El pedido no trae tipografia_id.');
      // Sin nombre la plancha saldría con los recuadros vacíos: no se entrega
      // así sin que nadie lo vea (queda con su motivo, para corregir en la web).
      if (!String(spec.text).trim()) throw fallo('NOMBRE_VACIO', 'El pedido no trae el nombre del rótulo: la plancha saldría sin nombre.');

      if (!existePlancha(spec.planchaId)) {
        throw fallo('PLANCHA_INEXISTENTE', `La plancha "${spec.planchaId}" del pedido no existe en esta versión de la app.`);
      }

      // Asegurar el corte base .plt de la plancha (idempotente), igual que el
      // flujo manual. Si no se puede dejar, el pedido NO se da por hecho: sin
      // ese .plt el plotter no tiene qué cortar al leer el QR.
      let corte;
      try {
        const tpl = deps.buildTemplate(spec.planchaId, spec);
        corte = await deps.qrcut.ensureBaseCut({
          planchaId: tpl.cutId,
          cortes: tpl.cortes,
          pageWidthMm: tpl.pageWidthMm,
          pageHeightMm: tpl.pageHeightMm,
          markMarginMm: tpl.markMarginMm,
          markType: deps.markType,
          bladeOffsetMm: deps.getBladeOffsetMm(),
        });
      } catch (err) {
        throw fallo('CORTE', `No se pudo dejar el corte base del plotter (${err?.message || err}).`);
      }
      if (!corte || corte.ok === false) {
        throw fallo('CORTE', `No se pudo dejar el corte base del plotter (${corte?.error || 'sin respuesta'}).`);
      }

      // Genera con el motor probado. Si el modelo/fuente no están en el catálogo
      // local, buildPdf lanza → catch → NO se marca procesado. Varias planchas
      // iguales: una página por plancha (cada una con marcas y QR); el .plt es
      // el mismo para todas. La cantidad ya viene VALIDADA por el main.
      const cantidad = order.cantidad;
      const bytes = await deps.repeatPdfPage(await deps.buildPdf(spec), cantidad);
      const planchas = cantidad > 1 ? ` · ${cantidad} planchas` : '';

      // Con el id del pedido: otro pedido del mismo presupuesto y nombre no pisa
      // este PDF (el main lo pone en el nombre del archivo).
      const saved = await deps.intake.saveRotuloPdf(
        outDir, order.numero_presupuesto, order.nombre, bytes, cantidad, id,
      );
      if (!saved?.ok) throw fallo(saved?.code || 'GUARDAR', saved?.error || 'No se pudo guardar el PDF.');
      const fileName = saved.fileName || 'PDF';

      // El PDF ya está guardado: de acá en adelante un error NO es "no se armó".
      let marca;
      try {
        marca = await deps.intake.rotuloOrderBuilt({ id, ok: true });
      } catch (e) {
        marca = { ok: false, error: e?.message || String(e) };
      }
      if (marca && marca.ok === false) {
        const texto = `${label}${planchas}: PDF armado (${fileName}) pero no se pudo marcar en la web; se reintenta.`;
        deps.toast({ kind: 'error', text: texto });
        notifyOnce(id, 'MARCAR_FALLO', 'Pedido de rótulos sin marcar', texto);
        return { ok: false, armado: true, fileName, code: 'MARCAR_FALLO', error: marca.error || 'no se pudo marcar' };
      }
      avisarProcesado(label, `${planchas}: PDF guardado en la carpeta (${fileName}).`);
      deps.toast({ kind: 'success', text: `${label}${planchas}: PDF de rótulos guardado (${fileName}).` });
      return { ok: true, fileName };
    } catch (err) {
      try { deps.log?.('[intake-rotulos] armado falló:', err); } catch (_) { /* ignore */ }
      const code = motivoDe(err);
      try {
        await deps.intake.rotuloOrderBuilt({ id, ok: false, error: `[${code}] ${err.message}` });
      } catch (_) { /* ignore */ }
      deps.toast({ kind: 'error', text: `Error procesando el pedido de rótulos ${label}: ${err.message}` });
      notifyOnce(id, code, 'Pedido de rótulos sin armar', `${label}: ${err.message}`);
      return { ok: false, code, error: err.message };
    }
  }

  // Un pedido que YA se está armando acá no se arma dos veces (si el main lo
  // reenvía, se ignora: el armado en curso es el que confirma).
  const armando = new Set();
  async function handleRotuloIntakeOrder(order) {
    const k = String(order?.id);
    if (armando.has(k)) return { ok: false, ignorado: true, code: 'YA_ARMANDO' };
    armando.add(k);
    try {
      return await armarRotulo(order);
    } finally {
      armando.delete(k);
    }
  }

  // El main avisó que el pedido quedó marcado procesado (intake:order-done).
  // Si estaba armado y recién ahora se pudo marcar, es el momento de anunciarlo.
  handleRotuloIntakeOrder.ordenHecha = (p) => {
    if (!p || p.id == null) return;
    olvidar(p.id);
    if (p.remarcado) {
      const label = `PR-${p.numero_presupuesto || p.id}`;
      avisarProcesado(label, ': quedó marcado en la web (el PDF ya estaba en la carpeta).');
      deps.toast({ kind: 'success', text: `${label}: pedido de rótulos marcado procesado en la web.` });
    }
  };
  // El main avisó que estos pedidos ya no vienen entre los pendientes.
  handleRotuloIntakeOrder.ordenesIdas = (ids) => { for (const id of ids || []) olvidar(id); };
  // Para los tests: cuántos pedidos tienen avisos registrados.
  handleRotuloIntakeOrder.avisosRegistrados = () => notificados.size;

  return handleRotuloIntakeOrder;
}
