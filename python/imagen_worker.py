# -*- coding: utf-8 -*-
"""
Proceso de las herramientas "Mejorar imagen" y "Quitar fondo": queda abierto
mientras la ventana esta abierta y guarda en memoria lo ya calculado (la imagen
agrandada, el recorte del modelo), asi cambiar una opcion no repite todo.

Habla con la app (electron/imagenIA.cjs) por lineas de JSON, igual que
vectorize_worker.py:
  entra  (stdin)   {"id": 1, "cmd": "procesar", ...}
  sale   (stdout)  {"ev": "progreso", "id": 1, "etapa": "mejorar", "pct": 40.0}
                   {"id": 1, "ok": true, ...}
                   {"id": 1, "ok": false, "error": "...", "codigo": "sin-placa"}

Comandos:
  cargar    entrada                         -> tamano, si el fondo es liso, etc.
  procesar  op, modelo, vista, lado         -> aplica op y escribe la vista (PNG achicado)
            op = { mejorar: null|'dibujo'|'foto', escala: 2|4,
                   fondo: null|'ia'|'liso', tolerancia, huecos }
  guardar   tipo ('png'|'jpg'), salida      -> escribe el resultado a tamano completo
  salir

Uso: python imagen_worker.py <carpeta de herramientas> <carpeta temporal>
"""
import os
import sys
import json
import traceback

# El Python embebido (python311._pth) no agrega la carpeta del script a la
# busqueda de modulos: se agrega a mano para encontrar los motores.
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
        import imagen_engine as motor
    except Exception as e:   # falta numpy / opencv en esta instalacion
        decir({'ev': 'fatal', 'error': 'No se pudo cargar el motor de imagenes: %s' % e})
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
                res = ses.cargar(msg['entrada'])
            elif ses is None:
                # Tambien pasa si el motor se reinicio: la imagen estaba en su memoria.
                raise ValueError('No hay ninguna imagen cargada: elegila de nuevo.')
            elif cmd == 'procesar':
                if msg.get('modelo'):
                    ses.modelo_fondo = msg['modelo']
                res = ses.procesar(msg.get('op') or {}, progreso=progreso)
                if msg.get('vista'):
                    progreso('mostrar', 0)
                    res['vista'] = ses.escribir(msg['vista'], 'png', int(msg.get('lado') or 2600))
            elif cmd == 'guardar':
                res = ses.escribir(msg['salida'], 'jpg' if msg.get('tipo') == 'jpg' else 'png')
            else:
                raise ValueError('Comando desconocido: %s' % cmd)
            res = dict(res)
            res.update({'id': mid, 'ok': True})
            decir(res)
        except motor.Aviso as e:
            decir({'id': mid, 'ok': False, 'error': str(e), 'codigo': e.codigo})
        except MemoryError:
            decir({'id': mid, 'ok': False, 'codigo': 'poca-memoria',
                   'error': 'La imagen es demasiado grande para la memoria de esta PC.'})
        except Exception as e:
            sys.stderr.write(traceback.format_exc())
            sys.stderr.flush()
            decir({'id': mid, 'ok': False, 'error': str(e) or e.__class__.__name__})
    return 0


if __name__ == '__main__':
    sys.exit(main())
