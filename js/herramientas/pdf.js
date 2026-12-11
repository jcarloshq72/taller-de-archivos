import { h, pdfLib, abrirPdfLib, abrirPdfjs, renderPagina, leer, nombreBase, pdfBlob, parseRangos, hexARgb, cargarScript, cargarFabric, cargarMupdf, cargarImagen, imagenACanvas } from '../util.js?v=202612110045';
import { extraerLineas, aplicarEdiciones } from '../pdf-texto.js?v=202612110045';
import { herramientaEstandar, zonaArchivos, crearEstado, hacerOrdenable, panelResultados } from '../ui.js?v=202612110045';

const PDF = '.pdf,application/pdf';

// ---------------- Unir ----------------
const unir = {
  id: 'unir-pdf', acepta: PDF, varios: true, icono: '🧩', titulo: 'Unir PDF', claves: 'juntar combinar fusionar',
  desc: 'Junta varios PDF en uno solo, en el orden que quieras.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, multiple: true, ordenable: true, minimo: 2, boton: 'Unir PDF',
    async ejecutar(archivos, _o, estado) {
      const { PDFDocument } = await pdfLib();
      const salida = await PDFDocument.create();
      for (const [i, f] of archivos.entries()) {
        estado.mensaje(`Uniendo ${i + 1} de ${archivos.length}…`);
        estado.progreso(i / archivos.length);
        const doc = await abrirPdfLib(f);
        const paginas = await salida.copyPages(doc, doc.getPageIndices());
        paginas.forEach((p) => salida.addPage(p));
      }
      return [{ blob: pdfBlob(await salida.save()), nombre: 'unido.pdf' }];
    },
  }),
};

// ---------------- Dividir ----------------
const dividir = {
  id: 'dividir-pdf', acepta: PDF, varios: true, icono: '✂️', titulo: 'Dividir PDF', claves: 'separar extraer paginas',
  desc: 'Separa un PDF por rangos, página a página, o extrae solo las páginas que necesitas.',
  montar: (c) => herramientaEstandar(c, {
    lotes: true,
    accept: PDF, boton: 'Dividir PDF',
    opciones: `
      <label>Modo
        <select name="modo">
          <option value="rangos">Un archivo por cada rango</option>
          <option value="cada">Cada página en un archivo</option>
          <option value="extraer">Extraer páginas en un solo archivo</option>
        </select></label>
      <label>Páginas o rangos <input type="text" name="rangos" placeholder="Ej.: 1-3, 4-6, 9">
        <span class="ayuda">No hace falta en el modo «cada página».</span></label>`,
    async ejecutar([f], o, estado) {
      const { PDFDocument } = await pdfLib();
      const doc = await abrirPdfLib(f);
      const total = doc.getPageCount();
      let grupos;
      if (o.modo === 'cada') grupos = doc.getPageIndices().map((i) => [i]);
      else {
        grupos = parseRangos(o.rangos || '', total);
        if (o.modo === 'extraer') grupos = [grupos.flat()];
      }
      const res = [];
      for (const [i, g] of grupos.entries()) {
        estado.progreso(i / grupos.length);
        const nuevo = await PDFDocument.create();
        (await nuevo.copyPages(doc, g)).forEach((p) => nuevo.addPage(p));
        const etiqueta = g.length === 1 ? `pag-${g[0] + 1}` : o.modo === 'extraer' ? 'extraido' : `pags-${g[0] + 1}-${g[g.length - 1] + 1}`;
        res.push({ blob: pdfBlob(await nuevo.save()), nombre: `${nombreBase(f.name)}-${etiqueta}.pdf` });
      }
      return res;
    },
  }),
};

// ---------------- Rotar ----------------
const rotar = {
  id: 'rotar-pdf', acepta: PDF, varios: true, icono: '🔄', titulo: 'Rotar PDF', claves: 'girar orientacion',
  desc: 'Gira todas las páginas o solo algunas.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, multiple: true, boton: 'Rotar',
    opciones: `
      <label>Giro
        <select name="angulo">
          <option value="90">90° a la derecha</option>
          <option value="270">90° a la izquierda</option>
          <option value="180">180°</option>
        </select></label>
      <label>Páginas <input type="text" name="rangos" placeholder="Todas (o ej.: 1, 3-5)"></label>`,
    async ejecutar(archivos, o) {
      const { degrees } = await pdfLib();
      const res = [];
      for (const f of archivos) {
        const doc = await abrirPdfLib(f);
        const total = doc.getPageCount();
        const indices = o.rangos.trim() ? parseRangos(o.rangos, total).flat() : doc.getPageIndices();
        for (const i of indices) {
          const p = doc.getPage(i);
          p.setRotation(degrees((p.getRotation().angle + parseInt(o.angulo, 10)) % 360));
        }
        res.push({ blob: pdfBlob(await doc.save()), nombre: `${nombreBase(f.name)}-rotado.pdf` });
      }
      return res;
    },
  }),
};

// ---------------- Organizar (ordenar, girar y eliminar páginas con miniaturas) ----------------
const organizar = {
  id: 'organizar-pdf', acepta: PDF, varios: false, icono: '🗂️', titulo: 'Organizar páginas', claves: 'ordenar eliminar borrar quitar paginas mover',
  desc: 'Arrastra para reordenar, gira o elimina páginas viendo las miniaturas.',
  async montar(c) {
    const estado = crearEstado();
    const zona = zonaArchivos({ accept: PDF, alElegir: cargar });
    const area = h('div');
    c.append(zona, area, estado.el);

    async function cargar([f]) {
      estado.mensaje('Leyendo páginas…');
      const bytes = await leer(f);
      let pdf;
      try { pdf = await abrirPdfjs(bytes); } catch { estado.mensaje('⚠️ No se pudo abrir el PDF.', true); return; }
      zona.classList.add('oculto');
      const rejilla = h('div', { class: 'miniaturas' });
      const resultados = h('div');
      const guardar = h('button', { class: 'boton', onclick: exportar }, '💾 Guardar PDF');
      area.replaceChildren(h('div', { class: 'panel ancho', 'data-sin-guardar': 'si' },
        h('h3', {}, `${f.name} · ${pdf.numPages} páginas · arrastra para reordenar`),
        rejilla,
        h('div', { class: 'acciones' },
          h('button', { class: 'boton secundario', onclick: () => location.reload() }, 'Empezar de nuevo'), guardar)), resultados);
      hacerOrdenable(rejilla, '.mini', numerar);

      for (let n = 1; n <= pdf.numPages; n++) {
        estado.mensaje(`Preparando miniatura ${n} de ${pdf.numPages}…`);
        const canvas = await renderPagina(pdf, n, 0.35);
        const mini = h('div', { class: 'mini', draggable: 'true' }, canvas, h('span', { class: 'num' }, `Pág. ${n}`));
        mini._indice = n - 1;
        mini._giro = 0;
        const girar = (d) => { mini._giro = (mini._giro + d + 360) % 360; canvas.style.transform = `rotate(${mini._giro}deg)`; };
        mini.append(h('div', { class: 'herrs' },
          h('button', { class: 'icon-btn', title: 'Girar a la izquierda', onclick: () => girar(-90) }, '↺'),
          h('button', { class: 'icon-btn', title: 'Girar a la derecha', onclick: () => girar(90) }, '↻'),
          h('button', { class: 'icon-btn', title: 'Eliminar página', onclick: () => { mini.remove(); numerar(); } }, '🗑️')));
        rejilla.append(mini);
      }
      estado.limpiar();

      function numerar() {
        [...rejilla.children].forEach((m, i) => { m.querySelector('.num').textContent = `Pág. ${i + 1} (orig. ${m._indice + 1})`; });
      }

      async function exportar() {
        const minis = [...rejilla.children];
        if (!minis.length) { estado.mensaje('No queda ninguna página.', true); return; }
        guardar.disabled = true;
        try {
          const { PDFDocument, degrees } = await pdfLib();
          const orig = await PDFDocument.load(bytes);
          const nuevo = await PDFDocument.create();
          const paginas = await nuevo.copyPages(orig, minis.map((m) => m._indice));
          paginas.forEach((p, i) => {
            if (minis[i]._giro) p.setRotation(degrees((p.getRotation().angle + minis[i]._giro) % 360));
            nuevo.addPage(p);
          });
          resultados.replaceChildren(panelResultados([{ blob: pdfBlob(await nuevo.save()), nombre: `${nombreBase(f.name)}-organizado.pdf` }]));
        } catch (e) {
          estado.mensaje('⚠️ ' + e.message, true);
        } finally { guardar.disabled = false; }
      }
    }
  },
};

// ---------------- Numerar páginas ----------------
const numerar = {
  id: 'numerar-pdf', acepta: PDF, varios: true, icono: '🔢', titulo: 'Numerar páginas', claves: 'numeros paginacion',
  desc: 'Añade números de página en la posición y el formato que elijas.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, multiple: true, boton: 'Añadir números',
    opciones: `
      <label>Posición
        <select name="pos">
          <option value="abajo-centro">Abajo al centro</option>
          <option value="abajo-derecha">Abajo a la derecha</option>
          <option value="abajo-izquierda">Abajo a la izquierda</option>
          <option value="arriba-centro">Arriba al centro</option>
          <option value="arriba-derecha">Arriba a la derecha</option>
          <option value="arriba-izquierda">Arriba a la izquierda</option>
        </select></label>
      <label>Formato
        <select name="formato">
          <option value="{n}">1</option>
          <option value="Página {n}">Página 1</option>
          <option value="Página {n} de {total}">Página 1 de 10</option>
          <option value="{n} / {total}">1 / 10</option>
        </select></label>
      <label>Empezar en el número <input type="number" name="inicio" value="1" min="0"></label>
      <label>Omitir las primeras páginas <input type="number" name="omitir" value="0" min="0">
        <span class="ayuda">Por ejemplo, 1 para no numerar la portada.</span></label>
      <label>Tamaño de letra <input type="number" name="tam" value="11" min="6" max="48"></label>`,
    async ejecutar(archivos, o) {
      const { StandardFonts, rgb, degrees } = await pdfLib();
      const res = [];
      for (const f of archivos) {
        const doc = await abrirPdfLib(f);
        const fuente = await doc.embedFont(StandardFonts.Helvetica);
        const paginas = doc.getPages();
        const omitir = parseInt(o.omitir, 10) || 0;
        const inicio = parseInt(o.inicio, 10) || 1;
        const tam = parseFloat(o.tam) || 11;
        const totalNum = paginas.length - omitir + inicio - 1;
        paginas.forEach((p, i) => {
          if (i < omitir) return;
          const texto = o.formato.replace('{n}', i - omitir + inicio).replace('{total}', totalNum);
          dibujarTextoVisible(p, texto, o.pos, { fuente, tam, color: rgb(0.15, 0.15, 0.15), degrees });
        });
        res.push({ blob: pdfBlob(await doc.save()), nombre: `${nombreBase(f.name)}-numerado.pdf` });
      }
      return res;
    },
  }),
};

/** Escribe texto en una esquina de la página tal como se ve (tiene en cuenta la rotación). */
function dibujarTextoVisible(p, texto, pos, { fuente, tam, color, degrees }) {
  const rot = p.getRotation().angle % 360;
  const { width: W, height: H } = p.getSize();
  const caja = p.getCropBox?.() || { x: 0, y: 0, width: W, height: H };
  const [vw, vh] = rot % 180 ? [caja.height, caja.width] : [caja.width, caja.height];
  const ancho = fuente.widthOfTextAtSize(texto, tam);
  const margen = 24;
  const [v, hz] = pos.split('-');
  // Coordenadas en el espacio "visible" (origen abajo a la izquierda de lo que ve el usuario)
  const vx = hz === 'centro' ? (vw - ancho) / 2 : hz === 'derecha' ? vw - ancho - margen : margen;
  const vy = v === 'abajo' ? margen : vh - margen - tam;
  // Convertir al espacio real de la página
  let x, y;
  if (rot === 0) { x = vx; y = vy; }
  else if (rot === 90) { x = caja.width - vy; y = vx; }
  else if (rot === 180) { x = caja.width - vx; y = caja.height - vy; }
  else { x = vy; y = caja.height - vx; }
  p.drawText(texto, { x: x + caja.x, y: y + caja.y, size: tam, font: fuente, color, rotate: degrees(rot) });
}

// ---------------- Marca de agua ----------------
const marcaAgua = {
  id: 'marca-agua-pdf', acepta: PDF, varios: true, icono: '💧', titulo: 'Marca de agua', claves: 'sello confidencial texto',
  desc: 'Estampa un texto (por ejemplo «CONFIDENCIAL») sobre todas las páginas.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, multiple: true, boton: 'Añadir marca de agua',
    opciones: `
      <label>Texto <input type="text" name="texto" value="CONFIDENCIAL" maxlength="80"></label>
      <label>Disposición
        <select name="modo"><option value="centro">Una vez, en diagonal</option><option value="mosaico">Repetida (mosaico)</option></select></label>
      <label>Color <input type="color" name="color" value="#d9663b"></label>
      <label>Transparencia
        <select name="opacidad"><option value="0.15">Muy suave</option><option value="0.3" selected>Suave</option><option value="0.5">Media</option><option value="0.8">Fuerte</option></select></label>
      <label>Tamaño de letra <input type="number" name="tam" value="60" min="10" max="200"></label>`,
    async ejecutar(archivos, o) {
      const { StandardFonts, rgb, degrees } = await pdfLib();
      if (!o.texto.trim()) throw new Error('Escribe el texto de la marca de agua.');
      const texto = o.texto.normalize('NFC');
      const res = [];
      for (const f of archivos) {
        const doc = await abrirPdfLib(f);
        const fuente = await doc.embedFont(StandardFonts.HelveticaBold);
        const tam = parseFloat(o.tam) || 60;
        const ancho = fuente.widthOfTextAtSize(texto, tam);
        const color = rgb(...hexARgb(o.color));
        for (const p of doc.getPages()) {
          const { width: W, height: H } = p.getSize();
          const ang = 45 * Math.PI / 180;
          const estilo = { size: tam, font: fuente, color, opacity: parseFloat(o.opacidad), rotate: degrees(45) };
          if (o.modo === 'mosaico') {
            const paso = Math.max(ancho * 0.8, tam * 3);
            for (let y = -H; y < H * 1.5; y += tam * 4) for (let x = -W; x < W * 1.5; x += paso) p.drawText(texto, { ...estilo, x, y });
          } else {
            const x = W / 2 - (ancho / 2) * Math.cos(ang) + (tam / 3) * Math.sin(ang);
            const y = H / 2 - (ancho / 2) * Math.sin(ang) - (tam / 3) * Math.cos(ang);
            p.drawText(texto, { ...estilo, x, y });
          }
        }
        res.push({ blob: pdfBlob(await doc.save()), nombre: `${nombreBase(f.name)}-marca.pdf` });
      }
      return res;
    },
  }),
};

// ---------------- Comprimir ----------------
let trabajador, contador = 0;
function comprimirConGhostscript(bytes, nivel) {
  trabajador ??= new Worker(new URL('../gs-worker.js', import.meta.url), { type: 'module' });
  const id = ++contador;
  return new Promise((ok, mal) => {
    const escuchar = ({ data }) => {
      if (data.id !== id) return;
      trabajador.removeEventListener('message', escuchar);
      data.error ? mal(new Error('Ghostscript: ' + data.error)) : ok(data.salida);
    };
    trabajador.addEventListener('message', escuchar);
    trabajador.addEventListener('error', (e) => mal(new Error(e.message || 'No se pudo iniciar el compresor.')), { once: true });
    trabajador.postMessage({ id, bytes, nivel });
  });
}

const comprimir = {
  id: 'comprimir-pdf', acepta: PDF, varios: true, icono: '🗜️', titulo: 'Comprimir PDF', claves: 'reducir peso tamaño optimizar',
  desc: 'Reduce el peso de tus PDF manteniendo la mejor calidad posible.',
  aviso: 'La primera vez se descarga el motor de compresión (unos 16 MB) a tu navegador. Después funciona más rápido.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, multiple: true, boton: 'Comprimir',
    opciones: `
      <label>Nivel de compresión
        <select name="nivel">
          <option value="alta">Máxima (menos calidad, para enviar por correo)</option>
          <option value="media" selected>Recomendada (buena calidad)</option>
          <option value="baja">Ligera (casi sin pérdida, para imprimir)</option>
        </select></label>`,
    async ejecutar(archivos, o, estado) {
      const res = [];
      for (const [i, f] of archivos.entries()) {
        estado.mensaje(`Comprimiendo ${f.name} (${i + 1} de ${archivos.length})… puede tardar un poco.`);
        estado.progreso(i / archivos.length);
        const bytes = await leer(f);
        const salida = await comprimirConGhostscript(bytes, o.nivel);
        const mejor = salida.length < bytes.length ? salida : bytes;
        res.push({ blob: pdfBlob(mejor), nombre: `${nombreBase(f.name)}-comprimido.pdf`, original: f.size });
      }
      return res;
    },
  }),
};

// ---------------- Editar PDF ----------------

/** Color de fondo más frecuente alrededor de un recuadro (para la vista previa del texto editado). */
function colorFondo(canvas, x0, y0, x1, y1) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cuenta = new Map();
  const muestra = (x, y) => {
    x = Math.max(0, Math.min(canvas.width - 1, Math.round(x)));
    y = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
    const d = ctx.getImageData(x, y, 1, 1).data;
    const k = `${d[0] >> 3},${d[1] >> 3},${d[2] >> 3}`;
    const v = cuenta.get(k) || { n: 0, c: [d[0], d[1], d[2]] };
    v.n++; cuenta.set(k, v);
  };
  const pasos = 24;
  for (let i = 0; i <= pasos; i++) {
    const x = x0 + (x1 - x0) * i / pasos;
    muestra(x, y0 - 2); muestra(x, y1 + 2);
  }
  for (let i = 0; i <= 6; i++) { const y = y0 + (y1 - y0) * i / 6; muestra(x0 - 3, y); muestra(x1 + 3, y); }
  const [mejor] = [...cuenta.values()].sort((a, b) => b.n - a.n);
  return `rgb(${mejor.c.join(',')})`;
}

const cssFuente = (l) => l.mono ? '"Courier New", Courier, monospace' : l.serif ? '"Times New Roman", Times, Georgia, serif' : 'Arial, Helvetica, "Liberation Sans", sans-serif';
const rgbCss = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;

const editar = {
  id: 'editar-pdf', acepta: PDF, varios: false, icono: '✏️', titulo: 'Editar PDF', claves: 'escribir firmar anotar dibujar tapar texto imagen cambiar modificar',
  desc: 'Cambia el texto del PDF directamente, añade texto nuevo, imágenes o tu firma, y dibuja sobre las páginas.',
  aviso: 'Haz clic sobre cualquier texto para cambiarlo: se reemplaza en su sitio, con su tipo de letra, tamaño y color. Si escribes una letra que no estaba en el documento original, se usa la letra estándar más parecida.',
  async montar(c) {
    const estado = crearEstado();
    const zona = zonaArchivos({ accept: PDF, alElegir: cargar });
    const area = h('div');
    c.append(zona, area, estado.el);

    async function cargar([f]) {
      estado.mensaje('Abriendo el editor… (la primera vez tarda un poco más)');
      const [fabric, mupdf] = await Promise.all([cargarFabric(), cargarMupdf()]);
      const bytes = await leer(f);
      let pdf, docMu;
      try {
        pdf = await abrirPdfjs(bytes);
        docMu = mupdf.Document.openDocument(bytes, 'application/pdf');
      } catch { estado.mensaje('⚠️ No se pudo abrir el PDF (¿está protegido con contraseña?).', true); return; }
      zona.classList.add('oculto');
      // Escala para que la página quepa en pantalla (máximo 1,5 para que se vea nítida)
      const anchoPag1 = (await pdf.getPage(1)).getViewport({ scale: 1 }).width;
      const ESCALA = Math.max(0.5, Math.min(1.5, (Math.min(window.innerWidth, 1180) - 110) / anchoPag1));
      const capas = new Array(pdf.numPages).fill(null); // objetos añadidos (Fabric) por página
      const lineasPorPagina = new Map();
      const ediciones = new Map(); // "pagina:id" → { pagina, id, texto }
      let actual = 1;
      let modo = 'texto';

      const el = h('canvas');
      const lienzo = new fabric.Canvas(el, { preserveObjectStacking: true });
      const capaTexto = h('div', { class: 'capa-texto' });
      const color = h('input', { type: 'color', value: '#1a1a1a', title: 'Color' });
      const tamLetra = h('input', { type: 'number', value: 14, min: 6, max: 120, style: 'width:60px', title: 'Tamaño de letra' });
      const fuente = h('select', { title: 'Tipo de letra' }, ['Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana'].map((n) => h('option', { value: n }, n)));
      const infoPag = h('span', {});
      const contEdic = h('span', { class: 'ayuda' });
      const inputImg = h('input', { type: 'file', accept: 'image/*', class: 'oculto', onchange: insertarImagen });
      const btnModoTexto = h('button', { class: 'boton peque', onclick: () => ponerModo('texto') }, '✏️ Editar texto');
      const btnDibujar = h('button', { class: 'boton secundario peque', onclick: alternarDibujo }, '🖊️ Dibujar');
      const resultados = h('div');
      const hoja = h('div', { class: 'hoja-pdf' }, el, capaTexto);

      area.replaceChildren(h('div', { class: 'panel ancho', 'data-sin-guardar': 'si' },
        h('div', { class: 'barra-herr' },
          h('button', { class: 'boton secundario peque', onclick: () => irA(actual - 1) }, '◀'), infoPag,
          h('button', { class: 'boton secundario peque', onclick: () => irA(actual + 1) }, '▶'),
          h('span', { class: 'sep' }),
          btnModoTexto,
          h('button', { class: 'boton secundario peque', onclick: añadirTexto }, '🔤 Añadir texto'),
          h('button', { class: 'boton secundario peque', onclick: () => inputImg.click() }, '🖼️ Imagen o firma'), inputImg,
          h('button', { class: 'boton secundario peque', onclick: () => añadirRect(false) }, '▭ Recuadro'),
          btnDibujar,
          h('span', { class: 'sep' }),
          fuente, tamLetra, color,
          h('button', { class: 'boton secundario peque', title: 'Borrar lo seleccionado', onclick: borrarSel }, '🗑️'),
          h('span', { class: 'sep' }),
          contEdic,
          h('button', { class: 'boton peque', onclick: exportar }, '💾 Guardar PDF')),
        h('div', { class: 'lienzo-envoltura' }, hoja)), resultados);

      function ponerModo(m) {
        modo = m;
        hoja.classList.toggle('modo-texto', m === 'texto');
        btnModoTexto.classList.toggle('secundario', m !== 'texto');
        if (m === 'texto' && lienzo.isDrawingMode) alternarDibujo();
        if (m === 'texto') { lienzo.discardActiveObject(); lienzo.requestRenderAll(); }
      }

      const aplicarEstilo = () => {
        const o = lienzo.getActiveObject();
        if (lienzo.freeDrawingBrush) lienzo.freeDrawingBrush.color = color.value;
        if (!o) return;
        if (o.type === 'i-text' || o.type === 'textbox') o.set({ fill: color.value, fontSize: +tamLetra.value * ESCALA, fontFamily: fuente.value });
        else if (o.type === 'rect' || o.type === 'path') o.set({ stroke: color.value });
        lienzo.requestRenderAll();
      };
      [color, tamLetra, fuente].forEach((x) => x.addEventListener('input', aplicarEstilo));
      area.addEventListener('keydown', (e) => {
        if ((e.key === 'Delete') && modo === 'añadir' && !lienzo.getActiveObject()?.isEditing && !e.target.isContentEditable) borrarSel();
      });

      function guardarCapa() { capas[actual - 1] = lienzo.getObjects().length ? lienzo.toJSON() : null; }
      function contarEdiciones() {
        const n = [...ediciones.values()].length;
        contEdic.textContent = n ? `${n} texto(s) cambiado(s)` : '';
      }

      function lineasDe(n) {
        if (!lineasPorPagina.has(n)) {
          try { lineasPorPagina.set(n, extraerLineas(mupdf, docMu, n - 1).filter((l) => l.horizontal)); }
          catch (e) { console.warn(e); lineasPorPagina.set(n, []); }
        }
        return lineasPorPagina.get(n);
      }

      function pintarCapaTexto(n, fondo) {
        capaTexto.replaceChildren();
        capaTexto.style.width = fondo.width + 'px';
        capaTexto.style.height = fondo.height + 'px';
        for (const l of lineasDe(n)) {
          const [x0, y0, x1, y1] = l.bbox.map((v) => v * ESCALA);
          const clave = `${n - 1}:${l.id}`;
          const caja = h('div', {
            class: 'linea-pdf', spellcheck: 'false', title: 'Haz clic para editar',
            style: `left:${x0 - 1}px;top:${y0 - 1}px;min-width:${x1 - x0 + 2}px;height:${y1 - y0 + 2}px;line-height:${y1 - y0 + 2}px;` +
              `font-family:${cssFuente(l)};font-size:${(l.tam / l.escala) * ESCALA}px;--ex:${(l.escala * l.escala).toFixed(4)};font-weight:${l.negrita ? 700 : 400};font-style:${l.cursiva ? 'italic' : 'normal'};color:${rgbCss(l.color)}`,
          });
          const fondoCss = colorFondo(fondo, x0, y0, x1, y1);
          const mostrar = (texto) => { caja.textContent = texto; caja.classList.add('editada'); caja.style.background = fondoCss; };
          if (ediciones.has(clave)) mostrar(ediciones.get(clave).texto);
          caja.addEventListener('click', () => {
            if (modo !== 'texto' || caja.isContentEditable) return;
            if (!caja.classList.contains('editada')) mostrar(l.texto);
            caja.contentEditable = 'true';
            caja.focus();
            const sel = getSelection(); sel.selectAllChildren(caja); sel.collapseToEnd();
          });
          caja.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); caja.blur(); } });
          caja.addEventListener('blur', () => {
            caja.contentEditable = 'false';
            const texto = caja.textContent.replace(/\s+/g, ' ');
            if (texto === l.texto) { ediciones.delete(clave); caja.classList.remove('editada'); caja.textContent = ''; caja.style.background = ''; }
            else ediciones.set(clave, { pagina: n - 1, id: l.id, texto });
            contarEdiciones();
          });
          capaTexto.append(caja);
        }
      }

      async function irA(n) {
        if (n < 1 || n > pdf.numPages) return;
        document.activeElement?.blur?.();
        guardarCapa();
        actual = n;
        infoPag.textContent = `Página ${n} de ${pdf.numPages}`;
        const fondo = await renderPagina(pdf, n, ESCALA);
        lienzo.clear();
        lienzo.setDimensions({ width: fondo.width, height: fondo.height });
        hoja.style.width = fondo.width + 'px';
        hoja.style.height = fondo.height + 'px';
        if (capas[n - 1]) await lienzo.loadFromJSON(capas[n - 1]);
        lienzo.backgroundImage = new fabric.FabricImage(fondo, { excludeFromExport: true });
        lienzo.requestRenderAll();
        pintarCapaTexto(n, fondo);
      }

      function nuevoObjeto(o) { ponerModo('añadir'); lienzo.add(o); lienzo.setActiveObject(o); }
      function añadirTexto() {
        const t = new fabric.IText('Escribe aquí', { left: 60, top: 60, fontSize: +tamLetra.value * ESCALA, fill: color.value, fontFamily: fuente.value });
        nuevoObjeto(t); t.enterEditing(); t.selectAll();
      }
      function añadirRect() {
        nuevoObjeto(new fabric.Rect({ left: 80, top: 80, width: 200, height: 50, fill: 'transparent', stroke: color.value, strokeWidth: 3, strokeUniform: true }));
      }
      async function insertarImagen() {
        const f2 = inputImg.files[0]; inputImg.value = '';
        if (!f2) return;
        const img = await cargarImagen(f2);
        const fi = new fabric.FabricImage(imagenACanvas(img), { left: 60, top: 60 });
        fi.scaleToWidth(Math.min(lienzo.width * 0.4, img.naturalWidth));
        nuevoObjeto(fi);
      }
      function alternarDibujo() {
        lienzo.isDrawingMode = !lienzo.isDrawingMode;
        if (lienzo.isDrawingMode) {
          ponerModo('añadir');
          lienzo.isDrawingMode = true;
          lienzo.freeDrawingBrush = new fabric.PencilBrush(lienzo);
          lienzo.freeDrawingBrush.color = color.value;
          lienzo.freeDrawingBrush.width = 3;
        }
        btnDibujar.textContent = lienzo.isDrawingMode ? '✋ Dejar de dibujar' : '🖊️ Dibujar';
      }
      lienzo.on('mouse:down', () => { if (modo === 'texto') ponerModo('añadir'); });
      function borrarSel() { lienzo.getActiveObjects().forEach((o) => lienzo.remove(o)); lienzo.discardActiveObject(); lienzo.requestRenderAll(); }

      async function exportar() {
        document.activeElement?.blur?.();
        lienzo.discardActiveObject();
        guardarCapa();
        estado.mensaje('Guardando…');
        try {
          let base = bytes, aviso = '';
          if (ediciones.size) {
            const r = aplicarEdiciones(mupdf, bytes, [...ediciones.values()]);
            base = r.bytes;
            if (r.sustituidas) aviso = ` En ${r.sustituidas} texto(s) se usó una letra parecida porque la original no tenía algunos caracteres.`;
          }
          const { PDFDocument, degrees } = await pdfLib();
          const doc = await PDFDocument.load(base);
          const aux = new fabric.StaticCanvas(h('canvas'));
          for (let i = 0; i < capas.length; i++) {
            if (!capas[i]) continue;
            const pag = doc.getPage(i);
            const vista = (await pdf.getPage(i + 1)).getViewport({ scale: ESCALA });
            aux.clear();
            aux.setDimensions({ width: vista.width, height: vista.height });
            await aux.loadFromJSON(capas[i]);
            aux.backgroundImage = null;
            aux.renderAll();
            const png = await doc.embedPng(aux.toDataURL({ format: 'png', multiplier: Math.max(2, 3 / ESCALA) }));
            const rot = pag.getRotation().angle % 360;
            const caja = pag.getCropBox();
            const W = caja.width, H = caja.height;
            const pos = { 0: [0, 0], 90: [W, 0], 180: [W, H], 270: [0, H] }[rot] || [0, 0];
            const [w, hh] = rot % 180 ? [H, W] : [W, H];
            pag.drawImage(png, { x: caja.x + pos[0], y: caja.y + pos[1], width: w, height: hh, rotate: degrees(rot) });
          }
          estado.mensaje(aviso.trim());
          resultados.replaceChildren(panelResultados([{ blob: pdfBlob(await doc.save()), nombre: `${nombreBase(f.name)}-editado.pdf` }]));
          resultados.scrollIntoView({ behavior: 'smooth' });
        } catch (e) {
          console.error(e);
          estado.mensaje('⚠️ ' + e.message, true);
        }
      }

      estado.limpiar();
      ponerModo('texto');
      await irA(1);
    }
  },
};

export default [unir, dividir, comprimir, organizar, rotar, editar, numerar, marcaAgua];
