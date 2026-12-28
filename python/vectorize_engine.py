# -*- coding: utf-8 -*-
"""
Motor de VECTORIZADO (imagen -> vector de colores planos). Lo usa la herramienta
"Vectorizar" a traves de vectorize_worker.py.

Pensado para lo que llega a la imprenta: logos y dibujos de WhatsApp, chicos y
con el ruido del JPG. La receta que gano la prueba del 2026-12-28 (9 imagenes
reales de Mariano, contra vtracer):

  1) MEJORAR  Real-ESRGAN (IA, corre en la placa de video) agranda y limpia la
              imagen antes de trazar. Si la PC no puede (sin Vulkan), se agranda
              con un filtro comun y se sigue.
  2) ANALIZAR (una sola vez por imagen, es lo lento)
              - suavizado que respeta bordes
              - colores "finos": histograma Lab de las zonas PLANAS (los bordes
                suavizados tienen colores intermedios que no son colores de
                verdad) unido hasta dE 4
              - cada pixel a su color fino mas cercano
              - datos de cada pixel de borde: que hay de un lado y del otro
  3) TRAZAR   (cada vez que cambian los GRUPOS de colores: unir, quitar...)
              - los colores finos se juntan en grupos (lo decide la pantalla)
              - pixeles de borde que son MEZCLA de los dos lados: al lado que
                les toca (corte al 50 %) -> sin flecos de un tercer color
              - LINEAS FINAS: los dos lados son el mismo fondo y el pixel se
                aparta -> su color real esta mas alla sobre la recta
                fondo->pixel; se conserva aunque mida 1-2 pixeles
              - motas afuera
              - capas apiladas, cada una metida un poquito POR DEBAJO de las de
                arriba y nunca sobre las de abajo -> sin rayitas de otro color
              - potrace por capa (curvas suaves, pocos nodos)

No imprime nada por stdout (el worker lo usa para hablar con la app).
"""
import os
import re
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import cv2

MAXSIDE = 4096           # lado maximo de trabajo (mas no mejora y come memoria)
SIGMA_SUAVE = 28.2       # fuerza del suavizado (bilateral)
UMBRAL_PLANO = 2.13      # dE por pixel: por debajo es zona plana
UMBRAL_FINO = 4.0        # dE: los colores finos mas parecidos que esto son uno
MAX_FINOS = 250          # caben en un byte por pixel
SIN_VENTANA = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


# ---------------------------------------------------------------- archivos ---
def leer_imagen(path):
    """BGR uint8 + alpha (o None). Rutas con acentos: fromfile + imdecode."""
    data = np.fromfile(path, np.uint8)
    img = cv2.imdecode(data, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise ValueError('No se pudo leer la imagen.')
    if img.dtype == np.uint16:
        img = (img / 257.0 + 0.5).astype(np.uint8)
    elif img.dtype != np.uint8:
        img = np.clip(img, 0, 255).astype(np.uint8)
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    alpha = None
    if img.shape[2] == 4:
        alpha = np.ascontiguousarray(img[:, :, 3])
        img = img[:, :, :3]
        if alpha.min() == 255:
            alpha = None
    elif img.shape[2] == 2:   # gris + alpha
        alpha = np.ascontiguousarray(img[:, :, 1])
        img = cv2.cvtColor(img[:, :, 0], cv2.COLOR_GRAY2BGR)
        if alpha.min() == 255:
            alpha = None
    img = np.ascontiguousarray(img)
    if alpha is not None:
        img = sangrar_bajo_alpha(img, alpha)
    return img, alpha


def sangrar_bajo_alpha(img, alpha):
    """Lo que hay DEBAJO de lo transparente no es un color de verdad (suele ser
    negro o blanco, y si la imagen paso por la pantalla viene ademas redondeado).
    Al agrandar, ese color se mezclaba con el borde del dibujo y aparecian
    rebordes oscuros o claros y colores de mas. Cada pixel transparente toma el
    color del pixel visible mas cercano: el borde queda del color del dibujo."""
    visible = alpha >= 128
    if visible.all() or not visible.any():
        return img
    _, idx = cv2.distanceTransformWithLabels((~visible).astype(np.uint8), cv2.DIST_L2, 3,
                                             labelType=cv2.DIST_LABEL_PIXEL)
    tabla = np.zeros((int(idx.max()) + 1, 3), np.uint8)
    tabla[idx[visible]] = img[visible]
    out = img.copy()
    out[~visible] = tabla[idx[~visible]]
    return out


def escribir_png(path, img, alpha=None):
    out = img if alpha is None else np.dstack([img, alpha])
    ok, buf = cv2.imencode('.png', out)
    if not ok:
        raise ValueError('No se pudo escribir la imagen.')
    buf.tofile(path)


def achicar_a(img, alpha, lado_max):
    h, w = img.shape[:2]
    k = lado_max / float(max(h, w))
    if k >= 1:
        return img, alpha
    tam = (max(1, round(w * k)), max(1, round(h * k)))
    img = cv2.resize(img, tam, interpolation=cv2.INTER_AREA)
    if alpha is not None:
        alpha = cv2.resize(alpha, tam, interpolation=cv2.INTER_AREA)
    return np.ascontiguousarray(img), alpha


# ----------------------------------------------------------------- mejorar ---
def plan_mejora(w, h):
    """Que modelo de IA conviene segun el tamano: (modelo, escala) o None.
    x4plus-anime tarda ~20 s por megapixel: solo para imagenes chicas."""
    px = w * h
    if px <= 1.8e6:
        return ('realesrgan-x4plus-anime', 4)
    if px <= 6.0e6:
        return ('realesr-animevideov3', 2)
    return None


def mejorar_ia(img, alpha, tools, tmp, progreso=None, tope_seg=300):
    """Agranda y limpia con Real-ESRGAN. -> (img, alpha, como)
    como: 'ia4' | 'ia2' (se uso la IA) | 'grande' (no hacia falta) |
          'sin-ia' (no esta el programa o la PC no puede: sin placa compatible)."""
    h, w = img.shape[:2]
    plan = plan_mejora(w, h)
    if plan is None:
        return img, alpha, 'grande'
    modelo, escala = plan
    exe = os.path.join(tools or '', 'realesrgan', 'realesrgan-ncnn-vulkan.exe')
    modelos = os.path.join(tools or '', 'realesrgan', 'models')
    if not os.path.exists(exe):
        return img, alpha, 'sin-ia'
    ent, sal = 'mejorar-in.png', 'mejorar-out.png'
    try:
        if os.path.exists(os.path.join(tmp, sal)):
            os.remove(os.path.join(tmp, sal))
        escribir_png(os.path.join(tmp, ent), img, alpha)
        # Nombres relativos + cwd: la carpeta temporal puede tener acentos.
        proc = subprocess.Popen(
            [exe, '-i', ent, '-o', sal, '-n', modelo, '-s', str(escala), '-m', modelos],
            cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            stdin=subprocess.DEVNULL, creationflags=SIN_VENTANA)
        reloj = threading.Timer(tope_seg, lambda: proc.kill())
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
            return img, alpha, 'sin-ia'
        img2, alpha2 = leer_imagen(ruta)
        if img2.shape[0] < h or img2.shape[1] < w:
            return img, alpha, 'sin-ia'
        return img2, alpha2, 'ia4' if escala == 4 else 'ia2'
    except Exception:
        return img, alpha, 'sin-ia'
    finally:
        for f in (ent, sal):
            try:
                os.remove(os.path.join(tmp, f))
            except OSError:
                pass


def agrandar_comun(img, alpha, lado_obj=3000, tope=4.0):
    """Sin IA: agrandar con un filtro comun igual ayuda (potrace traza con mas
    precision y el suavizado borra los escalones)."""
    h, w = img.shape[:2]
    k = min(tope, lado_obj / float(max(h, w)))
    if k <= 1.05:
        return img, alpha
    tam = (round(w * k), round(h * k))
    fino = cv2.resize(img, tam, interpolation=cv2.INTER_LANCZOS4)
    # Lanczos "rebota" al lado de un borde fuerte (una franjita mas oscura o mas
    # clara que el color real): al vectorizar aparecia como un color fantasma. Se
    # recorta a lo que habia de verdad alrededor de cada pixel (min y max 3x3).
    nucleo = np.ones((3, 3), np.uint8)
    piso = cv2.resize(cv2.erode(img, nucleo), tam, interpolation=cv2.INTER_NEAREST)
    techo = cv2.resize(cv2.dilate(img, nucleo), tam, interpolation=cv2.INTER_NEAREST)
    img = np.minimum(np.maximum(fino, piso), techo)
    del fino, piso, techo
    if alpha is not None:
        alpha = cv2.resize(alpha, tam, interpolation=cv2.INTER_LINEAR)
    return np.ascontiguousarray(img), alpha


# ------------------------------------------------------------------ colores ---
def lab_a_hex(c):
    px = np.float32([[c]])
    bgr = np.clip(cv2.cvtColor(px, cv2.COLOR_LAB2BGR)[0, 0] * 255.0 + 0.5, 0, 255).astype(int)
    return '#%02x%02x%02x' % (bgr[2], bgr[1], bgr[0])


def hex_valido(s):
    return isinstance(s, str) and re.fullmatch(r'#[0-9a-fA-F]{6}', s) is not None


def colores_finos(lab, sel, umbral=UMBRAL_FINO, max_bins=700, max_finos=MAX_FINOS):
    """Histograma Lab de los pixeles `sel` -> picos -> union de los parecidos.
    -> (centros Kx3 float32, pesos K float64), de mayor a menor peso."""
    px = lab[sel]
    q0 = np.clip(px[:, 0] / 4.0, 0, 25).astype(np.int32)           # L en pasos de 4
    q1 = np.clip((px[:, 1] + 128) / 5.0, 0, 51).astype(np.int32)   # a, b en pasos de 5
    q2 = np.clip((px[:, 2] + 128) / 5.0, 0, 51).astype(np.int32)
    idx = (q0 * 52 + q1) * 52 + q2
    nb = 26 * 52 * 52
    cnt = np.bincount(idx, minlength=nb).astype(np.float64)
    sums = np.stack([np.bincount(idx, weights=px[:, c], minlength=nb) for c in range(3)], axis=1)
    del px, q0, q1, q2, idx
    usados = np.where(cnt > 0)[0]
    usados = usados[np.argsort(-cnt[usados], kind='stable')][:max_bins]
    c = sums[usados] / cnt[usados][:, None]
    n = cnt[usados].copy()
    vivo = np.ones(len(c), bool)
    # union aglomerativa por centroides, el par mas cercano primero
    while vivo.sum() > 1:
        iv = np.where(vivo)[0]
        d = np.linalg.norm(c[iv][:, None, :] - c[iv][None, :, :], axis=2)
        np.fill_diagonal(d, np.inf)
        a, b = np.unravel_index(np.argmin(d), d.shape)
        if d[a, b] >= umbral:
            break
        i, j = iv[a], iv[b]
        tot = n[i] + n[j]
        c[i] = (c[i] * n[i] + c[j] * n[j]) / tot
        n[i] = tot
        vivo[j] = False
    iv = np.where(vivo)[0]
    iv = iv[np.argsort(-n[iv], kind='stable')][:max_finos]
    return np.float32(c[iv]), n[iv]


def etiquetar_finos(lab, pal):
    """Cada pixel al color fino mas cercano, por tabla (rapido aunque haya 250)."""
    h, w = lab.shape[:2]
    qL = np.clip(lab[:, :, 0], 0, 100).astype(np.int32)                 # paso 1
    qa = np.clip((lab[:, :, 1] + 128.0) * 0.5, 0, 127).astype(np.int32)  # paso 2
    qb = np.clip((lab[:, :, 2] + 128.0) * 0.5, 0, 127).astype(np.int32)
    idx = (qL * 128 + qa) * 128 + qb
    del qL, qa, qb
    nb = 101 * 128 * 128
    ocupados = np.nonzero(np.bincount(idx.ravel(), minlength=nb))[0]
    centro = np.empty((len(ocupados), 3), np.float32)
    centro[:, 0] = ocupados // (128 * 128) + 0.5
    centro[:, 1] = ((ocupados // 128) % 128) * 2.0 - 128.0 + 1.0
    centro[:, 2] = (ocupados % 128) * 2.0 - 128.0 + 1.0
    cerca = np.empty(len(ocupados), np.uint8)
    paso = 20000
    for i in range(0, len(ocupados), paso):
        d = ((centro[i:i + paso, None, :] - pal[None, :, :]) ** 2).sum(axis=2)
        cerca[i:i + paso] = np.argmin(d, axis=1)
    tabla = np.zeros(nb, np.uint8)
    tabla[ocupados] = cerca
    return tabla[idx]


def sacar_motas(G, K, min_area):
    """Manchitas mas chicas que min_area: toman el color del vecino mas cercano."""
    desc = np.zeros(G.shape, np.uint8)
    for k in range(K):
        m = (G == k).astype(np.uint8)
        if not m.any():
            continue
        n, cc, st, _ = cv2.connectedComponentsWithStats(m, connectivity=4)
        chicas = np.where(st[:, cv2.CC_STAT_AREA] < min_area)[0]
        chicas = chicas[chicas != 0]
        if len(chicas):
            marca = np.zeros(n, bool)
            marca[chicas] = True
            desc[marca[cc]] = 1
    if desc.any() and not desc.all():
        _, idx = cv2.distanceTransformWithLabels(desc, cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL)
        conocidos = np.zeros(int(idx.max()) + 1, G.dtype)
        conocidos[idx[desc == 0]] = G[desc == 0]
        G = np.where(desc == 1, conocidos[idx], G)
    return G


# ------------------------------------------------------------------- sesion ---
class Sesion:
    """Una imagen cargada. cargar() una vez; trazar() cada vez que cambian los
    grupos de colores."""

    def __init__(self, tools=None, tmp=None):
        self.tools = tools
        self.tmp = tmp or os.getcwd()
        self.potrace = os.path.join(tools or '', 'potrace', 'potrace.exe')
        self.lista = False
        self.capas = None
        self.clave_geo = None
        self.hexs = None
        self.mm = (0.0, 0.0)

    # -- 1 y 2: mejorar + analizar -------------------------------------------
    def cargar(self, entrada, mejorar=True, mm=None, progreso=None):
        avisar = progreso or (lambda *_: None)
        avisar('leer', 0)
        img, alpha = leer_imagen(entrada)
        src_h, src_w = img.shape[:2]
        como = 'no'
        if mejorar:
            avisar('mejorar', 0)
            img, alpha, como = mejorar_ia(img, alpha, self.tools, self.tmp, progreso)
        if como in ('no', 'sin-ia'):
            img, alpha = agrandar_comun(img, alpha)
        elif como in ('ia4', 'ia2') and max(img.shape[:2]) < 1200:
            # Imagen diminuta (un icono de 200 px): aun 4 veces mas grande queda
            # chica para trazar curvas suaves. Se termina de agrandar con el filtro comun.
            img, alpha = agrandar_comun(img, alpha, lado_obj=2400, tope=4.0)
        img, alpha = achicar_a(img, alpha, MAXSIDE)
        avisar('analizar', 0)
        self._analizar(img, alpha, avisar)
        # medida en mm del resultado: la pone la pantalla al guardar (poner_mm);
        # hasta entonces, 200 mm de lado.
        k = 200.0 / max(self.w, self.h)
        self.mm = (self.w * k, self.h * k)
        self.poner_mm(mm)
        self.lista = True
        return {
            'w': self.w, 'h': self.h, 'srcW': src_w, 'srcH': src_h, 'mejora': como,
            'minPx': self.min_px,
            'transparente': self.opaco is not None,
            'finos': [
                {'lab': [round(float(v), 3) for v in self.pal[k]],
                 'hex': lab_a_hex(self.pal[k]),
                 'peso': float(self.peso[k]),
                 'px': int(self.px_fino[k])}
                for k in range(len(self.pal))
            ],
        }

    def poner_mm(self, mm):
        """Medida del vector al guardarlo. Solo cuenta el ANCHO: el alto sale de la
        proporcion del dibujo (un vector no se deforma por un redondeo)."""
        try:
            ancho = float((mm or {}).get('w', 0))
        except (TypeError, ValueError, AttributeError):
            ancho = 0.0
        if 1.0 <= ancho <= 5000.0:
            self.mm = (ancho, ancho * self.h / float(self.w))
        return self.mm

    def _analizar(self, img, alpha, avisar):
        h, w = img.shape[:2]
        lado = max(h, w)
        self.w, self.h, self.lado = w, h, lado
        opaco = None if alpha is None else alpha > 127
        self.opaco = opaco
        suave = cv2.bilateralFilter(img, 9, SIGMA_SUAVE, 7)
        lab = cv2.cvtColor(suave.astype(np.float32) / 255.0, cv2.COLOR_BGR2LAB)
        del suave
        avisar('analizar', 20)
        # tensor de estructura, canal por canal (sin guardar 6 planos de gradiente)
        jxx = np.zeros((h, w), np.float32)
        jyy = np.zeros((h, w), np.float32)
        jxy = np.zeros((h, w), np.float32)
        for c in range(3):
            canal = np.ascontiguousarray(lab[:, :, c])
            gx = cv2.Sobel(canal, cv2.CV_32F, 1, 0, ksize=3, scale=0.125)
            gy = cv2.Sobel(canal, cv2.CV_32F, 0, 1, ksize=3, scale=0.125)
            jxx += gx * gx
            jyy += gy * gy
            jxy += gx * gy
            del canal, gx, gy
        borde = np.sqrt(jxx + jyy) >= UMBRAL_PLANO
        avisar('analizar', 35)

        # colores finos (de las zonas planas)
        sel = ~borde if opaco is None else (~borde & opaco)
        if int(sel.sum()) < 2000:
            sel = np.ones((h, w), bool) if opaco is None else opaco
        if not sel.any():
            raise ValueError('La imagen es toda transparente.')
        self.pal, self.peso = colores_finos(lab, sel)
        del sel
        avisar('analizar', 50)
        self.L0 = etiquetar_finos(lab, self.pal)
        cuenta = self.L0 if opaco is None else self.L0[opaco]
        self.px_fino = np.bincount(cuenta.ravel(), minlength=len(self.pal))
        del cuenta
        avisar('analizar', 65)

        # datos de los pixeles de borde (no dependen de como se agrupen los colores)
        cerca = cv2.dilate(borde.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        del borde
        if opaco is not None:
            cerca &= opaco
        ys, xs = np.nonzero(cerca)
        for j in (jxx, jyy, jxy):
            cv2.GaussianBlur(j, (0, 0), 1.2, dst=j)
        th = 0.5 * np.arctan2(2.0 * jxy[ys, xs], jxx[ys, xs] - jyy[ys, xs])
        del jxx, jyy, jxy
        ddx = np.cos(th).astype(np.float32)
        ddy = np.sin(th).astype(np.float32)
        del th
        cpx = lab[ys, xs]
        n = max(2, round(lado / 1400.0))

        def lado_de(signo):
            col = np.zeros_like(cpx)
            pos = np.zeros(len(ys), np.int32)
            ok = np.zeros(len(ys), bool)
            for paso in (1, 2, 3):   # el primer pixel plano hacia ese lado
                x2 = np.clip(np.rint(xs + signo * paso * n * ddx).astype(np.int32), 0, w - 1)
                y2 = np.clip(np.rint(ys + signo * paso * n * ddy).astype(np.int32), 0, h - 1)
                toma = (~ok) & ((~cerca[y2, x2]) | (paso == 3))
                col[toma] = lab[y2[toma], x2[toma]]
                pos[toma] = y2[toma] * w + x2[toma]
                ok |= toma
            return col, pos

        c1, i1 = lado_de(+1)
        c2, i2 = lado_de(-1)
        del lab, cerca, ddx, ddy
        avisar('analizar', 85)
        v = c2 - c1
        vv = (v * v).sum(axis=1)
        t = np.clip(((cpx - c1) * v).sum(axis=1) / np.maximum(vv, 1e-6), 0, 1)
        dist = np.linalg.norm(cpx - (c1 + t[:, None] * v), axis=1)
        contraste = np.sqrt(vv)
        fondo = 0.5 * (c1 + c2)
        dv = cpx - fondo
        dn = np.linalg.norm(dv, axis=1)
        del v, vv, c1, c2, cpx
        self.b_pos = (ys.astype(np.int32) * w + xs.astype(np.int32))
        self.b_i1, self.b_i2 = i1, i2
        self.b_lado1 = t < 0.5
        self.b_mezcla = (contraste > 8.0) & (dist < np.maximum(5.0, 0.22 * contraste))
        cresta = (contraste < 12.0) & (dn > 6.0)
        ic = np.nonzero(cresta)[0].astype(np.int32)
        self.c_idx = ic
        self.c_fondo = fondo[ic]
        self.c_dn = dn[ic]
        self.c_u = dv[ic] / np.maximum(dn[ic], 1e-6)[:, None]
        self.min_px = float(max(60.0, (lado / 150.0) ** 2))
        self.min_mota = float(max(10.0, (lado / 433.0) ** 2))
        avisar('analizar', 100)

    # -- 3: trazar --------------------------------------------------------------
    def _mapa(self, grupos):
        """grupos: [{ids:[finos], hex?, oculto?}] -> tabla fino->grupo, centros Lab."""
        K0 = len(self.pal)
        tabla = np.full(K0, -1, np.int32)
        centros = []
        for g, gr in enumerate(grupos):
            ids = [int(i) for i in gr.get('ids', []) if 0 <= int(i) < K0]
            if not ids:
                raise ValueError('Hay un grupo de colores vacio.')
            for i in ids:
                if tabla[i] != -1:
                    raise ValueError('Un color esta en dos grupos.')
                tabla[i] = g
            p = self.peso[ids]
            centros.append((self.pal[ids] * p[:, None]).sum(axis=0) / p.sum())
        centros = np.float32(centros)
        sueltos = np.nonzero(tabla == -1)[0]
        if len(sueltos):   # un fino sin grupo va al grupo mas parecido
            d = ((self.pal[sueltos][:, None, :] - centros[None, :, :]) ** 2).sum(axis=2)
            tabla[sueltos] = np.argmin(d, axis=1)
        return tabla, centros

    def _etiquetar(self, tabla, centros):
        h, w = self.h, self.w
        G = tabla[self.L0].astype(np.int16)
        plano = G.reshape(-1)
        l1 = plano[self.b_i1]
        l2 = plano[self.b_i2]
        mezcla = self.b_mezcla & (l1 != l2)
        nuevo = np.where(self.b_lado1, l1, l2)
        # lineas finas
        ic = self.c_idx
        cand = (~mezcla[ic]) & (l1[ic] == l2[ic])
        plano[self.b_pos[mezcla]] = nuevo[mezcla]
        if cand.any():
            sub = np.nonzero(cand)[0]
            icc = ic[sub]
            fondo = self.c_fondo[sub]
            u = self.c_u[sub]
            dn = self.c_dn[sub]
            mejor = np.full(len(sub), np.inf, np.float32)
            cual = np.full(len(sub), -1, np.int16)
            for k in range(len(centros)):
                vk = centros[k][None, :] - fondo
                proj = (vk * u).sum(axis=1)
                perp = np.linalg.norm(vk - proj[:, None] * u, axis=1)
                ok = (proj >= 0.8 * dn) & (perp < 0.3 * proj + 5.0) & (proj < mejor)
                mejor[ok] = proj[ok]
                cual[ok] = k
            hay = cual >= 0
            es_linea = hay & (dn >= 0.38 * mejor)
            plano[self.b_pos[icc[es_linea]]] = cual[es_linea]
            es_fondo = hay & ~es_linea
            plano[self.b_pos[icc[es_fondo]]] = l1[icc[es_fondo]]
        return G

    def _potrace(self, nombre, mask, turd):
        pbm = nombre + '.pbm'
        svg = nombre + '.svg'
        with open(os.path.join(self.tmp, pbm), 'wb') as f:
            f.write(b'P4\n%d %d\n' % (mask.shape[1], mask.shape[0]))
            f.write(np.packbits(mask, axis=1).tobytes())
        try:
            subprocess.run(
                [self.potrace, '-s', '-t', str(turd), '-a', '1.0', '-O', '0.2', '-u', '10', '-o', svg, pbm],
                cwd=self.tmp, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                stdin=subprocess.DEVNULL, creationflags=SIN_VENTANA)
            with open(os.path.join(self.tmp, svg), encoding='utf8') as f:
                txt = f.read()
        finally:
            for a in (pbm, svg):
                try:
                    os.remove(os.path.join(self.tmp, a))
                except OSError:
                    pass
        m = re.search(r'<g transform="([^"]+)"[^>]*>(.*)</g>', txt, re.S)
        return (m.group(1), m.group(2).strip()) if m else (None, '')

    def trazar(self, grupos, progreso=None):
        """-> { svg, grupos:[{hex, px}], colores }. El SVG lleva data-g="indice del
        grupo" en cada capa (la pantalla lo usa para elegir un color tocandolo)."""
        if not self.lista:
            raise ValueError('No hay ninguna imagen cargada.')
        if not os.path.exists(self.potrace):
            raise ValueError('Falta el trazador (potrace) en esta instalacion.')
        avisar = progreso or (lambda *_: None)
        K = len(grupos)
        if K < 1:
            raise ValueError('No hay colores.')
        tabla, centros = self._mapa(grupos)
        ocultos = [bool(g.get('oculto')) for g in grupos]
        hexs = [g['hex'] if hex_valido(g.get('hex')) else lab_a_hex(centros[i]) for i, g in enumerate(grupos)]
        clave = repr(([sorted(int(i) for i in g.get('ids', [])) for g in grupos], ocultos))
        if clave != self.clave_geo or self.capas is None:
            avisar('trazar', 0)
            G = self._etiquetar(tabla, centros)
            G = sacar_motas(G, K, self.min_mota)
            if self.opaco is not None:
                G[~self.opaco] = -1
            for g in range(K):
                if ocultos[g]:
                    G[G == g] = -1
            area = np.bincount(G[G >= 0].ravel(), minlength=K) if (G >= 0).any() else np.zeros(K, np.int64)
            orden = [g for g in sorted(range(K), key=lambda g: -int(area[g])) if area[g] > 0 and not ocultos[g]]
            puesto = np.full(K + 1, -1, np.int16)   # el ultimo casillero es el de -1
            for i, g in enumerate(orden):
                puesto[g] = i
            R = puesto[G]
            del G
            todo = bool((R >= 0).all())
            solape = max(2, round(self.lado / 1300.0))
            ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * solape + 1, 2 * solape + 1))
            turd = max(4, int((self.lado / 600.0) ** 2))
            hechas = [0]

            def capa(i):
                g = orden[i]
                propia = R == i
                if i == 0 and todo:
                    res = (g, None, None)
                else:
                    # un poquito POR DEBAJO de las capas de arriba, nunca sobre las de abajo
                    mask = propia | ((cv2.dilate(propia.astype(np.uint8), ker) > 0) & (R > i))
                    tr, paths = self._potrace('capa-%d' % i, mask, turd)
                    res = (g, tr, paths)
                hechas[0] += 1
                avisar('trazar', 100.0 * hechas[0] / max(1, len(orden)))
                return res

            with ThreadPoolExecutor(max_workers=min(6, max(1, (os.cpu_count() or 4) - 1))) as pool:
                self.capas = list(pool.map(capa, range(len(orden))))
            self.areas = [int(a) for a in area]
            self.clave_geo = clave
        self.hexs = hexs
        return {
            'svg': self._svg(True),
            'grupos': [{'hex': hexs[g], 'px': self.areas[g]} for g in range(K)],
            'colores': len(self.capas),
        }

    def _svg(self, con_grupo):
        """con_grupo: cada capa lleva data-g (para la pantalla). Sin eso es el
        archivo limpio que se guarda."""
        if self.capas is None or self.hexs is None:
            raise ValueError('Todavia no hay nada trazado.')
        partes = []
        for g, tr, paths in self.capas:
            marca = ' data-g="%d"' % g if con_grupo else ''
            if tr is None and paths is None:
                partes.append('<rect%s width="%d" height="%d" fill="%s"/>' % (marca, self.w, self.h, self.hexs[g]))
            elif tr and paths:
                partes.append('<g%s transform="%s" fill="%s" stroke="none">%s</g>' % (marca, tr, self.hexs[g], paths))
        return ('<svg xmlns="http://www.w3.org/2000/svg" width="%.2fmm" height="%.2fmm" viewBox="0 0 %d %d">\n%s\n</svg>\n'
                % (self.mm[0], self.mm[1], self.w, self.h, '\n'.join(partes)))

    # -- salidas ----------------------------------------------------------------
    def svg_limpio(self):
        return self._svg(False)

    def pdf_bytes(self):
        import fitz
        doc = fitz.open(stream=self.svg_limpio().encode('utf8'), filetype='svg')
        pdf = fitz.open('pdf', doc.convert_to_pdf())
        return pdf.tobytes(deflate=True, garbage=3)

    def png_bytes(self, lado=3000):
        import fitz
        doc = fitz.open(stream=self.svg_limpio().encode('utf8'), filetype='svg')
        page = doc[0]
        k = float(lado) / max(page.rect.width, page.rect.height)
        pm = page.get_pixmap(matrix=fitz.Matrix(k, k), alpha=True)
        return pm.tobytes('png')
