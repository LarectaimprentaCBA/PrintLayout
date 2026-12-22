# Propuesta: dos PCs con la misma cola de pedidos prendida (M5.8)

## El problema

Si dos PCs tienen prendida la misma cola (fotos, busca2, rótulos o tarjetas), las
dos ven el mismo pedido pendiente y las dos lo arman. Hoy nada en la base dice
"este pedido ya lo está armando otra PC".

## La idea, en simple

Cada pedido lleva dos datos nuevos: **quién lo tomó** (`tomado_por`, el nombre de
Windows de la PC) y **cuándo** (`tomado_at`).

1. **Tomar.** Antes de armar un pedido, la PC le pide a la web: "anotalo a mi
   nombre, pero solo si sigue sin procesar y nadie lo tiene (o lo tengo yo, o la
   toma de otro ya venció)". Si la web devuelve la fila, es suyo y lo arma. Si no
   devuelve nada, lo tiene otra PC: lo saltea y sigue con el próximo.
2. **Soltar si falla.** Si el armado falla, la PC borra su nombre del pedido para
   que otra (o ella misma, más tarde) lo pueda intentar.
3. **Vencimiento de 30 minutos.** Si una PC tomó un pedido y se apagó o se colgó,
   a los 30 minutos cualquier otra lo puede tomar. Mientras una PC lo sigue
   armando (o ya lo armó y no pudo marcarlo procesado), renueva la toma cada 10
   minutos para que no venza.
4. **Al terminar** se marca `procesado_printlayout = true` como siempre; la web
   ya no lo vuelve a dar, así que no hace falta soltarlo.

## SQL (lo corre quien administra la base, una vez)

```sql
alter table public.pedido_fotos
  add column if not exists tomado_por text,
  add column if not exists tomado_at  timestamptz;

alter table public.pedido_dobble
  add column if not exists tomado_por text,
  add column if not exists tomado_at  timestamptz;

alter table public.pedido_rotulo
  add column if not exists tomado_por text,
  add column if not exists tomado_at  timestamptz;

-- Tabla de los pedidos de TARJETAS (la del CRM).
alter table public.pedidos
  add column if not exists tomado_por text,
  add column if not exists tomado_at  timestamptz;

-- Que la API (PostgREST) vea las columnas nuevas enseguida.
notify pgrst, 'reload schema';
```

Las columnas arrancan vacías (`null`) y no cambian nada para la web ni para el
CRM: solo las usa PrintLayout. No hace falta tocar permisos (PrintLayout entra
con la service key).

## Cómo se ve cada pedido a la web (PostgREST)

**Tomar** (ejemplo con `pedido_fotos`; las otras tablas son iguales):

```
PATCH /rest/v1/pedido_fotos
      ?id=eq.<id>
      &procesado_printlayout=is.false
      &or=(tomado_por.is.null,tomado_por.eq."<esta PC>",tomado_at.lt."<ahora menos 30 min>")
      &select=id
Prefer: return=representation
{ "tomado_por": "<esta PC>", "tomado_at": "<ahora>" }
```

Devuelve `[{ "id": ... }]` si quedó tomado por esta PC, o `[]` si lo tiene otra.
Es un solo cambio en la base: si dos PCs lo piden a la vez, gana una sola.

**Soltar** (falló el armado):

```
PATCH /rest/v1/pedido_fotos?id=eq.<id>&tomado_por=eq.<esta PC>
Prefer: return=minimal
{ "tomado_por": null, "tomado_at": null }
```

**Ver si la tabla tiene las columnas** (solo lee, no trae filas):

```
GET /rest/v1/pedido_fotos?select=id,tomado_por,tomado_at&limit=0
```

200 = están; 400 "column ... does not exist" = todavía no.

## Qué quedó hecho en PrintLayout

Está programado pero **apagado**: la opción `tomarPedidos` de
`intake-config.json` viene en `false` y no tiene botón en el panel todavía.

- Apagada: todo igual que siempre (ni siquiera pregunta por las columnas).
- Prendida y la tabla **sin** las columnas: avisa en el log y trabaja igual que
  siempre.
- Prendida y la tabla **con** las columnas: toma, saltea los de otra PC, suelta si
  falla, renueva cada 10 min, vence a los 30.
- Si la web no contesta al tomar, ese pedido se saltea en esa vuelta (no se arma
  a ciegas) y se prueba en la siguiente.

Código: `electron/intake/service.cjs` (`tomarSiCorresponde`, `renovarTomado`,
`liberarTomado`) y `electron/intake/supabase.cjs` (`hayColumnaTomado`,
`tomarPedido`, `liberarPedido`). Prueba: `electron/intake/__tests__/fotos-bajada.test.cjs`
(partes E y F, sin red).

## Para ponerlo en marcha

1. Correr el SQL de arriba en Supabase.
2. En **cada** PC que tenga colas prendidas, poner `"tomarPedidos": true` en
   `intake-config.json` (o, mejor, agregar un tilde en el panel Pedidos).
3. Cada PC tiene que tener un nombre de Windows distinto (es el que se anota).

## Límites

- Solo cubre PrintLayout contra PrintLayout. La Fase 2 de TarjetasApp no mira
  estas columnas: sigue valiendo no tener las dos prendidas a la vez.
- Si una PC se apaga con un pedido tomado, ese pedido espera hasta 30 minutos
  antes de que otra PC lo arme.
- Si una PC armó un pedido pero no pudo marcarlo procesado y además se reinicia,
  deja de renovar la toma; pasados 30 minutos otra PC podría volver a armarlo.
