# -*- coding: utf-8 -*-
"""
Proceso de la herramienta "Vectorizar": queda abierto mientras la ventana esta
abierta y guarda la imagen analizada en memoria, asi unir o quitar colores solo
vuelve a trazar (no se analiza todo de nuevo).

Habla con la app (electron/vectorizar.cjs) por lineas de JSON:
  entra  (stdin)   {"id": 1, "cmd": "cargar", ...}
  sale   (stdout)  {"ev": "progreso", "id": 1, "etapa": "mejorar", "pct": 40.0}
                   {"id": 1, "ok": true, ...}   |   {"id": 1, "ok": false, "error": "..."}

Comandos:
  cargar   entrada, mejorar                 -> datos de la imagen + colores finos
  trazar   grupos[{ids, hex?, oculto?}]     -> svg + color y area de cada grupo
  guardar  tipo ('pdf'|'svg'), salida, mm   -> escribe el archivo (mm.w = ancho)
  hoja     pdf, png, lado, mm               -> escribe los dos (para la hoja en blanco)
  salir

Uso: python vectorize_worker.py <carpeta de herramientas> <carpeta temporal>
"""
import os
import sys
import json
import traceback

# El Python embebido (python311._pth) no agrega la carpeta del script a la
# busqueda de modulos: se agrega a mano para encontrar vectorize_engine.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def main():
    tools = sys.argv[1] if len(sys.argv) > 1 else ''
    tmp = sys.argv[2] if len(sys.argv) > 2 else '.'
    sal = sys.stdout
    try:
        sal.reconfigure(encoding='utf-8')
        sys.stdin.reconfigure(encoding='utf-8')
    except Exception:
        pass

    def decir(obj):
        sal.write(json.dumps(obj, ensure_ascii=True) + '\n')
        sal.flush()

    try:
        import vectorize_engine as motor
    except Exception as e:   # falta numpy / opencv en esta instalacion
        decir({'ev': 'fatal', 'error': 'No se pudo cargar el motor de vectorizado: %s' % e})
        return 1
    decir({'ev': 'listo'})
    ses = None
    for linea in sys.stdin:
        linea = linea.strip()
        if not linea:
            continue
        try:
            msg = json.loads(linea)
        except ValueError:
            continue
        mid = msg.get('id')
        cmd = msg.get('cmd')

        def progreso(etapa, pct, _id=mid):
            decir({'ev': 'progreso', 'id': _id, 'etapa': etapa, 'pct': round(float(pct), 1)})

        try:
            if cmd == 'salir':
                decir({'id': mid, 'ok': True})
                break
            if cmd == 'cargar':
                ses = motor.Sesion(tools=tools, tmp=tmp)
                res = ses.cargar(msg['entrada'], mejorar=bool(msg.get('mejorar', True)),
                                 mm=msg.get('mm'), progreso=progreso)
            elif ses is None:
                # Tambien pasa si el motor se reinicio: la imagen estaba en su memoria.
                raise ValueError('No hay ninguna imagen cargada: elegila de nuevo.')
            elif cmd == 'trazar':
                res = ses.trazar(msg.get('grupos') or [], progreso=progreso)
            elif cmd == 'guardar':
                ses.poner_mm(msg.get('mm'))
                if msg.get('tipo') == 'svg':
                    datos = ses.svg_limpio().encode('utf8')
                else:
                    datos = ses.pdf_bytes()
                with open(msg['salida'], 'wb') as f:
                    f.write(datos)
                res = {'bytes': len(datos), 'mm': {'w': ses.mm[0], 'h': ses.mm[1]}}
            elif cmd == 'hoja':
                ses.poner_mm(msg.get('mm'))
                with open(msg['pdf'], 'wb') as f:
                    f.write(ses.pdf_bytes())
                with open(msg['png'], 'wb') as f:
                    f.write(ses.png_bytes(int(msg.get('lado') or 3000)))
                res = {'mm': {'w': ses.mm[0], 'h': ses.mm[1]}}
            else:
                raise ValueError('Comando desconocido: %s' % cmd)
            res = dict(res)
            res.update({'id': mid, 'ok': True})
            decir(res)
        except MemoryError:
            decir({'id': mid, 'ok': False, 'error': 'La imagen es demasiado grande para la memoria de esta PC.'})
        except Exception as e:
            sys.stderr.write(traceback.format_exc())
            sys.stderr.flush()
            decir({'id': mid, 'ok': False, 'error': str(e) or e.__class__.__name__})
    return 0


if __name__ == '__main__':
    sys.exit(main())
