# Reglas de armado de los sellos escolares (motor 1)

Para la web (`/sellos`). Contrato web-CRM, sección 17.

La web copia `armadoSello.js` **tal cual** y con él arma la vista previa. PrintLayout usa el mismo archivo para el PDF y compara: si lo que arma no coincide con el `resuelto` del pedido, no genera el PDF.

| Archivo | Qué es |
|---|---|
| `armadoSello.js` | Las reglas. Un módulo ES sin imports ni nada del navegador. No editarlo: los cambios salen de PrintLayout |
| `casos.json` | Tabla de casos: entrada, resultado y `resuelto` |
| `tipografias.json` | Las medidas de las cinco tipografías iniciales, para pasar la tabla sin los `.ttf` |

## Uso

```js
import { leerMetricas, armarSello, resueltoDe, aplicarSalidas } from './armadoSello.js';

// Los bytes del .ttf publicado en tipografias_sellos.archivo_url
const tipografia = leerMetricas(await (await fetch(archivo_url)).arrayBuffer());

const r = armarSello({
  aparato: '910',              // o '901'
  orientacion: 'horizontal',   // o 'vertical'
  nombre: 'Juan Cruz',         // con sus Enter, ya en mayúsculas o minúsculas
  datos: [{ texto: 'Hoja N°', relleno: 'puntos' }],
  dibujo: { ancho, alto },     // de dibujos_sellos (con sus 3 decimales, sin redondear), o null
  tipografia,
  config,                      // la fila de config_sellos (letra_min_pt, dibujo_min_mm)
});
```

Si entra, `r.entra` es `true` y trae:

- `ancho_mm`, `alto_mm`: el diseño.
- `dibujo`: `{ x, y, ancho, alto }` en mm, o `null`.
- `dibujo_achicado`: `null` si el dibujo va a pleno (o no hay dibujo). Si no, `pleno_mm` y `quedo_mm` (`[ancho, alto]`) y el motivo, que puede ser uno o los dos:
  - `para_que_entre`: a pleno, el texto no entraba a la letra mínima. **Es el único que se le avisa al cliente.**
  - `para_el_nombre`: el dibujo cedió lugar para que el nombre se acercara a 12 pt.

  Es sólo para avisar: no cambia el diseño y no va en `resuelto`.
- `renglones`: por cada uno `tipo` (`nombre`, `dato` o `relleno`), `texto`, `cuerpo_pt`, `x` y `base_y` (dónde arranca la primera letra, sobre la línea de base, en mm desde arriba a la izquierda). Con relleno `puntos` trae además `puntos` (cuántos) y `puntos_x` (dónde arranca el primero).

El tipo `relleno` es un renglón sin texto (`texto: ''`): ahí van los puntos o el espacio en blanco del dato de arriba cuando no entran a su lado. En ese caso el renglón del dato sale con `relleno: 'ninguno'`. Se dibuja igual que los demás: los puntos desde `puntos_x`, sobre `base_y`.

En el pedido se guarda `motor: MOTOR_SELLOS` y `resuelto: resueltoDe(r)`.

Si no entra, `r.entra` es `false`:

| `motivo` | Qué pasó |
|---|---|
| `no_entra` | No entra con la letra mínima. `falla` dice qué lo impide: `ancho`, `alto` o `dibujo` |
| `datos_de_mas` | Más datos de los que admite el aparato (`admite`) |
| `letra_que_falta` | La tipografía no tiene esos caracteres (`faltan`) |
| `sin_nombre` | El nombre está vacío |

`salidas` son las que por sí solas lo hacen entrar, ya probadas:

| Salida | Qué cambia |
|---|---|
| `aparato_901` | Pasa al aparato grande |
| `horizontal` | De vertical a horizontal, en el mismo aparato |
| `minusculas` | `enMinusculas(nombre)`: "María de los Ángeles" |
| `sin_enter` | Saca los Enter del cliente |
| `sin_dibujo` | Saca el dibujo |

Si `salidas` está vacía, `combinacion` trae la lista más corta de salidas que juntas lo hacen entrar (por ejemplo `['aparato_901', 'minusculas']`), o `null` si no hay forma: ahí hay que acortar el texto. Si hay salidas sueltas, `combinacion` es `null`.

Para aplicar una o varias: `armarSello(aplicarSalidas(pedido, ['aparato_901', 'minusculas']))`, donde `pedido` es lo mismo que recibe `armarSello`. Con `minusculas` y `sin_enter` cambia el nombre: el que se guarda en el pedido es el nuevo.

## Para que la vista previa sea igual al sello

1. **Medir con `leerMetricas`, nunca con el navegador** (`measureText` cambia según el equipo).
2. **Dibujar sin kerning ni ligaduras.** Las reglas ponen una letra detrás de la otra según su avance. En CSS: `font-kerning: none; font-variant-ligatures: none; letter-spacing: 0`.
3. Ubicar cada renglón en `x`, `base_y`. En un SVG con `viewBox="0 0 ancho_mm alto_mm"`, el `font-size` es `cuerpo_pt * 25.4 / 72`.
4. Los puntos son el carácter `.` repetido `puntos` veces, desde `puntos_x`, con el mismo cuerpo del renglón.
5. Las tipografías tienen que ser `.ttf`. Con un `.otf`, `leerMetricas` da error.

## La tabla de casos

Por cada elemento de `casos.json`, la web tiene que obtener exactamente el mismo `resultado`:

```js
const { tipografia, dibujo, ...entrada } = caso.entrada;
armarSello({ ...entrada, dibujo: dibujo ? tabla.dibujos[dibujo] : null, tipografia: tipografias[tipografia] });
```

Son 1085 casos en los cuatro formatos: nombres cortos y largos, en mayúsculas y en minúsculas, con datos y con dibujo, rellenos al lado y en renglón propio, salidas sueltas y combinadas, y los seis dibujos anchos (Q05, Q08, Q10, Q12, Q33, Q64). `reglas_sha256` es la huella de `armadoSello.js` (con fin de línea LF) con la que se generó la tabla.

## Las reglas, en números

- Margen interior: 0,5 mm. Aire entre dibujo y texto: 0,8 mm.
- El dibujo va lo más grande posible, pero le cede lugar al nombre (decisión de Mariano, 29/12/2026): si el nombre queda por debajo de 12 pt, el dibujo se achica hasta que llegue, sin bajar del 70 % de su tamaño más grande posible ni de `dibujo_min_mm`. Si achicarlo no agranda la letra, no se achica.
- En vertical, dibujo y texto son un solo bloque centrado en el alto. Entre los dos queda un tercio de lo que sobra, de 0,8 a 2 mm.
- El nombre va en 1 o 2 renglones. Con Enter corta ahí; sin Enter se prueban todos los cortes entre palabras y queda el mejor: la letra más grande hasta 12 pt; a igual letra, el dibujo más grande; después, la letra más grande.
- Con relleno `puntos` o `blanco` quedan por lo menos 6 mm después del texto. Si a la letra mínima y con el dibujo más chico no quedan, el relleno va en un renglón propio debajo, de lado a lado, que cuenta para el alto.
- Los datos van al 75 % del cuerpo del nombre, o a menos si hace falta para dejar esos 6 mm (se achica el dato, no el nombre), y nunca por debajo de la letra mínima. En el límite, nombre y datos quedan del mismo cuerpo.
- Un renglón ocupa 3,2 mm a 8 pt. Si una tilde o una letra que baja lo necesita, los renglones se separan lo justo para no tocarse.

La tabla se regenera en PrintLayout con `node scripts/sellos-casos.mjs`.
