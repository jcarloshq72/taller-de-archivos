# Taller de Archivos

Herramientas gratuitas para trabajar con PDF, Word e imágenes **directamente en el navegador**.
No hay servidor: los archivos nunca se suben a internet y se borran de la memoria al cerrar la pestaña.

Web: https://jcarloshq72.github.io/taller-de-archivos/

## Herramientas

- **PDF:** unir, dividir, comprimir, organizar páginas, rotar, editar (cambiar el texto original, añadir texto, imágenes, firmas y dibujos), numerar páginas, marca de agua.
- **Convertir:** Word a PDF, PDF a Word, imágenes a PDF, PDF a imágenes, PDF a texto, convertir formato de imagen (JPG, PNG, WebP, HEIC).
- **Imágenes:** comprimir, cambiar tamaño, editor (recortar, girar, filtros, texto, dibujo).
- **Otros:** editor de Word, editor de texto, crear ZIP, extraer ZIP.

## Cómo funciona

Es una web estática (HTML, CSS y JavaScript sin paso de compilación) alojada gratis en GitHub Pages.
Las librerías están copiadas en `vendor/` para que la página no dependa de ningún servicio externo, y una
política de seguridad (CSP) en `index.html` impide que la página envíe datos a otros sitios.

| Librería | Uso | Licencia |
|---|---|---|
| [pdf-lib](https://github.com/Hopding/pdf-lib) | Crear y modificar PDF | MIT |
| [pdf.js](https://github.com/mozilla/pdf.js) | Mostrar páginas y extraer texto | Apache-2.0 |
| [MuPDF.js](https://github.com/ArtifexSoftware/mupdf.js) | Editar el texto original de los PDF | AGPL-3.0 |
| [Ghostscript (WASM)](https://github.com/jsscheller/ghostscript-wasm) | Comprimir PDF | AGPL-3.0 |
| [mammoth](https://github.com/mwilliamson/mammoth.js) | Leer Word (.docx) | BSD-2 |
| [docx](https://github.com/dolanmiu/docx) | Crear Word (.docx) | MIT |
| [html2pdf.js](https://github.com/eKoopmans/html2pdf.js) | Pasar documentos a PDF | MIT |
| [Fabric.js](https://github.com/fabricjs/fabric.js) | Editores de PDF e imágenes | MIT |
| [heic2any](https://github.com/alexcorvi/heic2any) | Fotos HEIC del iPhone | MIT |
| [fflate](https://github.com/101arrowz/fflate) | Archivos ZIP | MIT |

## Probar en tu computadora

```sh
python3 -m http.server 8000
```

y abre http://localhost:8000 (hace falta un servidor local; abrir `index.html` con doble clic no funciona).

## Licencia

AGPL-3.0, porque incluye Ghostscript y MuPDF.
