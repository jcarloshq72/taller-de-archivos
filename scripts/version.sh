#!/bin/sh
# Pone un número de versión nuevo (?v=AAAAMMDDHHMM) en todos los enlaces a CSS y JS propios,
# para que el navegador descargue la versión nueva en vez de usar la guardada en caché.
# Uso: sh scripts/version.sh   (ejecutar desde la raíz del repositorio antes de publicar)
set -e
cd "$(dirname "$0")/.."
V=$(date +%Y%m%d%H%M)
sed -i -E "s#(href=\"css/[a-z-]+\.css)(\?v=[0-9]+)?\"#\1?v=$V\"#; s#(src=\"js/[a-z-]+\.js)(\?v=[0-9]+)?\"#\1?v=$V\"#" index.html
find js -name '*.js' -exec sed -i -E "s#(from '\.\.?/[a-z/-]+\.js)(\?v=[0-9]+)?'#\1?v=$V'#g" {} +
echo "Versión $V"
