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
import { leerMetricas, armarSello, resueltoDe } from './armadoSello.js';

// Los bytes del .ttf publicado en tipografias_sellos.archivo_url
const tipografia = leerMetricas(await (await fetch(archivo_url)).arrayBuffer());

const r = armarSello({
  aparato: '910',              // o '901'
  orientacion: 'horizontal',   // o 'vertical'
  nombre: 'Juan Cruz',         // con sus Enter, ya en mayúsculas o minúsculas
  datos: [{ texto: 'Hoja N°', relleno: 'puntos' }],
  dibujo: { ancho, alto },     // de dibujos_sellos, o null
  tipografia,
  config,                      // la fila de config_sellos (letra_min_pt, dibujo_min_mm)
});
```

Si entra, `r.entra` es `true` y trae:

- `ancho_mm`, `alto_mm`: el diseño.
- `dibujo`: `{ x, y, ancho, alto }` en mm, o `null`.
- `renglones`: por cada uno `tipo` (`nombre` o `dato`), `texto`, `cuerpo_pt`, `x` y `base_y` (dónde arranca la primera letra, sobre la línea de base, en mm desde arriba a la izquierda). Con relleno `puntos` trae además `puntos` (cuántos) y `puntos_x` (dónde arranca el primero).

En el pedido se guarda `motor: MOTOR_SELLOS` y `resuelto: resueltoDe(r)`.

Si no entra, `r.entra` es `false`:

| `motivo` | Qué pasó |
|---|---|
| `no_entra` | No entra con la letra mínima. `falla` dice qué lo impide: `ancho`, `alto` o `dibujo` |
| `datos_de_mas` | Más datos de los que admite el aparato (`admite`) |
| `letra_que_falta` | La tipografía no tiene esos caracteres (`faltan`) |
| `sin_nombre` | El nombre está vacío |

`salidas` son las que por sí solas lo hacen entrar, ya probadas: `aparato_901`, `minusculas` (aplicar `enMinusculas(nombre)`) y `sin_dibujo`. Si está vacía, ninguna alcanza sola.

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

Son 987 casos en los cuatro formatos: nombres cortos y largos, en mayúsculas y en minúsculas, con datos y con dibujo, y los seis dibujos anchos (Q05, Q08, Q10, Q12, Q33, Q64). `reglas_sha256` es la huella de `armadoSello.js` (con fin de línea LF) con la que se generó la tabla.

## Las reglas, en números

- Margen interior: 0,5 mm. Aire entre dibujo y texto: 0,8 mm.
- El dibujo va lo más grande posible y se achica sólo para que el texto entre a la letra mínima. El dibujo manda sobre el tamaño de la letra.
- El nombre va en 1 o 2 renglones. Con Enter corta ahí; sin Enter, entre palabras, si así el dibujo o la letra quedan más grandes.
- Los datos van al 75 % del cuerpo del nombre y nunca por debajo de la letra mínima. En el límite, nombre y datos quedan del mismo cuerpo.
- Con relleno `puntos` o `blanco` tiene que quedar lugar para 3 puntos o más después del texto.
- Un renglón ocupa 3,2 mm a 8 pt. Si una tilde o una letra que baja lo necesita, los renglones se separan lo justo para no tocarse.

La tabla se regenera en PrintLayout con `node scripts/sellos-casos.mjs`.
