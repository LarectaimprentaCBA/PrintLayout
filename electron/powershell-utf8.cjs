// Leer bien lo que contesta PowerShell cuando hay acentos o eñes.
//
// PowerShell escribe su salida en la página de códigos de la consola (la 850 en
// un Windows en castellano), no en UTF-8. Node la leía como UTF-8 y una
// impresora llamada "Peña" llegaba como "Pe�a": no coincidía con ningún nombre
// real y no se podía usar (auditoría M8.7). Con la primera línea de abajo,
// PowerShell contesta en UTF-8 (sin BOM).
'use strict';
const { spawn } = require('node:child_process');

const SALIDA_UTF8 = '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false\n';

function conSalidaUtf8(script) {
  return SALIDA_UTF8 + String(script || '');
}

// Junta lo que sale por un stream como BYTES y lo decodifica al final: una letra
// con tilde son dos bytes, y pueden llegar partidos en dos pedazos distintos.
function juntarTexto(stream) {
  const partes = [];
  stream.on('data', (d) => { partes.push(Buffer.isBuffer(d) ? d : Buffer.from(String(d), 'utf8')); });
  return () => Buffer.concat(partes).toString('utf8');
}

// Corre un script que termina en ConvertTo-Json y devuelve lo que contestó ya
// parseado. { ok, data } | { ok:false, error }. Sin salida = data null.
function correrPsJson(script, { timeoutMs = 0 } = {}) {
  return new Promise((resolve) => {
    let fin = false;
    const terminar = (v) => { if (!fin) { fin = true; resolve(v); } };
    let proc;
    try {
      proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', conSalidaUtf8(script)], { windowsHide: true });
    } catch (err) { terminar({ ok: false, error: err.message }); return; }
    const out = juntarTexto(proc.stdout);
    const err = juntarTexto(proc.stderr);
    const reloj = timeoutMs > 0
      ? setTimeout(() => { try { proc.kill(); } catch (_) {} terminar({ ok: false, error: 'PowerShell tardó demasiado', timedOut: true }); }, timeoutMs)
      : null;
    proc.on('error', (e) => { if (reloj) clearTimeout(reloj); terminar({ ok: false, error: e.message }); });
    proc.on('close', () => {
      if (reloj) clearTimeout(reloj);
      const raw = out().trim();
      if (!raw) { terminar({ ok: true, data: null, stderr: err().trim() }); return; }
      try { terminar({ ok: true, data: JSON.parse(raw) }); }
      catch (e) { terminar({ ok: false, error: `salida inesperada: ${e.message}`, stderr: err().trim() }); }
    });
  });
}

module.exports = { SALIDA_UTF8, conSalidaUtf8, juntarTexto, correrPsJson };
