// Las medidas fijas de los rótulos y de la "imagen de trabajo" con la que se los
// analiza (el arte encuadrado como se imprime: corte + sangrado, a PPM px por mm).
// Aparte, para que detectarRecuadro.js y placa.js las compartan.

export const SANGRADO_MM = 1;
export const PPM = 10; // px por mm de la imagen de trabajo

// Tamaños fijos del sistema (corte, en mm). Los mismos de RotulosManagerModal.
export const TAMANOS = {
  grande: { cutW: 60, cutH: 40, radius: 3.15 },
  intermedio: { cutW: 40, cutH: 20, radius: 1.57 },
  chico: { cutW: 40, cutH: 7, radius: 1.47 },
};
export const CLAVES_TAMANO = ['grande', 'intermedio', 'chico'];
