# -*- coding: utf-8 -*-
"""
Motor de las herramientas "Mejorar imagen" y "Quitar fondo".

  Mejorar   Real-ESRGAN (el mismo programa que usa Vectorizar) agranda x4 y
            limpia la imagen. Dos modelos: 'dibujo' (logos, ilustraciones:
            bordes netos) y 'foto' (conserva la textura: pelo, piel, tela).
            x2 = se agranda x4 y se achica a la mitad (sale mejor que un x2
            directo). Necesita placa de video compatible con Vulkan.

  Quitar fondo, dos maneras:
    'ia'    un modelo que reconoce la figura (BEN2, licencia MIT) y devuelve
            cuanto de cada pixel es figura. Sirve para FOTOS. Trabaja a
            1024x1024 y el resultado se ajusta al borde real de la imagen.
    'liso'  saca el color del fondo que toca el borde de la imagen (como la
            varita magica). Sirve para LOGOS y stickers: los modelos de IA se
            comen los blancos de adentro del dibujo; esto no.
  En los dos casos el borde queda del color de la figura (se le quita el
  reflejo del fondo viejo), asi no aparece un reborde al ponerla sobre otro color.

Cuando se piden las dos cosas, primero se agranda y despues se recorta: el borde
del recorte sale con la nitidez de la imagen agrandada.

Lo usa python/imagen_worker.py (proceso que queda abierto mientras la ventana
esta abierta) y se prueba en electron/__tests__/imagenIA.test.cjs.
"""
import os
import re
import math
import ctypes
import subprocess
import threading

import numpy as np
import cv2

from vectorize_engine import leer_imagen, escribir_png, SIN_VENTANA

MAX_SALIDA_PX = 40e6      # tope del resultado (40 MP = 62 x 46 cm a 300 ppp)
MAX_ENTRADA_PX = {'dibujo': 6.0e6, 'foto': 4.0e6}   # mas grande no vale la espera
MODELO_MEJORA = {'dibujo': 'realesrgan-x4plus-anime', 'foto': 'realesrgan-x4plus'}
LADO_IA = 1024            # tamano fijo con el que trabaja el modelo de recorte
# El modelo de recorte usa ~3,9 GB un momento. Con menos memoria libre Windows
# hace lugar solo (medido con 2,4 GB libres: 12,7 s en vez de 11,5). Recien por
# debajo de este piso la PC quedaria trabada un rato largo: ahi se avisa.
MEMORIA_MIN_GB = 1.5
TOLERANCIA = 14           # "fondo de un color": diferencia de color (dE) por defecto
MEDIA = np.array([0.485, 0.456, 0.406], np.float32)
DESVIO = np.array([0.229, 0.224, 0.225], np.float32)


class Aviso(Exception):
    """Un problema que se le cuenta al usuario tal cual (con un codigo para la
    pantalla): 'sin-placa', 'falta-modelo', 'poca-memoria', 'sin-figura'..."""

    def __init__(self, codigo, mensaje):
        Exception.__init__(self, mensaje)
        self.codigo = codigo


def memoria_libre_gb():
    class Estado(ctypes.Structure):
        _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong),
                    ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                    ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong),
                    ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong),
                    ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
    try:
        e = Estado()
        e.dwLength = ctypes.sizeof(Estado)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(e))
        return e.ullAvailPhys / 1e9
    except Exception:
        return 99.0   # no se pudo medir: no se frena por esto


def hex_de(bgr):
    return '#%02x%02x%02x' % (int(bgr[2]), int(bgr[1]), int(bgr[0]))


# ----------------------------------------------------------------- mejorar ---
def escala_real(w, h, escala):
    """Cuanto se agranda de verdad: lo pedido, sin pasar el tope del resultado."""
    return max(1.0, min(float(escala), math.sqrt(MAX_SALIDA_PX / float(max(1, w * h)))))


def correr_esrgan(img, modelo, tools, tmp, progreso=None, tope_seg=1500):
    """Agranda x4 una imagen BGR con Real-ESRGAN. Devuelve la imagen agrandada.
    Aviso('sin-placa') si falta el programa o la PC no puede correrlo."""
    exe = os.path.join(tools or '', 'realesrgan', 'realesrgan-ncnn-vulkan.exe')
    modelos = os.path.join(tools or '', 'realesrgan', 'models')
    if not os.path.exists(exe) or not os.path.exists(os.path.join(modelos, modelo + '.bin')):
        raise Aviso('sin-motor', 'A esta instalación le falta el programa que mejora las imágenes. Actualizá PrintLayout.')
    ent, sal = 'agrandar-in.png', 'agrandar-out.png'
    h, w = img.shape[:2]
    try:
        if os.path.exists(os.path.join(tmp, sal)):
            os.remove(os.path.join(tmp, sal))
        escribir_png(os.path.join(tmp, ent), img)
        # Nombres relativos + cwd: la carpeta temporal puede tener acentos.
        proc = subprocess.Popen(
            [exe, '-i', ent, '-o', sal, '-n', modelo, '-s', '4', '-m', modelos],
            cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            stdin=subprocess.DEVNULL, creationflags=SIN_VENTANA)
        reloj = threading.Timer(tope_seg, proc.kill)
        reloj.start()
        try:
            for linea in proc.stderr:
                m = re.search(rb'(\d+(?:[.,]\d+)?)%', linea)
                if m and progreso:
                    progreso('mejorar', float(m.group(1).replace(b',', b'.')))
            proc.wait()
        finally:
            reloj.cancel()
        ruta = os.path.join(tmp, sal)
        if proc.returncode != 0 or not os.path.exists(ruta):
            raise Aviso('sin-placa', 'Esta PC no pudo mejorar la imagen: hace falta una placa de video compatible '
                                     '(o actualizar su controlador).')
        grande, _ = leer_imagen(ruta)
        if grande.shape[0] < h * 3 or grande.shape[1] < w * 3:
            raise Aviso('sin-placa', 'El programa que mejora las imágenes devolvió un resultado incompleto.')
        return grande
    finally:
        for f in (ent, sal):
            try:
                os.remove(os.path.join(tmp, f))
            except OSError:
                pass


def agrandar(img, alpha, tipo, escala, tools, tmp, progreso=None):
    """-> (img, alpha, escala usada). La transparencia se agranda aparte (el
    modelo solo entiende de colores) y despues se vuelve a juntar."""
    h, w = img.shape[:2]
    tipo = tipo if tipo in MODELO_MEJORA else 'dibujo'
    if w * h > MAX_ENTRADA_PX[tipo]:
        raise Aviso('ya-grande', 'Esta imagen ya es grande (%d × %d px): no hace falta agrandarla.' % (w, h))
    e = escala_real(w, h, escala)
    grande = correr_esrgan(img, MODELO_MEJORA[tipo], tools, tmp, progreso)
    tam = (max(1, round(w * e)), max(1, round(h * e)))
    if (grande.shape[1], grande.shape[0]) != tam:
        grande = cv2.resize(grande, tam, interpolation=cv2.INTER_AREA)
    if alpha is not None:
        alpha = cv2.resize(alpha, tam, interpolation=cv2.INTER_CUBIC)
    return np.ascontiguousarray(grande), alpha, e


# ------------------------------------------------------------ fondo: liso ---
def _marco(img, alpha=None):
    """Los pixeles del borde de la imagen (un marco fino), solo los visibles."""
    h, w = img.shape[:2]
    m = max(1, min(h, w) // 200)
    partes = [img[:m].reshape(-1, 3), img[-m:].reshape(-1, 3), img[:, :m].reshape(-1, 3), img[:, -m:].reshape(-1, 3)]
    px = np.concatenate(partes)
    if alpha is not None:
        a = np.concatenate([alpha[:m].ravel(), alpha[-m:].ravel(), alpha[:, :m].ravel(), alpha[:, -m:].ravel()])
        px = px[a >= 250]
    return px


def _lab(bgr):
    """Lab en float32 (L 0..100) de una imagen o lista de colores BGR uint8."""
    return cv2.cvtColor(bgr.astype(np.float32) / 255.0, cv2.COLOR_BGR2Lab)


def distancia_a(img, color_bgr):
    """Diferencia de color (dE) de cada pixel contra un color. float32."""
    ref = _lab(np.array([[color_bgr]], np.uint8))[0, 0]
    h = img.shape[0]
    d = np.empty(img.shape[:2], np.float32)
    paso = max(64, int(4e6 // max(1, img.shape[1])))   # de a tiras: no duplicar la imagen entera en float
    for y in range(0, h, paso):
        lab = _lab(img[y:y + paso])
        lab -= ref
        d[y:y + paso] = np.sqrt((lab * lab).sum(axis=2))
    return d


def analizar_fondo(img, alpha=None):
    """Mira el borde de la imagen: -> (color BGR del fondo, que parte del borde
    es de ese color 0..1). Con casi todo el borde de un color, es un fondo liso."""
    px = _marco(img, alpha)
    if len(px) < 8:
        return (255, 255, 255), 0.0
    color = np.median(px, axis=0).astype(np.uint8)
    lab = _lab(px[None])[0]
    ref = _lab(color[None, None])[0, 0]
    d = np.sqrt(((lab - ref) ** 2).sum(axis=1))
    total = 2 * (img.shape[0] + img.shape[1]) * max(1, min(img.shape[:2]) // 200)
    return (int(color[0]), int(color[1]), int(color[2])), float((d < 10).sum()) / max(1, total)


def _area_del_fondo(d, T):
    """Que parte de la imagen (0..1) se iria como fondo con la tolerancia T."""
    cerca = (d < T).astype(np.uint8)
    n, etiquetas = cv2.connectedComponents(cerca, connectivity=4)
    es = np.zeros(n, bool)
    es[np.unique(np.concatenate([etiquetas[0], etiquetas[-1], etiquetas[:, 0], etiquetas[:, -1]]))] = True
    es[0] = False
    return float(es[etiquetas].mean())


def sugerir_tolerancia(img, color_bgr, alpha=None):
    """La tolerancia mas alta que NO se mete adentro del dibujo. Un logo crema
    sobre blanco necesita una tolerancia baja (si no, el crema se va con el
    fondo); una foto de producto sobre un blanco sucio, una alta. Se prueba de
    menor a mayor y se frena antes del salto (cuando el fondo "se derrama")."""
    h, w = img.shape[:2]
    k = min(1.0, 1400.0 / max(h, w))
    chica = img if k >= 1 else cv2.resize(img, (max(1, round(w * k)), max(1, round(h * k))), interpolation=cv2.INTER_AREA)
    d = distancia_a(chica, color_bgr)
    m = max(1, min(d.shape) // 200)
    marco = np.concatenate([d[:m].ravel(), d[-m:].ravel(), d[:, :m].ravel(), d[:, -m:].ravel()])
    # Cuanto "tiembla" el fondo (ruido del JPG). El percentil 70 cae siempre en
    # el fondo: se llego aca porque al menos el 85 % del borde es de ese color.
    ruido = float(np.percentile(marco, 70)) if len(marco) else 0.0
    pasos = [t for t in (4, 5, 6, 8, 10, 12, 14) if t >= min(12.0, 2.0 * ruido + 3.0)]
    elegido, antes = pasos[0], _area_del_fondo(d, pasos[0])
    for t in pasos[1:]:
        area = _area_del_fondo(d, t)
        if area - antes > 0.03:      # de golpe se fue 3 % mas de la imagen: se metio en el dibujo
            break
        elegido, antes = t, area
    return int(elegido)


def rellenar_transparente(img, alpha):
    """Debajo de lo que quedo transparente se pone el color visible mas cercano:
    si despues la imagen se achica o se gira, el borde no arrastra el fondo viejo."""
    visible = alpha > 0
    if visible.all() or not visible.any():
        return img
    _, idx = cv2.distanceTransformWithLabels((~visible).astype(np.uint8), cv2.DIST_L2, 3,
                                             labelType=cv2.DIST_LABEL_PIXEL)
    tabla = np.zeros((int(idx.max()) + 1, 3), np.uint8)
    tabla[idx[visible]] = img[visible]
    out = img.copy()
    out[~visible] = tabla[idx[~visible]]
    return out


def quitar_fondo_liso(img, color_bgr, tolerancia=TOLERANCIA, huecos=False):
    """Saca el color `color_bgr` que esta pegado al borde de la imagen (y con
    `huecos`, tambien el que quedo encerrado: el interior de una O).
    -> (img con el borde limpio, alpha uint8)."""
    h, w = img.shape[:2]
    T = float(max(2, min(80, tolerancia)))
    d = distancia_a(img, color_bgr)
    cerca = (d < T).astype(np.uint8)
    n, etiquetas, datos, _ = cv2.connectedComponentsWithStats(cerca, connectivity=4)
    es_fondo = np.zeros(n, bool)
    borde = np.unique(np.concatenate([etiquetas[0], etiquetas[-1], etiquetas[:, 0], etiquetas[:, -1]]))
    es_fondo[borde] = True
    if huecos:
        minimo = max(12, int(w * h * 0.00002))   # una mota no es un hueco
        es_fondo[datos[:, cv2.CC_STAT_AREA] >= minimo] = True
    es_fondo[0] = False                           # la etiqueta 0 es "no parecido al fondo"
    fondo = es_fondo[etiquetas]
    del etiquetas, cerca
    alpha = np.full((h, w), 255, np.uint8)
    alpha[fondo] = 0
    # El borde de la figura es una mezcla de figura y fondo (suavizado). Cuanto
    # tiene de figura = que tan lejos esta del color del fondo, comparado con la
    # figura pura que tiene al lado. Solo se toca una franja finita pegada al fondo.
    nucleo = np.ones((3, 3), np.uint8)
    franja = (cv2.dilate(fondo.astype(np.uint8), nucleo, iterations=2) > 0) & ~fondo
    if franja.any():
        ref = cv2.dilate(d, np.ones((5, 5), np.uint8))
        piso = T * 0.5
        ys, xs = np.nonzero(franja)
        a = np.clip((d[ys, xs] - piso) / np.maximum(ref[ys, xs] - piso, 1.0), 0.0, 1.0)
        del ref
        alpha[ys, xs] = np.round(a * 255).astype(np.uint8)
        # Se le saca al color lo que tenia de fondo: C = a*F + (1-a)*B  ->  F.
        parcial = (a > 0.02) & (a < 0.98)
        if parcial.any():
            yy, xx, aa = ys[parcial], xs[parcial], a[parcial][:, None]
            c = img[yy, xx].astype(np.float32)
            b = np.array(color_bgr, np.float32)[None]
            f = (c - (1.0 - aa) * b) / np.maximum(aa, 0.12)
            img = img.copy()
            img[yy, xx] = np.clip(f, 0, 255).astype(np.uint8)
    return rellenar_transparente(img, alpha), alpha


# -------------------------------------------------------------- fondo: IA ---
def abrir_modelo(ruta):
    if not ruta or not os.path.exists(ruta):
        raise Aviso('falta-modelo', 'Falta bajar la pieza que recorta fotos.')
    try:
        import onnxruntime as ort
    except Exception as e:
        raise Aviso('sin-motor', 'A esta instalación le falta el motor de recorte (%s). Actualizá PrintLayout.' % e)
    op = ort.SessionOptions()
    op.intra_op_num_threads = min(6, max(2, (os.cpu_count() or 4) // 2))
    # Sin reserva de memoria: usa ~3,9 GB un momento y los devuelve al terminar.
    op.enable_cpu_mem_arena = False
    op.enable_mem_pattern = False
    op.log_severity_level = 3
    try:
        return ort.InferenceSession(ruta, op, providers=['CPUExecutionProvider'])
    except Exception:
        raise Aviso('modelo-roto', 'La pieza que recorta fotos está dañada. Se va a bajar de nuevo.')


def mate_ia(img, ses):
    """Le pregunta al modelo cuanto de cada pixel es figura. -> float32 1024x1024 (0..1)."""
    libre = memoria_libre_gb()
    if libre < MEMORIA_MIN_GB:
        raise Aviso('poca-memoria', ('Esta PC tiene poca memoria libre en este momento (%.1f GB). Cerrá otros '
                                     'programas y probá de nuevo.' % libre).replace('.', ',', 1))
    h, w = img.shape[:2]
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    achica = max(h, w) > LADO_IA
    x = cv2.resize(rgb, (LADO_IA, LADO_IA), interpolation=cv2.INTER_AREA if achica else cv2.INTER_CUBIC)
    x = ((x.astype(np.float32) / 255.0 - MEDIA) / DESVIO).transpose(2, 0, 1)[None]
    try:
        p = ses.run(None, {ses.get_inputs()[0].name: np.ascontiguousarray(x)})[0]
    except Exception as e:
        if 'alloc' in str(e).lower() or 'memory' in str(e).lower():
            raise Aviso('poca-memoria', 'No alcanzó la memoria de esta PC para recortar la foto. Cerrá otros programas y probá de nuevo.')
        raise
    p = np.asarray(p).reshape(p.shape[-2], p.shape[-1]).astype(np.float32)
    alto, bajo = float(p.max()), float(p.min())
    if alto < 0.5:
        raise Aviso('sin-figura', 'No encontré una figura para recortar en esta imagen.')
    return (p - bajo) / max(1e-6, alto - bajo)


def _filtro_guiado(guia, src, r, eps):
    """Filtro guiado (He et al.): acomoda `src` a los bordes de `guia`. float32 0..1."""
    k = (2 * r + 1, 2 * r + 1)
    mg, ms = cv2.blur(guia, k), cv2.blur(src, k)
    cov = cv2.blur(guia * src, k) - mg * ms
    var = cv2.blur(guia * guia, k) - mg * mg
    a = cov / (var + eps)
    b = ms - a * mg
    return cv2.blur(a, k), cv2.blur(b, k)


def afinar_mate(img, p):
    """Lleva el recorte del modelo (1024x1024) al tamano real y lo pega al borde
    de la imagen. -> alpha float32 (0..1) del tamano de `img`."""
    h, w = img.shape[:2]
    a = cv2.resize(p, (w, h), interpolation=cv2.INTER_LINEAR)
    k = max(h, w) / float(LADO_IA)
    if k > 1.25:
        # Al estirar, el borde queda borroso (k pixeles). Se ajusta con la propia
        # imagen como guia, a un tamano intermedio para no gastar memoria.
        lado = min(max(h, w), 2600)
        f = lado / float(max(h, w))
        tam = (max(1, round(w * f)), max(1, round(h * f)))
        gris = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        guia = cv2.resize(gris, tam, interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
        chico = cv2.resize(a, tam, interpolation=cv2.INTER_AREA)
        r = max(2, int(round(1.5 * lado / LADO_IA)) + 1)
        ma, mb = _filtro_guiado(guia, chico, r, 2e-4)
        ma = cv2.resize(ma, (w, h), interpolation=cv2.INTER_LINEAR)
        mb = cv2.resize(mb, (w, h), interpolation=cv2.INTER_LINEAR)
        fino = ma * (gris.astype(np.float32) / 255.0) + mb
        del ma, mb, gris
        # Solo en la franja dudosa: lo que el modelo dio por seguro no se toca.
        seguro_si = cv2.erode((a > 0.97).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(1, int(k))) > 0
        seguro_no = cv2.erode((a < 0.03).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(1, int(k))) > 0
        a = np.clip(fino, 0.0, 1.0)
        a[seguro_si] = 1.0
        a[seguro_no] = 0.0
    a[a < 0.03] = 0.0
    a[a > 0.97] = 1.0
    return a


def limpiar_borde(img, a):
    """Le saca al borde de la figura el reflejo del fondo viejo (estimacion de
    primer plano por desenfoques, la que usan los autores de BiRefNet). Solo se
    corrigen los pixeles a medio recortar. -> img BGR uint8."""
    ys, xs = np.nonzero((a > 0.0) & (a < 1.0))
    if not len(ys):
        return img
    h, w = img.shape[:2]
    f = min(1.0, 2048.0 / max(h, w))
    tam = (max(1, round(w * f)), max(1, round(h * f)))
    chica = cv2.resize(img, tam, interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    ac = cv2.resize(a, tam, interpolation=cv2.INTER_AREA)[..., None]
    F = chica
    for radio in (90, 6):
        r = max(3, int(radio * max(tam) / float(LADO_IA)) | 1)
        ba = cv2.blur(ac, (r, r))[..., None]
        bF = cv2.blur(F * ac, (r, r)) / (ba + 1e-5)
        bB = cv2.blur(chica * (1 - ac), (r, r)) / ((1 - ba) + 1e-5)
        F = np.clip(bF + ac * (chica - ac * bF - (1 - ac) * bB), 0, 1)
    del chica, ac
    F8 = (F * 255.0 + 0.5).astype(np.uint8)
    if f < 1.0:
        F8 = cv2.resize(F8, (w, h), interpolation=cv2.INTER_LINEAR)
    out = img.copy()
    out[ys, xs] = F8[ys, xs]
    return out


# ------------------------------------------------------------------ sesion ---
class Sesion:
    """Una imagen cargada. Guarda lo ya calculado (la imagen agrandada, el
    recorte del modelo): cambiar una opcion no repite lo que no cambio."""

    def __init__(self, tools=None, tmp=None, modelo_fondo=None):
        self.tools, self.tmp, self.modelo_fondo = tools, tmp or '.', modelo_fondo
        self.img = self.alpha = None
        self.fondo = ((255, 255, 255), 0.0)
        self.tolerancia = TOLERANCIA
        self._grande = None       # (clave, img, alpha, escala)
        self._mates = {}          # clave de la imagen -> recorte del modelo (1024x1024)
        self._ort = None
        self.res = None           # (img, alpha | None)

    def cargar(self, entrada):
        self.img, self.alpha = leer_imagen(entrada)
        self._grande, self._mates, self.res = None, {}, (self.img, self.alpha)
        self.fondo = analizar_fondo(self.img, self.alpha)
        liso = self.fondo[1] >= 0.85
        self.tolerancia = sugerir_tolerancia(self.img, self.fondo[0], self.alpha) if liso else TOLERANCIA
        h, w = self.img.shape[:2]
        return {'w': w, 'h': h, 'alfa': self.alpha is not None,
                'fondoLiso': liso, 'fondoHex': hex_de(self.fondo[0]), 'tolerancia': self.tolerancia,
                'maxEntrada': MAX_ENTRADA_PX, 'maxSalida': MAX_SALIDA_PX}

    def procesar(self, op, progreso=None):
        """op = { mejorar: None|'dibujo'|'foto', escala: 2|4,
                  fondo: None|'ia'|'liso', tolerancia, huecos }"""
        if self.img is None:
            raise ValueError('No hay ninguna imagen cargada: elegila de nuevo.')
        avisar = progreso or (lambda *_: None)
        img, alpha, escala, clave = self.img, self.alpha, 1.0, ('base',)
        mejorar = op.get('mejorar')
        if mejorar in MODELO_MEJORA:
            clave = (mejorar, 4 if int(op.get('escala') or 4) >= 4 else 2)
            if self._grande is None or self._grande[0] != clave:
                avisar('mejorar', 0)
                g, ga, e = agrandar(self.img, self.alpha, clave[0], clave[1], self.tools, self.tmp, progreso)
                self._grande = (clave, g, ga, e)
            _, img, alpha, escala = self._grande
        fondo = op.get('fondo')
        if fondo == 'ia':
            p = self._mates.get(clave)
            if p is None:
                avisar('recortar', 0)
                if self._ort is None:
                    self._ort = abrir_modelo(self.modelo_fondo)
                avisar('recortar', 15)
                p = mate_ia(img, self._ort)
                self._mates[clave] = p
            avisar('recortar', 80)
            a = afinar_mate(img, p)
            img = limpiar_borde(img, a)
            a8 = np.round(a * 255).astype(np.uint8)
            del a
            img = rellenar_transparente(img, a8)
            alpha = a8 if alpha is None else np.minimum(alpha, a8)
        elif fondo == 'liso':
            avisar('recortar', 30)
            color = self.fondo[0]
            img, a8 = quitar_fondo_liso(img, color, op.get('tolerancia') or self.tolerancia, bool(op.get('huecos')))
            alpha = a8 if alpha is None else np.minimum(alpha, a8)
        if alpha is not None and int(alpha.min()) == 255:
            alpha = None
        self.res = (img, alpha)
        h, w = img.shape[:2]
        quitado = 0.0 if alpha is None else float((alpha < 128).mean()) * 100.0
        return {'w': w, 'h': h, 'alfa': alpha is not None, 'quitado': round(quitado, 1),
                'escala': round(escala, 2)}

    def escribir(self, ruta, tipo='png', lado=None):
        """Escribe el resultado. `lado`: achicar a ese lado mayor (vista de pantalla)."""
        if self.res is None:
            raise ValueError('No hay ninguna imagen cargada: elegila de nuevo.')
        img, alpha = self.res
        h, w = img.shape[:2]
        if lado and max(h, w) > lado:
            k = lado / float(max(h, w))
            tam = (max(1, round(w * k)), max(1, round(h * k)))
            img = cv2.resize(img, tam, interpolation=cv2.INTER_AREA)
            if alpha is not None:
                alpha = cv2.resize(alpha, tam, interpolation=cv2.INTER_AREA)
        if tipo == 'jpg':
            if alpha is not None:   # el JPG no tiene transparencia: va sobre blanco
                a = alpha.astype(np.float32)[..., None] / 255.0
                img = (img.astype(np.float32) * a + 255.0 * (1.0 - a) + 0.5).astype(np.uint8)
            ok, buf = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 95])
        else:
            out = img if alpha is None else np.dstack([img, alpha])
            # Compresion baja: un PNG de 40 MP con la compresion comun tarda medio minuto.
            ok, buf = cv2.imencode('.png', out, [cv2.IMWRITE_PNG_COMPRESSION, 1 if lado else 3])
        if not ok:
            raise ValueError('No se pudo escribir la imagen.')
        buf.tofile(ruta)
        return {'w': img.shape[1], 'h': img.shape[0], 'bytes': int(len(buf))}
