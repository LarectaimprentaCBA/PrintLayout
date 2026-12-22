"""
Destraba un PDF protegido con contraseña de DUEÑO (se abre sin pedir clave,
pero trae restricciones: "no imprimir", "no copiar", "no modificar"). Esos PDF
se ven bien, pero la librería que arma las hojas (pdf-lib) no los puede usar:
la hoja saldría sin el diseño. Acá se guarda una COPIA igual, sin la
protección (MuPDF ya la tiene abierta: no hace falta ninguna clave).

Si el PDF pide clave para ABRIRSE (contraseña de usuario) no se toca: se avisa.
El PDF del cliente no se cambia nunca: se escribe en <salida>.

Uso:
  python unlock_pdf.py <pdf_entrada> <pdf_salida>

Salida JSON por stdout:
  { "ok": true, "unlocked": true }        -> <pdf_salida> es la copia destrabada
  { "ok": true, "unlocked": false }       -> no estaba protegido (no se escribe nada)
  { "ok": false, "code": "NEEDS_PASSWORD", "error": "..." }
  { "ok": false, "error": "..." }
"""
import json
import sys
import traceback

import pymupdf as fitz


def main(argv):
    if len(argv) < 3:
        return {"ok": False, "error": "Uso: unlock_pdf.py <entrada> <salida>"}
    entrada, salida = argv[1], argv[2]
    doc = fitz.open(entrada)
    try:
        if doc.needs_pass:
            return {
                "ok": False,
                "code": "NEEDS_PASSWORD",
                "error": "El PDF pide contraseña para abrirse.",
            }
        cifrado = (doc.metadata or {}).get("encryption")
        if not cifrado:
            return {"ok": True, "unlocked": False}
        # Mismo contenido, sin cifrar: los objetos se escriben tal cual, ya
        # descifrados (no se recomprime ni se cambia nada del diseño).
        doc.save(salida, encryption=fitz.PDF_ENCRYPT_NONE)
        return {"ok": True, "unlocked": True, "encryption": cifrado, "pageCount": doc.page_count}
    finally:
        doc.close()


if __name__ == "__main__":
    try:
        res = main(sys.argv)
    except Exception as err:  # noqa: BLE001
        res = {"ok": False, "error": str(err), "trace": traceback.format_exc()}
    sys.stdout.write(json.dumps(res))
    sys.stdout.flush()
