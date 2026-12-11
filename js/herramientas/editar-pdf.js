// Editor de PDF: todas las páginas seguidas (se baja con la rueda del ratón), edición del texto original,
// mover líneas de texto, resaltar/subrayar/tachar por colores y añadir textos, imágenes, recuadros y dibujos.
import { h, pdfLib, abrirPdfjs, leer, nombreBase, pdfBlob, hexARgb, cargarFabric, cargarMupdf, cargarImagen, imagenACanvas } from '../util.js?v=202612110048';
import { extraerLineas, aplicarEdiciones, aplicarResaltes } from '../pdf-texto.js?v=202612110048';
import { zonaArchivos, crearEstado, panelResultados } from '../ui.js?v=202612110048';

const PDF = '.pdf,application/pdf';

const COLORES = [
  ['#ffe14d', 'Amarillo'], ['#8ce99a', 'Verde'], ['#74c0fc', 'Celeste'],
  ['#ffa8d5', 'Rosa'], ['#ffc078', 'Naranja'], ['#ff6b6b', 'Rojo'], ['#b197fc', 'Morado'],
];
const TIPOS = {
  Highlight: { texto: '🖍️ Resaltar', ayuda: 'Arrastra sobre el texto para resaltarlo con el color elegido' },
  Underline: { texto: 'U̲ Subrayar', ayuda: 'Arrastra sobre el texto para subrayarlo' },
  StrikeOut: { texto: 'S̶ Tachar', ayuda: 'Arrastra sobre el texto para tacharlo' },
};

const cssFuente = (l) => l.mono ? '"Courier New", Courier, monospace' : l.serif ? '"Times New Roman", Times, Georgia, serif' : 'Arial, Helvetica, "Liberation Sans", sans-serif';
const rgbCss = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;

/** Color de fondo más frecuente alrededor de un recuadro (para tapar el texto original en la vista previa). */
function colorFondo(canvas, k, x0, y0, x1, y1) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cuenta = new Map();
  const muestra = (x, y) => {
    x = Math.max(0, Math.min(canvas.width - 1, Math.round(x * k)));
    y = Math.max(0, Math.min(canvas.height - 1, Math.round(y * k)));
    const d = ctx.getImageData(x, y, 1, 1).data;
    const clave = `${d[0] >> 3},${d[1] >> 3},${d[2] >> 3}`;
    const v = cuenta.get(clave) || { n: 0, c: [d[0], d[1], d[2]] };
    v.n++; cuenta.set(clave, v);
  };
  for (let i = 0; i <= 24; i++) { const x = x0 + (x1 - x0) * i / 24; muestra(x, y0 - 2); muestra(x, y1 + 2); }
  for (let i = 0; i <= 6; i++) { const y = y0 + (y1 - y0) * i / 6; muestra(x0 - 3, y); muestra(x1 + 3, y); }
  const [mejor] = [...cuenta.values()].sort((a, b) => b.n - a.n);
  return `rgb(${mejor.c.join(',')})`;
}

const ayuda = h('div', {},
  h('p', { style: 'margin:0 0 6px' }, 'Todas las páginas se muestran seguidas: baja con la rueda del ratón. Las herramientas están en la barra de arriba.'),
  h('ul', { style: 'margin:0;padding-left:18px' },
    h('li', {}, h('b', {}, '✏️ Editar texto: '), 'haz clic sobre cualquier texto para cambiarlo. Se reemplaza en su sitio, con su tipo de letra, tamaño y color.'),
    h('li', {}, h('b', {}, '✥ Mover texto: '), 'haz clic en una línea, o arrastra un recuadro para elegir varias (una oración, un párrafo), y arrástralas a otro lugar. Las flechas del teclado las mueven poco a poco y Supr las borra.'),
    h('li', {}, h('b', {}, '🖍️ Resaltar, subrayar o tachar: '), 'elige el color y arrastra sobre el texto. Haz clic sobre una marca para quitarla. Se guardan como resaltados reales del PDF.'),
    h('li', {}, h('b', {}, '👆 Seleccionar: '), 'mueve, cambia de tamaño o borra lo que añadiste (textos nuevos, imágenes, firmas, recuadros y dibujos).')),
  h('p', { style: 'margin:6px 0 0' }, 'Si escribes una letra que no estaba en el documento original, se usa la letra estándar más parecida.'));

export default {
  id: 'editar-pdf', acepta: PDF, varios: false, icono: '✏️', titulo: 'Editar PDF', ancha: true,
  claves: 'escribir firmar anotar dibujar tapar texto imagen cambiar modificar resaltar subrayar tachar mover marcar',
  desc: 'Cambia o mueve el texto del PDF, resáltalo por colores, añade texto, imágenes o tu firma, y dibuja sobre las páginas.',
  aviso: ayuda,
  async montar(c) {
    const estado = crearEstado();
    const zona = zonaArchivos({ accept: PDF, alElegir: cargar });
    const area = h('div');
    c.append(zona, estado.el, area);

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
      const N = pdf.numPages;
      // Escala para que la página quepa a lo ancho (máximo 1,5); el dibujo usa la densidad real de la pantalla para verse nítido.
      const anchoPag1 = (await pdf.getPage(1)).getViewport({ scale: 1 }).width;
      const ESCALA = Math.max(0.5, Math.min(1.5, (Math.min(window.innerWidth, 1500) - 70) / anchoPag1));
      const DPR = Math.min(2, window.devicePixelRatio || 1);
      const cabecera = document.querySelector('.cabecera');

      const ediciones = new Map(); // "pagina:id" → { pagina, id, texto, dx, dy }
      const paginas = [];
      let actual = 1;
      let modo = 'texto';
      let tipoResalte = 'Highlight';
      let colorResalte = COLORES[0][0];
      let dibujando = false;
      const seleccion = new Set(); // líneas elegidas en «Mover texto»

      // ---------- Barra de herramientas (va en la cinta superior) ----------
      const color = h('input', { type: 'color', value: '#1a1a1a', title: 'Color del texto, recuadro o dibujo' });
      const tamLetra = h('input', { type: 'number', value: 14, min: 6, max: 120, style: 'width:56px', title: 'Tamaño de letra' });
      const fuente = h('select', { title: 'Tipo de letra' }, ['Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana'].map((n) => h('option', { value: n }, n)));
      const irPag = h('input', { type: 'number', min: 1, max: N, value: 1, style: 'width:54px', title: 'Escribe un número para ir a esa página' });
      irPag.addEventListener('change', () => irA(+irPag.value));
      const contEdic = h('span', { class: 'ayuda' });
      const inputImg = h('input', { type: 'file', accept: 'image/*', class: 'oculto', onchange: insertarImagen });
      const btn = (texto, titulo, onclick) => h('button', { type: 'button', class: 'boton secundario peque', title: titulo, onclick }, texto);
      const botones = {
        texto: btn('✏️ Editar texto', 'Haz clic sobre un texto del PDF para cambiarlo', () => ponerModo('texto')),
        mover: btn('✥ Mover texto', 'Elige líneas de texto (clic o recuadro) y arrástralas a otro lugar', () => ponerModo('mover')),
        añadir: btn('👆 Seleccionar', 'Mover, cambiar de tamaño o borrar lo que añadiste', () => ponerModo('añadir')),
      };
      for (const [tipo, d] of Object.entries(TIPOS)) botones[tipo] = btn(d.texto, d.ayuda, () => ponerModo('resaltar', tipo));
      const muestras = COLORES.map(([c, nombre]) => {
        const b = h('button', { type: 'button', class: 'muestra', style: `--c:${c}`, title: nombre, 'aria-label': `Color ${nombre}` });
        b.addEventListener('click', () => {
          colorResalte = c;
          muestras.forEach((m) => m.classList.toggle('elegida', m === b));
          if (modo !== 'resaltar') ponerModo('resaltar', tipoResalte);
        });
        return b;
      });
      muestras[0].classList.add('elegida');
      const btnDibujar = btn('🖊️ Dibujar', 'Dibuja a mano alzada sobre la página', alternarDibujo);
      const sep = () => h('span', { class: 'sep' });
      const barra = h('div', { class: 'barra-herr' },
        h('label', { class: 'pagina-info' }, 'Página', irPag, `de ${N}`), sep(),
        botones.texto, botones.mover, sep(),
        botones.Highlight, botones.Underline, botones.StrikeOut, h('span', { class: 'muestras' }, muestras), sep(),
        btn('🔤 Añadir texto', 'Escribe un texto nuevo en la página', añadirTexto),
        btn('🖼️ Imagen o firma', 'Inserta una imagen o una foto de tu firma', () => inputImg.click()), inputImg,
        btn('▭ Recuadro', 'Añade un recuadro', añadirRect), btnDibujar, botones.añadir, sep(),
        fuente, tamLetra, color,
        btn('🗑️', 'Borrar lo seleccionado (Supr)', borrarSel), sep(),
        contEdic,
        h('button', { type: 'button', class: 'boton peque', onclick: exportar }, '💾 Guardar PDF'),
        estado.el);
      estado.el.classList.add('estado-cinta');
      document.getElementById('cinta').replaceChildren(barra);

      // ---------- Páginas (todas seguidas) ----------
      const cont = h('div', { class: 'paginas-pdf' });
      area.replaceChildren(h('div', { 'data-sin-guardar': 'si' }, cont));
      for (let n = 1; n <= N; n++) {
        const vp = (await pdf.getPage(n)).getViewport({ scale: ESCALA });
        const w = Math.ceil(vp.width), alto = Math.ceil(vp.height);
        const fondo = h('canvas', { class: 'fondo-pdf', width: 1, height: 1 });
        const capaResalte = h('div', { class: 'capa-resalte' });
        const capaFabric = h('div', { class: 'capa-fabric' });
        const capaTexto = h('div', { class: 'capa-texto' });
        const hoja = h('div', { class: 'hoja-pdf', style: `width:${w}px;height:${alto}px` }, fondo, capaResalte, capaFabric, capaTexto);
        const fig = h('figure', { class: 'pagina-pdf' }, hoja, h('figcaption', {}, `Página ${n} de ${N}`));
        const p = { n, w, alto, fig, hoja, fondo, capaResalte, capaFabric, capaTexto, lienzo: null, lineas: null, estados: [], resaltes: [], dibujada: false, cerca: false, token: 0 };
        hoja._p = p;
        capaTexto.addEventListener('pointerdown', (e) => {
          actual = n;
          if (modo === 'mover') empezarMover(e, p);
          else if (modo === 'resaltar') empezarResalte(e, p);
        });
        hoja.addEventListener('pointerdown', () => { actual = n; if (modo === 'añadir' && !p.lienzo) crearLienzo(p); });
        paginas.push(p);
        cont.append(fig);
      }

      // Solo se dibujan las páginas cercanas a la pantalla; las lejanas se liberan para no gastar memoria.
      const observador = new IntersectionObserver((entradas) => {
        for (const en of entradas) {
          const p = en.target._p;
          p.cerca = en.isIntersecting;
          if (p.cerca) mostrarPagina(p);
          else liberarPagina(p);
        }
      }, { rootMargin: '1200px 0px' });
      paginas.forEach((p) => observador.observe(p.hoja));

      async function mostrarPagina(p) {
        if (!p.lineas) pintarCapaTexto(p);
        if (modo === 'añadir') crearLienzo(p);
        if (p.dibujada) return;
        p.dibujada = true;
        const token = ++p.token;
        const pag = await pdf.getPage(p.n);
        const vp = pag.getViewport({ scale: ESCALA * DPR });
        const lienzo = document.createElement('canvas');
        lienzo.width = Math.ceil(vp.width); lienzo.height = Math.ceil(vp.height);
        const ctx = lienzo.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, lienzo.width, lienzo.height);
        try { await pag.render({ canvasContext: ctx, canvas: lienzo, viewport: vp }).promise; } catch (e) { console.warn(e); }
        if (token !== p.token) return; // se liberó mientras se dibujaba
        p.fondo.width = lienzo.width; p.fondo.height = lienzo.height;
        p.fondo.getContext('2d').drawImage(lienzo, 0, 0);
        lienzo.width = 0;
      }
      function liberarPagina(p) {
        if (!p.dibujada) return;
        p.token++;
        p.dibujada = false;
        p.fondo.width = 1; p.fondo.height = 1;
        // Una capa de dibujo vacía tampoco hace falta
        if (p.lienzo && !p.lienzo.getObjects().length && !(dibujando && p.n === actual)) quitarLienzo(p);
      }

      // ---------- Capa de dibujo (Fabric) por página: solo se crea cuando hace falta ----------
      function crearLienzo(p) {
        if (p.lienzo) return p.lienzo;
        const el = h('canvas');
        p.capaFabric.append(el);
        const lz = new fabric.Canvas(el, { preserveObjectStacking: true, width: p.w, height: p.alto });
        lz.isDrawingMode = dibujando;
        if (dibujando) ponerPincel(lz);
        const soloEste = () => { actual = p.n; paginas.forEach((o) => { if (o.lienzo && o.lienzo !== lz) { o.lienzo.discardActiveObject(); o.lienzo.requestRenderAll(); } }); };
        lz.on('selection:created', soloEste);
        lz.on('selection:updated', soloEste);
        lz.on('mouse:down', () => { actual = p.n; });
        p.lienzo = lz;
        return lz;
      }
      function quitarLienzo(p) {
        p.lienzo.dispose();
        p.capaFabric.replaceChildren();
        p.lienzo = null;
      }
      const lienzos = () => paginas.filter((p) => p.lienzo).map((p) => p.lienzo);
      const objetoActivo = () => lienzos().map((l) => l.getActiveObject()).find(Boolean);
      function ponerPincel(lz) {
        lz.freeDrawingBrush = new fabric.PencilBrush(lz);
        lz.freeDrawingBrush.color = color.value;
        lz.freeDrawingBrush.width = 3;
      }

      function ponerModo(m, tipo) {
        modo = m;
        if (tipo) tipoResalte = tipo;
        cont.dataset.modo = m;
        cont.dataset.tipo = tipoResalte;
        for (const [k, b] of Object.entries(botones)) {
          const activo = k === m || (m === 'resaltar' && k === tipoResalte);
          b.classList.toggle('secundario', !activo);
        }
        if (m !== 'añadir') {
          if (dibujando) alternarDibujo();
          lienzos().forEach((l) => { l.discardActiveObject(); l.requestRenderAll(); });
          // Las capas de dibujo vacías se quitan
          paginas.forEach((p) => { if (p.lienzo && !p.lienzo.getObjects().length) quitarLienzo(p); });
        } else {
          paginas.forEach((p) => { if (p.cerca) crearLienzo(p); });
        }
        if (m !== 'mover') limpiarSeleccion();
      }

      const aplicarEstilo = () => {
        const o = objetoActivo();
        lienzos().forEach((l) => { if (l.freeDrawingBrush) l.freeDrawingBrush.color = color.value; });
        if (!o) return;
        if (o.type === 'i-text' || o.type === 'textbox') o.set({ fill: color.value, fontSize: +tamLetra.value * ESCALA, fontFamily: fuente.value });
        else if (o.type === 'rect' || o.type === 'path') o.set({ stroke: color.value });
        o.canvas?.requestRenderAll();
      };
      [color, tamLetra, fuente].forEach((x) => x.addEventListener('input', aplicarEstilo));

      // ---------- Texto original: editar y mover ----------
      function lineasDe(p) {
        if (!p.lineas) {
          try { p.lineas = extraerLineas(mupdf, docMu, p.n - 1).filter((l) => l.horizontal); }
          catch (e) { console.warn(e); p.lineas = []; }
        }
        return p.lineas;
      }

      function contarEdiciones() {
        const n = ediciones.size;
        const r = paginas.reduce((s, p) => s + p.resaltes.length, 0);
        contEdic.textContent = [n ? `${n} texto(s) cambiado(s)` : '', r ? `${r} marca(s)` : ''].filter(Boolean).join(' · ');
      }

      function actualizarLinea(est) {
        const { l, caja, tapa, p } = est;
        const cambiada = est.texto !== l.texto || est.dx || est.dy;
        caja.style.left = (est.x0 - 1 + est.dx * ESCALA) + 'px';
        caja.style.top = (est.y0 - 1 + est.dy * ESCALA) + 'px';
        if (cambiada || caja.isContentEditable) {
          if (!caja.isContentEditable) caja.textContent = est.texto;
          caja.classList.add('editada');
          if (!est.fondoCss && p.dibujada) est.fondoCss = colorFondo(p.fondo, DPR, est.x0, est.y0, est.x1, est.y1);
          tapa.style.background = est.fondoCss || '#fff';
          tapa.classList.remove('oculto');
        } else {
          caja.textContent = '';
          caja.classList.remove('editada');
          tapa.classList.add('oculto');
        }
        caja.classList.toggle('movida', !!(est.dx || est.dy));
        if (cambiada) ediciones.set(est.clave, { pagina: p.n - 1, id: l.id, texto: est.texto, dx: est.dx, dy: est.dy });
        else ediciones.delete(est.clave);
        contarEdiciones();
      }

      function pintarCapaTexto(p) {
        for (const l of lineasDe(p)) {
          const [x0, y0, x1, y1] = l.bbox.map((v) => v * ESCALA);
          const tapa = h('div', { class: 'tapa-pdf oculto', style: `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px` });
          const caja = h('div', {
            class: 'linea-pdf', spellcheck: 'false',
            style: `min-width:${x1 - x0 + 2}px;height:${y1 - y0 + 2}px;line-height:${y1 - y0 + 2}px;` +
              `font-family:${cssFuente(l)};font-size:${(l.tam / l.escala) * ESCALA}px;--ex:${(l.escala * l.escala).toFixed(4)};font-weight:${l.negrita ? 700 : 400};font-style:${l.cursiva ? 'italic' : 'normal'};color:${rgbCss(l.color)}`,
          });
          const est = { l, p, caja, tapa, clave: `${p.n - 1}:${l.id}`, x0, y0, x1, y1, texto: l.texto, dx: 0, dy: 0 };
          caja._est = est;
          caja.addEventListener('click', () => {
            if (modo !== 'texto' || caja.isContentEditable) return;
            caja.contentEditable = 'true';
            caja.textContent = est.texto;
            actualizarLinea(est);
            caja.focus();
            const sel = getSelection(); sel.selectAllChildren(caja); sel.collapseToEnd();
          });
          caja.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); caja.blur(); } });
          caja.addEventListener('blur', () => {
            if (!caja.isContentEditable) return;
            caja.contentEditable = 'false';
            est.texto = caja.textContent.replace(/\s+/g, ' ');
            actualizarLinea(est);
          });
          p.estados.push(est);
          p.capaTexto.prepend(tapa);
          p.capaTexto.append(caja);
          actualizarLinea(est);
        }
      }

      function limpiarSeleccion() {
        seleccion.forEach((s) => s.caja.classList.remove('seleccionada'));
        seleccion.clear();
      }
      function elegir(est, si = true) {
        if (si) { seleccion.add(est); est.caja.classList.add('seleccionada'); }
        else { seleccion.delete(est); est.caja.classList.remove('seleccionada'); }
      }
      const puntoEn = (p, ev) => {
        const r = p.capaTexto.getBoundingClientRect();
        return [(ev.clientX - r.left) / ESCALA, (ev.clientY - r.top) / ESCALA];
      };
      /** Sigue el puntero hasta que se suelta. */
      function arrastrar(e, alMover, alSoltar) {
        const objetivo = e.currentTarget;
        objetivo.setPointerCapture?.(e.pointerId);
        const mover = (ev) => alMover(ev);
        const soltar = (ev) => {
          objetivo.removeEventListener('pointermove', mover);
          objetivo.removeEventListener('pointerup', soltar);
          objetivo.removeEventListener('pointercancel', soltar);
          alSoltar(ev);
        };
        objetivo.addEventListener('pointermove', mover);
        objetivo.addEventListener('pointerup', soltar);
        objetivo.addEventListener('pointercancel', soltar);
      }

      function empezarMover(e, p) {
        e.preventDefault();
        const caja = e.target.closest('.linea-pdf');
        // La selección es de una sola página a la vez
        if ([...seleccion].some((s) => s.p !== p)) limpiarSeleccion();
        if (caja) {
          const est = caja._est;
          if (e.shiftKey || e.ctrlKey || e.metaKey) { elegir(est, !seleccion.has(est)); if (!seleccion.has(est)) return; }
          else if (!seleccion.has(est)) { limpiarSeleccion(); elegir(est); }
          const inicio = [...seleccion].map((s) => [s, s.dx, s.dy]);
          const sx = e.clientX, sy = e.clientY;
          arrastrar(e, (ev) => {
            const ddx = (ev.clientX - sx) / ESCALA, ddy = (ev.clientY - sy) / ESCALA;
            for (const [s, dx, dy] of inicio) { s.dx = dx + ddx; s.dy = dy + ddy; actualizarLinea(s); }
          }, () => {});
          return;
        }
        // Recuadro de selección: elige todas las líneas que toca
        if (!e.shiftKey && !e.ctrlKey) limpiarSeleccion();
        const [ax, ay] = puntoEn(p, e);
        const marco = h('div', { class: 'marco-sel' });
        p.capaTexto.append(marco);
        let r = [ax, ay, ax, ay];
        arrastrar(e, (ev) => {
          const [bx, by] = puntoEn(p, ev);
          r = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
          Object.assign(marco.style, { left: r[0] * ESCALA + 'px', top: r[1] * ESCALA + 'px', width: (r[2] - r[0]) * ESCALA + 'px', height: (r[3] - r[1]) * ESCALA + 'px' });
        }, () => {
          marco.remove();
          for (const s of p.estados) {
            const [x0, y0, x1, y1] = s.l.bbox;
            const bx0 = x0 + s.dx, by0 = y0 + s.dy, bx1 = x1 + s.dx, by1 = y1 + s.dy;
            if (bx1 >= r[0] && bx0 <= r[2] && by1 >= r[1] && by0 <= r[3]) elegir(s);
          }
        });
      }

      // ---------- Resaltar, subrayar y tachar ----------
      function letrasDe(p) {
        if (!p.letras) p.letras = lineasDe(p).flatMap((l) => l.cajas.map((b) => ({ b, l })));
        return p.letras;
      }
      function letraCercana(p, x, y) {
        let mejor = -1, md = Infinity;
        letrasDe(p).forEach(({ b, l }, i) => {
          const dy = y < l.bbox[1] ? l.bbox[1] - y : y > l.bbox[3] ? y - l.bbox[3] : 0;
          const dx = x < b[0] ? b[0] - x : x > b[2] ? x - b[2] : 0;
          const d = dy * 8 + dx;
          if (d < md) { md = d; mejor = i; }
        });
        return md < 400 ? mejor : -1;
      }
      /** Rectángulos (uno por línea) que cubren las letras de a a b. */
      function rectsEntre(p, a, b) {
        const [i0, i1] = a < b ? [a, b] : [b, a];
        const porLinea = new Map();
        for (const { b: c, l } of letrasDe(p).slice(i0, i1 + 1)) {
          const r = porLinea.get(l);
          if (r) { r[0] = Math.min(r[0], c[0]); r[2] = Math.max(r[2], c[2]); }
          else porLinea.set(l, [c[0], l.bbox[1], c[2], l.bbox[3]]);
        }
        return [...porLinea.values()];
      }
      const divResalte = (tipo, c, [x0, y0, x1, y1], i) => h('div', {
        class: `resalte ${tipo}`, 'data-i': i,
        style: `--c:${c};left:${x0 * ESCALA}px;top:${y0 * ESCALA}px;width:${(x1 - x0) * ESCALA}px;height:${(y1 - y0) * ESCALA}px`,
      });
      function pintarResaltes(p) {
        p.capaResalte.replaceChildren(...p.resaltes.flatMap((r, i) => r.rects.map((rc) => divResalte(r.tipo, r.color, rc, i))));
        contarEdiciones();
      }
      function empezarResalte(e, p) {
        e.preventDefault();
        const [x, y] = puntoEn(p, e);
        const a = letraCercana(p, x, y);
        const sx = e.clientX, sy = e.clientY;
        let b = a, movido = false;
        const previa = h('div', { class: 'previa-resalte' });
        p.capaResalte.append(previa);
        arrastrar(e, (ev) => {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) movido = true;
          if (a < 0) return;
          const [x2, y2] = puntoEn(p, ev);
          const n = letraCercana(p, x2, y2);
          if (n >= 0) b = n;
          previa.replaceChildren(...rectsEntre(p, a, b).map((rc) => divResalte(tipoResalte, colorResalte, rc, -1)));
        }, () => {
          previa.remove();
          if (movido && a >= 0) {
            p.resaltes.push({ tipo: tipoResalte, color: colorResalte, rects: rectsEntre(p, a, b) });
            pintarResaltes(p);
          } else if (!movido) {
            // Un clic sobre una marca la quita
            const i = p.resaltes.findIndex((r) => r.rects.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1));
            if (i >= 0) { p.resaltes.splice(i, 1); pintarResaltes(p); }
          }
        });
      }

      // ---------- Navegación entre páginas ----------
      const ajustarCabecera = () => document.documentElement.style.setProperty('--alto-cabecera', cabecera.offsetHeight + 'px');
      ajustarCabecera();
      function irA(n) {
        n = Math.max(1, Math.min(N, Math.round(n) || 1));
        paginas[n - 1].fig.scrollIntoView({ block: 'start' });
      }
      let pendiente = false;
      function alDesplazar() {
        if (!cont.isConnected) { window.removeEventListener('scroll', alDesplazar); window.removeEventListener('resize', ajustarCabecera); document.removeEventListener('keydown', teclas); return; }
        if (pendiente) return;
        pendiente = true;
        requestAnimationFrame(() => {
          pendiente = false;
          const medio = (cabecera.offsetHeight + innerHeight) / 2;
          const p = paginas.find((q) => { const r = q.fig.getBoundingClientRect(); return r.bottom >= medio; }) || paginas[N - 1];
          if (!dibujando) actual = p.n;
          if (document.activeElement !== irPag) irPag.value = p.n;
        });
      }
      window.addEventListener('scroll', alDesplazar, { passive: true });
      window.addEventListener('resize', ajustarCabecera);

      // ---------- Objetos añadidos ----------
      function nuevoObjeto(o) {
        ponerModo('añadir');
        const p = paginas[actual - 1];
        const lz = crearLienzo(p);
        // Aparece en la parte visible de la página
        const r = p.hoja.getBoundingClientRect();
        const arriba = Math.max(0, cabecera.offsetHeight - r.top) + 40;
        o.set({ left: 60, top: Math.min(arriba, Math.max(0, p.alto - 80)) });
        lz.add(o);
        lz.setActiveObject(o);
        lz.requestRenderAll();
        return o;
      }
      function añadirTexto() {
        const t = nuevoObjeto(new fabric.IText('Escribe aquí', { fontSize: +tamLetra.value * ESCALA, fill: color.value, fontFamily: fuente.value }));
        t.enterEditing(); t.selectAll();
      }
      function añadirRect() {
        nuevoObjeto(new fabric.Rect({ width: 200, height: 50, fill: 'transparent', stroke: color.value, strokeWidth: 3, strokeUniform: true }));
      }
      async function insertarImagen() {
        const f2 = inputImg.files[0]; inputImg.value = '';
        if (!f2) return;
        const img = await cargarImagen(f2);
        const fi = new fabric.FabricImage(imagenACanvas(img));
        fi.scaleToWidth(Math.min(paginas[actual - 1].w * 0.4, img.naturalWidth));
        nuevoObjeto(fi);
      }
      function alternarDibujo() {
        dibujando = !dibujando;
        if (dibujando) ponerModo('añadir');
        lienzos().forEach((l) => { l.isDrawingMode = dibujando; if (dibujando) ponerPincel(l); });
        btnDibujar.textContent = dibujando ? '✋ Dejar de dibujar' : '🖊️ Dibujar';
        btnDibujar.classList.toggle('secundario', !dibujando);
      }

      function borrarTextoElegido() {
        for (const s of seleccion) { s.texto = ''; actualizarLinea(s); }
      }
      function borrarSel() {
        if (modo === 'mover' && seleccion.size) { borrarTextoElegido(); return; }
        for (const l of lienzos()) {
          const objs = l.getActiveObjects();
          if (objs.some((o) => o.isEditing)) continue;
          objs.forEach((o) => l.remove(o));
          l.discardActiveObject(); l.requestRenderAll();
        }
      }
      function teclas(e) {
        if (!cont.isConnected) return;
        const t = e.target;
        if (t.isContentEditable || /INPUT|SELECT|TEXTAREA/.test(t.tagName)) return;
        if (objetoActivo()?.isEditing) return;
        if (modo === 'mover' && seleccion.size) {
          const paso = e.shiftKey ? 10 : 1;
          const d = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] }[e.key];
          if (d) { e.preventDefault(); for (const s of seleccion) { s.dx += d[0]; s.dy += d[1]; actualizarLinea(s); } return; }
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); borrarTextoElegido(); return; }
          if (e.key === 'Escape') { limpiarSeleccion(); return; }
        }
        if (modo === 'añadir' && (e.key === 'Delete' || e.key === 'Backspace') && objetoActivo()) { e.preventDefault(); borrarSel(); }
      }
      document.addEventListener('keydown', teclas);

      // ---------- Guardar ----------
      async function exportar() {
        document.activeElement?.blur?.();
        lienzos().forEach((l) => { l.discardActiveObject(); l.renderAll(); });
        estado.mensaje('Guardando…');
        try {
          let base = bytes, aviso = '';
          if (ediciones.size) {
            const r = aplicarEdiciones(mupdf, bytes, [...ediciones.values()]);
            base = r.bytes;
            if (r.sustituidas) aviso = `En ${r.sustituidas} texto(s) se usó una letra parecida porque la original no tenía algunos caracteres.`;
          }
          const marcas = paginas.flatMap((p) => p.resaltes.map((r) => ({ ...r, pagina: p.n - 1, color: hexARgb(r.color) })));
          if (marcas.length) base = aplicarResaltes(mupdf, base, marcas);
          const { PDFDocument, degrees } = await pdfLib();
          const doc = await PDFDocument.load(base);
          for (const p of paginas) {
            const lz = p.lienzo;
            if (!lz || !lz.getObjects().length) continue;
            const png = await doc.embedPng(lz.toDataURL({ format: 'png', multiplier: Math.max(2, 3 / ESCALA) }));
            const pag = doc.getPage(p.n - 1);
            const rot = pag.getRotation().angle % 360;
            const caja = pag.getCropBox();
            const W = caja.width, H = caja.height;
            const pos = { 0: [0, 0], 90: [W, 0], 180: [W, H], 270: [0, H] }[rot] || [0, 0];
            const [w, hh] = rot % 180 ? [H, W] : [W, H];
            pag.drawImage(png, { x: caja.x + pos[0], y: caja.y + pos[1], width: w, height: hh, rotate: degrees(rot) });
          }
          estado.limpiar();
          const blob = pdfBlob(await doc.save());
          const modal = h('div', { class: 'modal', onclick: (e) => { if (e.target === modal) modal.remove(); } },
            h('div', { class: 'modal-caja' },
              h('button', { type: 'button', class: 'icon-btn cerrar', 'aria-label': 'Cerrar', onclick: () => modal.remove() }, '✕'),
              panelResultados([{ blob, nombre: `${nombreBase(f.name)}-editado.pdf` }]),
              aviso ? h('p', { class: 'ayuda' }, aviso) : null,
              h('p', { class: 'ayuda' }, 'Puedes seguir editando: cierra esta ventana y vuelve a guardar cuando quieras.')));
          document.body.append(modal);
        } catch (e) {
          console.error(e);
          estado.mensaje('⚠️ ' + e.message, true);
        }
      }

      estado.limpiar();
      ponerModo('texto');
    }
  },
};
