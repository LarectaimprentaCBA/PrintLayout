# Prepara lo que necesitan las herramientas de imagen: "Vectorizar" (imagen ->
# vector), "Mejorar imagen" (agrandar con IA) y "Quitar fondo":
#   1) numpy + OpenCV dentro de python-runtime/ (los motores: python/vectorize_engine.py
#      y python/imagen_engine.py)
#   2) onnxruntime dentro de python-runtime/ (corre el modelo que recorta fotos; el
#      modelo en si, 223 MB, NO va en el instalador: la app lo baja la primera vez
#      que se usa, ver electron/descargas.cjs)
#   3) vectorizar-tools/potrace/     potrace 1.16 (traza las curvas; GPL, va como .exe aparte)
#   4) vectorizar-tools/realesrgan/  Real-ESRGAN ncnn-vulkan (agranda y limpia la imagen con IA;
#                                    BSD-3) + los 3 modelos que se usan
# Igual que setup-python.ps1 y setup-ghostscript.ps1: vectorizar-tools/ va
# gitignoreada y se regenera con este script. Correr una vez por maquina de
# desarrollo, DESPUES de setup-python.ps1.
#
# Uso:  powershell -File scripts/setup-vectorizar.ps1

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root 'python-runtime\python.exe'
$dest = Join-Path $root 'vectorizar-tools'
$tmp = Join-Path $env:TEMP ("pl-vectorizar-" + [Guid]::NewGuid().ToString('N'))

if (-not (Test-Path $py)) {
    Write-Error "Falta python-runtime/. Correr antes scripts/setup-python.ps1."
    exit 1
}

function Get-Archivo($url, $destino) {
    # curl.exe (viene con Windows) con --ssl-no-revoke: en esta red la consulta
    # de revocacion de certificados falla y corta la bajada.
    & curl.exe -sL --ssl-no-revoke -o $destino $url
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $destino) -or (Get-Item $destino).Length -lt 10000) {
        throw "No se pudo bajar $url"
    }
}

Write-Host "Instalando numpy + OpenCV en python-runtime/ ..."
& $py -m pip install --no-warn-script-location --disable-pip-version-check -q numpy==2.4.6 opencv-python-headless==5.1.0.95
if ($LASTEXITCODE -ne 0) { throw "pip no pudo instalar numpy / opencv" }
# OpenCV trae el lector de VIDEO (ffmpeg, 41 MB) que aca no se usa: afuera, asi
# el instalador no engorda de mas. cv2 lo carga solo si se abre un video.
Get-ChildItem (Join-Path $root 'python-runtime\Lib\site-packages\cv2') -Filter 'opencv_videoio_ffmpeg*.dll' -ErrorAction SilentlyContinue |
    Remove-Item -Force
# numpy trae sus propias pruebas (17 MB en carpetas "tests") que no hacen falta
# para usarlo.
Get-ChildItem (Join-Path $root 'python-runtime\Lib\site-packages\numpy') -Recurse -Directory -Filter 'tests' -ErrorAction SilentlyContinue |
    Remove-Item -Recurse -Force

Write-Host "Instalando onnxruntime en python-runtime/ ..."
# --no-deps: de sus dependencias solo hace falta numpy (ya esta); las demas
# (sympy, protobuf...) son para entrenar o convertir modelos, no para usarlos.
& $py -m pip install --no-warn-script-location --disable-pip-version-check -q --no-deps onnxruntime==1.32.0
if ($LASTEXITCODE -ne 0) { throw "pip no pudo instalar onnxruntime" }
# Lo mismo con estas carpetas del paquete: herramientas de conversion que aca no se usan.
foreach ($d in 'transformers', 'quantization', 'tools', 'datasets', 'backend') {
    $p = Join-Path $root "python-runtime\Lib\site-packages\onnxruntime\$d"
    if (Test-Path $p) { Remove-Item $p -Recurse -Force }
}

New-Item -ItemType Directory -Path $tmp -Force | Out-Null
try {
    if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
    $dPot = Join-Path $dest 'potrace'
    $dEsr = Join-Path $dest 'realesrgan'
    New-Item -ItemType Directory -Path $dPot -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $dEsr 'models') -Force | Out-Null

    Write-Host "Bajando potrace 1.16 ..."
    $zipPot = Join-Path $tmp 'potrace.zip'
    Get-Archivo 'https://potrace.sourceforge.net/download/1.16/potrace-1.16.win64.zip' $zipPot
    Expand-Archive -Path $zipPot -DestinationPath (Join-Path $tmp 'potrace')
    $srcPot = Join-Path $tmp 'potrace\potrace-1.16.win64'
    foreach ($f in 'potrace.exe', 'COPYING', 'README', 'AUTHORS') {
        Copy-Item (Join-Path $srcPot $f) $dPot -Force
    }

    Write-Host "Bajando Real-ESRGAN ncnn-vulkan ..."
    $zipEsr = Join-Path $tmp 'esrgan.zip'
    Get-Archivo 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip' $zipEsr
    Expand-Archive -Path $zipEsr -DestinationPath (Join-Path $tmp 'esrgan')
    $srcEsr = Join-Path $tmp 'esrgan'
    foreach ($f in 'realesrgan-ncnn-vulkan.exe', 'vcomp140.dll') {
        Copy-Item (Join-Path $srcEsr $f) $dEsr -Force
    }
    # Solo los modelos que usa el motor (el zip trae mas y pesan):
    #   x4plus-anime      -> dibujos y logos (x4, el de mejor borde)
    #   animevideov3-x2   -> Vectorizar con imagenes grandes (x2, rapido)
    #   x4plus            -> fotos en "Mejorar imagen" (el unico que conserva la textura)
    foreach ($m in 'realesrgan-x4plus-anime', 'realesr-animevideov3-x2', 'realesrgan-x4plus') {
        Copy-Item (Join-Path $srcEsr "models\$m.bin") (Join-Path $dEsr 'models') -Force
        Copy-Item (Join-Path $srcEsr "models\$m.param") (Join-Path $dEsr 'models') -Force
    }
    @'
Real-ESRGAN ncnn-vulkan (https://github.com/xinntao/Real-ESRGAN) - BSD 3-Clause License
Copyright (c) 2021, Xintao Wang. All rights reserved.
Binario y modelos sin modificar, tal como los publica el autor (release v0.2.5.0).
Texto completo de la licencia: https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE
'@ | Set-Content -Path (Join-Path $dEsr 'LICENSE.txt') -Encoding ASCII
} finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

$mb = [math]::Round(((Get-ChildItem $dest -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "vectorizar-tools/ listo: $mb MB en $dest"
