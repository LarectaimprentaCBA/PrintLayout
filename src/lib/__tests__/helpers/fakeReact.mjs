// React mínimo para correr HOOKS en node (sin DOM ni react-test-renderer).
// Imita lo que importa para los hooks de la app: useState con re-render,
// useLayoutEffect antes que useEffect, cleanup al re-correr y al desmontar,
// useRef / useCallback / useMemo por dependencias. Las actualizaciones de
// estado se juntan y se re-renderiza en una microtarea (o al instante si se
// pide dentro de un efecto). Se usa con fakeReactLoader.mjs, que redirige
// `import ... from 'react'` a este archivo.

let actual = null; // componente que se está renderizando

const cambiaron = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

export function renderHook(hookFn, initialProps) {
  const comp = {
    slots: [], idx: 0, props: initialProps, result: undefined,
    efectos: [], sucio: false, programado: false, enCommit: false, desmontado: false,
  };

  const commit = () => {
    if (comp.desmontado) return;
    let vueltas = 0;
    do {
      comp.sucio = false;
      comp.idx = 0;
      comp.efectos = [];
      actual = comp;
      comp.result = hookFn(comp.props);
      actual = null;
      comp.enCommit = true;
      for (const fase of ['layout', 'passive']) {
        for (const ef of comp.efectos.filter((e) => e.fase === fase)) {
          if (ef.slot.cleanup) { ef.slot.cleanup(); ef.slot.cleanup = null; }
          const r = ef.fn();
          ef.slot.cleanup = typeof r === 'function' ? r : null;
        }
      }
      comp.enCommit = false;
      if (++vueltas > 100) throw new Error('fakeReact: re-render infinito');
    } while (comp.sucio);
  };

  comp.programar = () => {
    comp.sucio = true;
    if (comp.enCommit || comp.programado) return;
    comp.programado = true;
    queueMicrotask(() => { comp.programado = false; if (comp.sucio) commit(); });
  };

  commit();
  return {
    get result() { return comp.result; },
    rerender(props) { comp.props = props; commit(); },
    unmount() {
      comp.desmontado = true;
      for (const s of comp.slots) if (s?.cleanup) s.cleanup();
    },
  };
}

function slot(init) {
  const c = actual;
  const i = c.idx++;
  if (!c.slots[i]) c.slots[i] = init();
  return { c, s: c.slots[i] };
}

export function useState(inicial) {
  const { c, s } = slot(() => ({ v: typeof inicial === 'function' ? inicial() : inicial }));
  if (!s.set) {
    s.set = (nuevo) => {
      const v = typeof nuevo === 'function' ? nuevo(s.v) : nuevo;
      if (Object.is(v, s.v)) return;
      s.v = v;
      c.programar();
    };
  }
  return [s.v, s.set];
}

export function useRef(inicial) {
  const { s } = slot(() => ({ ref: { current: inicial } }));
  return s.ref;
}

export function useMemo(fn, deps) {
  const { s } = slot(() => ({}));
  if (!('v' in s) || cambiaron(s.deps, deps)) { s.v = fn(); s.deps = deps; }
  return s.v;
}

export function useCallback(fn, deps) {
  return useMemo(() => fn, deps);
}

function efecto(fase, fn, deps) {
  const { c, s } = slot(() => ({}));
  if (deps === undefined || cambiaron(s.deps, deps)) {
    s.deps = deps;
    c.efectos.push({ fase, fn, slot: s });
  }
}
export const useEffect = (fn, deps) => efecto('passive', fn, deps);
export const useLayoutEffect = (fn, deps) => efecto('layout', fn, deps);

export default { useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect };
