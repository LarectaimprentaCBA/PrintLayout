// Enumeración de impresoras CON su IP, y resolución cola→IP. La identidad de una
// impresora para la corrección de color es su IP (el nombre de la cola cambia entre PC).
// Saca la IP del puerto: PrinterHostAddress (Standard TCP/IP) o del nombre "IP_x.x.x.x".
// Colas WSD/IPP sin IP → null (se asigna a mano por PC, ver store.getManualIp).
'use strict';
const { spawn } = require('child_process');
const { conSalidaUtf8, juntarTexto } = require('../powershell-utf8.cjs');

// `IP` = la IP de verdad, la que Windows expone en el puerto. `IPAnotada` = la
// que el monitor de EpsonNet se guardó en el registro: esas colas NO le dicen a
// Windows en qué IP están (PrinterHostAddress viene vacío), pero el monitor sí
// anota la última que conoció. Sirve para SUGERIR, no para corregir sola:
// verificado en el taller que puede quedar vieja (el plóter estaba en .106 y el
// registro decía .98). La sugerencia la confirma una persona, una vez por PC.
const PS = `
$ErrorActionPreference='SilentlyContinue'
$def = (Get-CimInstance Win32_Printer | Where-Object { $_.Default }).Name
$ports = @{}
Get-PrinterPort | ForEach-Object { if ($_.PrinterHostAddress) { $ports[$_.Name] = $_.PrinterHostAddress } }
$epson = @{}
Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print\\Monitors\\EpsonNet Print Port\\Ports' | ForEach-Object {
  $v = (Get-ItemProperty -Path $_.PSPath).IpAddress
  if ($v) { $epson[$_.PSChildName] = $v }
}
Get-CimInstance Win32_Printer | ForEach-Object {
  $ip = $ports[$_.PortName]
  if (-not $ip -and $_.PortName -match '(\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})') { $ip = $matches[1] }
  $anotada = $null
  if (-not $ip) { $anotada = $epson[$_.PortName] }
  [pscustomobject]@{ Name = $_.Name; IsDefault = ($_.Name -eq $def); Port = $_.PortName; IP = $ip; IPAnotada = $anotada }
} | ConvertTo-Json -Compress
`;

let cache = null;
let cacheAt = 0;
const TTL = 30000;

// `script` solo para las pruebas (un listado inventado con acentos y eñes).
// La salida se pide en UTF-8: con la de la consola, una cola con acento llegaba
// rota y no coincidía con la de verdad (auditoría M8.7).
function runPs(script = PS) {
  return new Promise((resolve) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', conSalidaUtf8(script)], { windowsHide: true });
    const out = juntarTexto(p.stdout);
    p.stderr.on('data', () => {});
    p.on('error', () => resolve({ ok: false, printers: [], error: 'no se pudo listar impresoras' }));
    p.on('close', () => {
      try {
        const t = out().trim();
        if (!t) return resolve({ ok: true, printers: [] });
        let arr = JSON.parse(t);
        if (!Array.isArray(arr)) arr = [arr];
        const printers = arr.map((x) => ({
          name: x.Name, displayName: x.Name, isDefault: !!x.IsDefault,
          port: x.Port || '', ip: x.IP || null,
          // Solo una pista para la pantalla: nunca se usa para corregir.
          ipAnotada: x.IPAnotada || null,
        }));
        resolve({ ok: true, printers });
      } catch (e) {
        resolve({ ok: false, printers: [], error: 'salida inesperada al listar impresoras' });
      }
    });
  });
}

async function list(force = false) {
  const now = Date.now();
  if (!force && cache && now - cacheAt < TTL) return cache;
  cache = await runPs();
  cacheAt = now;
  return cache;
}

// Resuelve la IP de una cola. manualIp = mapa cola→IP (per-PC) para colas sin IP.
async function resolveIp(deviceName, manualIp = {}) {
  if (!deviceName) return null;
  if (manualIp && manualIp[deviceName]) return manualIp[deviceName];
  const r = await list();
  const found = (r.printers || []).find((p) => p.name === deviceName);
  if (found && found.ip) return found.ip;
  if (manualIp && manualIp[deviceName]) return manualIp[deviceName];
  return null;
}

// Refresca el mapa cola→IP en segundo plano (no lanza). Para tener la IP lista sin
// bloquear la impresión.
async function refresh() {
  try { await list(true); } catch (_) { /* best-effort */ }
}

// Resuelve SIN lanzar PowerShell: solo con lo que ya está en caché + el mapa manual.
// Devuelve la IP o null (null = "no lo sé todavía", el llamador puede resolver esa cola).
function resolveFromCache(deviceName, manualIp = {}) {
  if (!deviceName) return null;
  if (manualIp && manualIp[deviceName]) return manualIp[deviceName];
  if (cache && cache.printers) {
    const found = cache.printers.find((p) => p.name === deviceName);
    if (found && found.ip) return found.ip;
  }
  return null;
}

// Lo que el listado en caché sabe de una cola, sin lanzar PowerShell.
// { conocida:false } = no está en la caché (todavía no se listó, o es nueva).
// { conocida:true, ip:null } = está y NO tiene IP (USB, Imprimir en PDF, WSD):
// ahí no hace falta preguntarle a PowerShell, y esperar esa respuesta era lo
// que a veces se pasaba de tiempo y avisaba un fallo que no era (M8.5).
function enCache(deviceName) {
  if (!deviceName || !cache || !cache.ok || !Array.isArray(cache.printers)) return { conocida: false, ip: null, port: '' };
  const found = cache.printers.find((p) => p.name === deviceName);
  if (!found) return { conocida: false, ip: null, port: '' };
  return { conocida: true, ip: found.ip || null, port: found.port || '' };
}

// Resuelve UNA sola cola con PowerShell, con límite de tiempo.
// Devuelve { ip, timedOut }. La distinción importa: `ip: null, timedOut: false`
// quiere decir "esa cola NO tiene IP" (una impresora USB, o Imprimir en PDF), y
// eso no es un fallo — avisar ahí sería una alarma falsa.
// Rápido porque consulta una sola impresora (no enumera todas). Aun así tarda
// 600-700 ms solo en arrancar PowerShell, más en una PC ocupada: con 900 ms de
// tope se pasaba seguido (M8.5). El tope por defecto deja margen.
const TOPE_UNA_COLA_MS = 2500;
function resolveOneQueue(deviceName, manualIp = {}, timeoutMs = TOPE_UNA_COLA_MS) {
  if (!deviceName) return Promise.resolve({ ip: null, timedOut: false });
  if (manualIp && manualIp[deviceName]) return Promise.resolve({ ip: manualIp[deviceName], timedOut: false });
  const q = String(deviceName).replace(/'/g, "''");
  const ps = `
$ErrorActionPreference='SilentlyContinue'
$p = Get-Printer -Name '${q}'
$ip = $null
if ($p) {
  $port = Get-PrinterPort -Name $p.PortName
  if ($port.PrinterHostAddress) { $ip = $port.PrinterHostAddress }
  elseif ($p.PortName -match '(\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})') { $ip = $matches[1] }
}
if ($ip) { Write-Output $ip }
`;
  return new Promise((resolve) => {
    let out = '', done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
    const killer = setTimeout(() => { try { p.kill(); } catch (_) {} finish({ ip: null, timedOut: true }); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => { clearTimeout(killer); finish({ ip: null, timedOut: true }); });
    p.on('close', () => {
      clearTimeout(killer);
      const m = out.trim().match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/);
      // Terminó bien: si no hay IP es porque esa cola no la tiene, no por tiempo.
      finish({ ip: m ? m[1] : null, timedOut: false });
    });
  });
}

// Solo para las pruebas: poner un listado en la caché sin correr PowerShell.
function _setCache(v) { cache = v; cacheAt = v ? Date.now() : 0; }

module.exports = { list, resolveIp, refresh, resolveFromCache, resolveOneQueue, enCache, runPs, TOPE_UNA_COLA_MS, _setCache };
