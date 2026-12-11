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
      // Caja de cada letra (para resaltar o subrayar parte de la línea)
      cajas: cs.map((c) => {
        const qx = [c.quad[0], c.quad[2], c.quad[4], c.quad[6]], qy = [c.quad[1], c.quad[3], c.quad[5], c.quad[7]];
        return [Math.min(...qx), Math.min(...qy), Math.max(...qx), Math.max(...qy)];
      }),
      // Ancho real de cada letra en el original (para imitar texto comprimido o estirado)
      // (distancia de cada letra a la siguiente: incluye el espaciado extra entre letras)
      letras: cs.slice(0, -1).map((ch, i) => ({ c: ch.c, w: Math.hypot(cs[i + 1].origin[0] - ch.origin[0], cs[i + 1].origin[1] - ch.origin[1]) })),
      tam: cs[0].size,
      color: cs[0].color.length === 3 ? cs[0].color : cs[0].color.length === 1 ? [cs[0].color[0], cs[0].color[0], cs[0].color[0]] : [0, 0, 0],
      fuente: f.getName(),
      serif: f.isSerif(), mono: f.isMono(), negrita: f.isBold() || /bold|black|heavy|semibold/i.test(f.getName()), cursiva: f.isItalic() || /italic|oblique/i.test(f.getName()),
      // Escala horizontal aproximada (para la vista previa en pantalla)
      escala: (() => {
        let real = 0, nat = 0;
        cs.slice(0, -1).forEach((ch, i) => {
          const gid = f.encodeCharacter(ch.c.codePointAt(0));
          if (gid <= 0 || /\s/.test(ch.c)) return;
          real += Math.hypot(cs[i + 1].origin[0] - ch.origin[0], cs[i + 1].origin[1] - ch.origin[1]);
          nat += f.advanceGlyph(gid) * ch.size;
        });
        const k = nat > 0 ? real / nat : 1;
        return k > 0.4 && k < 2.5 ? k : 1;
      })(),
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
const hex2 = (n) => n.toString(16).padStart(2, '0');

// Codificación Windows-1252 (la "Latin" de MuPDF para fuentes simples)
const CP1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
function aCp1252(texto) {
  const r = [];
  for (const ch of texto) {
    const u = ch.codePointAt(0);
    if (u < 0x80 || (u >= 0xA0 && u <= 0xFF)) r.push(u);
    else if (CP1252[u]) r.push(CP1252[u]);
    else return null;
  }
  return r;
}
const transformar = (m, [x, y]) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

/**
 * ediciones: [{ pagina (0..), id (de extraerLineas), texto, dx?, dy? (desplazamiento en puntos), tam?, color? }]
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
    const cambios = eds.map((e) => ({ e, l: lineas.find((x) => x.id === e.id) })).filter((x) => x.l && (x.e.texto !== x.l.texto || x.e.dx || x.e.dy));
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
      const tiene = (f) => chars.every((ch) => ch === ' ' || f.encodeCharacter(ch.codePointAt(0)) > 0);
      // La letra original se usa solo si sabe escribir tanto el texto original como el nuevo
      // (si no, suele ser una fuente no incrustada o recortada, y se usa la estándar más parecida)
      if (!tiene(font) || ![...l.texto].every((ch) => /\s/.test(ch) || font.encodeCharacter(ch.codePointAt(0)) > 0)) {
        font = new mupdf.Font(fuenteEstandar(l));
        sustituidas++;
      }
      // Se usa una fuente simple (1 byte por letra) si el texto cabe en Windows-1252; si no, una fuente CID.
      const bytes1252 = aCp1252(e.texto);
      const simple = !!bytes1252;
      const clave = font.getName() + (font === l._font ? '#orig' + l.id : '') + (simple ? '#s' : '#c');
      let nombre = cache.get(clave);
      if (!nombre) {
        nombre = `TdA${Date.now() % 100000}F${n++}`;
        fuentes.put(nombre, simple ? doc.addSimpleFont(font, 'Latin') : doc.addFont(font));
        cache.set(clave, nombre);
      }
      const cadena = simple ? bytes1252.map(hex2).join('') : chars.map((ch) => hex4(Math.max(0, font.encodeCharacter(ch.codePointAt(0))))).join('');
      let tam = e.tam || l.tam;
      // Escala horizontal: el original puede estar comprimido o estirado (Tz); se imita para que quede igual
      // Se imita cómo estaba espaciado el original: ancho_real = a·ancho_natural + b
      // (a = escala horizontal Tz, b = espacio extra entre letras Tc), ajustado por mínimos cuadrados.
      const pares = [];
      for (const { c, w } of l.letras) {
        const gid = font.encodeCharacter(c.codePointAt(0));
        if (gid <= 0 || /\s/.test(c)) continue;
        pares.push([font.advanceGlyph(gid) * tam, w]);
      }
      let k = 1, tc = 0;
      if (pares.length) {
        const n = pares.length, sx = pares.reduce((s, p) => s + p[0], 0), sy = pares.reduce((s, p) => s + p[1], 0);
        const sxx = pares.reduce((s, p) => s + p[0] * p[0], 0), sxy = pares.reduce((s, p) => s + p[0] * p[1], 0);
        const det = n * sxx - sx * sx;
        if (n >= 3 && det > 1e-6 * n * sxx) {
          k = (n * sxy - sx * sy) / det;
          tc = (sy - k * sx) / n;
        } else {
          k = sx > 0 ? sy / sx : 1;
        }
        if (!(k > 0.4 && k < 2.5)) { k = sx > 0 ? sy / sx : 1; tc = 0; }
        if (!(k > 0.4 && k < 2.5)) k = 1;
        if (Math.abs(tc) < 0.01) tc = 0;
        if (Math.abs(k - 1) < 0.003) k = 1;
      }
      // MuPDF da un tamaño "medio" T·√h cuando el texto está comprimido (h = escala horizontal),
      // así que el tamaño real es tam/k y la escala horizontal k²; así la altura de las letras no cambia.
      const tamReal = tam / k;
      const escalaH = k * k * 100;
      const espaciado = tc / (k * k); // Tc (en espacio de texto) también se ve afectado por la escala
      tam = tamReal;
      const [r, g, b] = (e.color || l.color).map((v) => Math.max(0, Math.min(1, v)).toFixed(3));
      // Si la línea se movió, se escribe en el sitio nuevo
      const origen = [l.origen[0] + (e.dx || 0), l.origen[1] + (e.dy || 0)];
      const [ox, oy] = transformar(aPdf, origen);
      // Dirección de la escritura en el espacio PDF (tiene en cuenta páginas giradas)
      const [dx0, dy0] = transformar(aPdf, [origen[0] + l.dir[0], origen[1] + l.dir[1]]);
      const ux = dx0 - ox, uy = dy0 - oy, len = Math.hypot(ux, uy) || 1;
      const cos = ux / len, sin = uy / len;
      ops += `BT /${nombre} ${tam.toFixed(3)} Tf ${r} ${g} ${b} rg ${escalaH.toFixed(3)} Tz ${espaciado.toFixed(4)} Tc 0 Tw ${cos.toFixed(5)} ${sin.toFixed(5)} ${(-sin).toFixed(5)} ${cos.toFixed(5)} ${ox.toFixed(3)} ${oy.toFixed(3)} Tm <${cadena}> Tj ET\n`;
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

/**
 * Añade resaltados, subrayados y tachados como anotaciones reales del PDF
 * (se pueden ver, quitar o cambiar en cualquier lector de PDF).
 * resaltes: [{ pagina (0..), tipo: 'Highlight' | 'Underline' | 'StrikeOut', color: [r, g, b] (0-1), rects: [[x0, y0, x1, y1]] }]
 */
export function aplicarResaltes(mupdf, bytes, resaltes) {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  const paginas = new Map();
  for (const r of resaltes) {
    if (!r.rects.length) continue;
    if (!paginas.has(r.pagina)) paginas.set(r.pagina, doc.loadPage(r.pagina));
    const a = paginas.get(r.pagina).createAnnotation(r.tipo);
    a.setColor(r.color);
    a.setQuadPoints(r.rects.map(([x0, y0, x1, y1]) => [x0, y0, x1, y0, x0, y1, x1, y1]));
    a.update();
  }
  return doc.saveToBuffer('compress').asUint8Array();
}
