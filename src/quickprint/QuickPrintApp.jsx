import React, { useEffect, useState, useCallback, useRef, lazy, Suspense } from 'react';
import PrinterBar from './PrinterBar.jsx';
import PdfView from './PdfView.jsx';
import { crearUltimoPedido, refrescarImpresora } from './ultimoPedido.js';

// PhotoView arrastra el motor de detección de caras (~3.7 MB). Carga diferida:
// abrir SOLO un PDF no lo baja (la ventana abre más rápido).
const PhotoView = lazy(() => import('./PhotoView.jsx'));

const LS_PRINTER = 'quickprint.printer';

export default function QuickPrintApp() {
  const [photos, setPhotos] = useState([]);   // [{path,name}]
  const [pdfs, setPdfs] = useState([]);       // [{path,name}]
  const [unsupported, setUnsupported] = useState([]);
  const [mode, setMode] = useState('loading'); // loading|photos|pdf|empty

  const [printers, setPrinters] = useState([]);
  const [deviceName, setDeviceName] = useState('');
  const [pageInfo, setPageInfo] = useState(null);
  const [colorActive, setColorActive] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [busy, setBusy] = useState(false);

  // Cargar archivos + suscribir a nuevos (si se hace clic derecho de nuevo).
  useEffect(() => {
    let dead = false;
    // Una selección grande llega en pedazos (Windows manda los archivos de a
    // uno): se van sumando sin repetir. Si no hay nada nuevo devuelve la MISMA
    // lista, para no volver a preparar las fotos por nada.
    const sumar = (prev, nuevos) => {
      const vistos = new Set(prev.map((f) => f.path));
      const extra = (nuevos || []).filter((f) => f && !vistos.has(f.path) && vistos.add(f.path));
      return extra.length ? [...prev, ...extra] : prev;
    };
    // Las fotos llegan en cualquier orden: las dejamos por nombre, como se ven
    // en la carpeta (IMG_2 antes que IMG_10).
    const porNombre = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' });
    const apply = (p) => {
      if (dead || !p) return;
      setPhotos((prev) => { const s = sumar(prev, p.photos); return s === prev ? prev : [...s].sort(porNombre); });
      setPdfs((prev) => sumar(prev, p.pdfs));
      setUnsupported((prev) => sumar(prev, p.unsupported));
    };
    window.printlayout.quickprint.getFiles().then(apply);
    const off = window.printlayout.quickprint.onFilesAdded(apply);
    return () => { dead = true; off && off(); };
  }, []);

  // Decidir el modo inicial cuando llegan archivos.
  useEffect(() => {
    if (mode !== 'loading') return;
    if (photos.length) setMode('photos');
    else if (pdfs.length) setMode('pdf');
    else if (unsupported.length) setMode('empty');
  }, [photos, pdfs, unsupported, mode]);

  // Impresoras + impresora recordada / default.
  useEffect(() => {
    window.printlayout.pdf.listPrinters().then((r) => {
      const list = (r && r.printers) || [];
      setPrinters(list);
      const saved = localStorage.getItem(LS_PRINTER);
      const pick = (saved && list.find((p) => p.name === saved) && saved)
        || (list.find((p) => p.isDefault)?.name)
        || (list[0]?.name) || '';
      setDeviceName(pick);
    });
  }, []);

  // pageInfo + cartel de color al cambiar de impresora.
  // Al CAMBIAR de impresora se borran ya los datos de la anterior (mientras
  // llegan los nuevos no se puede imprimir con el papel equivocado), y solo
  // cuenta la respuesta del último pedido: una lenta de la impresora anterior
  // ya no pisa la de la nueva (M8.8). Al reconfigurar la MISMA impresora no se
  // borra nada (que no parpadee la vista previa).
  const pedidosRef = useRef(null);
  if (!pedidosRef.current) pedidosRef.current = crearUltimoPedido();
  const refreshPageInfo = useCallback((dev, { cambioDeImpresora = false } = {}) => {
    const color = window.printlayout.color;
    refrescarImpresora({
      dev, cambioDeImpresora, pedidos: pedidosRef.current,
      pedirPapel: (d) => window.printlayout.quickprint.pageInfo(d),
      pedirColor: color?.resolveActive ? (d) => color.resolveActive(d) : null,
      setPageInfo, setColorActive,
    });
  }, []);

  useEffect(() => {
    if (deviceName) { localStorage.setItem(LS_PRINTER, deviceName); refreshPageInfo(deviceName, { cambioDeImpresora: true }); }
  }, [deviceName, refreshPageInfo]);

  const onConfigure = async () => {
    if (!deviceName) return;
    setConfiguring(true);
    try {
      await window.printlayout.pdf.openPrinterConfig(deviceName);
      refreshPageInfo(deviceName); // el papel puede haber cambiado
    } finally { setConfiguring(false); }
  };

  const close = () => window.printlayout.quickprint.close();

  const onPhotosDone = () => { if (pdfs.length) setMode('pdf'); else close(); };

  return (
    <div style={wrap}>
      <PrinterBar
        printers={printers}
        deviceName={deviceName}
        onDeviceChange={setDeviceName}
        onConfigure={onConfigure}
        configuring={configuring}
        pageInfo={pageInfo}
        colorActive={colorActive}
        busy={busy}
      />
      {unsupported.length > 0 && (
        <div style={warnBox}>
          No se pueden imprimir estos archivos (formato no soportado):{' '}
          {unsupported.map((f) => f.name).join(', ')}
        </div>
      )}

      {mode === 'loading' && <div style={{ opacity: 0.7 }}>Cargando…</div>}
      {mode === 'empty' && (
        <div style={{ opacity: 0.8 }}>
          No hay fotos ni PDF para imprimir.
          <div style={{ marginTop: 12 }}><button style={btn} onClick={close}>Cerrar</button></div>
        </div>
      )}
      {mode === 'photos' && (
        <Suspense fallback={<div style={{ opacity: 0.7 }}>Preparando…</div>}>
          <PhotoView
            files={photos}
            deviceName={deviceName}
            pageInfo={pageInfo}
            busy={busy}
            setBusy={setBusy}
            onDone={onPhotosDone}
            onCancel={close}
            hasPdfQueue={pdfs.length > 0}
          />
        </Suspense>
      )}
      {mode === 'pdf' && (
        <PdfView
          files={pdfs}
          deviceName={deviceName}
          pageInfo={pageInfo}
          busy={busy}
          setBusy={setBusy}
          onDone={close}
        />
      )}
    </div>
  );
}

const wrap = {
  // height (no minHeight): la vista previa crece hasta llenar la ventana, y
  // para eso su alto tiene que estar definido desde arriba de todo.
  display: 'flex', flexDirection: 'column', gap: 12,
  padding: 16, height: '100vh', boxSizing: 'border-box',
  background: '#0b0d10', color: '#e5e7eb',
  fontFamily: 'system-ui, Segoe UI, sans-serif',
};
const warnBox = {
  background: '#3b2a12', color: '#fbbf24', border: '1px solid #6b4e1a',
  borderRadius: 6, padding: '8px 10px', fontSize: 12,
};
const btn = {
  background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6,
  padding: '8px 14px', fontSize: 13, cursor: 'pointer',
};
