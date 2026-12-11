import { h, pdfLib, abrirPdfjs, renderPagina, leer, nombreBase, pdfBlob, cargarScript, cargarImagen, imagenACanvas, canvasABlob, parseRangos } from '../util.js?v=202612110257';
import { herramientaEstandar } from '../ui.js?v=202612110257';

const PDF = '.pdf,application/pdf';
const IMAGENES = 'image/*,.heic,.heif';
const WORD = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ---------------- Imágenes a PDF ----------------
const TAMANOS = { a4: [595.28, 841.89], carta: [612, 792], oficio: [612, 1008] };

const imagenAPdf = {
  id: 'imagen-a-pdf', acepta: IMAGENES, varios: true, icono: '🖼️', titulo: 'Imágenes a PDF', claves: 'jpg png foto heic convertir',
  desc: 'Convierte fotos JPG, PNG, WebP o HEIC del móvil en un PDF.',
  montar: (c) => herramientaEstandar(c, {
    accept: IMAGENES, multiple: true, ordenable: true, boton: 'Crear PDF',
    opciones: `
      <label>Tamaño de página
        <select name="tam"><option value="ajustar">Igual que cada imagen</option><option value="a4" selected>A4</option><option value="carta">Carta</option><option value="oficio">Oficio</option></select></label>
      <label>Orientación
        <select name="orient"><option value="auto">Automática</option><option value="vertical">Vertical</option><option value="horizontal">Horizontal</option></select></label>
      <label>Margen
        <select name="margen"><option value="0">Sin margen</option><option value="20" selected>Pequeño</option><option value="50">Grande</option></select></label>
      <label class="check"><input type="checkbox" name="separar"> Crear un PDF por cada imagen</label>`,
    async ejecutar(archivos, o, estado) {
      const { PDFDocument } = await pdfLib();
      const margen = parseFloat(o.margen);
      const crear = () => PDFDocument.create();
      let doc = await crear();
      const res = [];
      for (const [i, f] of archivos.entries()) {
        estado.mensaje(`Añadiendo imagen ${i + 1} de ${archivos.length}…`);
        estado.progreso(i / archivos.length);
        const img = await cargarImagen(f);
        const canvas = imagenACanvas(img, undefined, undefined, '#fff');
        const jpg = await canvasABlob(canvas, 'image/jpeg', 0.92);
        const incrustada = await doc.embedJpg(await jpg.arrayBuffer());
        const iw = incrustada.width, ih = incrustada.height;
        let pw, ph;
        if (o.tam === 'ajustar') { pw = iw * 0.75 + margen * 2; ph = ih * 0.75 + margen * 2; }
        else {
          [pw, ph] = TAMANOS[o.tam];
          const horizontal = o.orient === 'horizontal' || (o.orient === 'auto' && iw > ih);
          if (horizontal) [pw, ph] = [ph, pw];
        }
        const escala = Math.min((pw - margen * 2) / iw, (ph - margen * 2) / ih);
        const w = iw * escala, hh = ih * escala;
        const pag = doc.addPage([pw, ph]);
        pag.drawImage(incrustada, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
        if (o.separar) {
          res.push({ blob: pdfBlob(await doc.save()), nombre: nombreBase(f.name) + '.pdf' });
          doc = await crear();
        }
      }
      if (!o.separar) res.push({ blob: pdfBlob(await doc.save()), nombre: archivos.length === 1 ? nombreBase(archivos[0].name) + '.pdf' : 'imagenes.pdf' });
      return res;
    },
  }),
};

// ---------------- PDF a imágenes ----------------
const pdfAImagen = {
  id: 'pdf-a-imagen', acepta: PDF, varios: true, icono: '📸', titulo: 'PDF a imágenes', claves: 'jpg png convertir paginas',
  desc: 'Convierte cada página de un PDF en una imagen JPG o PNG.',
  montar: (c) => herramientaEstandar(c, {
    lotes: true,
    accept: PDF, boton: 'Convertir',
    opciones: `
      <label>Formato <select name="formato"><option value="jpeg">JPG</option><option value="png">PNG</option></select></label>
      <label>Calidad
        <select name="dpi"><option value="1">Normal (72 ppp)</option><option value="2" selected>Alta (144 ppp)</option><option value="4.17">Impresión (300 ppp)</option></select></label>
      <label>Páginas <input type="text" name="rangos" placeholder="Todas (o ej.: 1-3, 5)"></label>`,
    async ejecutar([f], o, estado) {
      const pdf = await abrirPdfjs(await leer(f));
      const paginas = o.rangos.trim() ? parseRangos(o.rangos, pdf.numPages).flat().map((i) => i + 1) : Array.from({ length: pdf.numPages }, (_, i) => i + 1);
      const ext = o.formato === 'png' ? 'png' : 'jpg';
      const res = [];
      for (const [i, n] of paginas.entries()) {
        estado.mensaje(`Convirtiendo página ${n} (${i + 1} de ${paginas.length})…`);
        estado.progreso(i / paginas.length);
        const canvas = await renderPagina(pdf, n, parseFloat(o.dpi));
        res.push({ blob: await canvasABlob(canvas, 'image/' + o.formato, 0.9), nombre: `${nombreBase(f.name)}-pag-${n}.${ext}` });
        canvas.width = canvas.height = 0;
      }
      return res;
    },
  }),
};

// ---------------- Word a PDF ----------------
export async function docxAHtml(archivo) {
  await cargarScript('mammoth.browser.min.js');
  const r = await window.mammoth.convertToHtml({ arrayBuffer: await archivo.arrayBuffer() });
  return r.value;
}

/** Estilo de hoja para pasar el HTML a PDF con un aspecto parecido a Word. */
export function hojaParaPdf(html) {
  return h('div', {
    html,
    style: 'width:794px;padding:0;background:#fff;color:#111;font-family:Calibri,Carlito,Arial,sans-serif;font-size:11pt;line-height:1.4',
  });
}

export async function htmlAPdf(nodo) {
  await cargarScript('html2pdf.bundle.min.js');
  const estilo = h('style', {}, `
    .w2p img{max-width:100%;height:auto} .w2p table{border-collapse:collapse;width:100%} .w2p td,.w2p th{border:1px solid #999;padding:4px 6px;vertical-align:top}
    .w2p p{margin:0 0 8px} .w2p h1,.w2p h2,.w2p h3{margin:14px 0 8px} .w2p tr,.w2p img{page-break-inside:avoid}`);
  nodo.classList.add('w2p');
  const envoltura = h('div', { style: 'position:fixed;left:-10000px;top:0' }, estilo, nodo);
  document.body.append(envoltura);
  try {
    return await window.html2pdf().set({
      margin: [56, 56, 56, 56],
      html2canvas: { scale: 2, useCORS: false, backgroundColor: '#ffffff' },
      jsPDF: { unit: 'pt', format: 'a4', orientation: 'portrait' },
      image: { type: 'jpeg', quality: 0.92 },
      pagebreak: { mode: ['css', 'legacy'] },
    }).from(nodo).outputPdf('blob');
  } finally {
    envoltura.remove();
  }
}

const wordAPdf = {
  id: 'word-a-pdf', acepta: WORD, varios: true, icono: '📄', titulo: 'Word a PDF', claves: 'docx convertir documento',
  desc: 'Convierte documentos de Word (.docx) en PDF.',
  aviso: 'Conserva el texto, los títulos, las listas, las tablas y las imágenes. Los diseños muy elaborados (columnas, cuadros de texto) pueden cambiar un poco. Solo admite .docx (no el antiguo .doc).',
  montar: (c) => herramientaEstandar(c, {
    accept: WORD, multiple: true, boton: 'Convertir a PDF',
    async ejecutar(archivos, _o, estado) {
      const res = [];
      for (const [i, f] of archivos.entries()) {
        estado.mensaje(`Convirtiendo ${f.name} (${i + 1} de ${archivos.length})…`);
        let html;
        try { html = await docxAHtml(f); } catch { throw new Error(`"${f.name}" no se pudo leer. ¿Es un archivo .docx válido?`); }
        res.push({ blob: await htmlAPdf(hojaParaPdf(html)), nombre: nombreBase(f.name) + '.pdf' });
      }
      return res;
    },
  }),
};

// ---------------- PDF a Word ----------------
/** Agrupa los trozos de texto de una página en líneas y párrafos. */
async function lineasDePagina(pagina) {
  const contenido = await pagina.getTextContent();
  const items = contenido.items.filter((it) => 'str' in it && it.str.length);
  const lineas = [];
  for (const it of items) {
    const y = it.transform[5], x = it.transform[4], alto = Math.abs(it.transform[3]) || it.height || 10;
    let linea = lineas.find((l) => Math.abs(l.y - y) < alto * 0.5);
    if (!linea) { linea = { y, alto, trozos: [] }; lineas.push(linea); }
    linea.trozos.push({ x, texto: it.str, ancho: it.width, negrita: /bold|black|heavy/i.test(contenido.styles[it.fontName]?.fontFamily + it.fontName) });
  }
  lineas.sort((a, b) => b.y - a.y);
  for (const l of lineas) {
    l.trozos.sort((a, b) => a.x - b.x);
    let texto = '', finAnterior = null;
    for (const t of l.trozos) {
      if (finAnterior !== null && t.x - finAnterior > l.alto * 0.2 && !texto.endsWith(' ') && !t.texto.startsWith(' ')) texto += ' ';
      texto += t.texto;
      finAnterior = t.x + t.ancho;
    }
    l.texto = texto.replace(/\s+/g, ' ').trim();
    l.negrita = l.trozos.every((t) => t.negrita);
  }
  return lineas.filter((l) => l.texto);
}

const pdfAWord = {
  id: 'pdf-a-word', acepta: PDF, varios: true, icono: '📝', titulo: 'PDF a Word', claves: 'docx convertir editable',
  desc: 'Convierte un PDF en un documento de Word para poder editarlo.',
  aviso: '«Texto editable» recupera el texto y los párrafos, pero no el diseño exacto. «Aspecto idéntico» copia cada página como imagen (se ve igual, pero no se puede editar el texto). Los PDF escaneados no tienen texto: usa la segunda opción.',
  montar: (c) => herramientaEstandar(c, {
    lotes: true,
    accept: PDF, boton: 'Convertir a Word',
    opciones: `
      <label>Tipo de conversión
        <select name="modo"><option value="texto">Texto editable</option><option value="imagen">Aspecto idéntico (imágenes)</option></select></label>`,
    async ejecutar([f], o, estado) {
      await cargarScript('docx.iife.js');
      const { Document, Packer, Paragraph, TextRun, ImageRun, PageBreak, HeadingLevel } = window.docx;
      const pdf = await abrirPdfjs(await leer(f));
      const hijos = [];
      let tamNormal = null;
      for (let n = 1; n <= pdf.numPages; n++) {
        estado.mensaje(`Leyendo página ${n} de ${pdf.numPages}…`);
        estado.progreso((n - 1) / pdf.numPages);
        const pagina = await pdf.getPage(n);
        if (n > 1) hijos.push(new Paragraph({ children: [new PageBreak()] }));
        if (o.modo === 'imagen') {
          const canvas = await renderPagina(pdf, n, 2);
          const datos = new Uint8Array(await (await canvasABlob(canvas, 'image/jpeg', 0.88)).arrayBuffer());
          const ancho = 600, alto = Math.round(ancho * canvas.height / canvas.width);
          hijos.push(new Paragraph({ children: [new ImageRun({ type: 'jpg', data: datos, transformation: { width: ancho, height: alto } })] }));
          continue;
        }
        const lineas = await lineasDePagina(pagina);
        if (!tamNormal && lineas.length) {
          const alturas = lineas.map((l) => Math.round(l.alto)).sort((a, b) => a - b);
          tamNormal = alturas[Math.floor(alturas.length / 2)];
        }
        // Une líneas consecutivas en un párrafo si están cerca y tienen el mismo tamaño
        let parrafo = null;
        const cerrar = () => {
          if (!parrafo) return;
          const titulo = parrafo.alto > tamNormal * 1.35;
          hijos.push(new Paragraph({
            heading: titulo ? (parrafo.alto > tamNormal * 1.8 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2) : undefined,
            spacing: { after: 120 },
            children: [new TextRun({ text: parrafo.texto, bold: parrafo.negrita && !titulo })],
          }));
          parrafo = null;
        };
        let yAnterior = null;
        for (const l of lineas) {
          const salto = yAnterior !== null ? yAnterior - l.y : 0;
          const mismoTam = parrafo && Math.abs(parrafo.alto - l.alto) < 1.5;
          const empiezaLista = /^([•\-–·▪●]|\d+[.)]|[a-z][.)])\s/i.test(l.texto);
          if (parrafo && mismoTam && salto < l.alto * 1.7 && !empiezaLista) {
            parrafo.texto = parrafo.texto.endsWith('-') ? parrafo.texto.slice(0, -1) + l.texto : parrafo.texto + ' ' + l.texto;
            parrafo.negrita &&= l.negrita;
          } else {
            cerrar();
            parrafo = { texto: l.texto, alto: l.alto, negrita: l.negrita };
          }
          yAnterior = l.y;
        }
        cerrar();
      }
      if (o.modo === 'texto' && !tamNormal) throw new Error('Este PDF no tiene texto (probablemente es escaneado). Prueba con «Aspecto idéntico».');
      const doc = new Document({
        styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
        sections: [{ properties: o.modo === 'imagen' ? { page: { margin: { top: 400, bottom: 400, left: 400, right: 400 } } } : {}, children: hijos }],
      });
      return [{ blob: await Packer.toBlob(doc), nombre: nombreBase(f.name) + '.docx' }];
    },
  }),
};

// ---------------- PDF a texto ----------------
const pdfATexto = {
  id: 'pdf-a-texto', acepta: PDF, varios: true, icono: '🔤', titulo: 'PDF a texto', claves: 'txt extraer copiar',
  desc: 'Extrae todo el texto de un PDF a un archivo .txt.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, multiple: true, boton: 'Extraer texto',
    async ejecutar(archivos, _o, estado) {
      const res = [];
      for (const f of archivos) {
        const pdf = await abrirPdfjs(await leer(f));
        const partes = [];
        for (let n = 1; n <= pdf.numPages; n++) {
          estado.mensaje(`${f.name}: página ${n} de ${pdf.numPages}…`);
          partes.push((await lineasDePagina(await pdf.getPage(n))).map((l) => l.texto).join('\n'));
        }
        res.push({ blob: new Blob([partes.join('\n\n')], { type: 'text/plain;charset=utf-8' }), nombre: nombreBase(f.name) + '.txt' });
      }
      return res;
    },
  }),
};

// ---------------- Convertir formato de imagen ----------------
const convertirImagen = {
  id: 'convertir-imagen', acepta: IMAGENES, varios: true, icono: '🎨', titulo: 'Convertir imagen', claves: 'jpg png webp heic formato',
  desc: 'Cambia el formato de tus imágenes: JPG, PNG o WebP (también desde HEIC del iPhone).',
  montar: (c) => herramientaEstandar(c, {
    accept: IMAGENES, multiple: true, boton: 'Convertir',
    opciones: `
      <label>Convertir a <select name="formato"><option value="jpeg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select></label>
      <label>Calidad (JPG/WebP) <select name="calidad"><option value="0.95">Máxima</option><option value="0.85" selected>Alta</option><option value="0.7">Media</option></select></label>`,
    async ejecutar(archivos, o, estado) {
      const ext = { jpeg: 'jpg', png: 'png', webp: 'webp' }[o.formato];
      const res = [];
      for (const [i, f] of archivos.entries()) {
        estado.mensaje(`Convirtiendo ${i + 1} de ${archivos.length}…`);
        const img = await cargarImagen(f);
        const canvas = imagenACanvas(img, undefined, undefined, o.formato === 'jpeg' ? '#fff' : null);
        res.push({ blob: await canvasABlob(canvas, 'image/' + o.formato, parseFloat(o.calidad)), nombre: `${nombreBase(f.name)}.${ext}` });
      }
      return res;
    },
  }),
};

export default [wordAPdf, pdfAWord, imagenAPdf, pdfAImagen, pdfATexto, convertirImagen];
