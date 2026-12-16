// Errores del motor de tarjetas en modo estricto (impresión).
//
// Cada error trae un `code` fijo para que PrintLayout decida qué hacer sin parsear el
// mensaje, y un `detalle` con los datos (qué campo, qué fuente, qué caracteres...).
// El `message` sigue siendo legible para mostrarle a una persona.
//
//   PLANTILLA  la plantilla no tiene medida o paletas válidas
//   FUENTE     falta una fuente, no se pudo embeber o un campo no tiene fuente
//   FONDO      falta un fondo o no es PNG/JPG
//   IMAGEN     un logo/imagen no es PNG/JPG o su data URL está roto
//   CARACTER   un texto tiene caracteres que su fuente no puede imprimir
//   PALETA     el palette_id del pedido no existe en la plantilla

export const CODIGOS = Object.freeze({
  PLANTILLA: 'PLANTILLA',
  FUENTE: 'FUENTE',
  FONDO: 'FONDO',
  IMAGEN: 'IMAGEN',
  CARACTER: 'CARACTER',
  PALETA: 'PALETA',
});

export class ErrorMotor extends Error {
  constructor(code, message, detalle) {
    super(message);
    this.name = 'ErrorMotor';
    this.code = code;
    if (detalle !== undefined) this.detalle = detalle;
  }
}
