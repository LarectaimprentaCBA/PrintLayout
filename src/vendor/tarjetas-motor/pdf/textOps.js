// Helpers compartidos por render Konva y export PDF para que el resultado
// visual y el PDF sean identicos.

export function applyTextTransform(text, transform) {
  if (!text || !transform) return text;
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') {
    return text.replace(/(^|\s)(\S)/g, (_, sp, ch) => sp + ch.toUpperCase());
  }
  return text;
}

export const SUPPORTED_TEXT_TRANSFORMS = ['uppercase', 'lowercase', 'capitalize'];
