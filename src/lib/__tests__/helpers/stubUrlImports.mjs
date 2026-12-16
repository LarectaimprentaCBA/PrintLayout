// Hook de carga para correr en node módulos de la pantalla que importan
// recursos de Vite con "?url" (p. ej. el worker de pdf.js en exportPdf.js):
// esos imports se reemplazan por un texto fijo. Se registra con
// module.register(pathToFileURL(este archivo)).
export async function resolve(spec, ctx, next) {
  if (spec.endsWith('?url')) return { url: 'data:text/javascript,export default "stub"', shortCircuit: true };
  return next(spec, ctx);
}
