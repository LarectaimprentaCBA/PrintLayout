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

   Al prenderlo, PrintLayout revisa si quedan pedidos pendientes que TarjetasApp ya imprimió (`impreso = true`). Si hay, pregunta *"Hay N pedidos que ya imprimió TarjetasApp. ¿Los marco como procesados?"*:
   - si se acepta, los marca uno por uno y deja cada uno en el log;
   - si se dice que no, PrintLayout igual no los arma: quedan en la lista de pedidos con error.

4. **Para rehacer un pedido**, por ejemplo PR-1954 para la prueba física:

   ```sql
   update public.pedidos set procesado_printlayout = false
   where numero_presupuesto::text = '1954';
   ```

   En la vuelta siguiente PrintLayout lo vuelve a armar y deja el PDF en la carpeta.

## Resguardos contra el doble procesamiento

- **Al prender la cola:** PrintLayout cuenta los pendientes con `impreso = true` y ofrece marcarlos (paso 3).
- **Con la cola prendida:** si aparece un pedido pendiente con `impreso = true`, PrintLayout no lo arma y avisa *"TarjetasApp sigue procesando pedidos: apagá su Fase 2"*. El aviso sale en pantalla y en Windows, una vez por pedido. Además, el pedido queda en la lista de pedidos con error del panel.
- **"Ya lo resolví a mano":** cada pedido de esa lista tiene este botón. Marca el pedido como procesado, pide confirmación antes y lo deja en el log. Sirve para todas las colas: fotos, busca2, rótulos y tarjetas.

## Qué arma la cola

- **Plancha "Tarjetas web":** 322 × 472 mm, 25 tarjetas por hoja (las mismas posiciones que "Tarjetas doble faz"), corte rectangular por tarjeta, marcas de la app y QR `tarjetas-web`.
- **QR:** va a la altura propia de la plancha, para no tapar el sangrado de la fila de abajo.
- **Hojas:** cantidad ÷ 25, redondeando hacia arriba. La última hoja sale completa.
- **Archivo:** `PR-<presupuesto> - Tarjetas <cantidad>u <papel>[ - LAMINAR].pdf`.

**No se arman, y quedan en la lista de pedidos con error:**

| Código | Qué pasa |
|---|---|
| `DOBLE_FAZ` | Pedido doble faz: la web no manda dorso. |
| `DORSO` | La plantilla trae dorso. |
| `PAPEL` | Papel fuera del catálogo. |
| `MEDIDA_DISENO` | Diseño propio que no mide 89 × 54. |
| `FUENTE`, `FONDO`, `PLANTILLA`, `CARACTER`, `PALETA`, `IMAGEN` | Falta una fuente, un fondo o la plantilla; o el motor no puede dibujar un texto, una paleta o un logo (que no es PNG/JPG o viene roto). |
| `BAJADA_LOGO`, `BAJADA_DISENO` | No se pudo bajar el logo o el diseño. |
| `CORTE` | No se pudo dejar el corte base del plotter. |
| `FASE2_IMPRESO` | Ya lo imprimió TarjetasApp. |
