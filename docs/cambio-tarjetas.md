# Cambio de los pedidos web de tarjetas: de TarjetasApp (Fase 2) a PrintLayout

Contrato WEB-CRM §12. Desde la versión 0.1.235, PrintLayout trae la cola `tarjetas`, que arma los pedidos de la tabla `pedidos` de la web. La cola viene **apagada**. Mientras siga apagada, los pedidos los sigue imprimiendo la Fase 2 de TarjetasApp.

Los dos programas no pueden estar prendidos a la vez: imprimirían dos veces el mismo pedido. PrintLayout trae dos resguardos (ver más abajo), pero el orden de estos pasos es lo que manda.

## Paso a paso (el día del cambio)

1. **Apagar la Fase 2 en TarjetasApp** y esperar a que diga que está apagada. Si quedó un pedido a medio imprimir, dejar que termine antes de seguir.

2. **Correr el update del final de `la-recta-web-v2/supabase/pedidos-printlayout.sql`** en el editor SQL de Supabase. Marca como ya procesados los pedidos que imprimió TarjetasApp:

   ```sql
   update public.pedidos set procesado_printlayout = true
   where procesado_printlayout = false and impreso = true;
   ```

3. **En PrintLayout, en Pedidos** (botón "Pedidos", o Ctrl+Shift+L):
   1. elegir la **carpeta de salida de los PDF de tarjetas**. Sin carpeta, el interruptor no se deja prender;
   2. prender **"Procesar pedidos de tarjetas"**;
   3. **Guardar**.

   Al **Guardar** con la cola recién prendida, PrintLayout revisa si quedan pedidos pendientes que TarjetasApp ya imprimió (`impreso = true`). Si hay, pregunta *"Hay N pedidos que ya imprimió TarjetasApp. ¿Los marco como procesados?"*:
   - si se acepta, marca uno por uno **exactamente los pedidos de la lista que mostró** y deja cada uno en el log;
   - si se dice que no, PrintLayout igual no los arma: quedan en la lista de pedidos con error, con el botón "Volver a armar" por si alguno hay que hacerlo.

   Tildar la casilla sola no prende nada: la cola se prende al Guardar. "Buscar ahora" y "Probar conexión" usan la configuración guardada y avisan si hay cambios sin guardar.

4. **Para rehacer un pedido**, por ejemplo PR-1954 para la prueba física: en Pedidos, sección de tarjetas, **"Volver a armar un pedido"**. Escribir el número (o dejarlo vacío para ver los últimos), "Buscar armados" y "Volver a armar" en el pedido. Pide confirmación, lo desmarca en la web y lo arma en la vuelta siguiente: deja otro PDF en la carpeta.

   Lo arma **aunque figure `impreso = true`** (impreso por TarjetasApp). Por eso ya no hace falta tocar la base: con el update a mano (`procesado_printlayout = false`), un pedido que TarjetasApp había impreso no se armaba.

## Resguardos contra el doble procesamiento

Desde su tanda del 17/12, la Fase 2 de TarjetasApp no toma lo que ya marcó PrintLayout (filtra `procesado_printlayout = false`). Pero si quedara prendida, los dos programas competirían por los mismos pedidos pendientes.

- **Al prender la cola:** PrintLayout cuenta los pendientes con `impreso = true` y ofrece marcarlos (paso 3).
- **Alarma, solo cuando de verdad hay otro sistema marcando:** un pedido que PrintLayout vio pendiente **sin imprimir** y después aparece con `impreso = true` lo imprimió otro programa mientras tanto. Ahí avisa *"TarjetasApp sigue procesando pedidos: apagá su Fase 2"* (código `FASE2_ACTIVA`), en pantalla y en Windows, una vez por pedido, y no lo arma.
- **Pedido que ya llega impreso** (de antes del cambio): no se arma y queda en la lista con `FASE2_IMPRESO`, **sin** la alarma. Si hay que hacerlo, "Volver a armar".
- **"Ya lo resolví a mano":** cada pedido de la lista de errores tiene este botón. Marca el pedido como procesado, pide confirmación antes y lo deja en el log. Sirve para todas las colas: fotos, busca2, rótulos y tarjetas.

## Si algo falla

- El primer fallo de un pedido y el momento en que queda **en error** (5 intentos) se avisan en Windows y en pantalla, una vez por pedido y motivo, aunque la app esté en la bandeja.
- El menú **Pedidos** muestra un globito rojo con la cantidad de pedidos con error.
- Lo que queda en error se **reintenta solo cada hora** (o ya, con "Buscar ahora").
- Si no se puede leer la lista de pedidos o el catálogo de papeles, es un fallo de la vuelta: no le suma intentos a los pedidos. Desde la 3ra vuelta seguida se avisa en el panel y en Windows.
- Un pedido que se está armando no se vuelve a mandar hasta que la pantalla termine (o se recargue). Si tarda más de 30 minutos, se avisa.

## Qué arma la cola

- **Plancha "Tarjetas web":** 322 × 472 mm, 25 tarjetas por hoja (las mismas posiciones que "Tarjetas doble faz"), corte rectangular por tarjeta, marcas de la app y QR `tarjetas-web`.
- **QR:** va a la altura propia de la plancha, para no tapar el sangrado de la fila de abajo.
- **Hojas:** cantidad ÷ 25, redondeando hacia arriba. La última hoja sale completa.
- **Archivo:** `PR-<presupuesto> - Tarjetas <cantidad>u <papel>[ - LAMINAR].pdf`.

**No se arman, y quedan en la lista de pedidos con error:**

**Datos del pedido** (no se reintentan: salen solos de la lista si los corrigen en la web):

| Código | Qué pasa |
|---|---|
| `CANTIDAD` | Cantidad de tarjetas (u hojas) inválida. |
| `PAPEL` | Papel fuera del catálogo. |
| `FAZ` | No se puede saber si es simple o doble faz (no trae el precio del CRM). |
| `DOBLE_FAZ` | Pedido doble faz: la web no manda dorso. |
| `DISENO_FALTA` | Pedido "ya tengo mi diseño" sin la imagen. |
| `MEDIDA_DISENO` | Diseño propio que no mide 89 × 54. |
| `FASE2_IMPRESO` | Ya lo imprimió TarjetasApp (llegó así). Se puede "Volver a armar". |
| `FASE2_ACTIVA` | TarjetasApp lo imprimió mientras estaba pendiente acá: su Fase 2 sigue prendida. |

**Al armarlo** (se reintentan: 5 intentos con espera creciente y después una vez por hora):

| Código | Qué pasa |
|---|---|
| `BAJADA_LOGO`, `BAJADA_DISENO` | No se pudo bajar el logo o el diseño. |
| `LOGO` | El logo no se puede leer o no es PNG/JPG. |
| `DISENO` | La imagen del diseño propio no se puede leer, no es PNG/JPG o el motor no la pudo poner. |
| `DORSO` | La plantilla trae dorso. |
| `MEDIDA_TARJETA` | La tarjeta que dibujó el motor no mide 89 × 54 (con sangrado). |
| `FUENTE`, `FONDO`, `PLANTILLA`, `CARACTER`, `PALETA`, `IMAGEN` | Falta una fuente, un fondo o la plantilla; o el motor no puede dibujar un texto, una paleta o un logo (que no es PNG/JPG o viene roto). |
| `MOTOR` | El motor de TarjetasApp falló por otro motivo. |
| `QR` | El QR no entra debajo de las tarjetas sin pisarlas. |
| `PDF_PAGINAS` | El PDF salió con otra cantidad de hojas que la pedida. |
| `CORTE` | No se pudo dejar el corte base del plotter. |
| `SIN_CARPETA` | No hay carpeta de salida (la cola no se deja prender sin ella). |
| `GUARDAR` | No se pudo guardar el PDF en la carpeta. |
| `PDF_INVALIDO` | Lo que se iba a guardar no es un PDF. |
| `PDF_INCOMPLETO` | El PDF quedó a medias en el disco. |
| `ARMADO` | Otro error al armar (sin código propio). |

**Armado pero sin marcar:**

| Código | Qué pasa |
|---|---|
| `MARCAR_FALLO` | El PDF ya está en la carpeta pero la web no dejó marcarlo. No se rehace: la vuelta siguiente solo reintenta marcarlo. |
