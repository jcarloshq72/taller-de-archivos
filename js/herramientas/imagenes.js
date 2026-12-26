import { h, nombreBase, cargarFabric, cargarImagen, imagenACanvas, canvasABlob, esHeic } from '../util.js?v=202612261407';
import { herramientaEstandar, zonaArchivos, crearEstado, mostrarResultados, alCinta } from '../ui.js?v=202612261407';

const IMAGENES = 'image/*,.heic,.heif';

function formatoSalida(f, elegido) {
  if (elegido !== 'igual') return elegido;
  if (/png/i.test(f.type)) return 'png';
  if (/webp/i.test(f.type)) return 'webp';
  return 'jpeg';
}
const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' };

// ---------------- Comprimir imagen ----------------
const comprimir = {
  id: 'comprimir-imagen', acepta: IMAGENES, varios: true, icono: '📉', titulo: 'Comprimir imagen', claves: 'reducir peso foto jpg png optimizar',
  desc: 'Reduce el peso de tus fotos para enviarlas o subirlas más rápido.',
  montar: (c) => herramientaEstandar(c, {
    accept: IMAGENES, multiple: true, boton: 'Comprimir',
    opciones: `
      <label>Nivel
        <select name="calidad"><option value="0.5">Máximo (más ligera)</option><option value="0.7" selected>Recomendado</option><option value="0.85">Ligero (más calidad)</option></select></label>
      <label>Tamaño máximo (lado más largo)
        <select name="max"><option value="0">Mantener tamaño</option><option value="3840">3840 px (4K)</option><option value="1920" selected>1920 px (Full HD)</option><option value="1280">1280 px</option><option value="800">800 px</option></select></label>
      <label>Formato de salida
        <select name="formato"><option value="jpeg">JPG (recomendado para fotos)</option><option value="webp">WebP (aún más ligero)</option><option value="igual">El mismo que el original</option></select>
        <span class="ayuda">Los PNG pesan mucho; pasarlos a JPG o WebP reduce más.</span></label>`,
    async ejecutar(archivos, o, estado) {
      const res = [];
      for (const [i, f] of archivos.entries()) {
        estado.mensaje(`Comprimiendo ${i + 1} de ${archivos.length}…`);
        estado.progreso(i / archivos.length);
        const img = await cargarImagen(f);
        let w = img.naturalWidth, hh = img.naturalHeight;
        const max = parseInt(o.max, 10);
        if (max && Math.max(w, hh) > max) { const k = max / Math.max(w, hh); w *= k; hh *= k; }
        const fmt = formatoSalida(f, o.formato);
        const canvas = imagenACanvas(img, w, hh, fmt === 'jpeg' ? '#fff' : null);
        let blob = await canvasABlob(canvas, 'image/' + fmt, parseFloat(o.calidad));
        // Si no se ganó nada y el formato es el mismo, se devuelve el original
        const mismoFormato = !esHeic(f) && f.type === 'image/' + fmt;
        if (blob.size >= f.size && mismoFormato) blob = f;
        res.push({ blob, nombre: `${nombreBase(f.name)}-comprimida.${EXT[fmt]}`, original: f.size });
      }
      return res;
    },
  }),
};

// ---------------- Redimensionar ----------------
const redimensionar = {
  id: 'redimensionar-imagen', acepta: IMAGENES, varios: true, icono: '📐', titulo: 'Cambiar tamaño de imagen', claves: 'redimensionar escalar pixeles resolucion',
  desc: 'Cambia el ancho y alto de tus imágenes en píxeles o en porcentaje.',
  montar: (c) => herramientaEstandar(c, {
    accept: IMAGENES, multiple: true, boton: 'Cambiar tamaño',
    opciones: `
      <label>Modo <select name="modo"><option value="porcentaje">Porcentaje</option><option value="pixeles">Píxeles</option></select></label>
      <label>Porcentaje <input type="number" name="pct" value="50" min="1" max="1000"></label>
      <label>Ancho (px) <input type="number" name="ancho" placeholder="Automático" min="1"></label>
      <label>Alto (px) <input type="number" name="alto" placeholder="Automático" min="1">
        <span class="ayuda">Si escribes solo uno, se mantiene la proporción.</span></label>`,
    async ejecutar(archivos, o) {
      const res = [];
      for (const f of archivos) {
        const img = await cargarImagen(f);
        const W = img.naturalWidth, H = img.naturalHeight;
        let w, hh;
        if (o.modo === 'porcentaje') { const k = (parseFloat(o.pct) || 100) / 100; w = W * k; hh = H * k; }
        else {
          w = parseFloat(o.ancho); hh = parseFloat(o.alto);
          if (!w && !hh) throw new Error('Escribe el ancho, el alto o ambos.');
          if (!w) w = W * hh / H;
          if (!hh) hh = H * w / W;
        }
        const fmt = formatoSalida(f, 'igual');
        const canvas = imagenACanvas(img, w, hh, fmt === 'jpeg' ? '#fff' : null);
        res.push({ blob: await canvasABlob(canvas, 'image/' + fmt, 0.92), nombre: `${nombreBase(f.name)}-${canvas.width}x${canvas.height}.${EXT[fmt]}` });
      }
      return res;
    },
  }),
};

// ---------------- Editor de imágenes ----------------
const editor = {
  id: 'editar-imagen', acepta: IMAGENES, varios: false, icono: '🖌️', titulo: 'Editar imagen', claves: 'recortar girar filtros texto dibujar brillo contraste',
  desc: 'Recorta, gira, ajusta brillo y contraste, aplica filtros, escribe texto o dibuja sobre tus fotos.',
  async montar(c) {
    const estado = crearEstado();
    const zona = zonaArchivos({ accept: IMAGENES, alElegir: cargar });
    const area = h('div');
    c.append(zona, area, estado.el);

    async function cargar([f]) {
      estado.mensaje('Abriendo el editor…');
      const fabric = await cargarFabric();
      let base; // canvas con la imagen a tamaño real
      try { base = imagenACanvas(await cargarImagen(f)); } catch (e) { estado.mensaje('⚠️ ' + e.message, true); return; }
      zona.classList.add('oculto');
      const el = h('canvas');
      const lienzo = new fabric.Canvas(el, { preserveObjectStacking: true });
      let escala = 1, fondo = null, recorte = null;
      const ajustes = { brillo: 0, contraste: 0, saturacion: 0, bn: false, sepia: false };
      const color = h('input', { type: 'color', value: '#ffffff', title: 'Color' });
      const tamLetra = h('input', { type: 'number', value: 40, min: 6, max: 400, style: 'width:64px', title: 'Tamaño de letra' });
      const deslizador = (clave, etiqueta) => {
        const r = h('input', { type: 'range', min: -100, max: 100, value: 0, title: etiqueta });
        r.addEventListener('input', () => { ajustes[clave] = r.value / 100; aplicarFiltros(); });
        return h('label', {}, etiqueta, r);
      };
      const casilla = (clave, etiqueta) => h('label', {}, h('input', { type: 'checkbox', onchange: (e) => { ajustes[clave] = e.target.checked; aplicarFiltros(); } }), etiqueta);
      const btnDibujar = h('button', { class: 'boton secundario peque', onclick: alternarDibujo }, '🖊️ Dibujar');
      const btnRecortar = h('button', { class: 'boton secundario peque', onclick: recortar }, '✂️ Recortar');
      const formato = h('select', {}, h('option', { value: 'jpeg' }, 'JPG'), h('option', { value: 'png' }, 'PNG'), h('option', { value: 'webp' }, 'WebP'));
      formato.value = /png/.test(f.type) ? 'png' : /webp/.test(f.type) ? 'webp' : 'jpeg';
      const resultados = h('div');

      area.replaceChildren(h('div', { class: 'panel ancho', 'data-sin-guardar': 'si' },
        alCinta(h('div', { class: 'barra-herr' },
          btnRecortar,
          h('button', { class: 'boton secundario peque', onclick: () => transformar('izq') }, '↺ Girar'),
          h('button', { class: 'boton secundario peque', onclick: () => transformar('der') }, '↻ Girar'),
          h('button', { class: 'boton secundario peque', onclick: () => transformar('h') }, '⇋ Voltear'),
          h('button', { class: 'boton secundario peque', onclick: () => transformar('v') }, '⇵ Voltear'),
          h('span', { class: 'sep' }),
          deslizador('brillo', 'Brillo'), deslizador('contraste', 'Contraste'), deslizador('saturacion', 'Saturación'),
          casilla('bn', 'B/N'), casilla('sepia', 'Sepia')),
        h('div', { class: 'barra-herr' },
          h('button', { class: 'boton secundario peque', onclick: añadirTexto }, '🔤 Texto'),
          btnDibujar,
          h('button', { class: 'boton secundario peque', onclick: añadirRect }, '▭ Recuadro'),
          tamLetra, color,
          h('button', { class: 'boton secundario peque', title: 'Borrar lo seleccionado', onclick: borrarSel }, '🗑️'),
          h('span', { class: 'sep' }),
          h('label', {}, 'Guardar como', formato),
          h('button', { class: 'boton peque', onclick: exportar }, '💾 Guardar imagen'))),
        h('div', { class: 'lienzo-envoltura' }, el)), resultados);

      color.addEventListener('input', () => {
        const o = lienzo.getActiveObject();
        if (o?.type === 'i-text') o.set({ fill: color.value });
        else if (o) o.set({ stroke: color.value });
        if (lienzo.freeDrawingBrush) lienzo.freeDrawingBrush.color = color.value;
        lienzo.requestRenderAll();
      });
      tamLetra.addEventListener('input', () => {
        const o = lienzo.getActiveObject();
        if (o?.type === 'i-text') { o.set({ fontSize: +tamLetra.value * escala }); lienzo.requestRenderAll(); }
      });

      function montarBase() {
        const maxW = Math.min(area.clientWidth - 70, 1100), maxH = window.innerHeight * 0.7;
        escala = Math.min(1, maxW / base.width, maxH / base.height);
        lienzo.setDimensions({ width: Math.round(base.width * escala), height: Math.round(base.height * escala) });
        fondo = new fabric.FabricImage(base, { scaleX: escala, scaleY: escala, selectable: false, evented: false });
        lienzo.backgroundImage = fondo;
        aplicarFiltros();
      }

      function aplicarFiltros() {
        const F = fabric.filters, lista = [];
        if (ajustes.brillo) lista.push(new F.Brightness({ brightness: ajustes.brillo * 0.6 }));
        if (ajustes.contraste) lista.push(new F.Contrast({ contrast: ajustes.contraste * 0.6 }));
        if (ajustes.saturacion) lista.push(new F.Saturation({ saturation: ajustes.saturacion }));
        if (ajustes.bn) lista.push(new F.Grayscale());
        if (ajustes.sepia) lista.push(new F.Sepia());
        fondo.filters = lista;
        fondo.applyFilters();
        lienzo.requestRenderAll();
      }

      /** Genera un canvas a tamaño real con todo lo que hay en pantalla. */
      function aplanar() {
        lienzo.discardActiveObject();
        if (recorte) { lienzo.remove(recorte); recorte = null; btnRecortar.textContent = '✂️ Recortar'; }
        return lienzo.toCanvasElement(1 / escala);
      }

      function transformar(tipo) {
        const plano = aplanar();
        const giro = tipo === 'izq' || tipo === 'der';
        const c2 = h('canvas', {});
        c2.width = giro ? plano.height : plano.width;
        c2.height = giro ? plano.width : plano.height;
        const ctx = c2.getContext('2d');
        ctx.translate(c2.width / 2, c2.height / 2);
        if (tipo === 'der') ctx.rotate(Math.PI / 2);
        if (tipo === 'izq') ctx.rotate(-Math.PI / 2);
        if (tipo === 'h') ctx.scale(-1, 1);
        if (tipo === 'v') ctx.scale(1, -1);
        ctx.drawImage(plano, -plano.width / 2, -plano.height / 2);
        reemplazarBase(c2);
      }

      function reemplazarBase(nuevo) {
        lienzo.getObjects().forEach((o) => lienzo.remove(o));
        base = nuevo;
        // Los filtros ya quedaron aplicados al aplanar
        Object.assign(ajustes, { brillo: 0, contraste: 0, saturacion: 0, bn: false, sepia: false });
        document.querySelectorAll('#cinta input[type=range]').forEach((r) => { r.value = 0; });
        document.querySelectorAll('#cinta .barra-herr input[type=checkbox]').forEach((r) => { r.checked = false; });
        montarBase();
      }

      function recortar() {
        if (!recorte) {
          recorte = new fabric.Rect({
            left: lienzo.width * 0.1, top: lienzo.height * 0.1, width: lienzo.width * 0.8, height: lienzo.height * 0.8,
            fill: 'rgba(255,255,255,0.15)', stroke: '#d9663b', strokeWidth: 2, strokeDashArray: [8, 6], strokeUniform: true, cornerColor: '#d9663b',
          });
          lienzo.add(recorte); lienzo.setActiveObject(recorte);
          btnRecortar.textContent = '✅ Aplicar recorte';
          estado.mensaje('Ajusta el recuadro naranja y pulsa «Aplicar recorte».');
          return;
        }
        const r = recorte.getBoundingRect();
        lienzo.remove(recorte); recorte = null;
        btnRecortar.textContent = '✂️ Recortar';
        estado.limpiar();
        const plano = aplanar();
        const k = 1 / escala;
        const x = Math.max(0, r.left * k), y = Math.max(0, r.top * k);
        const w = Math.min(plano.width - x, r.width * k), hh = Math.min(plano.height - y, r.height * k);
        if (w < 2 || hh < 2) return;
        const c2 = h('canvas', {});
        c2.width = Math.round(w); c2.height = Math.round(hh);
        c2.getContext('2d').drawImage(plano, x, y, w, hh, 0, 0, c2.width, c2.height);
        reemplazarBase(c2);
      }

      function añadirTexto() {
        const t = new fabric.IText('Tu texto', { left: 40, top: 40, fontSize: +tamLetra.value * escala, fill: color.value, fontFamily: 'Arial', fontWeight: 'bold', stroke: '#000', strokeWidth: 0.5 });
        lienzo.add(t); lienzo.setActiveObject(t); t.enterEditing(); t.selectAll();
      }
      function añadirRect() {
        const r = new fabric.Rect({ left: 50, top: 50, width: 160, height: 100, fill: 'transparent', stroke: color.value, strokeWidth: 4, strokeUniform: true });
        lienzo.add(r); lienzo.setActiveObject(r);
      }
      function alternarDibujo() {
        lienzo.isDrawingMode = !lienzo.isDrawingMode;
        if (lienzo.isDrawingMode) {
          lienzo.freeDrawingBrush = new fabric.PencilBrush(lienzo);
          lienzo.freeDrawingBrush.color = color.value;
          lienzo.freeDrawingBrush.width = 4;
        }
        btnDibujar.textContent = lienzo.isDrawingMode ? '✋ Dejar de dibujar' : '🖊️ Dibujar';
      }
      function borrarSel() { lienzo.getActiveObjects().forEach((o) => lienzo.remove(o)); lienzo.discardActiveObject(); lienzo.requestRenderAll(); }

      async function exportar() {
        estado.mensaje('Guardando…');
        try {
          const plano = aplanar();
          const fmt = formato.value;
          const salida = fmt === 'jpeg' ? imagenACanvas(plano, plano.width, plano.height, '#fff') : plano;
          const blob = await canvasABlob(salida, 'image/' + fmt, 0.92);
          estado.limpiar();
          mostrarResultados(resultados, [{ blob, nombre: `${nombreBase(f.name)}-editada.${EXT[fmt]}` }]);
        } catch (e) { console.error(e); estado.mensaje('⚠️ ' + e.message, true); }
      }

      estado.limpiar();
      montarBase();
    }
  },
};

export default [comprimir, redimensionar, editor];
