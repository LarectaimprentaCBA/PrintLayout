// Hook de carga para correr hooks de la app en node: `import ... from 'react'`
// se resuelve al React mínimo de fakeReact.mjs. Se registra con
// module.register(pathToFileURL(este archivo)).
export async function resolve(spec, ctx, next) {
  if (spec === 'react') return { url: new URL('./fakeReact.mjs', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
