// Las reglas de armado (src/sellos), para el proceso principal: son las mismas que usa la
// pantalla. Van en el instalador por "build.files" de package.json.
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const traer = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'src', 'sellos', f)).href);
let listo = null;

/** → { leerMetricas, motivoDeSugerido } */
function cargarMotor() {
  listo ||= Promise.all([traer('armadoSello.js'), traer('comprobarSugerido.js')])
    .then(([a, c]) => ({ leerMetricas: a.leerMetricas, motivoDeSugerido: c.motivoDeSugerido }))
    .catch((e) => { listo = null; throw new Error(`no se pudieron cargar las reglas de los sellos (${e.message})`); });
  return listo;
}

module.exports = { cargarMotor };
