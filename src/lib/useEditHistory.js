import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHistory, record, undo as undoH, redo as redoH, canUndo, canRedo,
} from './editHistory.js';

// Deshacer / rehacer adentro de una ventana (recortar, editar imagen).
//
//   snapshot  = objeto con TODO lo que el usuario puede cambiar en la ventana
//   restore   = función que vuelve a poner una foto anterior
//   isHolding = () => true mientras se está arrastrando algo (el paso se anota
//               recién al soltar, así un arrastre es UN solo paso)
//
// Atajos: Ctrl+Z deshace, Ctrl+Y o Ctrl+Shift+Z rehace. Mientras la ventana
// está abierta esos atajos NO llegan a la hoja de atrás.

function esCampoDeTexto(el) {
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea') return true;
  if (el.isContentEditable) return true;
  if (tag !== 'input') return false;
  const tipo = (el.getAttribute('type') || 'text').toLowerCase();
  return !['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'file'].includes(tipo);
}

//   history   = (opcional) un historial que se guarda AFUERA (createHistory()):
//               no se borra al pausar (active = false) ni al volver a montar la
//               pantalla; lo maneja quien lo pasa (la hoja en blanco).
//   keysOff   = (opcional) () => true cuando los atajos no son de acá (por
//               ejemplo, hay otra ventana abierta encima).
export function useEditHistory({ active, resetKey, snapshot, restore, isHolding, delay = 300, history = null, keysOff = null }) {
  const ref = useRef(history ?? createHistory());
  if (history && ref.current !== history) ref.current = history;
  const [, redibujar] = useState(0);
  const json = JSON.stringify(snapshot);
  const jsonRef = useRef(json);
  jsonRef.current = json;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const holdRef = useRef(isHolding);
  holdRef.current = isHolding;
  const keysOffRef = useRef(keysOff);
  keysOffRef.current = keysOff;

  // Ventana nueva (o imagen nueva): historial en blanco. Con `history` de
  // afuera no: se sigue con lo que había.
  useEffect(() => {
    if (history) return;
    ref.current = createHistory();
    redibujar((n) => n + 1);
  }, [active, resetKey, history]);

  // Cada cambio se anota un instante después (junta los cambios seguidos, por
  // ejemplo al escribir un número o al dejar apretado un botón).
  useEffect(() => {
    if (!active) return undefined;
    let t = null;
    const anotar = () => {
      if (holdRef.current?.()) { t = setTimeout(anotar, 120); return; }
      if (record(ref.current, json)) redibujar((n) => n + 1);
    };
    // El primer paso (cómo estaba al abrir) se anota enseguida.
    t = setTimeout(anotar, ref.current.index < 0 ? 60 : delay);
    return () => clearTimeout(t);
  }, [active, resetKey, json, delay]);

  const undo = useCallback(() => {
    if (holdRef.current?.()) return false;
    const s = undoH(ref.current, jsonRef.current);
    redibujar((n) => n + 1);
    if (s == null) return false;
    restoreRef.current(JSON.parse(s));
    return true;
  }, []);

  const redo = useCallback(() => {
    if (holdRef.current?.()) return false;
    const s = redoH(ref.current, jsonRef.current);
    if (s == null) return false;
    redibujar((n) => n + 1);
    restoreRef.current(JSON.parse(s));
    return true;
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = (e.key || '').toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      if (keysOffRef.current?.()) return;
      // Que no deshaga cosas de la hoja que está detrás de la ventana.
      e.stopPropagation();
      // Escribiendo en un casillero: Ctrl+Z es el del texto.
      if (esCampoDeTexto(e.target)) return;
      e.preventDefault();
      if (k === 'y' || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, undo, redo]);

  const h = ref.current;
  return { undo, redo, canUndo: canUndo(h, json), canRedo: canRedo(h, json) };
}
