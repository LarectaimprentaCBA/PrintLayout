import { useEffect, useRef, useState } from 'react';
import { applySolidBgRemoval } from '../lib/contour/solidBgRemoval.js';
import { signedDistance, keptBBox, paintRemoved } from '../lib/contourCrop.js';

// Vista del modo "Contorno" de Recortar imagen: va ENCIMA de la imagen y tapa
// con cuadriculado lo que el recorte va a sacar, así se ve directo cómo queda.
//
// Trabaja en baja resolución para responder al instante: al cambiar "cuánto
// fondo sacar" rehace la silueta y un mapa de distancias; al mover el borde
// solo repinta comparando contra ese mapa. El recorte de verdad (fino, a
// resolución completa) se calcula una sola vez, al tocar Aplicar.
const VISTA_DIM = 560;

export default function ContourCropPreview({
  imageUrl, imgW, tolerance, holes, offsetPx = 0, pxScale = 1, onInfo, style,
}) {
  const srcRef = useRef(null); // { data: Uint8ClampedArray, w, h }
  const canvasRef = useRef(null);
  const [lista, setLista] = useState(0); // cambia cuando la imagen reducida está
  const [mapa, setMapa] = useState(null); // { dist, w, h, vacia }
  const infoRef = useRef(onInfo);
  infoRef.current = onInfo;

  // La imagen reducida, una vez por imagen.
  useEffect(() => {
    srcRef.current = null;
    setMapa(null);
    if (!imageUrl) return undefined;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const sc = Math.min(1, VISTA_DIM / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * sc));
      const h = Math.max(1, Math.round(img.naturalHeight * sc));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.imageSmoothingEnabled = true;
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(img, 0, 0, w, h);
      srcRef.current = { data: cx.getImageData(0, 0, w, h).data, w, h };
      setLista((n) => n + 1);
    };
    img.onerror = () => {};
    img.src = imageUrl;
    return () => { cancelled = true; };
  }, [imageUrl]);

  // Silueta + mapa de distancias: al cambiar cuánto fondo sacar o los huecos.
  useEffect(() => {
    const src = srcRef.current;
    if (!src) return;
    const { w, h } = src;
    const buf = new Uint8ClampedArray(src.data);
    // Igual que el recorte de verdad: sin "huecos" el interior queda lleno y se
    // sigue solo el borde de afuera; con "huecos" también se saca el fondo encerrado.
    applySolidBgRemoval(buf, w, h, { tolerance, detectHoles: !!holes, defringe: true });
    const { dist, vacia } = signedDistance(buf, w, h);
    setMapa({ dist, w, h, vacia });
    const caja = vacia ? null : keptBBox(dist, w, h, 0);
    const k = (imgW || w) / w; // px de la imagen por px de esta vista
    let sacados = 0;
    for (let i = 0; i < dist.length; i++) if (dist[i] > 0) sacados++;
    infoRef.current?.({
      vacia: vacia || !caja,
      // ¿Sacó algo? Si no, la imagen no tiene un fondo liso para recortar.
      sinFondo: !vacia && sacados === 0,
      bbox: caja ? { x: caja.x * k, y: caja.y * k, w: caja.w * k, h: caja.h * k } : null,
    });
  }, [lista, tolerance, holes, imgW]);

  // Pintar: al cambiar el mapa, el borde o el zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mapa) return;
    const { dist, w, h } = mapa;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const cx = canvas.getContext('2d');
    const out = cx.createImageData(w, h);
    const k = (imgW || w) / w;
    // Cuadraditos de ~12 px de pantalla, como el fondo de la ventana.
    const cuadro = 12 / Math.max(0.05, pxScale * k);
    paintRemoved(out.data, dist, w, h, offsetPx / k, cuadro);
    cx.putImageData(out, 0, 0);
  }, [mapa, offsetPx, pxScale, imgW]);

  return (
    <canvas
      ref={canvasRef}
      data-vista="contorno"
      className="pointer-events-none absolute z-10"
      style={style}
    />
  );
}
