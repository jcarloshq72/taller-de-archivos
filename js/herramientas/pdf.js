import { h, pdfLib, abrirPdfLib, abrirPdfjs, renderPagina, leer, nombreBase, pdfBlob, parseRangos, hexARgb, cargarScript, estaCifrado, mensajeCifrado } from '../util.js?v=202612261407';
import editar from './editar-pdf.js?v=202612261407';
import { herramientaEstandar, zonaArchivos, crearEstado, hacerOrdenable, mostrarResultados } from '../ui.js?v=202612261407';
import { OPCIONES_HOJA, uniformarHojas } from '../hojas.js?v=202612261407';

const PDF = '.pdf,application/pdf';

// ---------------- Unir ----------------
const unir = {
  id: 'unir-pdf', acepta: PDF, varios: true, icono: '🧩', titulo: 'Unir PDF', claves: 'juntar combinar fusionar',
  desc: 'Junta varios PDF en uno solo, en el orden que quieras.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, multiple: true, ordenable: true, minimo: 2, boton: 'Unir PDF',
    opciones: `
      <label>Tamaño de las hojas
        <select name="hoja">${OPCIONES_HOJA.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
        <span class="ayuda">Todas las hojas salen de este tamaño; cada una sigue vertical u horizontal, como estaba.</span></label>`,
    async ejecutar(archivos, o, estado) {
      const PL = await pdfLib();
      const { PDFDocument } = PL;
      const salida = await PDFDocument.create();
      for (const [i, f] of archivos.entries()) {
        estado.mensaje(`Uniendo ${i + 1} de ${archivos.length}…`);
        estado.progreso(i / archivos.length);
        const doc = await abrirPdfLib(f);
        const paginas = await salida.copyPages(doc, doc.getPageIndices());
        paginas.forEach((p) => salida.addPage(p));
      }
      await uniformarHojas(salida, PL, o.hoja);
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
      if (await estaCifrado(pdf)) { estado.mensaje('⚠️ ' + mensajeCifrado(f.name), true); return; }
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
        estado.mensaje('Guardando…');
        try {
          const { PDFDocument, degrees } = await pdfLib();
          const orig = await PDFDocument.load(bytes);
          const nuevo = await PDFDocument.create();
          const paginas = await nuevo.copyPages(orig, minis.map((m) => m._indice));
          paginas.forEach((p, i) => {
            if (minis[i]._giro) p.setRotation(degrees((p.getRotation().angle + minis[i]._giro) % 360));
            nuevo.addPage(p);
          });
          const blob = pdfBlob(await nuevo.save());
          estado.limpiar();
          mostrarResultados(resultados, [{ blob, nombre: `${nombreBase(f.name)}-organizado.pdf` }]);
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

export default [unir, dividir, comprimir, organizar, rotar, editar, numerar, marcaAgua];
