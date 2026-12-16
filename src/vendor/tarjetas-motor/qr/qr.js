// Generacion de QR para TarjetasApp. Devolvemos la MATRIZ de modulos (no una
// imagen) para poder renderizar vectorial: en el canvas (Konva) y en el PDF
// (pdf-lib) dibujamos cada modulo como un rect. Asi el QR queda nitido a
// cualquier tamano de impresion y escanea bien.
//
// Browser-safe: qrcode-generator es JS puro (sirve en el renderer y en Node).
// Usamos la COPIA de qrcode-generator 2.0.4 que vive en ./vendor (no la de npm):
// así el motor copiado a PrintLayout (que tiene la 1.4.4 para su QR del plotter)
// dibuja exactamente el mismo QR que el editor.

import qrcode from './vendor/qrcode-generator.js';

// Soporte UTF-8 para nombres con acentos/enies en vCard (sino qrcode-generator
// usa un encoding que rompe los multibyte).
if (qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
}

export const QR_TYPES = ['url', 'whatsapp', 'instagram', 'vcard', 'text'];

// Construye el contenido a codificar segun el tipo. `data` es un objeto con los
// subcampos (value para los simples; nombre/tel/email/... para vcard).
// Devuelve '' si no hay contenido suficiente (el QR no se dibuja).
export function buildQrPayload(qrType, data) {
  const d = (data && typeof data === 'object') ? data : { value: data };
  const val = (d.value != null ? String(d.value) : '').trim();
  switch (qrType) {
    case 'url': {
      if (!val) return '';
      return /^https?:\/\//i.test(val) ? val : `https://${val}`;
    }
    case 'whatsapp': {
      const num = val.replace(/[^\d]/g, '');
      if (!num) return '';
      const msg = d.message ? `?text=${encodeURIComponent(d.message)}` : '';
      return `https://wa.me/${num}${msg}`;
    }
    case 'instagram': {
      const user = val
        .replace(/^@/, '')
        .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
        .replace(/\/+$/, '')
        .trim();
      if (!user) return '';
      return `https://instagram.com/${user}`;
    }
    case 'vcard': {
      const fullName = (d.fullName || [d.firstName, d.lastName].filter(Boolean).join(' ')).trim();
      const phone = (d.phone || '').trim();
      const email = (d.email || '').trim();
      if (!fullName && !phone && !email) return '';
      const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
      if (d.lastName || d.firstName) lines.push(`N:${d.lastName || ''};${d.firstName || ''};;;`);
      if (fullName) lines.push(`FN:${fullName}`);
      if (d.org) lines.push(`ORG:${d.org}`);
      if (d.title) lines.push(`TITLE:${d.title}`);
      if (phone) lines.push(`TEL;TYPE=CELL:${phone}`);
      if (email) lines.push(`EMAIL:${email}`);
      if (d.url) lines.push(`URL:${d.url}`);
      lines.push('END:VCARD');
      return lines.join('\n');
    }
    case 'text':
    default:
      return val;
  }
}

// Genera la matriz del QR a partir del contenido ya construido.
// Devuelve { count, isDark(r,c) } o null si no hay contenido / no se pudo generar.
// count = modulos por lado (SIN quiet zone; el quiet zone lo agrega el render).
export function makeQrMatrix(text, ecLevel = 'M') {
  if (!text) return null;
  const level = ['L', 'M', 'Q', 'H'].includes(ecLevel) ? ecLevel : 'M';
  try {
    const qr = qrcode(0, level); // typeNumber 0 = elige la version mas chica que entra
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    return { count, isDark: (r, c) => qr.isDark(r, c) };
  } catch {
    // Contenido demasiado largo para cualquier version, etc.
    return null;
  }
}

// Atajo: payload + matriz en un paso.
export function qrFromField(qrType, data, ecLevel = 'M') {
  return makeQrMatrix(buildQrPayload(qrType, data), ecLevel);
}
