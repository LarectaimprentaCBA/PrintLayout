"""PDFs de prueba para split_pdf_pieces.py (los arma de cero, sin archivos reales).

Uso: python make_piezas_pdfs.py <carpeta_salida>
"""
import os
import sys

import pymupdf as fitz

MM = 72 / 25.4
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)


def R(x, y, w, h):
    return fitz.Rect(x * MM, y * MM, (x + w) * MM, (y + h) * MM)


def foto(w=300, h=200, tono=90):
    pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, w, h), False)
    pix.clear_with(tono)
    for x in range(0, w, 7):
        for y in range(h):
            pix.set_pixel(x, y, (200, (x * 3) % 256, (y * 5) % 256))
    return pix


def fuente_foto(wmm=300, hmm=200):
    """Un PDF de una página con una foto: para meterla RECORTADA (show_pdf_page con clip)."""
    src = fitz.open()
    p = src.new_page(width=wmm * MM, height=hmm * MM)
    p.insert_image(p.rect, pixmap=foto())
    return src


def marcas(page, cajas):
    for c in cajas:
        for (x, y) in ((c.x0, c.y0), (c.x1, c.y0), (c.x0, c.y1), (c.x1, c.y1)):
            page.draw_line((x, y - 8 * MM), (x, y - 3 * MM), width=0.25)
            page.draw_line((x - 8 * MM, y), (x - 3 * MM, y), width=0.25)


# A. Corel: hoja con recuadro blanco, 4 tarjetas 90x55 con la foto en PowerClip
# (la foto es más grande que la tarjeta), texto blanco encima y una leyenda debajo
# de la foto, dentro del fondo blanco de la tarjeta. Marcas de corte afuera.
doc = fitz.open()
page = doc.new_page(width=210 * MM, height=297 * MM)
page.draw_rect(page.rect, color=None, fill=(1, 1, 1))
src = fuente_foto()
cajas = []
for i, (x, y) in enumerate([(12, 20), (108, 20), (12, 90), (108, 90)]):
    card = R(x, y, 90, 55)
    cajas.append(card)
    page.draw_rect(card, color=None, fill=(1, 1, 1))  # fondo blanco de la tarjeta
    page.show_pdf_page(R(x, y, 90, 40), src, 0, clip=R(60, 40, 90 * 2, 40 * 2))
    page.insert_text((card.x0 + 4 * MM, card.y0 + 12 * MM), f"Tarjeta {i + 1}", fontsize=18, color=(1, 1, 1))
    page.insert_text((card.x0 + 4 * MM, card.y0 + 50 * MM), "www.ejemplo.com", fontsize=9)
marcas(page, cajas)
doc.save(os.path.join(OUT, "a_corel.pdf"))

# B. Tarjetas pegadas borde con borde (sin separación), 2 x 5 de 85x55, cada una
# una foto que llena la tarjeta.
doc = fitz.open()
page = doc.new_page(width=320 * MM, height=450 * MM)
for f in range(5):
    for c in range(2):
        r = R(75 + c * 85, 50 + f * 55, 85, 55)
        page.insert_image(r, pixmap=foto(170, 110, 40 + f * 30 + c * 10), keep_proportion=False)
doc.save(os.path.join(OUT, "b_pegadas.pdf"))

# C. Recuadro blanco MÁS CHICO que la hoja (A4 adentro de una SRA3), con 4
# tarjetas adentro.
doc = fitz.open()
page = doc.new_page(width=320 * MM, height=450 * MM)
page.draw_rect(R(55, 76, 210, 297), color=(0, 0, 0), fill=(1, 1, 1), width=0.3)
for (x, y) in [(65, 90), (165, 90), (65, 160), (165, 160)]:
    page.insert_image(R(x, y, 90, 55), pixmap=foto(180, 110), keep_proportion=False)
doc.save(os.path.join(OUT, "c_recuadro.pdf"))

# D. Canva: fondo de la página de color, 4 tarjetas = rectángulo de color +
# foto recortada en círculo + texto.
doc = fitz.open()
page = doc.new_page(width=210 * MM, height=297 * MM)
page.draw_rect(page.rect, color=None, fill=(0.98, 0.85, 0.9))
for i, (x, y) in enumerate([(10, 10), (110, 10), (10, 160), (110, 160)]):
    card = R(x, y, 90, 120)
    page.draw_rect(card, color=None, fill=(0.2, 0.3, 0.6), radius=0.05)
    # foto recortada por un círculo (clip no rectangular, pero el recuadro es su círculo)
    page.show_pdf_page(R(x + 20, y + 10, 50, 50), src, 0, clip=R(100, 50, 50, 50))
    page.insert_text((card.x0 + 10 * MM, card.y0 + 80 * MM), "Feliz cumple", fontsize=16, color=(1, 1, 1))
doc.save(os.path.join(OUT, "d_canva.pdf"))

# E. Un póster: foto a sangre (toda la hoja) y texto encima -> UNA pieza.
doc = fitz.open()
page = doc.new_page(width=210 * MM, height=297 * MM)
page.insert_image(page.rect, pixmap=foto(420, 594), keep_proportion=False)
page.insert_text((20 * MM, 40 * MM), "POSTER", fontsize=40, color=(1, 1, 1))
page.insert_text((20 * MM, 250 * MM), "Sabado 20 hs", fontsize=20, color=(1, 1, 1))
doc.save(os.path.join(OUT, "e_poster.pdf"))

# F. Página girada 90° (/Rotate): 2 tarjetas.
doc = fitz.open()
page = doc.new_page(width=210 * MM, height=297 * MM)
page.insert_image(R(20, 30, 80, 50), pixmap=foto(160, 100), keep_proportion=False)
page.insert_image(R(20, 150, 80, 50), pixmap=foto(160, 100, 160), keep_proportion=False)
page.set_rotation(90)
doc.save(os.path.join(OUT, "f_girada.pdf"))

# G. Página vacía (solo el fondo blanco).
doc = fitz.open()
page = doc.new_page(width=210 * MM, height=297 * MM)
page.draw_rect(page.rect, color=None, fill=(1, 1, 1))
doc.save(os.path.join(OUT, "g_vacia.pdf"))

# H. Dos páginas, 2 tarjetas cada una (la 2da con 3).
doc = fitz.open()
for n in (2, 3):
    page = doc.new_page(width=210 * MM, height=297 * MM)
    for k in range(n):
        page.insert_image(R(20, 20 + k * 70, 100, 60), pixmap=foto(200, 120), keep_proportion=False)
doc.save(os.path.join(OUT, "h_dos_paginas.pdf"))

# I. Corel: las marcas de corte en L dibujadas como UNA sola forma (todas
# juntas), y 2 tarjetas con un MARCO fino (sin relleno) alrededor de la foto, con
# 5 mm de aire entre el marco y la foto.
doc = fitz.open()
page = doc.new_page(width=210 * MM, height=297 * MM)
sh = page.new_shape()
for (x, y, sx, sy) in ((10, 10, 1, 1), (200, 10, -1, 1), (10, 287, 1, -1), (200, 287, -1, -1)):
    sh.draw_polyline([fitz.Point((x + 10 * sx) * MM, y * MM), fitz.Point(x * MM, y * MM), fitz.Point(x * MM, (y + 10 * sy) * MM)])
sh.finish(color=(0, 0, 0), width=1.42, closePath=False)  # 0,5 mm, como el PDF real
sh.commit()
for (x, y) in ((30, 40), (30, 120)):
    page.draw_rect(R(x, y, 100, 60), color=(0.2, 0.2, 0.2), width=0.6)          # marco
    page.insert_image(R(x + 5, y + 5, 90, 50), pixmap=foto(180, 100), keep_proportion=False)
doc.save(os.path.join(OUT, "i_marcas_y_marco.pdf"))

print("ok")
