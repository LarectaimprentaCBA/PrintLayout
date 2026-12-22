# Auditoría v0.1.242 — hallazgos (notas mías, para no perderlos). C=confirmado P=plausible. [V]=lo verifiqué yo
## 5 Pedidos web
G5.1 [V nombres] dos pedidos mismo presupuesto+nombre -> mismo archivo, el 2º pisa (save-pdf.cjs:89,:45; tarjetas.cjs:120). P que la web mande 2 filas así
M5.2 pedido fotos ~35-50 fotos un tamaño: JSON.stringify >512MB falla siempre (main.cjs:571, images.js PNG dataUrl)
M5.3 rótulos: carácter que falta en la fuente -> fuente sustituta sin aviso (src/rotulos/drawOverlay.js); nombre vacío arma igual
M5.4 modo "abrir": pedido incompleto reabre pestañas en cada reintento (App.jsx:3467)
M5.5 sin tope de pedidos armándose a la vez (service.cjs tick)
M5.6 evento order-ready perdido antes de que React escuche -> "en vuelo" para siempre (service.cjs:45,373)
M5.7 fotos: fallo de ensureBaseCut / del PDF se traga y se marca OK (App.jsx:3410-3466)
M5.8 dos PCs con la cola prendida procesan lo mismo (sin claim en base)
m5.9 re-armar con otra cantidad deja el PDF viejo al lado; m5.10 content-length con gzip; m5.11 resolver a mano no limpia bucket; m5.12 JPG de tarjeta sin chequear proporción
## 3 Exportar/imprimir
G3.1 PDF que pdf-lib no abre (protegido): hoja en blanco CON marcas y QR, sin aviso (exportPdf.js:536,440,510). mecánica C, alcance P
G3.2 P pedido fotos web sobre plantilla grilla con customPaper: marcas en papel real, corte base sin correr (App.jsx:3411 vs 3437)
M3.3 C "Color hacia afuera" se ve en pantalla pero no sale si el PDF va en vectores (exportPdf.js:856) desde v0.1.237
M3.4 C medidas múltiples+Rellenar: foto girada 90 recorta con caras sin girar (exportPdf.js:403 rotatedVariant)
M3.5 C texto etiqueta: Ctrl+Z tras "Quitar hoja" desfasa textos (App.jsx:4371)
M3.6 PrintHelper.cs:432 devuelve OK aunque una hoja no se dibujó (hoja en blanco en la pila)
M3.7 P imprimir "Actual" rasteriza TODAS las hojas (exportPdf.js:1134)
m3.8 P ajuste % cambia tamaño de papel pedido al driver sin preferencias guardadas; m3.9 contorno multi-hoja: marcas/QR dependen de hoja 1; m3.10 export doble faz F1..Fn B1..Bn sin ajuste dorso; m3.11 dorso derivado pierde cell.shape; m3.12 doExport sin face
Mejoras: avisar si papel del driver != hoja; "Actual" recordado; guardar .plt si salió alguna hoja; cruz registro dentro del disco de la marca
## 2 Contorno
G2.1 C editar/recortar/girar imagen NO actualiza contorno ni con Recalcular (cache por id; App.jsx:3062, stickerContour.js:265)
G2.2 C PNG transparente con borde negro: el borde se toma como fondo (solidBgRemoval.js:16-53)
G2.3 C(leído) contorno en plantillas con pages (medidas múltiples 2+ hojas) usa celdas de hoja 1 (App.jsx:3143)
G2.4 C celda que gira la imagen 90: contorno sin girar, sin aviso (stickerContour.js:97)
G2.5 C cortesPorPagina viejo pisa el corte regenerado: cambiar Forma/Margen/Agujero no cambia el corte real (App.jsx:1475, templates.js:228)
M2.6 C borde blanco en contorno: corte sobre celda entera; M2.7 "Cantidad por foto" en contorno abre pestaña que dice Contorno y corta rectángulos (App.jsx:3019)
M2.8 P dos trazados solapados, gana el viejo; m2.9 Vaciar todo deja cortes viejos; m2.10 trabajos viejos sin firma; m2.11 stickers PDF avisos; m2.12 ImageTracer ignora 3000px
Mejoras: bloquear Imprimir/Cortar con contorno desactualizado; .plt de contorno no se re-sincroniza
## 6 Hoja en blanco / portapapeles / editores
(G6.1 = G2.1, confirmado por 2 auditores independientes con script) fix: huella(dataUrl) de pdfRegion.js en traceKey + firma
M6.2 P agregar archivos a hoja en blanco y cambiar de pestaña antes de que carguen: items en A, imágenes en B -> "falta la imagen", export las saltea callado (App.jsx:1971, FreeSheet.jsx:396)
M6.3 recortar en hoja en blanco imagen de PDF sin physicalSizeMm cambia escala ~41% (FreeSheet.jsx:499, cropBest.js:86) mate C, alcance P
(M6.4 = M3.4 caras sin girar, 2 auditores)
M6.5 C abrir Recortar en hoja en blanco borra el deshacer (FreeSheet.jsx:139); cambiar pestaña también; el recorte no se deshace
m6.6 P atajos de hoja en blanco actúan con Imprimir abierto (flechas, Supr, L/R/T…) FreeSheet.jsx:419
m6.7 Ctrl+V pega copia interna vieja; m6.8 C girar imagen no gira focalPoint (App.jsx:4455); m6.9 C PDF en hoja en blanco sale raster máx 3000px (SRA3 ~161ppp) freeSheetPdf.js:47
Mejoras: avisar antes de imprimir hoja en blanco si hay item fuera del papel o "falta la imagen"; podar imágenes sin usar; atajos Ctrl+Tab/W con ventana abierta (App.jsx:1077)
## 7 Armado de hojas / importar PDF
G7.1 C Duplicar / Adaptar a otra hoja copian cutId -> dos plantillas escriben el mismo .plt (App.jsx:4115,1675,4056,1561); renombrar tampoco lo cambia
G7.2 C(script) "Cantidad por foto" en acomodar-por-tamaño con proporciones mezcladas: imágenes caen en celdas de otra (buildUniformCutPages App.jsx:170; repackByQuantity :2964; submitAutoPack :2768 con marcas)
(G7.3 = G2.5 cortesPorPagina viejo, 2 auditores)
G7.4 C "Medidas" del administrador de plantillas: vuelve a margen/forma viejos (gridParams congelado), pierde agujero y esquinas redondeadas, y está habilitado para tags/medidas múltiples (los convierte en grilla) App.jsx:4022,4149
M7.5 "Cantidad por foto" pierde la reserva del QR (fila encima del QR) ImagePackModal.jsx:117, App.jsx:2976
M7.6 plantilla medidas múltiples con una dimensión común se toma por acomodar-por-tamaño (getSizeRecipe App.jsx:2862)
M7.7 P posar mazo desde PDF: frente y dorso giran 90 igual -> dorso cabeza abajo con volteo libro (App.jsx:2513, 4278)
M7.8 C modal grilla: "Corte lineal"/"continuo" quedan tildados ocultos al cambiar de forma (GridUploadModal.jsx:63, grid.js:362)
M7.9 "Editar PDF" de un PDF protegido guarda archivo roto (pdfEdit.js:34)
M7.10 P plantilla PDF doble faz asimétrica: pares frente/dorso por índice mal
m7.11 destino "acomodar" queda pegado si falla un PDF; carrera al posar; m7.12 C(script) grilla pierde una columna en calces exactos (grid.js:32, falta tolerancia)
Mejoras: PDF a imagen sin DPI en el archivo; importar PDF por modal = raster 3000px; rasterizar 100+ páginas sin límite
## 9 Pantalla principal
G9.1 C "Guardar y cerrar" (o "Guardar como" del clic derecho) sobre una pestaña NO activa guarda el trabajo de la pestaña activa encima del archivo de la otra (App.jsx:1424-1445, 1145 buildJobPayload, 5469)
G9.2 C pestaña de rótulos: tocar Forma/Margen corte/Margen marcas (o "Hoja") reescribe el <plancha>.plt fijo que usan todos los pedidos (PropertiesSidebar.jsx:834-949, App.jsx:1456, 4904, 4839; baseCut.cjs:46)
G9.3 C plantillas modelo-PDF: los controles de corte reemplazan el corte del PDF por rectángulos de las celdas (App.jsx:1485)
(G9.4 = G2.5/G7.3 cortesPorPagina, 3 auditores, uno con script) (G9.5 = G2.3 contorno multi-hoja pages) (G9.6 = G7.4 Editar medidas)
M9.7 P imágenes que terminan de cargar tras cambiar de pestaña caen en la otra (App.jsx:4423); imprimir usa la pestaña activa al confirmar
M9.8 C muchos cambios no marcan "sin guardar": borde blanco, forma, margen, agujero, Enteras/Rellenar, doble faz, hoja… (App.jsx:1596) -> se cierra sin preguntar
M9.9 C con Corte lineal, Agujero/Forma/Margen corte se ven activos y no hacen nada (App.jsx:1516)
M9.10 C "Adaptar a otra hoja" nunca aparece (App.jsx:5562 !selected.temporal) y la zona segura del editor no se guarda (6276)
M9.11 P cambiar entre 2 pestañas con el mismo cutId reescribe el .plt (App.jsx:4902 cutSyncSeenRef)
m9.12 Supr / Ctrl+W / Ctrl+Tab con ventana abierta; "Radio puntas" fuerza 3 al borrar (no deja tipear 5); QR tamaño con coma "10,5" -> NaN y dice Guardado (QrCutPanelModal.jsx:303); Reemplazar en Polaroid sin marco; rótulos dejan soltar imágenes que no se usan
Pares sin probar: texto etiqueta + por cantidad; troquelado + cortes por hoja; contorno 2+ hojas + guardar como plantilla; hoja chica + QR
## 8 Color / impresión rápida / arranque y actualización
G8.1 C(script) al sincronizar quedan DOS calibraciones activas para la misma impresora; otras PCs usan la vieja (main.cjs:2284, color/store.cjs:92,115)
G8.2 impresión rápida PDF "Hoja por hoja" + doble faz: misma página en ambas caras (quickprint/service.cjs:483) orden C, papel P
M8.3 C impresión rápida: fotos que no cargan se saltean sin aviso (PhotoView.jsx:38)
M8.4 C "Reiniciar e instalar" antes de que termine la descarga: app queda en bandeja sin ventana (App.jsx:5246, main.cjs:2357)
M8.5 identificar impresora tiene 900 ms (acá tarda 605-688): sale sin corrección o falso aviso (print-core.cjs:46, printers.cjs:91)
M8.6 P impresión rápida en impresora sin configurar pide papel a medida al driver (PrintHelper.cs:1005)  (= m3.8 misma raíz)
M8.7 C(script) nombres de impresora con acento/ñ llegan rotos -> no se puede usar (main.cjs:1773, printers.cjs:37)
M8.8 C impresión rápida: datos de papel de la impresora anterior al cambiar (QuickPrintApp.jsx:71)
M8.9 P instructivo ICC dice que no se pisa; con perfil en la cola corrige dos veces
M8.10 C salir / reiniciar e instalar no mira si hay corte, relay o impresión en curso; autoguardado 800 ms sin vaciar (main.cjs:245)
(m8.11 = M3.6 PrintHelper OK con hoja fallida, 2 auditores) m8.12 asignación manual apaga corrección en otra cola de la misma impresora
Mejoras: mostrar qué corrección se va a aplicar; limpiar temporales al arrancar; GS sin timeout
## 1 Cortes y plotter
G1.1 C(leído) dos trabajos de la MISMA plantilla guardada comparten cutId -> mismo QR y mismo .plt; el último que imprime gana (contorno de cliente B se corta sobre hojas de A); cambiar de pestaña reescribe el .plt (App.jsx:1575-1594, 4902-4923, 5045). El código ya lo reconoce solo para tags (1578)
(G1.2 = G7.1 Duplicar copia cutId, 2 auditores) (G1.3 = G9.2 .plt de plancha reservada, 2 aud; ensureBaseCut solo mira sidecar) (G1.4 = G9.3 plantilla PDF, 2 aud; Dobble también muestra Margen marcas) (G1.5 = G3.2 customPaper en pedido fotos, 2 aud) (G1.6 = cortesPorPagina, 4 aud; + auto-acomodar creado sin corte y corte prendido después)
(M1.7 = G7.4 Medidas, script: rounded sin radio = 5 puntos vs 38) (M1.8 = M9.9 agujero con corte lineal)
m1.9 agujero que cruza el borde se corta después del contorno (send_to_plotter.py:142); m1.10 relay: corte en cola >45 s se descarta, transferencia rota se reenvía truncada (relay.cjs:150,249); m1.11 "Forzar liberar" en los 1,2 s deja Cortar colgado; (m1.12 = M9.10 Adaptar inalcanzable)
OK revisado: QR por hoja = nombre .plt; orden troquelado>agujeros>interno>externo; candado se libera en finally
Mejoras: avisar cuando el plotter pide un .plt que no existe (server.cjs:218 solo log); avisar si un punto de corte cae fuera de la ventana de marcas (corte lineal con margen = margen marcas da coordenadas negativas); relay ignora clientes que solo mandan heartbeat
## 4 Pestañas / guardado
(G4.1 = G9.1 guardar y cerrar pestaña no activa, 2 aud; además closeTab corre aunque el guardado falle) [V leído por mí]
G4.2 C(script) "Cantidad por foto"/auto-acomodar: los huecos de la hoja nueva se llenan con fotos de la pestaña anterior (A×5,B×2 pedido -> sale B×7) App.jsx:3314, useLayoutEditor.js:597 loadImagesWithMapping, 411
G4.3 C(script) pestaña restaurada: salir antes de que cargue del disco -> queda vacía y a los 800 ms BORRA su work-state (useLayoutEditor.js:99-251; work-states-store.cjs:23 load null en error)
G4.4 C(leído) Dobble: cambiar fondo/caja y cambiar de pestaña pisa la otra pestaña (App.jsx:920-1018)
(M4.5 = M9.7/M6.2 imágenes que caen en otra pestaña, 3 aud, script)
(M4.6 = M9.8 cambios que no marcan sin guardar)
M4.7 P templates.json / paper-presets / open-tabs se escriben sin temp+rename ni backup: un corte de luz deja lista vacía y la próxima guardada la pisa (templates-store.cjs:11)
M4.8 C(script) compartir plantilla no propaga fitMode, cutId, pages, perforaciones, forma, margen, agujero, corte lineal, contorno (hash no los incluye: templates-sync.cjs:81; main.cjs:620,643)
M4.9 C(leído) sync borra una plantilla local con el mismo nombre que una compartida (main.cjs:657)
(M4.10a = M3.5 texto etiqueta + deshacer) M4.10b "Hojas" deshace raro; trabajo con Hojas>1 queda "modificado" al abrir
M4.11 mismo .pljob abierto en 2 pestañas (botón Abrir no chequea); guardado trunca antes de escribir
m4.12 C(script) último cambio no se guarda si cambiás de pestaña o salís en <800 ms
Mejoras: pestañas cerradas no liberan memoria; work-states huérfanos; fallos de autoguardado solo en consola; página actual se resetea a 1 al cambiar de pestaña (App.jsx:1034)

## Verificado por mí leyendo el código: G9.1, G2.5(cortesPorPagina), G7.1(duplicar cutId), G9.3(sin guarda pdfBase64 en handleUpdateTemporalTemplate), G1.1(cutId por plantilla guardada, cutSyncSeenRef por cutId), G5.1(nombres sin id de pedido)
