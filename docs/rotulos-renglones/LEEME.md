# Nombre del rótulo en hasta 4 renglones: archivo y tabla de casos

Esta carpeta es lo que la web tiene que copiar para repartir el nombre de un rótulo escolar en renglones igual que PrintLayout (contrato web–CRM, sección 16.2). La arma `scripts/rotulos-renglones-casos.cjs`; no se edita a mano.

## Qué hay

| Archivo | Para qué |
|---|---|
| `textLayout.js` | El reparto. Es copia exacta de `src/rotulos/textLayout.js`. **Se copia tal cual.** |
| `vendor/fitText.js` y `boxEditing.js` | Los dos archivos que `textLayout.js` importa. Copias exactas; van en esas mismas rutas al lado de `textLayout.js`. |
| `medidaDePrueba.js` | Una medida de letra inventada y fija, solo para los casos de regla. |
| `casos.json` | Los casos de las tres tablas de abajo, para comprobarlos por programa. Trae la huella (sha256) de cada archivo copiado. |

## Cómo se llama

```js
import { resolveSizeLayout, MOTOR_TEXTO } from './textLayout.js';

const { lines, fontSizePt, entra, seSaleMm, pasaCorte, pasaCorteMm } = resolveSizeLayout({
  text,                // el nombre como lo escribió el cliente, con sus Enter
  mode,                // overrides.lineModes[tamaño]: 'auto' | '1' | '2' | '3' | '4'
  boxWmm, boxHmm,      // recuadro útil del nombre en mm (el recuadro menos el aire)
  minPt: 3, maxPt: 120, lineHeightFactor: 1.15,
  measurePt,           // (texto, cuerpo) => ancho en puntos con la tipografía elegida
  motor: MOTOR_TEXTO,  // 2. Sin este dato valen las reglas viejas (1 o 2 renglones)
  zone, cutW, cutH,    // opcionales: la zona del nombre y la etiqueta, en mm, para saber si se corta
  outlineMm,           // opcional: grosor del contorno de la letra, en mm
});
```

Además de los renglones y el cuerpo, dice si hay que avisar:

- `entra`: el texto entra en el recuadro útil. Si no entra ni con la letra mínima (3 pt), sale a 3 pt y se pasa `seSaleMm` milímetros (de ancho o de alto, lo que sea más).
- `pasaCorte` y `pasaCorteMm`: se pasa del borde de la etiqueta, o sea que sale cortado. Solo vienen si se le dieron `zone`, `cutW` y `cutH`.

Valen para todos los modos, también los fijos `'3'` y `'4'`.

En la app `measurePt` es el ancho que da el canvas: `ctx.font = cuerpo + 'px "Familia"'` y `ctx.measureText(texto).width`.

La receta del pedido tiene que traer `overrides.motorTexto = 2`. PrintLayout usa el reparto nuevo **solo** si ese dato viene; sin él imprime con las reglas de antes, para que un pedido viejo salga con los mismos renglones que vio el cliente.

## El recuadro del nombre

La zona del modelo es el **máximo**: el recuadro que se imprime se achica alrededor del nombre. Lo resuelven dos funciones de `textLayout.js`:

- `hugBoxToText(zona, reparto, aire, measurePt, 1.15)` da el recuadro: el ancho del renglón más largo y el alto de los renglones (cuerpo × 1,15 por renglón) más el aire de cada lado, sin pasarse de la zona. El radio de las esquinas es el 20 % del lado más corto.
- `resolveScaledOverlay` es la que hay que llamar: aplica el tamaño de letra que eligió el cliente (`overrides.textScales[tamaño]`), frena la letra 0,5 mm antes del borde de la etiqueta y llama a `hugBoxToText`.

```js
import { resolveSizeLayout, resolveScaledOverlay, effectivePad, padForSize, motorDe, motorPara } from './textLayout.js';

const contorno = outline?.enabled ? outline.widthMm : 0;
// Si el recuadro no se dibuja (sin recuadro, o el arte ya lo trae), el aire pedido es 0.
const aire = effectivePad(dibujaRecuadro ? padForSize(overrides.boxPadMm, tamano) : 0, contorno, zona);
const modo = overrides.lineModes?.[tamano] || 'auto';
const reparto = resolveSizeLayout({
  text, mode: modo, motor: motorPara(modo, motorDe(overrides)), measurePt,
  boxWmm: Math.max(1, zona.w - 2 * aire), boxHmm: Math.max(1, zona.h - 2 * aire),
  minPt: 3, maxPt: 120, lineHeightFactor: 1.15,
});
const { drawLayout, box, drawZone, pasaCorte, pasaCorteMm } = resolveScaledOverlay({
  zone: zona, layout: reparto, scale: overrides.textScales?.[tamano] || 1, padMm: aire,
  cutW, cutH, measurePt, lineHeightFactor: 1.15, maxPt: 120, outlineMm: contorno,
});
```

Se dibuja así: el recuadro `box.w × box.h` con esquinas de `box.radius`, **centrado en el centro de `drawZone`** y girado con ella; encima, los renglones de `drawLayout.lines` a `drawLayout.fontSizePt`, centrados en ese mismo punto. Cuando la letra está agrandada, `drawZone` puede venir corrida para que el recuadro no se salga de la etiqueta: hay que usar esa y no la zona del modelo. Para avisar que se corta, mirá el `pasaCorte` que devuelve esta función: cuenta también la letra agrandada.

## Las reglas

1. Un renglón escrito es lo que hay entre dos Enter. Los renglones vacíos no cuentan. El retorno de Windows (`\r\n`) es un Enter; un `\r` suelto se saca y no separa palabras. Los espacios de más se sacan, **menos en 2 renglones cuando el cliente escribió Enter**: ahí los espacios repetidos de adentro de un renglón quedan (es la regla vieja y se conserva).
2. **Automático**:
   - Sin Enter: 1 o 2 renglones, gana la letra más grande.
   - Con Enter: se prueba primero con todos los renglones que escribió (hasta 4; si hay más, se agrupan en 4). Si la letra queda en **6 pt o más** y el texto entra en la zona, va así. Si no, con un renglón menos (juntando en un Enter), y así hasta 2, con el mismo mínimo. Si ninguno llega, gana la letra más grande, contando también 1 renglón.
   - A igual letra: primero el que entra en la zona; después el que menos se pasa; después el de menos renglones.
3. **Cantidad fija** (`'1'` a `'4'`): sale esa cantidad, salvo que haya menos palabras que renglones.
4. Si el cliente escribió tantos renglones como se piden, o más, se corta **solo en sus Enter**; los que sobran se juntan (más de 4 renglones se agrupan en 4).
5. Si escribió menos renglones de los que se piden, sus Enter se respetan y los cortes que faltan van entre palabras.
6. Entre los repartos posibles gana el que deja el renglón más ancho lo más corto posible; si empatan, se mira el segundo más ancho, y así. Si siguen iguales, gana el que corta antes.
7. Para 1 y 2 renglones el resultado es el mismo que con las reglas viejas.

## Tabla 1 — casos de regla (425)

Medidos con `medidaDePrueba.js`, que da lo mismo en cualquier máquina. En los textos, `··` son dos espacios seguidos y `␍` es un retorno (`\r`); el texto exacto está en `casos.json`. **Tienen que dar exactamente esto**: los mismos renglones y el mismo cuerpo.

| Texto (⏎ = Enter) | Recuadro útil (mm) | Renglones pedidos | Renglones que salen | Cuerpo (pt) | Entra |
|---|---|---|---|---|---|
| Juan Pérez | 46 × 6 (grande típico) | automático | 1: Juan Pérez | 14,79 | sí |
| Juan Pérez | 46 × 6 (grande típico) | 1 | 1: Juan Pérez | 14,79 | sí |
| Juan Pérez | 46 × 6 (grande típico) | 2 | 2: Juan / Pérez | 7,39 | sí |
| Juan Pérez | 46 × 6 (grande típico) | 3 | 2: Juan / Pérez | 7,39 | sí |
| Juan Pérez | 46 × 6 (grande típico) | 4 | 2: Juan / Pérez | 7,39 | sí |
| Juan Pérez | 46 × 11 (grande medio) | automático | 1: Juan Pérez | 25,77 | sí |
| Juan Pérez | 46 × 11 (grande medio) | 1 | 1: Juan Pérez | 25,77 | sí |
| Juan Pérez | 46 × 11 (grande medio) | 2 | 2: Juan / Pérez | 13,56 | sí |
| Juan Pérez | 46 × 11 (grande medio) | 3 | 2: Juan / Pérez | 13,56 | sí |
| Juan Pérez | 46 × 11 (grande medio) | 4 | 2: Juan / Pérez | 13,56 | sí |
| Juan Pérez | 34 × 20 (grande alto) | automático | 2: Juan / Pérez | 24,65 | sí |
| Juan Pérez | 34 × 20 (grande alto) | 1 | 1: Juan Pérez | 19,05 | sí |
| Juan Pérez | 34 × 20 (grande alto) | 2 | 2: Juan / Pérez | 24,65 | sí |
| Juan Pérez | 34 × 20 (grande alto) | 3 | 2: Juan / Pérez | 24,65 | sí |
| Juan Pérez | 34 × 20 (grande alto) | 4 | 2: Juan / Pérez | 24,65 | sí |
| Juan Pérez | 30 × 3,4 (intermedio típico) | automático | 1: Juan Pérez | 8,38 | sí |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 1 | 1: Juan Pérez | 8,38 | sí |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 2 | 2: Juan / Pérez | 4,19 | sí |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 3 | 2: Juan / Pérez | 4,19 | sí |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 4 | 2: Juan / Pérez | 4,19 | sí |
| Juan Pérez | 26 × 2,8 (chico típico) | automático | 1: Juan Pérez | 6,9 | sí |
| Juan Pérez | 26 × 2,8 (chico típico) | 1 | 1: Juan Pérez | 6,9 | sí |
| Juan Pérez | 26 × 2,8 (chico típico) | 2 | 2: Juan / Pérez | 3,45 | sí |
| Juan Pérez | 26 × 2,8 (chico típico) | 3 | 2: Juan / Pérez | 3,45 | sí |
| Juan Pérez | 26 × 2,8 (chico típico) | 4 | 2: Juan / Pérez | 3,45 | sí |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | automático | 1: Valentina Rodríguez Gómez | 10,47 | sí |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 1 | 1: Valentina Rodríguez Gómez | 10,47 | sí |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 2 | 2: Valentina / Rodríguez Gómez | 7,39 | sí |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 3 | 3: Valentina / Rodríguez / Gómez | 4,93 | sí |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 4 | 3: Valentina / Rodríguez / Gómez | 4,93 | sí |
| Valentina Rodríguez Gómez | 46 × 11 (grande medio) | automático | 2: Valentina / Rodríguez Gómez | 13,56 | sí |
| Valentina Rodríguez Gómez | 46 × 11 (grande medio) | 1 | 1: Valentina Rodríguez Gómez | 10,47 | sí |
| Valentina Rodríguez Gómez | 46 × 11 (grande medio) | 2 | 2: Valentina / Rodríguez Gómez | 13,56 | sí |
| Valentina Rodríguez Gómez | 46 × 11 (grande medio) | 3 | 3: Valentina / Rodríguez / Gómez | 9,04 | sí |
| Valentina Rodríguez Gómez | 46 × 11 (grande medio) | 4 | 3: Valentina / Rodríguez / Gómez | 9,04 | sí |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | automático | 2: Valentina / Rodríguez Gómez | 12,06 | sí |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 1 | 1: Valentina Rodríguez Gómez | 7,74 | sí |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 2 | 2: Valentina / Rodríguez Gómez | 12,06 | sí |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 3 | 3: Valentina / Rodríguez / Gómez | 16,43 | sí |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 4 | 3: Valentina / Rodríguez / Gómez | 16,43 | sí |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | automático | 1: Valentina Rodríguez Gómez | 6,83 | sí |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 1 | 1: Valentina Rodríguez Gómez | 6,83 | sí |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 2 | 2: Valentina / Rodríguez Gómez | 4,19 | sí |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 3 | 3: Valentina / Rodríguez / Gómez | 3 | no, se sale 0,2512 mm |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 4 | 3: Valentina / Rodríguez / Gómez | 3 | no, se sale 0,2512 mm |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | automático | 1: Valentina Rodríguez Gómez | 5,92 | sí |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 1 | 1: Valentina Rodríguez Gómez | 5,92 | sí |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 2 | 2: Valentina / Rodríguez Gómez | 3,45 | sí |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 3 | 3: Valentina / Rodríguez / Gómez | 3 | no, se sale 0,8512 mm |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 4 | 3: Valentina / Rodríguez / Gómez | 3 | no, se sale 0,8512 mm |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | automático | 2: Sofía / Martínez | 7,39 | sí |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 1 | 1: Sofía Martínez | 14,79 | sí |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 2 | 2: Sofía / Martínez | 7,39 | sí |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 3 | 2: Sofía / Martínez | 7,39 | sí |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 4 | 2: Sofía / Martínez | 7,39 | sí |
| Sofía ⏎ Martínez | 46 × 11 (grande medio) | automático | 2: Sofía / Martínez | 13,56 | sí |
| Sofía ⏎ Martínez | 46 × 11 (grande medio) | 1 | 1: Sofía Martínez | 18,98 | sí |
| Sofía ⏎ Martínez | 46 × 11 (grande medio) | 2 | 2: Sofía / Martínez | 13,56 | sí |
| Sofía ⏎ Martínez | 46 × 11 (grande medio) | 3 | 2: Sofía / Martínez | 13,56 | sí |
| Sofía ⏎ Martínez | 46 × 11 (grande medio) | 4 | 2: Sofía / Martínez | 13,56 | sí |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | automático | 2: Sofía / Martínez | 23,8 | sí |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 1 | 1: Sofía Martínez | 14,03 | sí |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 2 | 2: Sofía / Martínez | 23,8 | sí |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 3 | 2: Sofía / Martínez | 23,8 | sí |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 4 | 2: Sofía / Martínez | 23,8 | sí |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | automático | 1: Sofía Martínez | 8,38 | sí |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 1 | 1: Sofía Martínez | 8,38 | sí |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 2 | 2: Sofía / Martínez | 4,19 | sí |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 3 | 2: Sofía / Martínez | 4,19 | sí |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 4 | 2: Sofía / Martínez | 4,19 | sí |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | automático | 1: Sofía Martínez | 6,9 | sí |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 1 | 1: Sofía Martínez | 6,9 | sí |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 2 | 2: Sofía / Martínez | 3,45 | sí |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 3 | 2: Sofía / Martínez | 3,45 | sí |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 4 | 2: Sofía / Martínez | 3,45 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | automático | 2: Juan Pérez 3ro B / Colegio San José | 7,39 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 8,23 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 7,39 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | automático | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | 1 | 1: Juan Pérez 3ro B Colegio San José | 8,23 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 13,56 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 6,78 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | automático | 3: Juan Pérez / 3ro B / Colegio San José | 12,23 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 1 | 1: Juan Pérez 3ro B Colegio San José | 6,08 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 12,23 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 12,23 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | automático | 1: Juan Pérez 3ro B Colegio San José | 5,37 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 5,37 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 4,19 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,2512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 1,4683 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | automático | 1: Juan Pérez 3ro B Colegio San José | 4,65 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 4,65 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 3,45 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,8512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 2,0683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 5,83 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 5,83 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 9,8 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 9,04 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 4,31 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,24 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 10,98 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 4,19 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 3,8 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 4,19 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,2512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 1,4683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 3,45 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 3,29 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 3,45 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,8512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 2,0683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 5,55 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 5,55 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 10,03 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 9,04 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 4,1 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,41 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 12,45 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 4,19 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 3,62 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 4,19 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,2512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 1,4683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 3,45 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 3,13 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 3,45 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,8512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 2,0683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 7,39 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 6,56 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 7,39 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 4,93 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 12,57 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 6,56 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 12,57 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 9,04 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 6,78 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 9,29 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,85 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 9,29 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 12,32 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,28 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,28 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 4,19 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 | no, se sale 0,2512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 1,4683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 3,71 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 3,71 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 3,45 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 | no, se sale 0,8512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 2,0683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | automático | 2: Lucía Gómez / 1ro A | 7,39 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 1 | 1: Lucía Gómez 1ro A | 14,79 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 2 | 2: Lucía Gómez / 1ro A | 7,39 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 3 | 3: Lucía / Gómez / 1ro A | 4,93 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | automático | 2: Lucía Gómez / 1ro A | 13,56 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | 1 | 1: Lucía Gómez 1ro A | 14,9 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | 2 | 2: Lucía Gómez / 1ro A | 13,56 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | 3 | 3: Lucía / Gómez / 1ro A | 9,04 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | 4 | 4: Lucía / Gómez / 1ro / A | 6,78 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | automático | 2: Lucía Gómez / 1ro A | 15,72 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 1 | 1: Lucía Gómez 1ro A | 11,01 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 2 | 2: Lucía Gómez / 1ro A | 15,72 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 3 | 3: Lucía / Gómez / 1ro A | 16,43 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | automático | 1: Lucía Gómez 1ro A | 8,38 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 1 | 1: Lucía Gómez 1ro A | 8,38 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 2 | 2: Lucía Gómez / 1ro A | 4,19 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,2512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 1,4683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | automático | 1: Lucía Gómez 1ro A | 6,9 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 1 | 1: Lucía Gómez 1ro A | 6,9 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 2 | 2: Lucía Gómez / 1ro A | 3,45 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,8512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 2,0683 mm |
| Ana | 46 × 6 (grande típico) | automático | 1: Ana | 14,79 | sí |
| Ana | 46 × 6 (grande típico) | 1 | 1: Ana | 14,79 | sí |
| Ana | 46 × 6 (grande típico) | 2 | 1: Ana | 14,79 | sí |
| Ana | 46 × 6 (grande típico) | 3 | 1: Ana | 14,79 | sí |
| Ana | 46 × 6 (grande típico) | 4 | 1: Ana | 14,79 | sí |
| Ana | 46 × 11 (grande medio) | automático | 1: Ana | 27,11 | sí |
| Ana | 46 × 11 (grande medio) | 1 | 1: Ana | 27,11 | sí |
| Ana | 46 × 11 (grande medio) | 2 | 1: Ana | 27,11 | sí |
| Ana | 46 × 11 (grande medio) | 3 | 1: Ana | 27,11 | sí |
| Ana | 46 × 11 (grande medio) | 4 | 1: Ana | 27,11 | sí |
| Ana | 34 × 20 (grande alto) | automático | 1: Ana | 49,3 | sí |
| Ana | 34 × 20 (grande alto) | 1 | 1: Ana | 49,3 | sí |
| Ana | 34 × 20 (grande alto) | 2 | 1: Ana | 49,3 | sí |
| Ana | 34 × 20 (grande alto) | 3 | 1: Ana | 49,3 | sí |
| Ana | 34 × 20 (grande alto) | 4 | 1: Ana | 49,3 | sí |
| Ana | 30 × 3,4 (intermedio típico) | automático | 1: Ana | 8,38 | sí |
| Ana | 30 × 3,4 (intermedio típico) | 1 | 1: Ana | 8,38 | sí |
| Ana | 30 × 3,4 (intermedio típico) | 2 | 1: Ana | 8,38 | sí |
| Ana | 30 × 3,4 (intermedio típico) | 3 | 1: Ana | 8,38 | sí |
| Ana | 30 × 3,4 (intermedio típico) | 4 | 1: Ana | 8,38 | sí |
| Ana | 26 × 2,8 (chico típico) | automático | 1: Ana | 6,9 | sí |
| Ana | 26 × 2,8 (chico típico) | 1 | 1: Ana | 6,9 | sí |
| Ana | 26 × 2,8 (chico típico) | 2 | 1: Ana | 6,9 | sí |
| Ana | 26 × 2,8 (chico típico) | 3 | 1: Ana | 6,9 | sí |
| Ana | 26 × 2,8 (chico típico) | 4 | 1: Ana | 6,9 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | automático | 2: Thiago Núñez / Sala verde | 7,39 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 1 | 1: Thiago Núñez Sala verde | 11,79 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 2 | 2: Thiago Núñez / Sala verde | 7,39 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 3 | 3: Thiago / Núñez / Sala verde | 4,93 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | automático | 2: Thiago Núñez / Sala verde | 13,56 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | 1 | 1: Thiago Núñez Sala verde | 11,79 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | 2 | 2: Thiago Núñez / Sala verde | 13,56 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | 3 | 3: Thiago / Núñez / Sala verde | 9,04 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | 4 | 4: Thiago / Núñez / Sala / verde | 6,78 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | automático | 2: Thiago Núñez / Sala verde | 15,8 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 1 | 1: Thiago Núñez Sala verde | 8,71 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 2 | 2: Thiago Núñez / Sala verde | 15,8 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 3 | 3: Thiago / Núñez / Sala verde | 16,43 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | automático | 1: Thiago Núñez Sala verde | 7,69 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 1 | 1: Thiago Núñez Sala verde | 7,69 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 2 | 2: Thiago Núñez / Sala verde | 4,19 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,2512 mm |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 1,4683 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | automático | 1: Thiago Núñez Sala verde | 6,66 | sí |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 1 | 1: Thiago Núñez Sala verde | 6,66 | sí |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 2 | 2: Thiago Núñez / Sala verde | 3,45 | sí |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,8512 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 2,0683 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | automático | 2: Mariano / Sajoza 4b | 7,39 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | 1 | 1: Mariano Sajoza 4b | 14,79 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | 2 | 2: Mariano / Sajoza 4b | 7,39 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | 3 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | 4 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | automático | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | 1 | 1: Mariano Sajoza 4b | 15,84 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | 2 | 2: Mariano / Sajoza 4b | 13,56 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | 3 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | 4 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | automático | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | 1 | 1: Mariano Sajoza 4b | 11,71 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | 2 | 2: Mariano / Sajoza 4b | 21,8 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | 3 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | 4 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | automático | 1: Mariano Sajoza 4b | 8,38 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | 1 | 1: Mariano Sajoza 4b | 8,38 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | 2 | 2: Mariano / Sajoza 4b | 4,19 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | automático | 1: Mariano Sajoza 4b | 6,9 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | 1 | 1: Mariano Sajoza 4b | 6,9 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | 2 | 2: Mariano / Sajoza 4b | 3,45 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 5,85 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | 1 | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3,42 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | 2 | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 5,85 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,93 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3,7 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 8,36 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | 1 | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3,42 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | 2 | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 5,85 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 8,36 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 6,78 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 6,18 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | 1 | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3 | no, se sale 6,3966 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | 2 | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,32 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 6,18 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 6,69 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,82 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | 1 | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3 | no, se sale 10,3966 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | 2 | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,82 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,2512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 1,4683 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,31 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | 1 | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3 | no, se sale 14,3966 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | 2 | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,31 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 2,0683 mm |
| Juan···Pérez··López | 46 × 6 (grande típico) | automático | 1: Juan Pérez López | 14,79 | sí |
| Juan···Pérez··López | 46 × 6 (grande típico) | 1 | 1: Juan Pérez López | 14,79 | sí |
| Juan···Pérez··López | 46 × 6 (grande típico) | 2 | 2: Juan Pérez / López | 7,39 | sí |
| Juan···Pérez··López | 46 × 6 (grande típico) | 3 | 3: Juan / Pérez / López | 4,93 | sí |
| Juan···Pérez··López | 46 × 6 (grande típico) | 4 | 3: Juan / Pérez / López | 4,93 | sí |
| Juan···Pérez··López | 46 × 11 (grande medio) | automático | 1: Juan Pérez López | 16,1 | sí |
| Juan···Pérez··López | 46 × 11 (grande medio) | 1 | 1: Juan Pérez López | 16,1 | sí |
| Juan···Pérez··López | 46 × 11 (grande medio) | 2 | 2: Juan Pérez / López | 13,56 | sí |
| Juan···Pérez··López | 46 × 11 (grande medio) | 3 | 3: Juan / Pérez / López | 9,04 | sí |
| Juan···Pérez··López | 46 × 11 (grande medio) | 4 | 3: Juan / Pérez / López | 9,04 | sí |
| Juan···Pérez··López | 34 × 20 (grande alto) | automático | 2: Juan Pérez / López | 19,05 | sí |
| Juan···Pérez··López | 34 × 20 (grande alto) | 1 | 1: Juan Pérez López | 11,9 | sí |
| Juan···Pérez··López | 34 × 20 (grande alto) | 2 | 2: Juan Pérez / López | 19,05 | sí |
| Juan···Pérez··López | 34 × 20 (grande alto) | 3 | 3: Juan / Pérez / López | 16,43 | sí |
| Juan···Pérez··López | 34 × 20 (grande alto) | 4 | 3: Juan / Pérez / López | 16,43 | sí |
| Juan···Pérez··López | 30 × 3,4 (intermedio típico) | automático | 1: Juan Pérez López | 8,38 | sí |
| Juan···Pérez··López | 30 × 3,4 (intermedio típico) | 1 | 1: Juan Pérez López | 8,38 | sí |
| Juan···Pérez··López | 30 × 3,4 (intermedio típico) | 2 | 2: Juan Pérez / López | 4,19 | sí |
| Juan···Pérez··López | 30 × 3,4 (intermedio típico) | 3 | 3: Juan / Pérez / López | 3 | no, se sale 0,2512 mm |
| Juan···Pérez··López | 30 × 3,4 (intermedio típico) | 4 | 3: Juan / Pérez / López | 3 | no, se sale 0,2512 mm |
| Juan···Pérez··López | 26 × 2,8 (chico típico) | automático | 1: Juan Pérez López | 6,9 | sí |
| Juan···Pérez··López | 26 × 2,8 (chico típico) | 1 | 1: Juan Pérez López | 6,9 | sí |
| Juan···Pérez··López | 26 × 2,8 (chico típico) | 2 | 2: Juan Pérez / López | 3,45 | sí |
| Juan···Pérez··López | 26 × 2,8 (chico típico) | 3 | 3: Juan / Pérez / López | 3 | no, se sale 0,8512 mm |
| Juan···Pérez··López | 26 × 2,8 (chico típico) | 4 | 3: Juan / Pérez / López | 3 | no, se sale 0,8512 mm |
| Juan··Pérez ⏎ 3ro···B | 46 × 6 (grande típico) | automático | 2: Juan··Pérez / 3ro···B | 7,39 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 6 (grande típico) | 1 | 1: Juan Pérez 3ro B | 14,79 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 6 (grande típico) | 2 | 2: Juan··Pérez / 3ro···B | 7,39 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 6 (grande típico) | 3 | 3: Juan / Pérez / 3ro B | 4,93 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 6 (grande típico) | 4 | 4: Juan / Pérez / 3ro / B | 3,7 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 11 (grande medio) | automático | 2: Juan··Pérez / 3ro···B | 13,56 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 11 (grande medio) | 1 | 1: Juan Pérez 3ro B | 16,98 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 11 (grande medio) | 2 | 2: Juan··Pérez / 3ro···B | 13,56 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 11 (grande medio) | 3 | 3: Juan / Pérez / 3ro B | 9,04 | sí |
| Juan··Pérez ⏎ 3ro···B | 46 × 11 (grande medio) | 4 | 4: Juan / Pérez / 3ro / B | 6,78 | sí |
| Juan··Pérez ⏎ 3ro···B | 34 × 20 (grande alto) | automático | 2: Juan··Pérez / 3ro···B | 18,05 | sí |
| Juan··Pérez ⏎ 3ro···B | 34 × 20 (grande alto) | 1 | 1: Juan Pérez 3ro B | 12,55 | sí |
| Juan··Pérez ⏎ 3ro···B | 34 × 20 (grande alto) | 2 | 2: Juan··Pérez / 3ro···B | 18,05 | sí |
| Juan··Pérez ⏎ 3ro···B | 34 × 20 (grande alto) | 3 | 3: Juan / Pérez / 3ro B | 16,43 | sí |
| Juan··Pérez ⏎ 3ro···B | 34 × 20 (grande alto) | 4 | 4: Juan / Pérez / 3ro / B | 12,32 | sí |
| Juan··Pérez ⏎ 3ro···B | 30 × 3,4 (intermedio típico) | automático | 1: Juan Pérez 3ro B | 8,38 | sí |
| Juan··Pérez ⏎ 3ro···B | 30 × 3,4 (intermedio típico) | 1 | 1: Juan Pérez 3ro B | 8,38 | sí |
| Juan··Pérez ⏎ 3ro···B | 30 × 3,4 (intermedio típico) | 2 | 2: Juan··Pérez / 3ro···B | 4,19 | sí |
| Juan··Pérez ⏎ 3ro···B | 30 × 3,4 (intermedio típico) | 3 | 3: Juan / Pérez / 3ro B | 3 | no, se sale 0,2512 mm |
| Juan··Pérez ⏎ 3ro···B | 30 × 3,4 (intermedio típico) | 4 | 4: Juan / Pérez / 3ro / B | 3 | no, se sale 1,4683 mm |
| Juan··Pérez ⏎ 3ro···B | 26 × 2,8 (chico típico) | automático | 1: Juan Pérez 3ro B | 6,9 | sí |
| Juan··Pérez ⏎ 3ro···B | 26 × 2,8 (chico típico) | 1 | 1: Juan Pérez 3ro B | 6,9 | sí |
| Juan··Pérez ⏎ 3ro···B | 26 × 2,8 (chico típico) | 2 | 2: Juan··Pérez / 3ro···B | 3,45 | sí |
| Juan··Pérez ⏎ 3ro···B | 26 × 2,8 (chico típico) | 3 | 3: Juan / Pérez / 3ro B | 3 | no, se sale 0,8512 mm |
| Juan··Pérez ⏎ 3ro···B | 26 × 2,8 (chico típico) | 4 | 4: Juan / Pérez / 3ro / B | 3 | no, se sale 2,0683 mm |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 6 (grande típico) | automático | 2: Juan Pérez 3ro B / Colegio San José | 7,39 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 6 (grande típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 8,23 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 6 (grande típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 7,39 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 6 (grande típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 6 (grande típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 11 (grande medio) | automático | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 11 (grande medio) | 1 | 1: Juan Pérez 3ro B Colegio San José | 8,23 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 11 (grande medio) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 13,56 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 11 (grande medio) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 46 × 11 (grande medio) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 6,78 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 34 × 20 (grande alto) | automático | 3: Juan Pérez / 3ro B / Colegio San José | 12,23 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 34 × 20 (grande alto) | 1 | 1: Juan Pérez 3ro B Colegio San José | 6,08 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 34 × 20 (grande alto) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 12,23 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 34 × 20 (grande alto) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 12,23 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 34 × 20 (grande alto) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | automático | 1: Juan Pérez 3ro B Colegio San José | 5,37 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 5,37 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 4,19 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,2512 mm |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 1,4683 mm |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 26 × 2,8 (chico típico) | automático | 1: Juan Pérez 3ro B Colegio San José | 4,65 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 26 × 2,8 (chico típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 4,65 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 26 × 2,8 (chico típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 3,45 | sí |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 26 × 2,8 (chico típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,8512 mm |
| Juan Pérez␍ ⏎ 3ro B␍ ⏎ Colegio San José | 26 × 2,8 (chico típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 2,0683 mm |
| Juan␍Pérez | 46 × 6 (grande típico) | automático | 1: JuanPérez | 14,79 | sí |
| Juan␍Pérez | 46 × 6 (grande típico) | 1 | 1: JuanPérez | 14,79 | sí |
| Juan␍Pérez | 46 × 6 (grande típico) | 2 | 1: JuanPérez | 14,79 | sí |
| Juan␍Pérez | 46 × 6 (grande típico) | 3 | 1: JuanPérez | 14,79 | sí |
| Juan␍Pérez | 46 × 6 (grande típico) | 4 | 1: JuanPérez | 14,79 | sí |
| Juan␍Pérez | 46 × 11 (grande medio) | automático | 1: JuanPérez | 27,11 | sí |
| Juan␍Pérez | 46 × 11 (grande medio) | 1 | 1: JuanPérez | 27,11 | sí |
| Juan␍Pérez | 46 × 11 (grande medio) | 2 | 1: JuanPérez | 27,11 | sí |
| Juan␍Pérez | 46 × 11 (grande medio) | 3 | 1: JuanPérez | 27,11 | sí |
| Juan␍Pérez | 46 × 11 (grande medio) | 4 | 1: JuanPérez | 27,11 | sí |
| Juan␍Pérez | 34 × 20 (grande alto) | automático | 1: JuanPérez | 20,16 | sí |
| Juan␍Pérez | 34 × 20 (grande alto) | 1 | 1: JuanPérez | 20,16 | sí |
| Juan␍Pérez | 34 × 20 (grande alto) | 2 | 1: JuanPérez | 20,16 | sí |
| Juan␍Pérez | 34 × 20 (grande alto) | 3 | 1: JuanPérez | 20,16 | sí |
| Juan␍Pérez | 34 × 20 (grande alto) | 4 | 1: JuanPérez | 20,16 | sí |
| Juan␍Pérez | 30 × 3,4 (intermedio típico) | automático | 1: JuanPérez | 8,38 | sí |
| Juan␍Pérez | 30 × 3,4 (intermedio típico) | 1 | 1: JuanPérez | 8,38 | sí |
| Juan␍Pérez | 30 × 3,4 (intermedio típico) | 2 | 1: JuanPérez | 8,38 | sí |
| Juan␍Pérez | 30 × 3,4 (intermedio típico) | 3 | 1: JuanPérez | 8,38 | sí |
| Juan␍Pérez | 30 × 3,4 (intermedio típico) | 4 | 1: JuanPérez | 8,38 | sí |
| Juan␍Pérez | 26 × 2,8 (chico típico) | automático | 1: JuanPérez | 6,9 | sí |
| Juan␍Pérez | 26 × 2,8 (chico típico) | 1 | 1: JuanPérez | 6,9 | sí |
| Juan␍Pérez | 26 × 2,8 (chico típico) | 2 | 1: JuanPérez | 6,9 | sí |
| Juan␍Pérez | 26 × 2,8 (chico típico) | 3 | 1: JuanPérez | 6,9 | sí |
| Juan␍Pérez | 26 × 2,8 (chico típico) | 4 | 1: JuanPérez | 6,9 | sí |
| Ana Ema Ivo Noa | 46 × 6 (grande típico) | automático | 1: Ana Ema Ivo Noa | 14,79 | sí |
| Ana Ema Ivo Noa | 46 × 6 (grande típico) | 1 | 1: Ana Ema Ivo Noa | 14,79 | sí |
| Ana Ema Ivo Noa | 46 × 6 (grande típico) | 2 | 2: Ana Ema / Ivo Noa | 7,39 | sí |
| Ana Ema Ivo Noa | 46 × 6 (grande típico) | 3 | 3: Ana / Ema / Ivo Noa | 4,93 | sí |
| Ana Ema Ivo Noa | 46 × 6 (grande típico) | 4 | 4: Ana / Ema / Ivo / Noa | 3,7 | sí |
| Ana Ema Ivo Noa | 46 × 11 (grande medio) | automático | 1: Ana Ema Ivo Noa | 17 | sí |
| Ana Ema Ivo Noa | 46 × 11 (grande medio) | 1 | 1: Ana Ema Ivo Noa | 17 | sí |
| Ana Ema Ivo Noa | 46 × 11 (grande medio) | 2 | 2: Ana Ema / Ivo Noa | 13,56 | sí |
| Ana Ema Ivo Noa | 46 × 11 (grande medio) | 3 | 3: Ana / Ema / Ivo Noa | 9,04 | sí |
| Ana Ema Ivo Noa | 46 × 11 (grande medio) | 4 | 4: Ana / Ema / Ivo / Noa | 6,78 | sí |
| Ana Ema Ivo Noa | 34 × 20 (grande alto) | automático | 2: Ana Ema / Ivo Noa | 23,8 | sí |
| Ana Ema Ivo Noa | 34 × 20 (grande alto) | 1 | 1: Ana Ema Ivo Noa | 12,57 | sí |
| Ana Ema Ivo Noa | 34 × 20 (grande alto) | 2 | 2: Ana Ema / Ivo Noa | 23,8 | sí |
| Ana Ema Ivo Noa | 34 × 20 (grande alto) | 3 | 3: Ana / Ema / Ivo Noa | 16,43 | sí |
| Ana Ema Ivo Noa | 34 × 20 (grande alto) | 4 | 4: Ana / Ema / Ivo / Noa | 12,32 | sí |
| Ana Ema Ivo Noa | 30 × 3,4 (intermedio típico) | automático | 1: Ana Ema Ivo Noa | 8,38 | sí |
| Ana Ema Ivo Noa | 30 × 3,4 (intermedio típico) | 1 | 1: Ana Ema Ivo Noa | 8,38 | sí |
| Ana Ema Ivo Noa | 30 × 3,4 (intermedio típico) | 2 | 2: Ana Ema / Ivo Noa | 4,19 | sí |
| Ana Ema Ivo Noa | 30 × 3,4 (intermedio típico) | 3 | 3: Ana / Ema / Ivo Noa | 3 | no, se sale 0,2512 mm |
| Ana Ema Ivo Noa | 30 × 3,4 (intermedio típico) | 4 | 4: Ana / Ema / Ivo / Noa | 3 | no, se sale 1,4683 mm |
| Ana Ema Ivo Noa | 26 × 2,8 (chico típico) | automático | 1: Ana Ema Ivo Noa | 6,9 | sí |
| Ana Ema Ivo Noa | 26 × 2,8 (chico típico) | 1 | 1: Ana Ema Ivo Noa | 6,9 | sí |
| Ana Ema Ivo Noa | 26 × 2,8 (chico típico) | 2 | 2: Ana Ema / Ivo Noa | 3,45 | sí |
| Ana Ema Ivo Noa | 26 × 2,8 (chico típico) | 3 | 3: Ana / Ema / Ivo Noa | 3 | no, se sale 0,8512 mm |
| Ana Ema Ivo Noa | 26 × 2,8 (chico típico) | 4 | 4: Ana / Ema / Ivo / Noa | 3 | no, se sale 2,0683 mm |

## Tabla 2 — con las tipografías del catálogo (480)

Medidos en Chromium con las tipografías que la web ya tiene publicadas (Cocon, archivo `font_mrp973q0_i1e8xw.otf`; Burbank Big Cd Bd, archivo `font_ms4x99sr_5zec2d.otf`; California Vibes, archivo `font_mt1yjwlb_xa6yz1.otf`; Child Chat, archivo `font_mufwik8h_4ax1hw.ttf`). Los renglones tienen que ser los mismos. Child Chat no trae estas letras: é ó ñ á í Á ú; sus casos van con los mismos nombres sin tildes, porque PrintLayout no arma un pedido con una letra que la tipografía no tiene. El cuerpo puede variar en la segunda decimal de un navegador a otro: se acepta una diferencia de hasta 0,05 pt.

| Texto (⏎ = Enter) | Recuadro útil (mm) | Tipografía | Renglones pedidos | Renglones que salen | Cuerpo (pt) | Entra |
|---|---|---|---|---|---|---|
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Cocon | automático | 2: Juan Pérez 3ro B / Colegio San José | 7,39 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | Cocon | automático | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 6,78 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Cocon | automático | 3: Juan Pérez / 3ro B / Colegio San José | 12,33 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 12,33 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Juan Pérez 3ro B Colegio San José | 5,46 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,2512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 1,4683 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Cocon | automático | 1: Juan Pérez 3ro B Colegio San José | 4,73 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,8512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 2,0683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Cocon | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Cocon | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 9,04 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Cocon | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 10,93 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Cocon | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 4,19 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,2512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 1,4683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Cocon | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 3,45 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,8512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 2,0683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Cocon | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Cocon | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 9,04 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Cocon | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,03 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 11,89 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,03 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Cocon | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 4,19 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,2512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 1,4683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Cocon | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 3,45 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,8512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 2,0683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Cocon | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 7,39 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 4,93 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | Cocon | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 12,67 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 9,04 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 6,78 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Cocon | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 9,37 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 12,49 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,34 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 | no, se sale 0,2512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 1,4683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Cocon | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 3,76 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 | no, se sale 0,8512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 2,0683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Cocon | automático | 2: Lucía Gómez / 1ro A | 7,39 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 4,93 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Cocon | automático | 2: Lucía Gómez / 1ro A | 13,56 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 9,04 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 6,78 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Cocon | automático | 2: Lucía Gómez / 1ro A | 16,2 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 16,43 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Lucía Gómez 1ro A | 8,38 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,2512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 1,4683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Cocon | automático | 1: Lucía Gómez 1ro A | 6,9 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,8512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 2,0683 mm |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Cocon | automático | 2: Thiago Núñez / Sala verde | 7,39 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 4,93 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | Cocon | automático | 2: Thiago Núñez / Sala verde | 13,56 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 9,04 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 6,78 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Cocon | automático | 2: Thiago Núñez / Sala verde | 15,02 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 16,43 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Thiago Núñez Sala verde | 7,43 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,2512 mm |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 1,4683 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Cocon | automático | 1: Thiago Núñez Sala verde | 6,44 | sí |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,8512 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 2,0683 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Cocon | automático | 2: Mariano / Sajoza 4b | 7,39 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Cocon | 3 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Cocon | 4 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Cocon | automático | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Cocon | 3 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Cocon | 4 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Cocon | automático | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Cocon | 3 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Cocon | 4 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Mariano Sajoza 4b | 8,38 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Cocon | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Cocon | automático | 1: Mariano Sajoza 4b | 6,9 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Cocon | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | Cocon | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 5,65 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | Cocon | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,93 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | Cocon | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3,7 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | Cocon | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 7,92 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | Cocon | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 7,92 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | Cocon | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 6,78 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | Cocon | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 5,86 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | Cocon | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 5,86 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | Cocon | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 6,53 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | Cocon | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,68 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,2512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 1,4683 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | Cocon | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,19 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | Cocon | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | Cocon | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 2,0683 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 2: Juan Pérez 3ro B / Colegio San José | 7,39 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 6,78 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 3: Juan Pérez / 3ro B / Colegio San José | 16,43 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 16,43 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Juan Pérez 3ro B Colegio San José | 7,96 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,2512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 1,4683 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Juan Pérez 3ro B Colegio San José | 6,9 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,8512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 2,0683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 9,04 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 16,43 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 5,62 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,2512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 1,4683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 4,87 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,8512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 2,0683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 9,04 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 16,43 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 5,15 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,2512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 1,4683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 4,46 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,8512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 2,0683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 9,8 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 4,93 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 13,56 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 9,04 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 6,78 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 14,13 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 16,43 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 6,39 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 | no, se sale 0,2512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 1,4683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 5,54 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 | no, se sale 0,8512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 2,0683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 2: Lucía Gómez / 1ro A | 7,39 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 4,93 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 2: Lucía Gómez / 1ro A | 13,56 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 9,04 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 6,78 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 2: Lucía Gómez / 1ro A | 24,65 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 16,43 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Lucía Gómez 1ro A | 8,38 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,2512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 1,4683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Lucía Gómez 1ro A | 6,9 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,8512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 2,0683 mm |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 2: Thiago Núñez / Sala verde | 7,39 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 4,93 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 2: Thiago Núñez / Sala verde | 13,56 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 9,04 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 6,78 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 2: Thiago Núñez / Sala verde | 23,33 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 16,43 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Thiago Núñez Sala verde | 8,38 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,2512 mm |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 1,4683 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Thiago Núñez Sala verde | 6,9 | sí |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,8512 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 2,0683 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 2: Mariano / Sajoza 4b | 7,39 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Mariano Sajoza 4b | 8,38 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Mariano Sajoza 4b | 6,9 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 7,39 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,93 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3,7 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | Burbank Big Cd Bd | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 9,04 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | Burbank Big Cd Bd | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 9,04 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | Burbank Big Cd Bd | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 6,78 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 8,74 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 8,74 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 9,74 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,19 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,2512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 1,4683 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,45 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 2,0683 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | California Vibes | automático | 2: Juan Pérez 3ro B / Colegio San José | 7,39 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | California Vibes | automático | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 9,04 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 11 (grande medio) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 6,78 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | California Vibes | automático | 3: Juan Pérez / 3ro B / Colegio San José | 16,43 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 16,43 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Juan Pérez 3ro B Colegio San José | 8,38 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,2512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 1,4683 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Juan Pérez 3ro B Colegio San José | 6,9 | sí |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 | no, se sale 0,8512 mm |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 | no, se sale 2,0683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | California Vibes | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | California Vibes | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 9,04 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 11 (grande medio) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 6,78 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | California Vibes | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 16,43 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 6,02 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,2512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 1,4683 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 5,22 | sí |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 0,8512 mm |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 | no, se sale 2,0683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | California Vibes | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | California Vibes | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 9,04 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | California Vibes | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 16,43 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 5,18 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,2512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 1,4683 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 4,5 | sí |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,8512 mm |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 2,0683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | California Vibes | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 9,95 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 4,93 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | California Vibes | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 13,56 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 9,04 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 11 (grande medio) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 6,78 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | California Vibes | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 14,41 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 16,43 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 6,49 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 | no, se sale 0,2512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 1,4683 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 5,63 | sí |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 | no, se sale 0,8512 mm |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 | no, se sale 2,0683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | California Vibes | automático | 2: Lucía Gómez / 1ro A | 7,39 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 4,93 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | California Vibes | automático | 2: Lucía Gómez / 1ro A | 13,56 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 9,04 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 6,78 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | California Vibes | automático | 2: Lucía Gómez / 1ro A | 24,65 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 16,43 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Lucía Gómez 1ro A | 8,38 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,2512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 1,4683 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Lucía Gómez 1ro A | 6,9 | sí |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 3 | no, se sale 0,8512 mm |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 3 | no, se sale 2,0683 mm |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | California Vibes | automático | 2: Thiago Núñez / Sala verde | 7,39 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 4,93 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | California Vibes | automático | 2: Thiago Núñez / Sala verde | 13,56 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 9,04 | sí |
| Thiago Núñez ⏎ Sala verde | 46 × 11 (grande medio) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 6,78 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | California Vibes | automático | 2: Thiago Núñez / Sala verde | 24,65 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 16,43 | sí |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Thiago Núñez Sala verde | 8,38 | sí |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,2512 mm |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 1,4683 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Thiago Núñez Sala verde | 6,9 | sí |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 3 | no, se sale 0,8512 mm |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 3 | no, se sale 2,0683 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | California Vibes | automático | 2: Mariano / Sajoza 4b | 7,39 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | California Vibes | 3 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | California Vibes | 4 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | California Vibes | automático | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | California Vibes | 3 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | California Vibes | 4 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | California Vibes | automático | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | California Vibes | 3 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | California Vibes | 4 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Mariano Sajoza 4b | 8,38 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Mariano Sajoza 4b | 6,9 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | California Vibes | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | California Vibes | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 7,39 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | California Vibes | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,93 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 6 (grande típico) | California Vibes | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3,7 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | California Vibes | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 9,04 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | California Vibes | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 9,04 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 46 × 11 (grande medio) | California Vibes | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 6,78 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | California Vibes | automático | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 9,32 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | California Vibes | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 9,32 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 34 × 20 (grande alto) | California Vibes | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 10,2 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | California Vibes | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,19 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,2512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 1,4683 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | California Vibes | automático | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,45 | sí |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | no, se sale 0,8512 mm |
| María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra / Señora del Rosario | 3 | no, se sale 2,0683 mm |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 6 (grande típico) | Child Chat | automático | 2: Juan Perez 3ro B / Colegio San Jose | 7,39 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 6 (grande típico) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 4,93 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 6 (grande típico) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 3,7 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 11 (grande medio) | Child Chat | automático | 3: Juan Perez / 3ro B / Colegio San Jose | 9,04 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 11 (grande medio) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 9,04 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 11 (grande medio) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 6,78 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 34 × 20 (grande alto) | Child Chat | automático | 3: Juan Perez / 3ro B / Colegio San Jose | 12,53 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 34 × 20 (grande alto) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 12,53 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 34 × 20 (grande alto) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 12,32 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Juan Perez 3ro B Colegio San Jose | 5,33 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 3 | no, se sale 0,2512 mm |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 3 | no, se sale 1,4683 mm |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Juan Perez 3ro B Colegio San Jose | 4,62 | sí |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 3 | no, se sale 0,8512 mm |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 3 | no, se sale 2,0683 mm |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Child Chat | automático | 2: Emma Lopez 2do A / Turno manana Colegio del Sol | 7,39 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 4,93 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 3,7 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Child Chat | automático | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 6,78 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 9,04 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 11 (grande medio) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 6,78 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Child Chat | automático | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 12,32 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 11,2 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 12,32 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Child Chat | automático | 2: Emma Lopez 2do A / Turno manana Colegio del Sol | 4,19 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 3 | no, se sale 0,2512 mm |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 3 | no, se sale 1,4683 mm |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Child Chat | automático | 2: Emma Lopez 2do A / Turno manana Colegio del Sol | 3,45 | sí |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 3 | no, se sale 0,8512 mm |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 3 | no, se sale 2,0683 mm |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Child Chat | automático | 2: Mateo Fernandez 4to C / Turno tarde Escuela Belgrano | 7,39 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 4,93 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 3,7 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Child Chat | automático | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 9,04 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 11 (grande medio) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 6,78 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Child Chat | automático | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 12,27 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 11,38 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 12,27 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Child Chat | automático | 2: Mateo Fernandez 4to C / Turno tarde Escuela Belgrano | 4,19 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,2512 mm |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 1,4683 mm |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Child Chat | automático | 2: Mateo Fernandez 4to C / Turno tarde Escuela Belgrano | 3,45 | sí |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 3 | no, se sale 0,8512 mm |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 3 | no, se sale 2,0683 mm |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 6 (grande típico) | Child Chat | automático | 2: Benjamin Alvarez Sala / de 5 Jardin Arco Iris | 7,39 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 6 (grande típico) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 4,93 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 6 (grande típico) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 3,7 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 11 (grande medio) | Child Chat | automático | 2: Benjamin Alvarez Sala / de 5 Jardin Arco Iris | 13,16 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 11 (grande medio) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 9,04 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 11 (grande medio) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 6,78 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 34 × 20 (grande alto) | Child Chat | automático | 2: Benjamin Alvarez Sala / de 5 Jardin Arco Iris | 9,74 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 34 × 20 (grande alto) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 12,41 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 34 × 20 (grande alto) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 12,32 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Benjamin Alvarez Sala de 5 Jardin Arco Iris | 4,38 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 3 | no, se sale 0,2512 mm |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 3 | no, se sale 1,4683 mm |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Benjamin Alvarez Sala de 5 Jardin Arco Iris | 3,8 | sí |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 3 | no, se sale 0,8512 mm |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 3 | no, se sale 2,0683 mm |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Child Chat | automático | 2: Lucia Gomez / 1ro A | 7,39 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 4,93 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 3,7 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Child Chat | automático | 2: Lucia Gomez / 1ro A | 13,56 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 9,04 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 11 (grande medio) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 6,78 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Child Chat | automático | 2: Lucia Gomez / 1ro A | 16,31 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 16,43 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 12,32 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Lucia Gomez 1ro A | 8,38 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 3 | no, se sale 0,2512 mm |
| Lucia Gomez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 3 | no, se sale 1,4683 mm |
| Lucia Gomez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Lucia Gomez 1ro A | 6,9 | sí |
| Lucia Gomez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 3 | no, se sale 0,8512 mm |
| Lucia Gomez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 3 | no, se sale 2,0683 mm |
| Thiago Nunez ⏎ Sala verde | 46 × 6 (grande típico) | Child Chat | automático | 2: Thiago Nunez / Sala verde | 7,39 | sí |
| Thiago Nunez ⏎ Sala verde | 46 × 6 (grande típico) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 4,93 | sí |
| Thiago Nunez ⏎ Sala verde | 46 × 6 (grande típico) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 3,7 | sí |
| Thiago Nunez ⏎ Sala verde | 46 × 11 (grande medio) | Child Chat | automático | 2: Thiago Nunez / Sala verde | 13,56 | sí |
| Thiago Nunez ⏎ Sala verde | 46 × 11 (grande medio) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 9,04 | sí |
| Thiago Nunez ⏎ Sala verde | 46 × 11 (grande medio) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 6,78 | sí |
| Thiago Nunez ⏎ Sala verde | 34 × 20 (grande alto) | Child Chat | automático | 2: Thiago Nunez / Sala verde | 15,76 | sí |
| Thiago Nunez ⏎ Sala verde | 34 × 20 (grande alto) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 16,43 | sí |
| Thiago Nunez ⏎ Sala verde | 34 × 20 (grande alto) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 12,32 | sí |
| Thiago Nunez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Thiago Nunez Sala verde | 7,66 | sí |
| Thiago Nunez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 3 | no, se sale 0,2512 mm |
| Thiago Nunez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 3 | no, se sale 1,4683 mm |
| Thiago Nunez ⏎ Sala verde | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Thiago Nunez Sala verde | 6,64 | sí |
| Thiago Nunez ⏎ Sala verde | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 3 | no, se sale 0,8512 mm |
| Thiago Nunez ⏎ Sala verde | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 3 | no, se sale 2,0683 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Child Chat | automático | 2: Mariano / Sajoza 4b | 7,39 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Child Chat | 3 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 6 (grande típico) | Child Chat | 4 | 3: Mariano / Sajoza / 4b | 4,93 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Child Chat | automático | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Child Chat | 3 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 46 × 11 (grande medio) | Child Chat | 4 | 3: Mariano / Sajoza / 4b | 9,04 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Child Chat | automático | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Child Chat | 3 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 34 × 20 (grande alto) | Child Chat | 4 | 3: Mariano / Sajoza / 4b | 16,43 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Mariano Sajoza 4b | 8,38 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,2512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Mariano Sajoza 4b | 6,9 | sí |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| Mariano ⏎ Sajoza ⏎ 4b | 26 × 2,8 (chico típico) | Child Chat | 4 | 3: Mariano / Sajoza / 4b | 3 | no, se sale 0,8512 mm |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 46 × 6 (grande típico) | Child Chat | automático | 2: Maria de los Angeles Fernandez 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 5,64 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 46 × 6 (grande típico) | Child Chat | 3 | 3: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 4,93 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 46 × 6 (grande típico) | Child Chat | 4 | 4: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra / Senora del Rosario | 3,7 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 46 × 11 (grande medio) | Child Chat | automático | 3: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 8,1 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 46 × 11 (grande medio) | Child Chat | 3 | 3: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 8,1 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 46 × 11 (grande medio) | Child Chat | 4 | 4: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra / Senora del Rosario | 6,78 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 34 × 20 (grande alto) | Child Chat | automático | 3: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 5,99 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 34 × 20 (grande alto) | Child Chat | 3 | 3: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 5,99 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 34 × 20 (grande alto) | Child Chat | 4 | 4: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra / Senora del Rosario | 6,68 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 30 × 3,4 (intermedio típico) | Child Chat | automático | 2: Maria de los Angeles Fernandez 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 3,68 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 3 | no, se sale 0,2512 mm |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra / Senora del Rosario | 3 | no, se sale 1,4683 mm |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 26 × 2,8 (chico típico) | Child Chat | automático | 2: Maria de los Angeles Fernandez 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 3,19 | sí |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra Senora del Rosario | 3 | no, se sale 0,8512 mm |
| Maria de los Angeles Fernandez ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Senora del Rosario | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Maria de los Angeles Fernandez / 4to B Turno tarde / Colegio Nuestra / Senora del Rosario | 3 | no, se sale 2,0683 mm |

## Tabla 3 — el recuadro que se dibuja (100)

Medidos con `medidaDePrueba.js`, llamando a las funciones como en "El recuadro del nombre". Tienen que dar lo mismo con una diferencia de hasta 0,001. En `casos.json` cada caso trae además el aire efectivo, el radio y el centro donde se dibuja.

| Etiqueta (mm) | Zona x, y, ancho × alto, giro | Texto (⏎ = Enter) | Renglones pedidos | Aire / contorno / letra | Renglones que salen | Cuerpo (pt) | Recuadro ancho × alto (mm) | Entra en la zona | Se corta |
|---|---|---|---|---|---|---|---|---|---|
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Ana | automático | 0,8 / 0 / 100 % | 1: Ana | 6,94 | 5,795 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Ana | automático | 0,8 / 0,3 / 100 % | 1: Ana | 6,94 | 5,795 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Ana | automático | 0,8 / 0 / 150 % | 1: Ana | 10,41 | 7,9006 × 5,8073 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Ana | 1 | 0,8 / 0,3 / 100 % | 1: Ana | 6,94 | 5,795 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Ana | 3 | 2 / 0 / 80 % | 1: Ana | 5,552 | 4,9528 × 3,8364 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez | automático | 0,8 / 0 / 100 % | 1: Juan Pérez | 6,94 | 13,9723 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 6,94 | 13,9723 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez | automático | 0,8 / 0 / 150 % | 1: Juan Pérez | 10,41 | 20,1664 × 5,8073 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 6,94 | 13,9723 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez | 3 | 2 / 0 / 80 % | 2: Juan / Pérez | 3 | 4,2722 × 4,0182 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 6,41 | 37,4 × 4,1845 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 6,41 | 37,4 × 4,1845 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 150 % | 1: Juan Pérez 3ro B Colegio San José | 6,7 | 39,0236 × 4,3022 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 6,41 | 37,4 × 4,1845 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 3 | 2 / 0 / 80 % | 3: Juan Pérez / 3ro B / Colegio San José | 3 | 9,9237 × 4,4 | no | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 100 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,47 | 28,8701 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0,3 / 100 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,47 | 28,8701 × 4,3995 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 150 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,76 | 39,0139 × 5,4462 | sí | no |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 1 | 0,8 / 0,3 / 100 % | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3 | 37,4 × 2,8011 | no | sí, 0,4983 mm |
| 40 × 7 (chico, zona de lado a lado) | 1,3; 1,3; 37,4 × 4,4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 3 | 2 / 0 / 80 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | 18,094 × 4,4 | no | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Ana | automático | 0,8 / 0 / 100 % | 1: Ana | 6,31 | 5,2688 × 3,9999 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Ana | automático | 0,8 / 0,3 / 100 % | 1: Ana | 6,31 | 5,2688 × 3,9999 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Ana | automático | 0,8 / 0 / 150 % | 1: Ana | 9,465 | 7,1832 × 5,2799 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Ana | 1 | 0,8 / 0,3 / 100 % | 1: Ana | 6,31 | 5,2688 × 3,9999 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Ana | 3 | 2 / 0 / 80 % | 1: Ana | 5,048 | 4,503 × 3,4879 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez | automático | 0,8 / 0 / 100 % | 1: Juan Pérez | 6,31 | 12,7037 × 3,9999 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 6,31 | 12,7037 × 3,9999 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez | automático | 0,8 / 0 / 150 % | 1: Juan Pérez | 9,465 | 18,3356 × 5,2799 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 6,31 | 12,7037 × 3,9999 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez | 3 | 2 / 0 / 80 % | 2: Juan / Pérez | 3 | 4,1282 × 3,8742 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 4,14 | 24,5743 × 3,1196 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 4,14 | 24,5743 × 3,1196 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 150 % | 1: Juan Pérez 3ro B Colegio San José | 6,21 | 36,1415 × 3,9594 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 4,14 | 24,5743 × 3,1196 | sí | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 3 | 2 / 0 / 80 % | 3: Juan Pérez / 3ro B / Colegio San José | 3 | 9,7797 × 4 | no | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 100 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | 24,6 × 3,8742 | no | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0,3 / 100 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | 24,6 × 3,8742 | no | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 150 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,5 | 36,8254 × 5,0912 | no | no |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 1 | 0,8 / 0,3 / 100 % | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3 | 24,6 × 2,6571 | no | sí, 5,8983 mm |
| 40 × 7 (chico, zona a la derecha) | 13,1; 1,5; 24,6 × 4; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 3 | 2 / 0 / 80 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | 17,95 × 4 | no | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Ana | automático | 0,8 / 0 / 100 % | 1: Ana | 10,85 | 8,1835 × 6 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Ana | automático | 0,8 / 0,3 / 100 % | 1: Ana | 9,47 | 7,9062 × 6 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Ana | automático | 0,8 / 0 / 150 % | 1: Ana | 16,275 | 11,4753 × 8,2027 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Ana | 1 | 0,8 / 0,3 / 100 % | 1: Ana | 9,47 | 7,9062 × 6 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Ana | 3 | 2 / 0 / 80 % | 1: Ana | 7,576 | 6,7569 × 5,2335 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez | automático | 0,8 / 0 / 100 % | 1: Juan Pérez | 10,85 | 20,9679 × 6 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 9,47 | 19,0645 × 6 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez | automático | 0,8 / 0 / 150 % | 1: Juan Pérez | 16,275 | 30,6518 × 8,2027 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 9,47 | 19,0645 × 6 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez | 3 | 2 / 0 / 80 % | 2: Juan / Pérez | 3,784 | 5,5507 × 5,2303 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 5,44 | 31,9987 × 3,807 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 5,34 | 31,9999 × 4,3264 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 150 % | 1: Juan Pérez 3ro B Colegio San José | 6,69 | 38,9837 × 4,3141 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 5,34 | 31,9999 × 4,3264 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 3 | 2 / 0 / 80 % | 3: Juan Pérez / 3ro B / Colegio San José | 3 | 10,4997 × 5,8112 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 100 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,87 | 32 × 4,7401 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0,3 / 100 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3,79 | 31,9623 × 5,2352 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 150 % | 2: María de los Ángeles Fernández 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 4,76 | 39,0299 × 5,4622 | sí | no |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 1 | 0,8 / 0,3 / 100 % | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3 | 32 × 3,3771 | no | sí, 0,4983 mm |
| 40 × 20 (intermedio) | 4; 12; 32 × 6; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 3 | 2 / 0 / 80 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 3 | 18,67 × 5,8112 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Ana | automático | 0,8 / 0 / 100 % | 1: Ana | 35,49 | 23,1345 × 15,9981 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Ana | automático | 0,8 / 0,3 / 100 % | 1: Ana | 34,02 | 22,8426 × 16 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Ana | automático | 0,8 / 0 / 150 % | 1: Ana | 53,235 | 33,9018 × 23,1971 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Ana | 1 | 0,8 / 0,3 / 100 % | 1: Ana | 34,02 | 22,8426 × 16 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Ana | 3 | 2 / 0 / 80 % | 1: Ana | 23,664 | 18,3588 × 13,6004 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez | automático | 0,8 / 0 / 100 % | 1: Juan Pérez | 25,99 | 47,9936 × 12,144 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 25,66 | 48 × 12,6101 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez | automático | 0,8 / 0 / 150 % | 1: Juan Pérez | 32,16 | 59,0074 × 14,6471 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 25,66 | 48 × 12,6101 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez | 3 | 2 / 0 / 80 % | 2: Juan / Pérez | 11,832 | 14,6021 × 13,6004 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 100 % | 3: Juan Pérez / 3ro B / Colegio San José | 11,83 | 34,4861 × 15,9981 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0,3 / 100 % | 3: Juan Pérez / 3ro B / Colegio San José | 11,34 | 33,7239 × 16 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 150 % | 3: Juan Pérez / 3ro B / Colegio San José | 17,745 | 50,9291 × 23,1971 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 8,2 | 48 × 5,5267 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 3 | 2 / 0 / 80 % | 3: Juan Pérez / 3ro B / Colegio San José | 7,888 | 25,9278 × 13,6004 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 100 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 8,43 | 47,9931 × 11,86 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0,3 / 100 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 8,32 | 47,9877 × 12,3261 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 150 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 10,43 | 58,9998 × 14,2942 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 1 | 0,8 / 0,3 / 100 % | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3,4 | 47,9828 × 3,5794 | sí | no |
| 60 × 40 (grande) | 6; 20; 48 × 16; 0° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 3 | 2 / 0 / 80 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 6,4 | 39,2213 × 11,7893 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Ana | automático | 0,8 / 0 / 100 % | 1: Ana | 25,64 | 17,1578 × 12 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Ana | automático | 0,8 / 0,3 / 100 % | 1: Ana | 24,16 | 16,8598 × 12 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Ana | automático | 0,8 / 0 / 150 % | 1: Ana | 38,46 | 24,9367 × 17,203 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Ana | 1 | 0,8 / 0,3 / 100 % | 1: Ana | 24,16 | 16,8598 × 12 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Ana | 3 | 2 / 0 / 80 % | 1: Ana | 15,776 | 13,5725 × 10,4002 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez | automático | 0,8 / 0 / 100 % | 1: Juan Pérez | 21,51 | 39,9965 × 10,3265 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez | automático | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 21,18 | 40 × 10,7926 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez | automático | 0,8 / 0 / 150 % | 1: Juan Pérez | 32,16 | 59,0074 × 14,6471 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez | 21,18 | 40 × 10,7926 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez | 3 | 2 / 0 / 80 % | 2: Juan / Pérez | 7,888 | 11,0681 × 10,4002 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 100 % | 3: Juan Pérez / 3ro B / Colegio San José | 8,55 | 25,368 × 12 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0,3 / 100 % | 3: Juan Pérez / 3ro B / Colegio San José | 8,05 | 24,5781 × 11,9975 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | automático | 0,8 / 0 / 150 % | 3: Juan Pérez / 3ro B / Colegio San José | 12,825 | 37,2521 × 17,2091 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 1 | 0,8 / 0,3 / 100 % | 1: Juan Pérez 3ro B Colegio San José | 6,76 | 39,9749 × 4,9425 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 3 | 2 / 0 / 80 % | 3: Juan Pérez / 3ro B / Colegio San José | 5,256 | 18,6111 × 10,397 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 100 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 6,98 | 40 × 10,0952 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0,3 / 100 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 6,87 | 40 × 10,5614 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | automático | 0,8 / 0 / 150 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 10,43 | 58,9998 × 14,2942 | sí | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 1 | 0,8 / 0,3 / 100 % | 1: María de los Ángeles Fernández 4to B Turno tarde Colegio Nuestra Señora del Rosario | 3 | 40 × 3,4171 | no | no |
| 60 × 40 (grande, zona girada) | 8; 22; 40 × 12; -8° | María de los Ángeles Fernández ⏎ 4to B Turno tarde ⏎ Colegio Nuestra Señora del Rosario | 3 | 2 / 0 / 80 % | 3: María de los Ángeles Fernández / 4to B Turno tarde / Colegio Nuestra Señora del Rosario | 5,232 | 32,7934 × 10,3678 | sí | no |

## Cómo se rehace

```
npx electron scripts/rotulos-renglones-casos.cjs "<carpeta del catálogo de rótulos>"
npm run test:rotulos-renglones
```

El test comprueba que las copias de esta carpeta sean iguales a los archivos de la app y que las tablas 1 y 3 sigan dando lo mismo.
