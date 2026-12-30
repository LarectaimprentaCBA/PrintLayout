const { contextBridge, ipcRenderer } = require('electron');

// Pedidos web "listos para armar": además de pasar el aviso a la pantalla, el
// puente le confirma al main que lo RECIBIÓ, y al suscribirse le avisa que ya
// escucha (así el main reenvía los avisos que salieron antes y se perdieron).
function escucharPedidos(canal, cb) {
  const handler = (_evt, payload) => {
    try { ipcRenderer.send('intake:recibido', { canal, id: payload && payload.id }); } catch (_) { /* main cerrado */ }
    cb(payload);
  };
  ipcRenderer.on(canal, handler);
  try { ipcRenderer.send('intake:escuchando', canal); } catch (_) { /* main cerrado */ }
  return () => ipcRenderer.removeListener(canal, handler);
}

contextBridge.exposeInMainWorld('printlayout', {
  // PDF de stickers del cliente (el archivo se guarda aparte, por id).
  stickers: {
    storePdf: (bytes) => ipcRenderer.invoke('stickers:store-pdf', { bytes }),
    loadPdf: (id) => ipcRenderer.invoke('stickers:load-pdf', id),
    parsePdf: (id) => ipcRenderer.invoke('stickers:parse-pdf', { id }),
  },
  version: '0.2.0',
  // Ventana de elegir archivos con carpeta inicial (cada tipo recuerda la suya).
  // pick → { ok, archivos:[{path,name,type,size,lastModified}] } | { canceled }.
  // read(path) → bytes de UN archivo recién elegido.
  files: {
    pick: (opts) => ipcRenderer.invoke('files:pick', opts),
    read: (ruta) => ipcRenderer.invoke('files:read', ruta),
  },
  // Registro de diagnóstico temporal (bugs de uso intermitentes). Fire-and-forget.
  debug: {
    log: (msg) => ipcRenderer.send('debug:log', String(msg)),
  },
  templates: {
    list: () => ipcRenderer.invoke('templates:list'),
    save: (template) => ipcRenderer.invoke('templates:save', template),
    delete: (id) => ipcRenderer.invoke('templates:delete', id),
    parsePdf: (bytes, opts) =>
      ipcRenderer.invoke('templates:parse-pdf', { bytes, ...(opts || {}) }),
    canShare: () => ipcRenderer.invoke('templates:can-share'),
    syncPull: () => ipcRenderer.invoke('templates:sync-pull'),
    share: (template) => ipcRenderer.invoke('templates:share', template),
    deleteShared: (id) => ipcRenderer.invoke('templates:delete-shared', id),
  },
  // Tipografías instaladas en Windows (texto en la etiqueta).
  fonts: {
    listSystem: () => ipcRenderer.invoke('fonts:list-system'),
    readSystem: (id) => ipcRenderer.invoke('fonts:read-system', id),
  },
  // Sellos escolares (dibujos, tipografías, sugeridos y publicar).
  sellos: {
    estado: () => ipcRenderer.invoke('sellos:estado'),
    svgs: () => ipcRenderer.invoke('sellos:svgs'),
    carpetaElegir: () => ipcRenderer.invoke('sellos:carpeta-elegir'),
    dibujosAplicar: (cambios) => ipcRenderer.invoke('sellos:dibujos-aplicar', cambios),
    nombresElegir: () => ipcRenderer.invoke('sellos:nombres-elegir'),
    nombresGuardar: (cambios) => ipcRenderer.invoke('sellos:nombres-guardar', cambios),
    dibujoEditar: (id, cambios) => ipcRenderer.invoke('sellos:dibujo-editar', { id, cambios }),
    tipografiaElegir: () => ipcRenderer.invoke('sellos:tipografia-elegir'),
    tipografiaAviso: (t) => ipcRenderer.invoke('sellos:tipografia-aviso', t),
    tipografiaAgregar: (t) => ipcRenderer.invoke('sellos:tipografia-agregar', t),
    tipografiaEditar: (id, cambios) => ipcRenderer.invoke('sellos:tipografia-editar', { id, cambios }),
    tipografiaLeer: (id) => ipcRenderer.invoke('sellos:tipografia-leer', id),
    sugeridoGuardar: (s) => ipcRenderer.invoke('sellos:sugerido-guardar', s),
    sugeridoBorrar: (id) => ipcRenderer.invoke('sellos:sugerido-borrar', id),
    listasConfirmar: () => ipcRenderer.invoke('sellos:listas-confirmar'),
    respaldos: () => ipcRenderer.invoke('sellos:respaldos'),
    respaldoVolver: (nombre) => ipcRenderer.invoke('sellos:respaldo-volver', nombre),
    webComparar: () => ipcRenderer.invoke('sellos:web-comparar'),
    publicar: (opts) => ipcRenderer.invoke('sellos:publicar', opts),
  },
  // Rótulos escolares (cargar tipografías + modelos).
  rotulos: {
    fontsList: () => ipcRenderer.invoke('rotulos:fonts-list'),
    fontAdd: () => ipcRenderer.invoke('rotulos:font-add'),
    fontRemove: (id) => ipcRenderer.invoke('rotulos:font-remove', id),
    fontEnLaWeb: (id) => ipcRenderer.invoke('rotulos:font-en-la-web', id),
    fontApagarWeb: (id) => ipcRenderer.invoke('rotulos:font-apagar-web', id),
    artesMal: () => ipcRenderer.invoke('rotulos:artes-mal'),
    modelsList: () => ipcRenderer.invoke('rotulos:models-list'),
    listas: () => ipcRenderer.invoke('rotulos:listas'),
    listasConfirmar: () => ipcRenderer.invoke('rotulos:listas-confirmar'),
    nombresElegir: () => ipcRenderer.invoke('rotulos:nombres-elegir'),
    nombresGuardar: (cambios, opts) => ipcRenderer.invoke('rotulos:nombres-guardar', { ...opts, cambios }),
    modelSave: (payload) => ipcRenderer.invoke('rotulos:model-save', payload),
    modelRemove: (id) => ipcRenderer.invoke('rotulos:model-remove', id),
    // "Cargar carpeta": muchos modelos de una vez.
    carpetaElegir: () => ipcRenderer.invoke('rotulos:carpeta-elegir'),
    carpetaLeer: (rel) => ipcRenderer.invoke('rotulos:carpeta-leer', rel),
    modelsRespaldar: () => ipcRenderer.invoke('rotulos:models-respaldar'),
    modelsOrdenar: (ids) => ipcRenderer.invoke('rotulos:models-ordenar', ids),
    // Anotar en tamaños de modelos (marca por tamaño, "Para revisar", recuadros de un respaldo).
    modelsAnotar: (cambios, opts) => ipcRenderer.invoke('rotulos:models-anotar', { cambios, copia: !!opts?.copia }),
    respaldosListar: () => ipcRenderer.invoke('rotulos:respaldos-listar'),
    respaldoLeer: (nombre) => ipcRenderer.invoke('rotulos:respaldo-leer', nombre),
    respaldoMirar: (nombre) => ipcRenderer.invoke('rotulos:respaldo-mirar', nombre),
    respaldoRestaurar: (nombre) => ipcRenderer.invoke('rotulos:respaldo-restaurar', nombre),
    readImage: (arg) => ipcRenderer.invoke('rotulos:read-image', arg),
    readFont: (id) => ipcRenderer.invoke('rotulos:read-font', id),
    savePdf: (defaultName, bytes) => ipcRenderer.invoke('rotulos:save-pdf', { defaultName, bytes }),
    getConfig: () => ipcRenderer.invoke('rotulos:get-config'),
    setConfig: (patch) => ipcRenderer.invoke('rotulos:set-config', patch),
    chooseDir: () => ipcRenderer.invoke('rotulos:choose-dir'),
    migrateToShared: (opts) => ipcRenderer.invoke('rotulos:migrate-to-shared', opts),
    publishWeb: (opts) => ipcRenderer.invoke('rotulos:publish-web', opts),
    webComparar: () => ipcRenderer.invoke('rotulos:web-comparar'),
    pedidosSinArmar: (ids) => ipcRenderer.invoke('rotulos:pedidos-sin-armar', ids),
  },
  workStates: {
    list: () => ipcRenderer.invoke('work-states:list'),
    load: (templateId) => ipcRenderer.invoke('work-states:load', templateId),
    save: (templateId, state) =>
      ipcRenderer.invoke('work-states:save', { templateId, state }),
    delete: (templateId) => ipcRenderer.invoke('work-states:delete', templateId),
  },
  jobs: {
    list: () => ipcRenderer.invoke('jobs:list'),
    load: (id) => ipcRenderer.invoke('jobs:load', id),
    save: (payload) => ipcRenderer.invoke('jobs:save', payload),
    delete: (id) => ipcRenderer.invoke('jobs:delete', id),
    saveAs: (payload, defaultName, currentPath) =>
      ipcRenderer.invoke('jobs:save-as', { payload, defaultName, currentPath }),
    // Solo el diálogo (no escribe): → { ok, path } | { canceled }.
    // currentPath = el .pljob que ya tiene la pestaña: la ventana abre en su carpeta.
    pickSavePath: (defaultName, currentPath) =>
      ipcRenderer.invoke('jobs:pick-save-path', { defaultName, currentPath }),
    saveToPath: (filePath, payload) =>
      ipcRenderer.invoke('jobs:save-to-path', { path: filePath, payload }),
    openFromFile: () => ipcRenderer.invoke('jobs:open-from-file'),
    loadFromPath: (filePath) =>
      ipcRenderer.invoke('jobs:load-from-path', { path: filePath }),
    // Doble clic en un .pljob asociado a la app: el main manda la ruta por este
    // canal. Devuelve una función para desuscribir. cb recibe la ruta del archivo.
    onOpenJobFile: (cb) => {
      const listener = (_e, filePath) => cb(filePath);
      ipcRenderer.on('open-pljob-file', listener);
      return () => ipcRenderer.removeListener('open-pljob-file', listener);
    },
  },
  openTabs: {
    load: () => ipcRenderer.invoke('open-tabs:load'),
    save: (payload) => ipcRenderer.invoke('open-tabs:save', payload),
  },
  paperPresets: {
    list: () => ipcRenderer.invoke('paper-presets:list'),
    save: (preset) => ipcRenderer.invoke('paper-presets:save', preset),
    delete: (id) => ipcRenderer.invoke('paper-presets:delete', id),
    canSync: () => ipcRenderer.invoke('paper-presets:can-sync'),
    syncPull: () => ipcRenderer.invoke('paper-presets:sync-pull'),
    syncPush: () => ipcRenderer.invoke('paper-presets:sync-push'),
  },
  plotter: {
    sendCut: (payload) => ipcRenderer.invoke('plotter:send-cut', payload),
    // Escribe el corte como .plt en la carpeta del server QR (no lo envía por socket).
    exportCut: (payload) => ipcRenderer.invoke('plotter:export-cut', payload),
  },
  dobble: {
    importRecipe: () => ipcRenderer.invoke('dobble:import-recipe'),
    // Guardado silencioso del PDF final (sin diálogo) para el exportador
    // automático. El main arma el nombre "PR-<presupuesto> - <mazo> (pedido <id>).pdf".
    saveSilent: (dir, numeroPresupuesto, nombreMazo, bytes, pedidoId) =>
      ipcRenderer.invoke('dobble:save-pdf-silent', { dir, numeroPresupuesto, nombreMazo, bytes, pedidoId }),
    // Elegir el PDF ya armado de un mazo de catálogo (mapa mazo_id → PDF).
    choosePdf: () => ipcRenderer.invoke('dobble:choose-pdf'),
  },
  contour: {
    tracePotrace: (arrayBuffer, opts) =>
      ipcRenderer.invoke('contour:trace-potrace', arrayBuffer, opts),
  },
  // Publicar / gestionar mazos Dobble de la web /busca2.
  busca2: {
    publishMazo: (payload) => ipcRenderer.invoke('busca2:publish-mazo', payload),
    listMazos: () => ipcRenderer.invoke('busca2:list-mazos'),
    updateMazo: (id, fields) => ipcRenderer.invoke('busca2:update-mazo', { id, fields }),
    deleteMazo: (id) => ipcRenderer.invoke('busca2:delete-mazo', { id }),
    // Pasa a caché largo las imágenes de mazos ya publicadas a la vieja.
    renovarCache: () => ipcRenderer.invoke('busca2:renovar-cache'),
  },
  pdf: {
    // kind (opcional) = memoria de carpeta de esa ventana ('exportar-pdf' si no se dice).
    save: (defaultName, bytes, kind) =>
      ipcRenderer.invoke('export:save-pdf', { defaultName, bytes, kind }),
    saveImage: (defaultName, dataUrl) =>
      ipcRenderer.invoke('export:save-image', { defaultName, dataUrl }),
    repair: () => ipcRenderer.invoke('pdf:repair'),
    print: (payload) => ipcRenderer.invoke('print:pdf', payload),
    listPrinters: () => ipcRenderer.invoke('print:list-printers'),
    openPrinterConfig: (deviceName) =>
      ipcRenderer.invoke('print:open-printer-config', { deviceName }),
    resetPrinterConfig: (deviceName) =>
      ipcRenderer.invoke('print:reset-printer-config', { deviceName }),
    hasPrinterConfig: (deviceName) =>
      ipcRenderer.invoke('print:has-printer-config', { deviceName }),
    printerConfigInfo: (deviceName) =>
      ipcRenderer.invoke('print:printer-config-info', { deviceName }),
    extractImages: (bytes) => ipcRenderer.invoke('pdf:extract-images', { bytes }),
    renderRegions: (bytes, dpi) => ipcRenderer.invoke('pdf:render-regions', { bytes, dpi }),
    // Dónde está cada pieza de un PDF armado (tarjetas de Corel/Canva).
    splitPieces: (bytes) => ipcRenderer.invoke('pdf:split-pieces', { bytes }),
    // Copia sin la protección de un PDF con contraseña de dueño (ver unlock_pdf.py).
    unlock: (bytes) => ipcRenderer.invoke('pdf:unlock', { bytes }),
    readExtractedImage: (filePath) =>
      ipcRenderer.invoke('pdf:read-extracted-image', { path: filePath }),
    cleanupExtracted: (tmpDir) =>
      ipcRenderer.invoke('pdf:cleanup-extracted', { tmpDir }),
    toImageSaveBatch: (files) =>
      ipcRenderer.invoke('pdf-to-image:save-batch', { files }),
  },
  shell: {
    showItem: (p) => ipcRenderer.invoke('shell:show-item', p),
  },
  // Vectorizar (imagen → vector). cargar/trazar tardan: el avance llega por
  // onProgreso ({ etapa, pct }). cerrar suelta el motor (y corta lo que esté haciendo).
  vectorizar: {
    disponible: () => ipcRenderer.invoke('vectorizar:disponible'),
    cargar: (bytes, mejorar) => ipcRenderer.invoke('vectorizar:cargar', { bytes, mejorar }),
    trazar: (grupos) => ipcRenderer.invoke('vectorizar:trazar', { grupos }),
    guardar: (tipo, nombre, mm) => ipcRenderer.invoke('vectorizar:guardar', { tipo, nombre, mm }),
    hoja: (mm, lado) => ipcRenderer.invoke('vectorizar:hoja', { mm, lado }),
    cerrar: () => ipcRenderer.invoke('vectorizar:cerrar'),
    onProgreso: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('vectorizar:progreso', handler);
      return () => ipcRenderer.removeListener('vectorizar:progreso', handler);
    },
  },
  // Mejorar imagen / Quitar fondo. procesar aplica las opciones y devuelve la
  // vista (PNG); el avance llega por onProgreso ({ etapa, pct, mb?, totalMb? }).
  imagenIA: {
    disponible: () => ipcRenderer.invoke('imagen:disponible'),
    cargar: (bytes) => ipcRenderer.invoke('imagen:cargar', { bytes }),
    procesar: (op, lado) => ipcRenderer.invoke('imagen:procesar', { op, lado }),
    guardar: (nombre, transparente) => ipcRenderer.invoke('imagen:guardar', { nombre, transparente }),
    completa: () => ipcRenderer.invoke('imagen:completa'),
    cerrar: () => ipcRenderer.invoke('imagen:cerrar'),
    onProgreso: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('imagen:progreso', handler);
      return () => ipcRenderer.removeListener('imagen:progreso', handler);
    },
  },
  revistaMaker: {
    open: () => ipcRenderer.invoke('revistamaker:open'),
    onStatus: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('revistamaker:status', handler);
      return () => ipcRenderer.removeListener('revistamaker:status', handler);
    },
  },
  updater: {
    onStatus: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('updater:status', handler);
      return () => ipcRenderer.removeListener('updater:status', handler);
    },
    installNow: () => ipcRenderer.invoke('updater:install-now'),
    checkNow: () => ipcRenderer.invoke('updater:check-now'),
  },
  // Copiar y pegar con otros programas (ver electron/clipboard.cjs).
  clipboard: {
    writeImage: (bytes) => ipcRenderer.invoke('clipboard:write-image', bytes),
    isOwn: () => ipcRenderer.invoke('clipboard:is-own'),
    paste: () => ipcRenderer.invoke('clipboard:paste'),
  },
  app: {
    // Reporta cuántas tabs tienen cambios sin guardar (el main lo usa para el
    // aviso de cierre, sin depender de que el renderer responda).
    setDirtyCount: (n) => ipcRenderer.send('app:dirty-count', n),
  },
  // Entrada automática de pedidos de fotos (Supabase).
  intake: {
    getConfig: () => ipcRenderer.invoke('intake:get-config'),
    isLaRecta: () => ipcRenderer.invoke('intake:is-la-recta'),
    setConfig: (patch) => ipcRenderer.invoke('intake:set-config', patch),
    setActive: (activo) => ipcRenderer.invoke('intake:set-active', activo),
    chooseDir: () => ipcRenderer.invoke('intake:choose-dir'),
    testConnection: () => ipcRenderer.invoke('intake:test-connection'),
    pollNow: () => ipcRenderer.invoke('intake:poll-now'),
    readFile: (localPath) => ipcRenderer.invoke('intake:read-file', localPath),
    orderBuilt: (payload) => ipcRenderer.invoke('intake:order-built', payload),
    dobbleOrderBuilt: (payload) => ipcRenderer.invoke('intake:dobble-order-built', payload),
    rotuloOrderBuilt: (payload) => ipcRenderer.invoke('intake:rotulo-order-built', payload),
    // Tarjetas (tabla pedidos): confirmar armado, guardar el PDF, recursos de la web.
    tarjetaOrderBuilt: (payload) => ipcRenderer.invoke('intake:tarjeta-order-built', payload),
    saveTarjetasPdf: (dir, numeroPresupuesto, cantidad, papelNombre, laminado, bytes, pedidoId) =>
      ipcRenderer.invoke('intake:save-tarjetas-pdf', { dir, numeroPresupuesto, cantidad, papelNombre, laminado, bytes, pedidoId }),
    tarjetasAsset: (rel) => ipcRenderer.invoke('intake:tarjetas-asset', rel),
    // Letra del texto debajo de la foto: { ok, bytes, familia } | { ok: false, code, error }.
    fuenteFoto: (id) => ipcRenderer.invoke('intake:fuente-foto', id),
    // Panel: pedidos con error, "Ya lo resolví a mano", resguardo de la Fase 2.
    getErrored: () => ipcRenderer.invoke('intake:get-errored'),
    resolverAMano: (cola, id) => ipcRenderer.invoke('intake:resolver-a-mano', { cola, id }),
    tarjetasYaImpresas: () => ipcRenderer.invoke('intake:tarjetas-ya-impresas'),
    // Marca procesados EXACTAMENTE los pedidos que se le mostraron al operador.
    marcarTarjetasYaImpresas: (pedidos) => ipcRenderer.invoke('intake:marcar-tarjetas-ya-impresas', pedidos),
    volverAArmar: (cola, id, numero) => ipcRenderer.invoke('intake:volver-a-armar', { cola, id, numero }),
    tarjetasArmadas: (numero) => ipcRenderer.invoke('intake:tarjetas-armadas', { numero }),
    // Un pedido no se pudo armar (o quedó en error): { cola, id, numero_presupuesto, code, etapa, mensaje }.
    onOrderFailed: (cb) => {
      const handler = (_e, payload) => cb(payload);
      ipcRenderer.on('intake:order-failed', handler);
      return () => ipcRenderer.removeListener('intake:order-failed', handler);
    },
    // Guarda silencioso el PDF de un pedido de rótulos. El main arma el nombre
    // "PR-<presupuesto> - <nombre> (pedido <id>).pdf".
    saveRotuloPdf: (dir, numeroPresupuesto, nombre, bytes, cantidad = 1, pedidoId) =>
      ipcRenderer.invoke('intake:save-rotulo-pdf', { dir, numeroPresupuesto, nombre, bytes, cantidad, pedidoId }),
    // Guarda silencioso el PDF listo-para-imprimir de un pedido de fotos.
    savePhotoPdf: (filePath, bytes) =>
      ipcRenderer.invoke('intake:save-photo-pdf', { filePath, bytes }),
    publishCatalog: (rows) => ipcRenderer.invoke('intake:publish-catalog', rows),
    publishConfig: (clave, valor) => ipcRenderer.invoke('intake:publish-config', { clave, valor }),
    // Eventos push del main:
    onOrderReady: (cb) => escucharPedidos('intake:order-ready', cb),
    onDobbleOrderReady: (cb) => escucharPedidos('intake:dobble-order-ready', cb),
    // Pedido de rótulos con cantidad inválida (no se armó): para avisar en pantalla.
    onRotuloOrderInvalid: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('intake:rotulo-order-invalid', handler);
      return () => ipcRenderer.removeListener('intake:rotulo-order-invalid', handler);
    },
    // Pedidos que dejaron de venir entre los pendientes de su cola: { cola, ids }.
    onOrdersGone: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('intake:orders-gone', handler);
      return () => ipcRenderer.removeListener('intake:orders-gone', handler);
    },
    // Pedido marcado procesado en la web: { cola, id, numero_presupuesto,
    // remarcado } (remarcado = estaba armado y recién ahora se pudo marcar).
    onOrderDone: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('intake:order-done', handler);
      return () => ipcRenderer.removeListener('intake:order-done', handler);
    },
    onTarjetaOrderReady: (cb) => escucharPedidos('intake:tarjeta-order-ready', cb),
    // Pedido de tarjetas con datos que no sirven (no se armó): para avisar en pantalla.
    onTarjetaOrderError: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('intake:tarjeta-order-error', handler);
      return () => ipcRenderer.removeListener('intake:tarjeta-order-error', handler);
    },
    onRotuloOrderReady: (cb) => escucharPedidos('intake:rotulo-order-ready', cb),
    onStatus: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('intake:status', handler);
      return () => ipcRenderer.removeListener('intake:status', handler);
    },
    onLog: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('intake:log', handler);
      return () => ipcRenderer.removeListener('intake:log', handler);
    },
  },
  // Servidor de corte QR (nuestra File Center, reemplazo de QRFileCut.exe).
  qrcut: {
    getConfig: () => ipcRenderer.invoke('qrcut:get-config'),
    getStatus: () => ipcRenderer.invoke('qrcut:get-status'),
    setConfig: (patch) => ipcRenderer.invoke('qrcut:set-config', patch),
    reconnect: () => ipcRenderer.invoke('qrcut:reconnect'),
    forceRelease: () => ipcRenderer.invoke('qrcut:force-release'),
    chooseDir: () => ipcRenderer.invoke('qrcut:choose-dir'),
    // Asegura el corte base <planchaId>.plt en la carpeta QR (lo genera si falta).
    ensureBaseCut: (payload) => ipcRenderer.invoke('qrcut:ensure-base-cut', payload),
    // Firewall: ¿está permitida la entrada de cortes de otras PC? / permitirla (UAC).
    checkFirewall: () => ipcRenderer.invoke('qrcut:check-firewall'),
    allowFirewall: () => ipcRenderer.invoke('qrcut:allow-firewall'),
    // Eventos push del main:
    onStatus: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('qrcut:status', handler);
      return () => ipcRenderer.removeListener('qrcut:status', handler);
    },
    onLog: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('qrcut:log', handler);
      return () => ipcRenderer.removeListener('qrcut:log', handler);
    },
  },
  // "Imprimir con PrintLayout" (ventana del clic derecho de Windows).
  quickprint: {
    getFiles: () => ipcRenderer.invoke('quickprint:get-files'),
    readFile: (filePath) => ipcRenderer.invoke('quickprint:read-file', filePath),
    pageInfo: (deviceName) => ipcRenderer.invoke('quickprint:page-info', { deviceName }),
    pdfInfo: (filePath) => ipcRenderer.invoke('quickprint:pdf-info', { path: filePath }),
    renderPdfPage: (filePath, pageIndex, dpi) =>
      ipcRenderer.invoke('quickprint:render-pdf-page', { path: filePath, pageIndex, dpi }),
    // Impresión de fotos por streaming (una hoja a la vez → memoria plana).
    photosBegin: () => ipcRenderer.invoke('quickprint:photos-begin'),
    photosAdd: (id, buffer) => ipcRenderer.invoke('quickprint:photos-add', { id, buffer }),
    photosPrint: (id, opts) => ipcRenderer.invoke('quickprint:photos-print', { id, ...opts }),
    photosCancel: (id) => ipcRenderer.invoke('quickprint:photos-cancel', { id }),
    printPdf: (payload) => ipcRenderer.invoke('quickprint:print-pdf', payload),
    close: () => ipcRenderer.invoke('quickprint:close'),
    onFilesAdded: (cb) => {
      const handler = (_evt, payload) => cb(payload);
      ipcRenderer.on('quickprint:files-added', handler);
      return () => ipcRenderer.removeListener('quickprint:files-added', handler);
    },
  },
  // Calibración de color por impresora.
  color: {
    listPrinters: () => ipcRenderer.invoke('color:list-printers'),
    list: () => ipcRenderer.invoke('color:list'),
    forDevice: (deviceName) => ipcRenderer.invoke('color:for-device', deviceName),
    save: (cal) => ipcRenderer.invoke('color:save', cal),
    delete: (id) => ipcRenderer.invoke('color:delete', id),
    setActive: (id, active) => ipcRenderer.invoke('color:set-active', { id, active }),
    getManualIp: () => ipcRenderer.invoke('color:get-manual-ip'),
    setManualIp: (queue, ip) => ipcRenderer.invoke('color:set-manual-ip', { queue, ip }),
    // Asignar una COLA a una impresora de calibración (rec = {ip, queueName, port} o null para quitar).
    setManualPrinter: (queue, rec) => ipcRenderer.invoke('color:set-manual-printer', { queue, ...(rec || {}) }),
    resolveActive: (deviceName) => ipcRenderer.invoke('color:resolve-active', { deviceName }),
    canShare: () => ipcRenderer.invoke('color:can-share'),
    share: (id) => ipcRenderer.invoke('color:share', id),
    deleteShared: (id) => ipcRenderer.invoke('color:delete-shared', id),
    syncPull: () => ipcRenderer.invoke('color:sync-pull'),
    // Perfil ICC exportado: los bytes los arma el renderer, el main los escribe.
    writeIcc: (payload) => ipcRenderer.invoke('color:write-icc', payload),
    saveIccAs: (defaultName, bytes) => ipcRenderer.invoke('color:save-icc-as', { defaultName, bytes }),
    openPerfiles: (id) => ipcRenderer.invoke('color:open-perfiles', id),
    perfilesInfo: () => ipcRenderer.invoke('color:perfiles-info'),
    // Cartas de prueba para imprimir desde afuera (PNG + PDF a tamaño real).
    writeCartas: (sessionId, files) => ipcRenderer.invoke('color:write-cartas', { sessionId, files }),
    openDir: (dir) => ipcRenderer.invoke('color:open-dir', dir),
  },
});
