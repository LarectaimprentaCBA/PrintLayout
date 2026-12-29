# Nombre del rótulo en hasta 4 renglones: archivo y tabla de casos

Esta carpeta es lo que la web tiene que copiar para repartir el nombre de un rótulo escolar en renglones igual que PrintLayout (contrato web–CRM, sección 16.2). La arma `scripts/rotulos-renglones-casos.cjs`; no se edita a mano.

## Qué hay

| Archivo | Para qué |
|---|---|
| `textLayout.js` | El reparto. Es copia exacta de `src/rotulos/textLayout.js`. **Se copia tal cual.** |
| `vendor/fitText.js` y `boxEditing.js` | Los dos archivos que `textLayout.js` importa. Copias exactas; van en esas mismas rutas al lado de `textLayout.js`. |
| `medidaDePrueba.js` | Una medida de letra inventada y fija, solo para los casos de regla. |
| `casos.json` | Los casos de las dos tablas de abajo, para comprobarlos por programa. Trae la huella (sha256) de cada archivo copiado. |

## Cómo se llama

```js
import { resolveSizeLayout, MOTOR_TEXTO } from './textLayout.js';

const { lines, fontSizePt } = resolveSizeLayout({
  text,                // el nombre como lo escribió el cliente, con sus Enter
  mode,                // overrides.lineModes[tamaño]: 'auto' | '1' | '2' | '3' | '4'
  boxWmm, boxHmm,      // recuadro útil del nombre en mm (el recuadro menos el aire)
  minPt: 3, maxPt: 120, lineHeightFactor: 1.15,
  measurePt,           // (texto, cuerpo) => ancho en puntos con la tipografía elegida
  motor: MOTOR_TEXTO,  // 2. Sin este dato valen las reglas viejas (1 o 2 renglones)
});
```

En la app `measurePt` es el ancho que da el canvas: `ctx.font = cuerpo + 'px "Familia"'` y `ctx.measureText(texto).width`.

La receta del pedido tiene que traer `overrides.motorTexto = 2`. PrintLayout usa el reparto nuevo **solo** si ese dato viene; sin él imprime con las reglas de antes, para que un pedido viejo salga con los mismos renglones que vio el cliente.

## Las reglas

1. Un renglón escrito es lo que hay entre dos Enter. Los renglones vacíos no cuentan y los espacios de más se sacan.
2. **Automático**: se prueban 1 y 2 renglones como siempre; 3 solo si el cliente escribió al menos dos Enter (3 renglones) y 4 solo si escribió al menos tres. Gana el que deja la letra más grande; a igual letra, el de menos renglones.
3. **Cantidad fija** (`'1'` a `'4'`): sale esa cantidad, salvo que haya menos palabras que renglones.
4. Si el cliente escribió tantos renglones como se piden, o más, se corta **solo en sus Enter**; los que sobran se juntan (más de 4 renglones se agrupan en 4).
5. Si escribió menos renglones de los que se piden, sus Enter se respetan y los cortes que faltan van entre palabras.
6. Entre los repartos posibles gana el que deja el renglón más ancho lo más corto posible; si empatan, se mira el segundo más ancho, y así. Si siguen iguales, gana el que corta antes.
7. Para 1 y 2 renglones el resultado es el mismo que con las reglas viejas.

## Tabla 1 — casos de regla (200)

Medidos con `medidaDePrueba.js`, que da lo mismo en cualquier máquina. **Tienen que dar exactamente esto**: los mismos renglones y el mismo cuerpo.

| Texto (⏎ = Enter) | Recuadro útil (mm) | Renglones pedidos | Renglones que salen | Cuerpo (pt) |
|---|---|---|---|---|
| Juan Pérez | 46 × 6 (grande típico) | automático | 1: Juan Pérez | 14,79 |
| Juan Pérez | 46 × 6 (grande típico) | 1 | 1: Juan Pérez | 14,79 |
| Juan Pérez | 46 × 6 (grande típico) | 2 | 2: Juan / Pérez | 7,39 |
| Juan Pérez | 46 × 6 (grande típico) | 3 | 2: Juan / Pérez | 7,39 |
| Juan Pérez | 46 × 6 (grande típico) | 4 | 2: Juan / Pérez | 7,39 |
| Juan Pérez | 34 × 20 (grande alto) | automático | 2: Juan / Pérez | 24,65 |
| Juan Pérez | 34 × 20 (grande alto) | 1 | 1: Juan Pérez | 19,05 |
| Juan Pérez | 34 × 20 (grande alto) | 2 | 2: Juan / Pérez | 24,65 |
| Juan Pérez | 34 × 20 (grande alto) | 3 | 2: Juan / Pérez | 24,65 |
| Juan Pérez | 34 × 20 (grande alto) | 4 | 2: Juan / Pérez | 24,65 |
| Juan Pérez | 30 × 3,4 (intermedio típico) | automático | 1: Juan Pérez | 8,38 |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 1 | 1: Juan Pérez | 8,38 |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 2 | 2: Juan / Pérez | 4,19 |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 3 | 2: Juan / Pérez | 4,19 |
| Juan Pérez | 30 × 3,4 (intermedio típico) | 4 | 2: Juan / Pérez | 4,19 |
| Juan Pérez | 26 × 2,8 (chico típico) | automático | 1: Juan Pérez | 6,9 |
| Juan Pérez | 26 × 2,8 (chico típico) | 1 | 1: Juan Pérez | 6,9 |
| Juan Pérez | 26 × 2,8 (chico típico) | 2 | 2: Juan / Pérez | 3,45 |
| Juan Pérez | 26 × 2,8 (chico típico) | 3 | 2: Juan / Pérez | 3,45 |
| Juan Pérez | 26 × 2,8 (chico típico) | 4 | 2: Juan / Pérez | 3,45 |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | automático | 1: Valentina Rodríguez Gómez | 10,47 |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 1 | 1: Valentina Rodríguez Gómez | 10,47 |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 2 | 2: Valentina / Rodríguez Gómez | 7,39 |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 3 | 3: Valentina / Rodríguez / Gómez | 4,93 |
| Valentina Rodríguez Gómez | 46 × 6 (grande típico) | 4 | 3: Valentina / Rodríguez / Gómez | 4,93 |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | automático | 2: Valentina / Rodríguez Gómez | 12,06 |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 1 | 1: Valentina Rodríguez Gómez | 7,74 |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 2 | 2: Valentina / Rodríguez Gómez | 12,06 |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 3 | 3: Valentina / Rodríguez / Gómez | 16,43 |
| Valentina Rodríguez Gómez | 34 × 20 (grande alto) | 4 | 3: Valentina / Rodríguez / Gómez | 16,43 |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | automático | 1: Valentina Rodríguez Gómez | 6,83 |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 1 | 1: Valentina Rodríguez Gómez | 6,83 |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 2 | 2: Valentina / Rodríguez Gómez | 4,19 |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 3 | 3: Valentina / Rodríguez / Gómez | 3 |
| Valentina Rodríguez Gómez | 30 × 3,4 (intermedio típico) | 4 | 3: Valentina / Rodríguez / Gómez | 3 |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | automático | 1: Valentina Rodríguez Gómez | 5,92 |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 1 | 1: Valentina Rodríguez Gómez | 5,92 |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 2 | 2: Valentina / Rodríguez Gómez | 3,45 |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 3 | 3: Valentina / Rodríguez / Gómez | 3 |
| Valentina Rodríguez Gómez | 26 × 2,8 (chico típico) | 4 | 3: Valentina / Rodríguez / Gómez | 3 |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | automático | 1: Sofía Martínez | 14,79 |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 1 | 1: Sofía Martínez | 14,79 |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 2 | 2: Sofía / Martínez | 7,39 |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 3 | 2: Sofía / Martínez | 7,39 |
| Sofía ⏎ Martínez | 46 × 6 (grande típico) | 4 | 2: Sofía / Martínez | 7,39 |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | automático | 2: Sofía / Martínez | 23,8 |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 1 | 1: Sofía Martínez | 14,03 |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 2 | 2: Sofía / Martínez | 23,8 |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 3 | 2: Sofía / Martínez | 23,8 |
| Sofía ⏎ Martínez | 34 × 20 (grande alto) | 4 | 2: Sofía / Martínez | 23,8 |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | automático | 1: Sofía Martínez | 8,38 |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 1 | 1: Sofía Martínez | 8,38 |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 2 | 2: Sofía / Martínez | 4,19 |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 3 | 2: Sofía / Martínez | 4,19 |
| Sofía ⏎ Martínez | 30 × 3,4 (intermedio típico) | 4 | 2: Sofía / Martínez | 4,19 |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | automático | 1: Sofía Martínez | 6,9 |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 1 | 1: Sofía Martínez | 6,9 |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 2 | 2: Sofía / Martínez | 3,45 |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 3 | 2: Sofía / Martínez | 3,45 |
| Sofía ⏎ Martínez | 26 × 2,8 (chico típico) | 4 | 2: Sofía / Martínez | 3,45 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | automático | 1: Juan Pérez 3ro B Colegio San José | 8,23 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 8,23 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 7,39 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | automático | 2: Juan Pérez 3ro B / Colegio San José | 12,23 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 1 | 1: Juan Pérez 3ro B Colegio San José | 6,08 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 12,23 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 12,23 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | automático | 1: Juan Pérez 3ro B Colegio San José | 5,37 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 5,37 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 4,19 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | automático | 1: Juan Pérez 3ro B Colegio San José | 4,65 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 1 | 1: Juan Pérez 3ro B Colegio San José | 4,65 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 2 | 2: Juan Pérez 3ro B / Colegio San José | 3,45 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 5,83 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 4,31 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,24 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 10,98 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 4,19 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 3,8 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 4,19 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 3,45 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 1 | 1: Emma López 2do A Turno mañana Colegio del Sol | 3,29 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 2 | 2: Emma López 2do A / Turno mañana Colegio del Sol | 3,45 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 5,55 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | automático | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 12,45 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 4,1 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,41 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 12,45 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 4,19 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 3,62 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 4,19 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 3,45 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 1 | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 3,13 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 2 | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 3,45 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 7,39 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 6,56 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 7,39 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 4,93 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 9,29 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,85 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 9,29 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 12,32 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,28 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,28 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 4,19 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 3,71 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 1 | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 3,71 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 2 | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 3,45 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | automático | 1: Lucía Gómez 1ro A | 14,79 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 1 | 1: Lucía Gómez 1ro A | 14,79 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 2 | 2: Lucía Gómez / 1ro A | 7,39 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 3 | 3: Lucía / Gómez / 1ro A | 4,93 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | automático | 2: Lucía Gómez / 1ro A | 15,72 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 1 | 1: Lucía Gómez 1ro A | 11,01 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 2 | 2: Lucía Gómez / 1ro A | 15,72 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 3 | 3: Lucía / Gómez / 1ro A | 16,43 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | automático | 1: Lucía Gómez 1ro A | 8,38 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 1 | 1: Lucía Gómez 1ro A | 8,38 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 2 | 2: Lucía Gómez / 1ro A | 4,19 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | automático | 1: Lucía Gómez 1ro A | 6,9 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 1 | 1: Lucía Gómez 1ro A | 6,9 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 2 | 2: Lucía Gómez / 1ro A | 3,45 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Ana | 46 × 6 (grande típico) | automático | 1: Ana | 14,79 |
| Ana | 46 × 6 (grande típico) | 1 | 1: Ana | 14,79 |
| Ana | 46 × 6 (grande típico) | 2 | 1: Ana | 14,79 |
| Ana | 46 × 6 (grande típico) | 3 | 1: Ana | 14,79 |
| Ana | 46 × 6 (grande típico) | 4 | 1: Ana | 14,79 |
| Ana | 34 × 20 (grande alto) | automático | 1: Ana | 49,3 |
| Ana | 34 × 20 (grande alto) | 1 | 1: Ana | 49,3 |
| Ana | 34 × 20 (grande alto) | 2 | 1: Ana | 49,3 |
| Ana | 34 × 20 (grande alto) | 3 | 1: Ana | 49,3 |
| Ana | 34 × 20 (grande alto) | 4 | 1: Ana | 49,3 |
| Ana | 30 × 3,4 (intermedio típico) | automático | 1: Ana | 8,38 |
| Ana | 30 × 3,4 (intermedio típico) | 1 | 1: Ana | 8,38 |
| Ana | 30 × 3,4 (intermedio típico) | 2 | 1: Ana | 8,38 |
| Ana | 30 × 3,4 (intermedio típico) | 3 | 1: Ana | 8,38 |
| Ana | 30 × 3,4 (intermedio típico) | 4 | 1: Ana | 8,38 |
| Ana | 26 × 2,8 (chico típico) | automático | 1: Ana | 6,9 |
| Ana | 26 × 2,8 (chico típico) | 1 | 1: Ana | 6,9 |
| Ana | 26 × 2,8 (chico típico) | 2 | 1: Ana | 6,9 |
| Ana | 26 × 2,8 (chico típico) | 3 | 1: Ana | 6,9 |
| Ana | 26 × 2,8 (chico típico) | 4 | 1: Ana | 6,9 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | automático | 1: Thiago Núñez Sala verde | 11,79 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 1 | 1: Thiago Núñez Sala verde | 11,79 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 2 | 2: Thiago Núñez / Sala verde | 7,39 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 3 | 3: Thiago / Núñez / Sala verde | 4,93 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | automático | 2: Thiago Núñez / Sala verde | 15,8 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 1 | 1: Thiago Núñez Sala verde | 8,71 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 2 | 2: Thiago Núñez / Sala verde | 15,8 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 3 | 3: Thiago / Núñez / Sala verde | 16,43 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | automático | 1: Thiago Núñez Sala verde | 7,69 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 1 | 1: Thiago Núñez Sala verde | 7,69 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 2 | 2: Thiago Núñez / Sala verde | 4,19 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | 4 | 4: Thiago / Núñez / Sala / verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | automático | 1: Thiago Núñez Sala verde | 6,66 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 1 | 1: Thiago Núñez Sala verde | 6,66 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 2 | 2: Thiago Núñez / Sala verde | 3,45 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | 4 | 4: Thiago / Núñez / Sala / verde | 3 |

## Tabla 2 — con las tipografías del catálogo (288)

Medidos en Chromium con las tipografías que la web ya tiene publicadas (Cocon, archivo `font_mrp973q0_i1e8xw.otf`; Burbank Big Cd Bd, archivo `font_ms4x99sr_5zec2d.otf`; California Vibes, archivo `font_mt1yjwlb_xa6yz1.otf`; Child Chat, archivo `font_mufwik8h_4ax1hw.ttf`). Los renglones tienen que ser los mismos. Child Chat no trae estas letras: é ó ñ á í Á ú; sus casos van con los mismos nombres sin tildes, porque PrintLayout no arma un pedido con una letra que la tipografía no tiene. El cuerpo puede variar en la segunda decimal de un navegador a otro: se acepta una diferencia de hasta 0,05 pt.

| Texto (⏎ = Enter) | Recuadro útil (mm) | Tipografía | Renglones pedidos | Renglones que salen | Cuerpo (pt) |
|---|---|---|---|---|---|
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Cocon | automático | 1: Juan Pérez 3ro B Colegio San José | 8,37 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Cocon | automático | 2: Juan Pérez 3ro B / Colegio San José | 12,33 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 12,33 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Juan Pérez 3ro B Colegio San José | 5,46 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Cocon | automático | 1: Juan Pérez 3ro B Colegio San José | 4,73 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Cocon | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 7,39 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Cocon | automático | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 10,93 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Cocon | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 4,19 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Cocon | automático | 2: Emma López 2do A / Turno mañana Colegio del Sol | 3,45 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Cocon | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 7,39 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Cocon | automático | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,03 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 11,89 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,03 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Cocon | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 4,19 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Cocon | automático | 2: Mateo Fernández 4to C / Turno tarde Escuela Belgrano | 3,45 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Cocon | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 7,39 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 4,93 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Cocon | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 9,37 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 12,49 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 4,34 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Cocon | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 3,76 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Cocon | automático | 1: Lucía Gómez 1ro A | 14,79 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 4,93 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Cocon | automático | 2: Lucía Gómez / 1ro A | 16,2 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 16,43 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Lucía Gómez 1ro A | 8,38 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Cocon | automático | 1: Lucía Gómez 1ro A | 6,9 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Cocon | automático | 1: Thiago Núñez Sala verde | 11,39 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 4,93 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Cocon | automático | 2: Thiago Núñez / Sala verde | 15,02 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 16,43 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Cocon | automático | 1: Thiago Núñez Sala verde | 7,43 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Cocon | automático | 1: Thiago Núñez Sala verde | 6,44 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Cocon | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Cocon | 4 | 4: Thiago / Núñez / Sala / verde | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 1: Juan Pérez 3ro B Colegio San José | 12,2 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 2: Juan Pérez 3ro B / Colegio San José | 18,12 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 16,43 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Juan Pérez 3ro B Colegio San José | 7,96 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Juan Pérez 3ro B Colegio San José | 6,9 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 8,62 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 16,43 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 16,43 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 5,62 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 4,87 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 7,89 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 16,43 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 16,43 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 5,15 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 4,46 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 9,8 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 4,93 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 14,13 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 16,43 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 6,39 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 5,54 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Benjamín / Álvarez Sala de 5 / Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 1: Lucía Gómez 1ro A | 14,79 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 4,93 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 2: Lucía Gómez / 1ro A | 24,65 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 16,43 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Lucía Gómez 1ro A | 8,38 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Lucía Gómez 1ro A | 6,9 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Burbank Big Cd Bd | automático | 1: Thiago Núñez Sala verde | 14,79 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 4,93 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Burbank Big Cd Bd | automático | 2: Thiago Núñez / Sala verde | 23,33 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 16,43 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | automático | 1: Thiago Núñez Sala verde | 8,38 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | automático | 1: Thiago Núñez Sala verde | 6,9 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | Burbank Big Cd Bd | 4 | 4: Thiago / Núñez / Sala / verde | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | California Vibes | automático | 1: Juan Pérez 3ro B Colegio San José | 13,12 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 4,93 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 46 × 6 (grande típico) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3,7 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | California Vibes | automático | 2: Juan Pérez 3ro B / Colegio San José | 18,56 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 16,43 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 34 × 20 (grande alto) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 12,32 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Juan Pérez 3ro B Colegio San José | 8,38 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Juan Pérez 3ro B Colegio San José | 6,9 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Juan Pérez / 3ro B / Colegio San José | 3 |
| Juan Pérez ⏎ 3ro B ⏎ Colegio San José | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Juan Pérez / 3ro B / Colegio / San José | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | California Vibes | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 9,24 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 4,93 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 46 × 6 (grande típico) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3,7 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | California Vibes | automático | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 16,43 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 16,43 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 34 × 20 (grande alto) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 12,32 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 6,02 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Emma López 2do A Turno mañana Colegio del Sol | 5,22 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Emma López 2do A / Turno mañana / Colegio del Sol | 3 |
| Emma López ⏎ 2do A ⏎ Turno mañana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Emma López / 2do A / Turno mañana / Colegio del Sol | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | California Vibes | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 7,93 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 4,93 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3,7 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | California Vibes | automático | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 16,43 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 16,43 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 12,32 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 5,18 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Mateo Fernández 4to C Turno tarde Escuela Belgrano | 4,5 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Mateo Fernández / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernández ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Mateo / Fernández 4to C / Turno tarde / Escuela Belgrano | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | California Vibes | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 9,95 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 4,93 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 46 × 6 (grande típico) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3,7 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | California Vibes | automático | 2: Benjamín Álvarez Sala / de 5 Jardín Arco Iris | 14,41 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 16,43 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 34 × 20 (grande alto) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 12,32 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 6,49 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Benjamín Álvarez Sala de 5 Jardín Arco Iris | 5,63 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Benjamín / Álvarez Sala de / 5 Jardín Arco Iris | 3 |
| Benjamín Álvarez Sala de 5 Jardín Arco Iris | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Benjamín / Álvarez Sala / de 5 Jardín / Arco Iris | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | California Vibes | automático | 1: Lucía Gómez 1ro A | 14,79 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 4,93 |
| Lucía Gómez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 3,7 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | California Vibes | automático | 2: Lucía Gómez / 1ro A | 24,65 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 16,43 |
| Lucía Gómez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 12,32 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Lucía Gómez 1ro A | 8,38 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Lucía Gómez 1ro A | 6,9 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Lucía / Gómez / 1ro A | 3 |
| Lucía Gómez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Lucía / Gómez / 1ro / A | 3 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | California Vibes | automático | 1: Thiago Núñez Sala verde | 14,79 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 4,93 |
| Thiago Núñez ⏎ Sala verde | 46 × 6 (grande típico) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 3,7 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | California Vibes | automático | 2: Thiago Núñez / Sala verde | 24,65 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 16,43 |
| Thiago Núñez ⏎ Sala verde | 34 × 20 (grande alto) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 12,32 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | California Vibes | automático | 1: Thiago Núñez Sala verde | 8,38 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | California Vibes | automático | 1: Thiago Núñez Sala verde | 6,9 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | California Vibes | 3 | 3: Thiago / Núñez / Sala verde | 3 |
| Thiago Núñez ⏎ Sala verde | 26 × 2,8 (chico típico) | California Vibes | 4 | 4: Thiago / Núñez / Sala / verde | 3 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 6 (grande típico) | Child Chat | automático | 1: Juan Perez 3ro B Colegio San Jose | 8,16 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 6 (grande típico) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 4,93 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 46 × 6 (grande típico) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 3,7 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 34 × 20 (grande alto) | Child Chat | automático | 3: Juan Perez / 3ro B / Colegio San Jose | 12,53 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 34 × 20 (grande alto) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 12,53 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 34 × 20 (grande alto) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 12,32 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Juan Perez 3ro B Colegio San Jose | 5,33 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 3 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 3 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Juan Perez 3ro B Colegio San Jose | 4,62 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Juan Perez / 3ro B / Colegio San Jose | 3 |
| Juan Perez ⏎ 3ro B ⏎ Colegio San Jose | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Juan Perez / 3ro B / Colegio / San Jose | 3 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Child Chat | automático | 2: Emma Lopez 2do A / Turno manana Colegio del Sol | 7,39 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 4,93 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 46 × 6 (grande típico) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 3,7 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Child Chat | automático | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 12,32 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 11,2 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 34 × 20 (grande alto) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 12,32 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Child Chat | automático | 2: Emma Lopez 2do A / Turno manana Colegio del Sol | 4,19 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 3 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 3 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Child Chat | automático | 2: Emma Lopez 2do A / Turno manana Colegio del Sol | 3,45 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Emma Lopez 2do A / Turno manana / Colegio del Sol | 3 |
| Emma Lopez ⏎ 2do A ⏎ Turno manana ⏎ Colegio del Sol | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Emma Lopez / 2do A / Turno manana / Colegio del Sol | 3 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Child Chat | automático | 2: Mateo Fernandez 4to C / Turno tarde Escuela Belgrano | 7,39 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 4,93 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 46 × 6 (grande típico) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 3,7 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Child Chat | automático | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 12,27 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 11,38 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 34 × 20 (grande alto) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 12,27 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Child Chat | automático | 2: Mateo Fernandez 4to C / Turno tarde Escuela Belgrano | 4,19 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Child Chat | automático | 2: Mateo Fernandez 4to C / Turno tarde Escuela Belgrano | 3,45 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Mateo Fernandez / 4to C Turno tarde / Escuela Belgrano | 3 |
| Mateo ⏎ Fernandez ⏎ 4to C ⏎ Turno tarde ⏎ Escuela Belgrano | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Mateo / Fernandez 4to C / Turno tarde / Escuela Belgrano | 3 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 6 (grande típico) | Child Chat | automático | 2: Benjamin Alvarez Sala / de 5 Jardin Arco Iris | 7,39 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 6 (grande típico) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 4,93 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 46 × 6 (grande típico) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 3,7 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 34 × 20 (grande alto) | Child Chat | automático | 2: Benjamin Alvarez Sala / de 5 Jardin Arco Iris | 9,74 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 34 × 20 (grande alto) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 12,41 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 34 × 20 (grande alto) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 12,32 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Benjamin Alvarez Sala de 5 Jardin Arco Iris | 4,38 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 3 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 3 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Benjamin Alvarez Sala de 5 Jardin Arco Iris | 3,8 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Benjamin / Alvarez Sala de 5 / Jardin Arco Iris | 3 |
| Benjamin Alvarez Sala de 5 Jardin Arco Iris | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Benjamin / Alvarez Sala / de 5 Jardin / Arco Iris | 3 |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Child Chat | automático | 1: Lucia Gomez 1ro A | 14,79 |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 4,93 |
| Lucia Gomez ⏎  ⏎ 1ro A | 46 × 6 (grande típico) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 3,7 |
| Lucia Gomez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Child Chat | automático | 2: Lucia Gomez / 1ro A | 16,31 |
| Lucia Gomez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 16,43 |
| Lucia Gomez ⏎  ⏎ 1ro A | 34 × 20 (grande alto) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 12,32 |
| Lucia Gomez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Lucia Gomez 1ro A | 8,38 |
| Lucia Gomez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 3 |
| Lucia Gomez ⏎  ⏎ 1ro A | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 3 |
| Lucia Gomez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Lucia Gomez 1ro A | 6,9 |
| Lucia Gomez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Lucia / Gomez / 1ro A | 3 |
| Lucia Gomez ⏎  ⏎ 1ro A | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Lucia / Gomez / 1ro / A | 3 |
| Thiago Nunez ⏎ Sala verde | 46 × 6 (grande típico) | Child Chat | automático | 1: Thiago Nunez Sala verde | 11,75 |
| Thiago Nunez ⏎ Sala verde | 46 × 6 (grande típico) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 4,93 |
| Thiago Nunez ⏎ Sala verde | 46 × 6 (grande típico) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 3,7 |
| Thiago Nunez ⏎ Sala verde | 34 × 20 (grande alto) | Child Chat | automático | 2: Thiago Nunez / Sala verde | 15,76 |
| Thiago Nunez ⏎ Sala verde | 34 × 20 (grande alto) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 16,43 |
| Thiago Nunez ⏎ Sala verde | 34 × 20 (grande alto) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 12,32 |
| Thiago Nunez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Child Chat | automático | 1: Thiago Nunez Sala verde | 7,66 |
| Thiago Nunez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 3 |
| Thiago Nunez ⏎ Sala verde | 30 × 3,4 (intermedio típico) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 3 |
| Thiago Nunez ⏎ Sala verde | 26 × 2,8 (chico típico) | Child Chat | automático | 1: Thiago Nunez Sala verde | 6,64 |
| Thiago Nunez ⏎ Sala verde | 26 × 2,8 (chico típico) | Child Chat | 3 | 3: Thiago / Nunez / Sala verde | 3 |
| Thiago Nunez ⏎ Sala verde | 26 × 2,8 (chico típico) | Child Chat | 4 | 4: Thiago / Nunez / Sala / verde | 3 |

## Cómo se rehace

```
npx electron scripts/rotulos-renglones-casos.cjs "<carpeta del catálogo de rótulos>"
npm run test:rotulos-renglones
```

El test comprueba que las copias de esta carpeta sean iguales a los archivos de la app y que la tabla 1 siga dando lo mismo.
