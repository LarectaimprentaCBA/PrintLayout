// Antes de armar el instalador: confirma que estan las piezas que van ADENTRO
// pero no viven en git (se bajan con los scripts setup-*.ps1). Sin esto el
// instalador saldria igual y la herramienta fallaria recien en la PC del taller.
// Correr:  node scripts/check-bundle.cjs
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const raiz = path.join(__dirname, '..');
const piezas = [
  ['python-runtime/python.exe', 'scripts/setup-python.ps1'],
  ['ghostscript', 'scripts/setup-ghostscript.ps1'],
  ['helper/PrintHelper.exe', 'compilar el PrintHelper'],
  ['vectorizar-tools/potrace/potrace.exe', 'scripts/setup-vectorizar.ps1'],
  ['vectorizar-tools/realesrgan/realesrgan-ncnn-vulkan.exe', 'scripts/setup-vectorizar.ps1'],
  ['vectorizar-tools/realesrgan/models/realesrgan-x4plus-anime.bin', 'scripts/setup-vectorizar.ps1'],
  ['vectorizar-tools/realesrgan/models/realesr-animevideov3-x2.bin', 'scripts/setup-vectorizar.ps1'],
  ['vectorizar-tools/realesrgan/models/realesrgan-x4plus.bin', 'scripts/setup-vectorizar.ps1'],
  ['vectorizar-tools/realesrgan/models/realesrgan-x4plus.param', 'scripts/setup-vectorizar.ps1'],
  ['python/vectorize_worker.py', 'git'],
  ['python/imagen_worker.py', 'git'],
];
const faltan = piezas.filter(([rel]) => !fs.existsSync(path.join(raiz, rel)));
for (const [rel, como] of faltan) console.error(`FALTA ${rel}  →  ${como}`);

// Vectorizar y Mejorar imagen necesitan numpy + OpenCV dentro del Python
// embebido; Quitar fondo (fotos), ademas, onnxruntime.
let libs = '';
try {
  libs = execFileSync(path.join(raiz, 'python-runtime', 'python.exe'), ['-I', '-c', 'import numpy, cv2, fitz, onnxruntime; print(numpy.__version__, cv2.__version__, onnxruntime.__version__)'], { encoding: 'utf8' }).trim();
} catch (err) {
  console.error('FALTA numpy / OpenCV / PyMuPDF / onnxruntime en python-runtime  →  scripts/setup-vectorizar.ps1');
  faltan.push(['python-runtime (numpy, cv2, onnxruntime)', '']);
}
if (faltan.length) {
  console.error(`\nNo se arma el instalador: faltan ${faltan.length} pieza(s).`);
  process.exit(1);
}
console.log(`Piezas del instalador completas (numpy / OpenCV / onnxruntime ${libs}).`);
