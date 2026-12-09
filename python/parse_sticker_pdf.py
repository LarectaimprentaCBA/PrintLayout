"""
PDF de stickers del cliente (varias hojas, cada una con sus stickers).

Por cada hoja devuelve su tamano y las LINEAS DE CORTE que dibujo el cliente,
si las hay: contornos de SOLO TRAZO (sin relleno), todos del mismo color y
grosor, repetidos (uno por sticker). El arte (dibujos con relleno, imagenes,
texto) no se toca.

Uso:  parse_sticker_pdf.py <pdf>
Salida (JSON): { ok, pages: [ { widthMm, heightMm, cortes: [[[x,y],...]], trazo: {color, anchoPt} | null } ] }
Coordenadas en mm, origen arriba a la izquierda (igual que parse_template.py).
"""

import json
import os
import sys

import fitz

# El Python que trae la app no suma sola la carpeta del script a la busqueda.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from parse_template import _drawing_a_polilineas, pt_to_mm

LADO_MIN_MM = 8.0     # un contorno de corte mide al menos esto de cada lado
MAX_PAGINAS = 60


def _es_cerrada(poli, tol=0.3):
    if len(poli) < 4:
        return False
    return abs(poli[0][0] - poli[-1][0]) <= tol and abs(poli[0][1] - poli[-1][1]) <= tol


def _caja(poli):
    xs = [p[0] for p in poli]
    ys = [p[1] for p in poli]
    return min(xs), min(ys), max(xs), max(ys)


def cortes_del_cliente(page):
    """Devuelve (cortes, trazo). cortes = [] si la hoja no trae lineas de corte."""
    grupos = {}
    for d in page.get_drawings():
        if d.get("color") is None or d.get("fill") is not None:
            continue  # solo trazo, sin relleno
        r = d.get("rect")
        if r is None or pt_to_mm(r.width) < LADO_MIN_MM or pt_to_mm(r.height) < LADO_MIN_MM:
            continue
        clave = (tuple(round(float(x), 2) for x in d["color"]), round(float(d.get("width") or 0), 2))
        grupos.setdefault(clave, []).append(d)
    if not grupos:
        return [], None
    # El grupo con mas contornos es la linea de corte.
    clave, dibujos = max(grupos.items(), key=lambda kv: len(kv[1]))
    cortes = []
    for d in dibujos:
        for poli in _drawing_a_polilineas(d):
            if len(poli) < 3:
                continue
            x0, y0, x1, y1 = _caja(poli)
            if (x1 - x0) < LADO_MIN_MM or (y1 - y0) < LADO_MIN_MM:
                continue
            if not _es_cerrada(poli):
                # Un contorno casi cerrado se cierra; una linea suelta no es un corte.
                d0 = abs(poli[0][0] - poli[-1][0]) + abs(poli[0][1] - poli[-1][1])
                if d0 > 2.0:
                    continue
                poli = poli + [poli[0]]
            cortes.append([[round(p[0], 3), round(p[1], 3)] for p in poli])
    if not cortes:
        return [], None
    return cortes, {"color": list(clave[0]), "anchoPt": clave[1]}


def parse(pdf_path):
    doc = fitz.open(pdf_path)
    try:
        n = doc.page_count
        if n < 1:
            return {"ok": False, "error": "El PDF no tiene hojas."}
        if n > MAX_PAGINAS:
            return {"ok": False, "error": "El PDF tiene %d hojas; el maximo es %d." % (n, MAX_PAGINAS)}
        pages = []
        for page in doc:
            if page.rotation:
                # Las cuentas de lugar asumen la pagina derecha; la gira el propio PDF.
                page.remove_rotation()
            cortes, trazo = cortes_del_cliente(page)
            pages.append({
                "widthMm": round(pt_to_mm(page.rect.width), 3),
                "heightMm": round(pt_to_mm(page.rect.height), 3),
                "cortes": cortes,
                "trazo": trazo,
            })
        return {"ok": True, "pages": pages}
    finally:
        doc.close()


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "uso: parse_sticker_pdf.py <pdf>"}))
        sys.exit(2)
    try:
        print(json.dumps(parse(sys.argv[1])))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(e)}))


if __name__ == "__main__":
    main()
