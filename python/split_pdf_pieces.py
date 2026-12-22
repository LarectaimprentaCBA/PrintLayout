"""
Encuentra las PIEZAS de un PDF "armado" (por ejemplo una hoja de Corel o de
Canva con 4 tarjetas): cada grupo de cosas que se tocan (foto + texto encima +
fondo de la tarjeta) es una pieza. Lo usa la hoja en blanco para traer cada
tarjeta suelta, en su lugar y a su medida.

Cómo:
  1. Recorre el dibujo de la página con un "dispositivo" propio de MuPDF que
     anota el recuadro de cada cosa que se pinta (fotos, formas, textos,
     degradados) RECORTADO por los recortes activos. Sin esto una foto metida en
     un marco (PowerClip de Corel, recortes de Canva) cuenta entera y se mete en
     las tarjetas vecinas.
  2. El fondo de la hoja (una forma que tapa más del 60 % de la página) no
     cuenta: es el papel.
  3. Une las cosas que se ENCIMAN (no las que apenas se tocan: dos tarjetas
     pegadas borde con borde siguen siendo dos).
  4. Descarta lo finito (marcas de corte, líneas sueltas).
  5. Si todo quedó en UNA sola pieza y esa pieza es un recuadro con cosas
     adentro (el "recuadro blanco" de Corel más chico que la hoja), saca el
     recuadro y prueba de nuevo.

No dibuja nada: solo devuelve dónde está cada pieza (fracciones de la página
tal como se ve, con su giro, y mm). Las imágenes las dibuja la app con pdf.js,
igual que la página entera, para que los colores sean los mismos.

Uso:
  python split_pdf_pieces.py <pdf_path>

Salida JSON por stdout:
  { "ok": true, "pageCount": N, "pages": [ { "pageIndex": 1, "widthMm", "heightMm",
      "pieces": [ { "x", "y", "w", "h",          (fracciones 0..1)
                    "mm": { "x", "y", "w", "h" } } ] } ] }
  En error: { "ok": false, "error": "..." }
"""
import json
import sys
import traceback

import pymupdf as fitz
from pymupdf import mupdf

PT_TO_MM = 25.4 / 72.0
BG_FRAC = 0.60          # una forma que tapa más que esto de la página = fondo
OVERLAP_PT = 0.5        # cuánto se tienen que encimar dos cosas para ir juntas
MIN_SIDE_MM = 2.0       # piezas más finitas que esto se descartan (marcas)
MIN_AREA_MM2 = 20.0     # y más chicas que esto también
MAX_OPS = 400000        # una página con más cosas que esto no se separa
MAX_PAGES = 50
INF = 1e30


def _r(rr):
    return (rr.x0, rr.y0, rr.x1, rr.y1)


def _inter(a, b):
    return (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))


def _vacio(r):
    return not (r[2] > r[0] and r[3] > r[1])


def _area(r):
    return 0.0 if _vacio(r) else (r[2] - r[0]) * (r[3] - r[1])


class Demasiado(Exception):
    pass


MAX_TRAMOS = 3000   # una forma con más partes que esto cuenta entera (un dibujo complejo)


class _Tramos(mupdf.FzPathWalker2):
    """Recuadro de cada parte suelta de una forma (cada "moveto" empieza otra).
    Así las marcas de corte dibujadas como UNA sola forma (típico de Corel)
    siguen siendo rayitas finas, y no un recuadro del tamaño de la hoja."""

    # En un trazo ABIERTO (una L de marca de corte, una raya) cuenta cada tramo
    # por separado: si no, una L de 10 mm parece un cuadrado de 10x10. En una
    # forma CERRADA (el marco de una tarjeta) cuenta el recuadro entero, para que
    # lo de adentro quede junto con el marco.

    def __init__(self, m, abiertos_por_tramo):
        super().__init__()
        self.use_virtual_moveto()
        self.use_virtual_lineto()
        self.use_virtual_curveto()
        self.use_virtual_closepath()
        self.m = m
        self.por_tramo = abiertos_por_tramo
        self.cajas = []
        self.cur = None       # recuadro de la parte actual
        self.tramos = []      # recuadro de cada tramo de la parte actual
        self.inicio = None
        self.ult = None
        self.cerrada = False

    def _t(self, x, y):
        a, b, c, d, e, f = self.m
        return (a * x + c * y + e, b * x + d * y + f)

    def _sumar(self, pts):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        caja = [min(xs), min(ys), max(xs), max(ys)]
        k = self.cur
        if k is None:
            self.cur = list(caja)
        else:
            if caja[0] < k[0]: k[0] = caja[0]
            if caja[1] < k[1]: k[1] = caja[1]
            if caja[2] > k[2]: k[2] = caja[2]
            if caja[3] > k[3]: k[3] = caja[3]
        if self.por_tramo:
            self.tramos.append(caja)

    def _cerrar_parte(self):
        if self.cur is None:
            return
        vuelve = self.inicio is not None and self.ult is not None \
            and abs(self.inicio[0] - self.ult[0]) < 0.01 and abs(self.inicio[1] - self.ult[1]) < 0.01
        if self.por_tramo and not (self.cerrada or vuelve) and self.tramos:
            self.cajas.extend(self.tramos)
        else:
            self.cajas.append(self.cur)
        self.cur = None
        self.tramos = []
        self.cerrada = False

    def moveto(self, ctx, x, y):
        self._cerrar_parte()
        p = self._t(x, y)
        self.inicio = self.ult = p
        self.cur = [p[0], p[1], p[0], p[1]]

    def lineto(self, ctx, x, y):
        p = self._t(x, y)
        self._sumar([self.ult or p, p])
        self.ult = p

    def curveto(self, ctx, x1, y1, x2, y2, x3, y3):
        p1, p2, p3 = self._t(x1, y1), self._t(x2, y2), self._t(x3, y3)
        self._sumar([self.ult or p1, p1, p2, p3])
        self.ult = p3

    def closepath(self, ctx):
        self.cerrada = True
        self.ult = self.inicio


def _partes(path, ctm, ancho, abiertos_por_tramo=False):
    """Recuadros de las partes sueltas de la forma (con el grosor del trazo)."""
    try:
        m = (ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f)
        w = _Tramos(m, abiertos_por_tramo)
        mupdf.fz_walk_path(mupdf.FzPath(mupdf.ll_fz_keep_path(path)), w, w.m_internal)
        w._cerrar_parte()
        if not w.cajas or len(w.cajas) > MAX_TRAMOS:
            return None
        if len(w.cajas) == 1 and not abiertos_por_tramo:
            return None  # una sola parte: vale el recuadro de MuPDF (más exacto)
        esc = abs(m[0] * m[3] - m[1] * m[2]) ** 0.5
        h = (ancho or 0.0) * esc / 2.0
        return [(k[0] - h, k[1] - h, k[2] + h, k[3] + h) for k in w.cajas]
    except Exception:
        return None


class Piezas(mupdf.FzDevice2):
    """Anota (tipo, recuadro visible) de cada cosa pintada."""

    def __init__(self, pagina):
        super().__init__()
        self.out = []
        self.pila = [pagina]   # recortes activos (el de arriba manda)
        self.mascara = 0       # dentro de una máscara no se anota (no se ve)
        self.trama = 0         # dentro de una trama (pattern) tampoco
        self._area_mascara = []
        for nombre in (
            'fill_path', 'stroke_path', 'clip_path', 'clip_stroke_path',
            'fill_text', 'stroke_text', 'clip_text', 'clip_stroke_text',
            'fill_shade', 'fill_image', 'fill_image_mask', 'clip_image_mask',
            'pop_clip', 'begin_mask', 'end_mask', 'begin_tile', 'end_tile',
        ):
            getattr(self, 'use_virtual_' + nombre)()

    # -- anotar / recortes --
    def _anotar(self, tipo, rr):
        if self.mascara or self.trama:
            return
        r = _inter(_r(rr), self.pila[-1])
        if _vacio(r):
            return
        self.out.append((tipo, r))
        if len(self.out) > MAX_OPS:
            raise Demasiado()

    def _recortar(self, rr):
        self.pila.append(_inter(_r(rr), self.pila[-1]))

    def _anotar_caja(self, tipo, r):
        if self.mascara or self.trama:
            return
        r = _inter(r, self.pila[-1])
        if _vacio(r):
            return
        self.out.append((tipo, r))
        if len(self.out) > MAX_OPS:
            raise Demasiado()

    def fill_path(self, ctx, path, even_odd, ctm, cs, color, alpha, cp):
        if self.mascara or self.trama:
            return
        partes = _partes(path, ctm, 0.0)
        if partes is None:
            self._anotar('f', mupdf.ll_fz_bound_path(path, None, ctm))
        else:
            for r in partes:
                self._anotar_caja('f', r)

    def stroke_path(self, ctx, path, stroke, ctm, cs, color, alpha, cp):
        if self.mascara or self.trama:
            return
        try:
            ancho = float(stroke.linewidth)
        except Exception:
            ancho = 0.0
        partes = _partes(path, ctm, ancho, abiertos_por_tramo=True)
        if partes is None:
            self._anotar('s', mupdf.ll_fz_bound_path(path, stroke, ctm))
        else:
            for r in partes:
                self._anotar_caja('s', r)

    def clip_path(self, ctx, path, even_odd, ctm, scissor):
        self._recortar(mupdf.ll_fz_bound_path(path, None, ctm))

    def clip_stroke_path(self, ctx, path, stroke, ctm, scissor):
        self._recortar(mupdf.ll_fz_bound_path(path, stroke, ctm))

    def fill_text(self, ctx, text, ctm, cs, color, alpha, cp):
        self._anotar('t', mupdf.ll_fz_bound_text(text, None, ctm))

    def stroke_text(self, ctx, text, stroke, ctm, cs, color, alpha, cp):
        self._anotar('t', mupdf.ll_fz_bound_text(text, stroke, ctm))

    def clip_text(self, ctx, text, ctm, scissor):
        self._recortar(mupdf.ll_fz_bound_text(text, None, ctm))

    def clip_stroke_text(self, ctx, text, stroke, ctm, scissor):
        self._recortar(mupdf.ll_fz_bound_text(text, stroke, ctm))

    def fill_shade(self, ctx, shade, ctm, alpha, cp):
        self._anotar('d', mupdf.ll_fz_bound_shade(shade, ctm))

    def fill_image(self, ctx, image, ctm, alpha, cp):
        self._anotar('i', mupdf.ll_fz_transform_rect(mupdf.fz_unit_rect, ctm))

    def fill_image_mask(self, ctx, image, ctm, cs, color, alpha, cp):
        self._anotar('i', mupdf.ll_fz_transform_rect(mupdf.fz_unit_rect, ctm))

    def clip_image_mask(self, ctx, image, ctm, scissor):
        self._recortar(mupdf.ll_fz_transform_rect(mupdf.fz_unit_rect, ctm))

    def pop_clip(self, ctx):
        if len(self.pila) > 1:
            self.pila.pop()

    def begin_mask(self, ctx, area, luminosity, cs, color, cp):
        self.mascara += 1
        self._area_mascara.append(_r(area))

    def end_mask(self, ctx, *args):
        self.mascara = max(0, self.mascara - 1)
        area = self._area_mascara.pop() if self._area_mascara else (-INF, -INF, INF, INF)
        # La máscara queda como un recorte hasta su pop_clip.
        self.pila.append(_inter(area, self.pila[-1]))

    def begin_tile(self, ctx, area, view, xstep, ystep, ctm, id, *args):
        # Una forma rellena con trama: lo que se ve es el recorte de la forma.
        if not self.trama and not self.mascara:
            r = self.pila[-1]
            if not _vacio(r):
                self.out.append(('f', r))
        self.trama += 1
        return 0

    def end_tile(self, ctx):
        self.trama = max(0, self.trama - 1)


def objetos_de(page):
    """[(tipo, (x0,y0,x1,y1))] en puntos, página SIN girar."""
    rect = page.rect
    dev = Piezas((rect.x0 - 1, rect.y0 - 1, rect.x1 + 1, rect.y1 + 1))
    mupdf.fz_run_page(page.this, dev, mupdf.FzMatrix(), mupdf.FzCookie())
    mupdf.fz_close_device(dev)
    hoja = (rect.x0, rect.y0, rect.x1, rect.y1)
    out = []
    for tipo, r in dev.out:
        r = _inter(r, hoja)
        if not _vacio(r):
            out.append((tipo, r))
    return out


def _fina(r):
    return min(r[2] - r[0], r[3] - r[1]) < THIN_PT


def _se_enciman(a, b):
    # Dos rayas finas que se cruzan (las dos patas de una marca de corte en L)
    # no forman una pieza: si no, cada L sería un cuadrado de 10x10 mm.
    if _fina(a) and _fina(b):
        return False
    return (min(a[2], b[2]) - max(a[0], b[0])) > OVERLAP_PT and (min(a[3], b[3]) - max(a[1], b[1])) > OVERLAP_PT


NEAR_PT = 1.5 / PT_TO_MM       # cosas chicas a menos de esto van juntas (letras de una palabra)
SMALL_PT = 30.0 / PT_TO_MM      # "chica" = su lado largo mide menos que esto
THIN_PT = 1.5 / PT_TO_MM        # lo finito (marcas de corte) nunca se pega por cercanía


def _cerca(a, b):
    """Dos cosas chicas casi pegadas (las letras de una palabra, un ícono y su
    texto). Las tarjetas grandes pegadas borde con borde NO: siguen siendo dos."""
    gap = max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3])
    if gap > NEAR_PT:
        return False
    if _fina(a) or _fina(b):
        return False
    largo = min(max(a[2] - a[0], a[3] - a[1]), max(b[2] - b[0], b[3] - b[1]))
    return largo < SMALL_PT


def _unir(rects, pred, margen):
    """Union-find barriendo de izquierda a derecha. → [[índices], ...]"""
    n = len(rects)
    padre = list(range(n))

    def raiz(x):
        while padre[x] != x:
            padre[x] = padre[padre[x]]
            x = padre[x]
        return x

    orden = sorted(range(n), key=lambda i: rects[i][0])
    activos = []
    for i in orden:
        r = rects[i]
        activos = [j for j in activos if rects[j][2] + margen > r[0]]
        for j in activos:
            if pred(r, rects[j]):
                a, b = raiz(i), raiz(j)
                if a != b:
                    padre[a] = b
        activos.append(i)
    grupos = {}
    for i in range(n):
        grupos.setdefault(raiz(i), []).append(i)
    return list(grupos.values())


def _caja(rects, idx):
    return (min(rects[i][0] for i in idx), min(rects[i][1] for i in idx),
            max(rects[i][2] for i in idx), max(rects[i][3] for i in idx))


def agrupar(rects):
    """Une lo que se encima. Devuelve [(recuadro, [índices])]."""
    lista = [(_caja(rects, g), g) for g in _unir(rects, _se_enciman, 0.0)]
    # Después, entre grupos: los que se enciman (formas en L: si no, al dibujar
    # uno se vería un pedazo del otro) y los chicos casi pegados. Hasta que no
    # cambie más.
    pred = lambda a, b: _se_enciman(a, b) or _cerca(a, b)
    while True:
        cajas = [c for c, _ in lista]
        grupos = _unir(cajas, pred, NEAR_PT)
        if len(grupos) == len(lista):
            return lista
        lista = [(_caja(cajas, g), [m for k in g for m in lista[k][1]]) for g in grupos]


def _sirve(caja):
    w = (caja[2] - caja[0]) * PT_TO_MM
    h = (caja[3] - caja[1]) * PT_TO_MM
    return min(w, h) >= MIN_SIDE_MM and w * h >= MIN_AREA_MM2


def piezas_de(objs, area_hoja):
    # 2. El fondo de la hoja no cuenta.
    usar = [o for o in objs if not (o[0] in ('f', 'd') and _area(o[1]) >= BG_FRAC * area_hoja)]
    sacados = 0
    while True:
        grupos = agrupar([o[1] for o in usar])
        buenos = [g for g in grupos if _sirve(g[0])]
        if len(buenos) != 1 or sacados >= 3:
            return [g[0] for g in buenos]
        # 5. Una sola pieza: ¿es un recuadro con cosas adentro?
        caja, miembros = buenos[0]
        area_caja = _area(caja)
        cand = [i for i in miembros if usar[i][0] in ('f', 'd', 's') and _area(usar[i][1]) >= 0.5 * area_caja]
        if not cand:
            return [caja]
        grande = usar[max(cand, key=lambda i: _area(usar[i][1]))][1]
        # Se va el recuadro entero: su relleno Y su borde (son dos cosas pintadas
        # con casi el mismo recuadro).
        tol = 2.0
        igual = lambda r: all(abs(r[k] - grande[k]) <= tol for k in range(4))
        de_la_caja = set(miembros)
        prueba = [o for k, o in enumerate(usar) if not (k in de_la_caja and o[0] in ('f', 'd', 's') and igual(o[1]))]
        g2 = [g for g in agrupar([o[1] for o in prueba]) if _sirve(g[0])]
        if len(g2) < 2:
            return [caja]
        usar = prueba
        sacados += 1


def ordenar(cajas):
    """Por filas (de arriba a abajo) y en cada fila de izquierda a derecha."""
    if not cajas:
        return cajas
    altos = sorted(c[3] - c[1] for c in cajas)
    banda = max(1.0, altos[len(altos) // 2] * 0.5)
    return sorted(cajas, key=lambda c: (round(c[1] / banda), c[0]))


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Uso: split_pdf_pieces.py <pdf>"}))
        return 0
    try:
        doc = fitz.open(sys.argv[1])
    except Exception as e:
        print(json.dumps({"ok": False, "error": f"No se pudo abrir el PDF: {e}"}))
        return 0
    try:
        paginas = []
        for pno in range(min(doc.page_count, MAX_PAGES)):
            page = doc[pno]
            giro = page.rotation
            if giro:
                page.set_rotation(0)
            sin_leer = False
            try:
                objs = objetos_de(page)
                hoja = page.rect
                cajas = piezas_de(objs, hoja.width * hoja.height)
            except Demasiado:
                cajas = []
                sin_leer = True
            finally:
                if giro:
                    page.set_rotation(giro)
            # A la página como se ve (con su giro), como la dibuja pdf.js.
            m = page.rotation_matrix
            vista = page.rect
            W, H = vista.width, vista.height
            piezas = []
            for c in cajas:
                rr = fitz.Rect(c) * m
                rr.normalize()
                piezas.append((rr.x0, rr.y0, rr.x1, rr.y1))
            piezas = ordenar(piezas)
            paginas.append({
                "pageIndex": pno + 1,
                "unread": sin_leer,   # demasiado compleja: no se buscaron piezas
                "widthMm": round(W * PT_TO_MM, 3),
                "heightMm": round(H * PT_TO_MM, 3),
                "pieces": [{
                    "x": p[0] / W, "y": p[1] / H, "w": (p[2] - p[0]) / W, "h": (p[3] - p[1]) / H,
                    "mm": {
                        "x": round(p[0] * PT_TO_MM, 3), "y": round(p[1] * PT_TO_MM, 3),
                        "w": round((p[2] - p[0]) * PT_TO_MM, 3), "h": round((p[3] - p[1]) * PT_TO_MM, 3),
                    },
                } for p in piezas],
            })
        print(json.dumps({"ok": True, "pageCount": doc.page_count, "pages": paginas}))
        return 0
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e), "trace": traceback.format_exc()}))
        return 0
    finally:
        try:
            doc.close()
        except Exception:
            pass


if __name__ == "__main__":
    sys.exit(main())
