// Edición real del texto de un PDF con MuPDF (WebAssembly):
// 1) se lee cada línea de texto con su letra, tamaño, color y posición;
// 2) al guardar, se borra el texto original de las líneas cambiadas (sin taparlo con nada)
//    y se escribe el texto nuevo en el mismo sitio, con la misma letra si es posible.

/** Devuelve las líneas de texto de una página, en coordenadas de la página vista (origen arriba a la izquierda). */
export function extraerLineas(mupdf, doc, indice) {
  const pagina = doc.loadPage(indice);
  const lineas = [];
  let actual = null;
  pagina.toStructuredText('preserve-whitespace').walk({
    beginLine(bbox, wmode, dir) {
      actual = { bbox, dir, horizontal: wmode === 0 && Math.abs(dir[1]) < 0.01 && dir[0] > 0, chars: [] };
    },
    onChar(c, origin, font, size, quad, color) {
      actual?.chars.push({ c, origin, font, size, quad, color });
    },
    endLine() {
      if (actual?.chars.length) lineas.push(actual);
      actual = null;
    },
  });
  // Una "línea" de MuPDF puede mezclar letras distintas: se separa en tramos con la misma letra, tamaño y color
  const tramos = [];
  for (const l of lineas) {
    let t = null, finAnterior = null;
    for (const ch of l.chars) {
      const ancho = Math.hypot(ch.quad[2] - ch.quad[0], ch.quad[3] - ch.quad[1]);
      const esEspacio = /\s/.test(ch.c);
      // Un "espacio" muy ancho es en realidad un hueco entre columnas: corta el tramo
      if (esEspacio && ancho > ch.size * 0.9) { t = null; continue; }
      const clave = ch.font.getName() + '|' + ch.size.toFixed(2) + '|' + ch.color.join(',');
      const hueco = finAnterior !== null ? Math.hypot(ch.quad[0] - finAnterior[0], ch.quad[1] - finAnterior[1]) : 0;
      if (!t || (!esEspacio && t.clave !== clave) || hueco > ch.size * 0.9) {
        if (esEspacio) { finAnterior = [ch.quad[2], ch.quad[3]]; continue; }
        t = { clave, chars: [] };
        tramos.push({ linea: l, t });
      }
      t.chars.push(ch);
      finAnterior = [ch.quad[2], ch.quad[3]];
    }
  }
  return tramos.map(({ linea, t }, i) => {
    const cs = t.chars;
    const texto = cs.map((c) => c.c).join('');
    const xs = cs.flatMap((c) => [c.quad[0], c.quad[2], c.quad[4], c.quad[6]]);
    const ys = cs.flatMap((c) => [c.quad[1], c.quad[3], c.quad[5], c.quad[7]]);
    const f = cs[0].font;
    return {
      id: i,
      texto: texto.replace(/\s+$/, ''),
      bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      origen: cs[0].origin,
      tam: cs[0].size,
      color: cs[0].color.length === 3 ? cs[0].color : cs[0].color.length === 1 ? [cs[0].color[0], cs[0].color[0], cs[0].color[0]] : [0, 0, 0],
      fuente: f.getName(),
      serif: f.isSerif(), mono: f.isMono(), negrita: f.isBold() || /bold|black|heavy|semibold/i.test(f.getName()), cursiva: f.isItalic() || /italic|oblique/i.test(f.getName()),
      horizontal: linea.horizontal,
      dir: linea.dir,
      _font: f,
    };
  }).filter((l) => l.texto.trim());
}

function fuenteEstandar(l) {
  const base = l.mono ? 'Courier' : l.serif ? 'Times' : 'Helvetica';
  if (base === 'Times') return l.negrita && l.cursiva ? 'Times-BoldItalic' : l.negrita ? 'Times-Bold' : l.cursiva ? 'Times-Italic' : 'Times-Roman';
  const suf = l.negrita && l.cursiva ? '-BoldOblique' : l.negrita ? '-Bold' : l.cursiva ? '-Oblique' : '';
  return base + suf;
}

const hex4 = (n) => n.toString(16).padStart(4, '0');
const transformar = (m, [x, y]) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

/**
 * ediciones: [{ pagina (0..), id (de extraerLineas), texto, tam?, color? }]
 * Devuelve los bytes del PDF nuevo y cuántas líneas tuvieron que usar una letra parecida.
 */
export function aplicarEdiciones(mupdf, bytes, ediciones) {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  const porPagina = new Map();
  for (const e of ediciones) {
    if (!porPagina.has(e.pagina)) porPagina.set(e.pagina, []);
    porPagina.get(e.pagina).push(e);
  }
  let sustituidas = 0;
  for (const [indice, eds] of porPagina) {
    const lineas = extraerLineas(mupdf, doc, indice);
    const pagina = doc.loadPage(indice);
    const objPagina = pagina.getObject();
    const aPdf = mupdf.Matrix.invert(pagina.getTransform()); // de coordenadas vistas a coordenadas PDF
    const cambios = eds.map((e) => ({ e, l: lineas.find((x) => x.id === e.id) })).filter((x) => x.l && x.e.texto !== x.l.texto);
    if (!cambios.length) continue;

    // 1) Quitar el texto original (solo el texto; imágenes y líneas se quedan)
    for (const { l } of cambios) {
      const alto = l.bbox[3] - l.bbox[1], ancho = l.bbox[2] - l.bbox[0];
      // Se encoge un poco por el lado estrecho para no tocar las líneas vecinas
      const r = l.horizontal
        ? [l.bbox[0] + 0.3, l.bbox[1] + alto * 0.2, l.bbox[2] - 0.3, l.bbox[3] - alto * 0.2]
        : [l.bbox[0] + ancho * 0.2, l.bbox[1] + 0.3, l.bbox[2] - ancho * 0.2, l.bbox[3] - 0.3];
      const a = pagina.createAnnotation('Redact');
      a.setRect(r);
    }
    pagina.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);

    // 2) Escribir el texto nuevo
    let recursos = objPagina.getInheritable('Resources');
    if (!recursos || recursos.isNull()) { recursos = doc.newDictionary(); objPagina.put('Resources', recursos); }
    let fuentes = recursos.get('Font');
    if (!fuentes || fuentes.isNull()) { fuentes = doc.newDictionary(); recursos.put('Font', fuentes); }
    const cache = new Map();
    let ops = 'q\n';
    let n = 0;
    for (const { e, l } of cambios) {
      if (!e.texto.trim()) continue;
      let font = l._font;
      const chars = [...e.texto];
      if (!chars.every((ch) => ch === ' ' || font.encodeCharacter(ch.codePointAt(0)) > 0)) {
        font = new mupdf.Font(fuenteEstandar(l));
        sustituidas++;
      }
      const clave = font.getName() + (font === l._font ? '#orig' + l.id : '');
      let nombre = cache.get(clave);
      if (!nombre) {
        nombre = `TdA${Date.now() % 100000}F${n++}`;
        fuentes.put(nombre, doc.addFont(font));
        cache.set(clave, nombre);
      }
      const glifos = chars.map((ch) => hex4(Math.max(0, font.encodeCharacter(ch.codePointAt(0))))).join('');
      const tam = e.tam || l.tam;
      const [r, g, b] = (e.color || l.color).map((v) => Math.max(0, Math.min(1, v)).toFixed(3));
      const [ox, oy] = transformar(aPdf, l.origen);
      // Dirección de la escritura en el espacio PDF (tiene en cuenta páginas giradas)
      const [dx0, dy0] = transformar(aPdf, [l.origen[0] + l.dir[0], l.origen[1] + l.dir[1]]);
      const ux = dx0 - ox, uy = dy0 - oy, len = Math.hypot(ux, uy) || 1;
      const cos = ux / len, sin = uy / len;
      ops += `BT /${nombre} ${tam.toFixed(2)} Tf ${r} ${g} ${b} rg ${cos.toFixed(5)} ${sin.toFixed(5)} ${(-sin).toFixed(5)} ${cos.toFixed(5)} ${ox.toFixed(2)} ${oy.toFixed(2)} Tm <${glifos}> Tj ET\n`;
    }
    ops += 'Q\n';
    // Se envuelve el contenido original en q/Q para que no altere al nuevo
    const antes = doc.addStream('q\n', {});
    const despues = doc.addStream(ops, {});
    const contenido = objPagina.get('Contents');
    const nuevo = doc.newArray();
    nuevo.push(antes);
    if (contenido.isArray()) for (let i = 0; i < contenido.length; i++) nuevo.push(contenido.get(i));
    else if (!contenido.isNull()) nuevo.push(contenido);
    nuevo.push(doc.addStream('Q\n', {}));
    nuevo.push(despues);
    objPagina.put('Contents', nuevo);
  }
  const salida = doc.saveToBuffer('garbage=compact,compress').asUint8Array();
  return { bytes: salida, sustituidas };
}
