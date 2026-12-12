// Lienzo de archivos: una mesa donde cada archivo es una pila de hojas que se puede mover libremente.
// Se pueden unir pilas, deshojarlas, mover hojas de una pila a otra, girarlas, anularlas, eliminarlas,
// copiarlas y pegarlas, verlas en grande, editarlas con el editor de PDF y guardarlas. Todo en el navegador.
import { h, pdfLib, abrirPdfjs, renderPagina, leer, nombreBase, pdfBlob, cargarImagen, imagenACanvas, canvasABlob, descargar, zipBlob, esHeic } from '../util.js?v=202612121500';
import { zonaArchivos, crearEstado, avisar, alCinta } from '../ui.js?v=202612121500';
import { abrirEditorPdf } from './editar-pdf.js?v=202612121500';

const ACEPTA = '.pdf,application/pdf,image/*,.heic,.heif';
const A4 = [595.28, 841.89];
const esPdf = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const esImagen = (f) => f.type.startsWith('image/') || esHeic(f) || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(f.name);
const plural = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;

// Hoja de estilos propia (lleva la misma versión que este archivo, para que la caché no la deje vieja).
function cargarEstilos() {
  const href = new URL('../../css/lienzo.css' + new URL(import.meta.url).search, import.meta.url).href;
  if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
}

let contador = 0;
const nuevoId = (p) => `${p}${++contador}`;

const ayuda = h('div', {},
  h('p', { style: 'margin:0 0 6px' }, 'Arriba está la mesa con tus archivos; abajo, las hojas del archivo abierto.'),
  h('ul', { style: 'margin:0;padding-left:18px' },
    h('li', {}, h('b', {}, 'Mesa: '), 'arrastra las pilas a donde quieras. Suelta una pila sobre otra para unirlas. Clic: abrir · Ctrl/Mayús+clic: elegir varias · doble clic: ver en grande · doble clic en el nombre: renombrar.'),
    h('li', {}, h('b', {}, 'Hojas: '), 'arrástralas para ordenarlas, o suéltalas sobre otra pila (o en un hueco de la mesa para crear una pila nueva). Doble clic: ver en grande.'),
    h('li', {}, h('b', {}, 'Atajos: '), 'Ctrl+Z deshacer · Ctrl+Y rehacer · Ctrl+C copiar · Ctrl+X cortar · Ctrl+V pegar (también imágenes copiadas) · Ctrl+D duplicar · Ctrl+A todo · Supr eliminar · R / Mayús+R girar · Ctrl+E editar · Ctrl+S guardar · F2 renombrar · Intro ver en grande · H minimizar/mostrar hojas · Esc quitar selección.'),
    h('li', {}, h('b', {}, 'Con tu computadora: '), 'arrastra archivos desde el escritorio o una carpeta a la mesa, o cópialos allí y pégalos aquí con Ctrl+V. Para llevar un archivo a una carpeta, arrastra su nombre (arriba del panel de hojas) fuera del navegador, o guárdalo con Ctrl+S. Al copiar una sola hoja, también puedes pegarla como imagen en otros programas.'),
    h('li', {}, h('b', {}, 'Separador: '), 'arrastra la línea entre la mesa y las hojas para dar más espacio a una u otra. «▾ Minimizar» (o doble clic en la línea) oculta las hojas y la mesa ocupa toda la pantalla.')));

const lienzo = {
  id: 'lienzo', acepta: ACEPTA, varios: true, ancha: true, icono: '🗃️', titulo: 'Lienzo de archivos',
  claves: 'paperport mesa escritorio organizar varios archivos pilas deshojar unir juntar separar rotar girar anular eliminar mover hojas paginas imagenes copiar pegar editar',
  desc: 'Pon muchos PDF e imágenes sobre una mesa: muévelos, únelos, deshójalos, gíralos, anúlalos, edítalos y guarda el resultado.',
  aviso: ayuda,
  async montar(c) {
    cargarEstilos();
    const alSalir = () => {
      window.removeEventListener('hashchange', alSalir);
      window.removeEventListener('resize', ajustarAlto);
      document.removeEventListener('keydown', teclas);
      document.removeEventListener('paste', alPegar);
      window.removeEventListener('blur', copiaAjena);
      document.removeEventListener('copy', copiaAjena);
      if (pdfListo?.url) URL.revokeObjectURL(pdfListo.url);
      cerrarMenu();
    };
    window.addEventListener('hashchange', alSalir);

    // ---------------- Estado ----------------
    const fuentes = new Map();     // id → { tipo: 'pdf'|'imagen'|'blanca', archivo, bytes, doc, img, ancho, alto }
    let pilas = [];                // [{ id, nombre, x, y, paginas: [{ id, f, i, giro, anulada }] }] (la última queda encima)
    let abierta = null;            // id de la pila cuyas hojas se ven abajo
    const selPilas = new Set();
    const selHojas = new Set();
    let ultimaPila = null, ultimaHoja = null; // para seleccionar rangos con Mayús
    let foco = 'mesa';             // zona donde se hizo clic por última vez (decide a qué afectan los atajos)
    let portapapeles = null;       // { tipo: 'pilas', pilas } | { tipo: 'hojas', hojas, nombre }
    const historial = [], rehacerPila = [];
    fuentes.set('blanca', { tipo: 'blanca' });

    const estado = crearEstado();
    estado.el.classList.add('estado-cinta');
    const entrada = h('input', { type: 'file', accept: ACEPTA, multiple: true, class: 'oculto', onchange: () => { if (entrada.files.length) agregarArchivos([...entrada.files]); entrada.value = ''; } });
    const zona = zonaArchivos({ accept: ACEPTA, multiple: true, texto: 'Arrastra aquí tus PDF e imágenes (todos los que quieras) o haz clic para elegirlos', alElegir: agregarArchivos });

    const b = (texto, titulo, fn, clase = '') => h('button', { type: 'button', class: 'lz-btn ' + clase, title: titulo, onclick: fn }, texto);
    const btn = {
      anadir: b('➕ Añadir', 'Añadir más archivos (también puedes soltarlos en la mesa o pegarlos con Ctrl+V)', () => entrada.click(), 'primario'),
      deshacer: b('↶', 'Deshacer (Ctrl+Z)', deshacer),
      rehacer: b('↷', 'Rehacer (Ctrl+Y)', rehacer),
      unir: b('🧩 Unir', 'Unir las pilas seleccionadas en una sola (Ctrl+M)', unirSeleccion),
      deshojar: b('🍃 Deshojar', 'Separar cada hoja en su propia pila', deshojarSeleccion),
      izq: b('↺', 'Girar a la izquierda (Mayús+R)', () => girarPilas(-90)),
      der: b('↻', 'Girar a la derecha (R)', () => girarPilas(90)),
      ver: b('👁️ Ver', 'Ver el archivo en grande (doble clic o Intro)', () => { const p = pilaPorId([...selPilas].pop() || abierta); if (p) verArchivo(p, 0); }),
      editar: b('✏️ Editar', 'Editar el archivo con el editor de PDF y guardar los cambios aquí mismo (Ctrl+E)', () => editarPila(pilaPorId([...selPilas].pop() || abierta))),
      duplicar: b('⧉', 'Duplicar las pilas seleccionadas (Ctrl+D)', duplicarPilas),
      eliminar: b('🗑️', 'Quitar las pilas seleccionadas de la mesa (Supr)', eliminarPilas),
      acomodar: b('▦ Acomodar', 'Poner las pilas en orden, en filas', () => { guardarHistorial(); acomodar(ordenLectura()); pintar(); }),
      ordenar: b('A↓Z', 'Acomodar las pilas por nombre', ordenarPilas),
      guardar: b('💾 Guardar selección', 'Descargar las pilas seleccionadas como PDF (Ctrl+S)', () => guardar([...selPilas])),
      guardarTodo: b('⬇️ Guardar todo', 'Descargar todas las pilas (una sola: PDF; varias: ZIP con un PDF por pila)', () => guardar(ordenLectura().map((p) => p.id)), 'primario'),
    };
    const tam = h('input', { type: 'range', min: 90, max: 260, step: 10, value: 140, title: 'Tamaño de las miniaturas', oninput: cambiarTamano });
    const barra = h('div', { class: 'barra-herr lz-barra', role: 'toolbar', 'aria-label': 'Herramientas del lienzo' },
      btn.anadir, entrada, h('span', { class: 'sep' }),
      btn.deshacer, btn.rehacer, h('span', { class: 'sep' }),
      btn.unir, btn.deshojar, btn.izq, btn.der, btn.ver, btn.editar, btn.duplicar, btn.eliminar, h('span', { class: 'sep' }),
      btn.acomodar, btn.ordenar,
      h('label', { class: 'lz-tam', title: 'Tamaño de las miniaturas' }, '🔍', tam), h('span', { class: 'sep' }),
      btn.guardar, btn.guardarTodo, estado.el);

    const superficie = h('div', { class: 'lz-superficie' });
    const mesa = h('div', { class: 'lz-mesa', tabindex: 0, 'aria-label': 'Mesa con las pilas de archivos' }, superficie);
    const separador = h('div', { class: 'lz-separador', role: 'separator', 'aria-orientation': 'horizontal', title: 'Arrastra para cambiar el tamaño de la mesa y de las hojas' });
    const tituloBanco = h('h3', {});
    const bb = {
      izq: b('↺', 'Girar las hojas seleccionadas a la izquierda (Mayús+R)', () => girarHojas(-90)),
      der: b('↻', 'Girar las hojas seleccionadas a la derecha (R)', () => girarHojas(90)),
      anular: b('🚫 Anular', 'Marcar o desmarcar las hojas seleccionadas como ANULADAS (se guardan con un sello rojo)', anularHojas),
      eliminar: b('🗑️', 'Eliminar las hojas seleccionadas (Supr)', eliminarHojas),
      sacar: b('📤 A pila nueva', 'Mover las hojas seleccionadas a una pila nueva', sacarHojas),
      separar: b('✂️ Separar aquí', 'Partir la pila en dos: desde la primera hoja seleccionada empieza una pila nueva', separarAqui),
      duplicar: b('⧉', 'Duplicar las hojas seleccionadas (Ctrl+D)', duplicarHojas),
      blanca: b('📄 Hoja en blanco', 'Insertar una hoja en blanco (después de la selección o al final)', insertarBlanca),
      invertir: b('⇅', 'Invertir el orden de las hojas', invertirOrden),
      todas: b('☑️', 'Seleccionar todas las hojas (Ctrl+A)', () => { const p = pilaAbierta(); if (p) { foco = 'banco'; p.paginas.forEach((x) => selHojas.add(x.id)); refrescar(); } }),
      ver: b('👁️', 'Ver en grande (doble clic o Intro)', () => { const p = pilaAbierta(); if (p) verArchivo(p, Math.max(0, p.paginas.findIndex((x) => selHojas.has(x.id)))); }),
      editar: b('✏️ Editar', 'Editar este archivo y guardar los cambios aquí mismo (Ctrl+E)', () => editarPila(pilaAbierta())),
      guardar: b('💾 Guardar', 'Descargar este archivo como PDF', () => abierta && guardar([abierta]), 'primario'),
    };
    const hojas = h('div', { class: 'lz-hojas' });
    const btnMin = h('button', { type: 'button', class: 'lz-btn lz-min', onclick: () => minimizarBanco() });
    const banco = h('section', { class: 'lz-banco' },
      h('div', { class: 'lz-banco-cab' }, tituloBanco,
        h('div', { class: 'lz-banco-herr' }, btnMin, bb.izq, bb.der, bb.anular, bb.eliminar, bb.sacar, bb.separar, bb.duplicar, bb.blanca, bb.invertir, bb.todas, bb.ver, bb.editar, bb.guardar)),
      hojas);

    const raiz = h('div', { class: 'lz', style: '--tam:140px' }, mesa, separador, banco);
    c.append(zona, raiz);

    // Minimizar el panel de hojas para dar toda la pantalla a la mesa (se recuerda para la próxima vez).
    function minimizarBanco(min = !raiz.classList.contains('banco-min')) {
      raiz.classList.toggle('banco-min', min);
      btnMin.textContent = min ? '▴ Mostrar hojas' : '▾ Minimizar';
      btnMin.title = min ? 'Volver a mostrar el panel de hojas (H)' : 'Ocultar el panel de hojas para tener más espacio en la mesa (H)';
      try { localStorage.setItem('lienzo-banco-min', min ? '1' : ''); } catch { /* sin almacenamiento */ }
    }
    let empezarMin = false;
    try { empezarMin = localStorage.getItem('lienzo-banco-min') === '1'; } catch { /* sin almacenamiento */ }
    minimizarBanco(empezarMin);
    separador.addEventListener('dblclick', () => minimizarBanco());
    separador.addEventListener('click', () => { if (raiz.classList.contains('banco-min')) minimizarBanco(false); });
    window.addEventListener('resize', ajustarAlto);
    document.addEventListener('keydown', teclas);
    document.addEventListener('paste', alPegar);
    mesa.addEventListener('pointerdown', () => { foco = 'mesa'; });
    banco.addEventListener('pointerdown', () => { foco = 'banco'; });
    mesa.addEventListener('click', (e) => { if (e.target === mesa || e.target === superficie) { selPilas.clear(); refrescar(); } });

    /** El lienzo ocupa toda la pantalla disponible bajo la cinta superior. */
    function ajustarAlto() {
      if (!raiz.isConnected || raiz.classList.contains('oculto')) return;
      const arriba = raiz.getBoundingClientRect().top + window.scrollY;
      raiz.style.height = Math.max(420, window.innerHeight - arriba - 10) + 'px';
    }

    // Separador entre la mesa y las hojas
    separador.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (raiz.classList.contains('banco-min')) return;
      separador.setPointerCapture(e.pointerId);
      const y0 = e.clientY, alto0 = mesa.offsetHeight, total = raiz.clientHeight;
      const mover = (ev) => raiz.style.setProperty('--alto-mesa', Math.max(120, Math.min(total - 140, alto0 + ev.clientY - y0)) + 'px');
      const soltar = () => { separador.removeEventListener('pointermove', mover); separador.removeEventListener('pointerup', soltar); };
      separador.addEventListener('pointermove', mover);
      separador.addEventListener('pointerup', soltar);
    });

    // ---------------- Medidas y posiciones en la mesa ----------------
    const medida = () => ({ w: +tam.value + 34, h: +tam.value + 58 });
    const HUECO = 14;
    function ordenLectura(lista = pilas) {
      const { h: alto } = medida();
      return [...lista].sort((a, b) => (Math.abs(a.y - b.y) > alto / 2 ? a.y - b.y : a.x - b.x));
    }
    function solapa(x, y, ignorar) {
      const { w, h: alto } = medida();
      return pilas.some((p) => !ignorar.has(p.id) && p.x != null && x < p.x + w - 10 && x + w - 10 > p.x && y < p.y + alto - 10 && y + alto - 10 > p.y);
    }
    /** Busca el primer hueco libre (por filas) para una pila nueva. */
    function colocar(p, ignorar = new Set([p.id])) {
      const { w, h: alto } = medida();
      const cols = Math.max(1, Math.floor((mesa.clientWidth - HUECO) / (w + HUECO)));
      for (let k = 0; ; k++) {
        const x = HUECO + (k % cols) * (w + HUECO), y = HUECO + Math.floor(k / cols) * (alto + HUECO);
        if (!solapa(x, y, ignorar)) { p.x = x; p.y = y; return; }
      }
    }
    function acomodar(lista) {
      const { w, h: alto } = medida();
      const cols = Math.max(1, Math.floor((mesa.clientWidth - HUECO) / (w + HUECO)));
      lista.forEach((p, k) => { p.x = HUECO + (k % cols) * (w + HUECO); p.y = HUECO + Math.floor(k / cols) * (alto + HUECO); });
    }
    if (matchMedia('(max-width: 600px)').matches) { tam.value = 100; raiz.style.setProperty('--tam', '100px'); }
    let tamAnterior = +tam.value;
    function cambiarTamano() {
      const k = (+tam.value + 34) / (tamAnterior + 34);
      tamAnterior = +tam.value;
      pilas.forEach((p) => { p.x = Math.round(p.x * k); p.y = Math.round(p.y * k); });
      raiz.style.setProperty('--tam', tam.value + 'px');
      pintarMesa();
    }

    // ---------------- Cargar archivos ----------------
    async function abrirFuente(f) {
      const id = nuevoId('f');
      if (esPdf(f)) {
        const bytes = await leer(f);
        const doc = await abrirPdfjs(bytes);
        fuentes.set(id, { tipo: 'pdf', archivo: f, bytes, doc });
        return { id, n: doc.numPages };
      }
      const img = await cargarImagen(f);
      fuentes.set(id, { tipo: 'imagen', archivo: f, img, ancho: img.naturalWidth, alto: img.naturalHeight });
      return { id, n: 1 };
    }

    async function agregarArchivos(lista, destino = null) {
      const validos = lista.filter((f) => esPdf(f) || esImagen(f));
      if (validos.length < lista.length) avisar(`Se ignoraron ${lista.length - validos.length} archivo(s): el lienzo admite PDF e imágenes.`);
      if (!validos.length) return;
      const nuevas = [];
      for (const [k, f] of validos.entries()) {
        estado.mensaje(`Abriendo ${k + 1} de ${validos.length}: ${f.name}…`);
        estado.progreso(k / validos.length);
        try {
          const { id, n } = await abrirFuente(f);
          nuevas.push({ id: nuevoId('p'), nombre: nombreBase(f.name) || 'imagen pegada', x: null, y: null, paginas: Array.from({ length: n }, (_, i) => ({ id: nuevoId('h'), f: id, i, giro: 0, anulada: false })) });
        } catch (e) {
          console.error(e);
          avisar(/password|encrypt/i.test(e.name + e.message) ? `«${f.name}» está protegido con contraseña. Quítasela primero con la herramienta «Quitar contraseña».` : `No se pudo abrir «${f.name}».`);
        }
      }
      estado.limpiar();
      if (!nuevas.length) return;
      guardarHistorial();
      if (destino?.tipo === 'pila' && pilaPorId(destino.id)) {
        pilaPorId(destino.id).paginas.push(...nuevas.flatMap((p) => p.paginas));
        abierta = destino.id;
      } else if (destino?.tipo === 'hoja') {
        insertarHojasEn(nuevas.flatMap((p) => p.paginas), destino);
      } else {
        const primera = pilas.length === 0;
        if (primera) { zona.classList.add('oculto'); raiz.classList.remove('oculto'); } // la mesa necesita su tamaño real para colocar
        nuevas.forEach((p, k) => {
          pilas.push(p);
          if (destino?.tipo === 'mesa') { p.x = Math.max(0, destino.x + k * 24); p.y = Math.max(0, destino.y + k * 24); } else colocar(p);
        });
        if (primera || !pilaPorId(abierta)) abierta = nuevas[0].id;
        selPilas.clear(); selPilas.add(nuevas[0].id);
        if (primera) raiz.classList.add('oculto');
      }
      pintar();
    }

    // ---------------- Utilidades del modelo ----------------
    const pilaPorId = (id) => pilas.find((p) => p.id === id);
    const pilaAbierta = () => pilaPorId(abierta);
    const copiaHoja = (x) => ({ ...x, id: nuevoId('h') });
    const pilasSeleccionadas = () => ordenLectura(pilas.filter((p) => selPilas.has(p.id)));
    const hojasSel = () => (pilaAbierta()?.paginas || []).filter((x) => selHojas.has(x.id));

    function guardarHistorial() {
      historial.push(structuredClone({ pilas, abierta }));
      if (historial.length > 100) historial.shift();
      rehacerPila.length = 0;
    }
    function restaurar(desde, hacia) {
      if (!desde.length) return;
      hacia.push(structuredClone({ pilas, abierta }));
      ({ pilas, abierta } = desde.pop());
      selHojas.clear();
      for (const id of [...selPilas]) if (!pilaPorId(id)) selPilas.delete(id);
      pintar();
    }
    function deshacer() { restaurar(historial, rehacerPila); }
    function rehacer() { restaurar(rehacerPila, historial); }

    /** Quita pilas vacías (al mover todas sus hojas a otra parte, la pila desaparece). */
    function limpiarVacias() {
      pilas = pilas.filter((p) => p.paginas.length);
      for (const id of [...selPilas]) if (!pilaPorId(id)) selPilas.delete(id);
      if (!pilaPorId(abierta)) abierta = ordenLectura()[0]?.id ?? null;
    }

    /** Saca de sus pilas las hojas indicadas y las devuelve en orden. */
    function extraerHojas(ids) {
      const sacadas = [];
      for (const p of pilas) p.paginas = p.paginas.filter((x) => (ids.has(x.id) ? (sacadas.push(x), false) : true));
      return sacadas;
    }

    function insertarHojasEn(lista, { id, despues }) {
      for (const p of pilas) {
        const k = p.paginas.findIndex((x) => x.id === id);
        if (k >= 0) { p.paginas.splice(k + (despues ? 1 : 0), 0, ...lista); abierta = p.id; return; }
      }
      pilaAbierta()?.paginas.push(...lista);
    }

    /** Crea una pila nueva al lado de otra (o en el primer hueco libre). */
    function pilaNueva(nombre, paginas, cerca = null) {
      const p = { id: nuevoId('p'), nombre, x: null, y: null, paginas };
      pilas.push(p);
      const { w } = medida();
      if (cerca && !solapa(cerca.x + w + HUECO, cerca.y, new Set([p.id]))) { p.x = cerca.x + w + HUECO; p.y = cerca.y; } else colocar(p);
      return p;
    }

    // ---------------- Acciones sobre pilas ----------------
    function unirSeleccion() {
      const sel = pilasSeleccionadas();
      if (sel.length < 2) { avisar('Selecciona al menos dos pilas (Ctrl+clic) para unirlas, o arrastra una pila sobre otra.', 'info'); return; }
      guardarHistorial();
      const [primera, ...resto] = sel;
      for (const p of resto) primera.paginas.push(...p.paginas);
      pilas = pilas.filter((p) => !resto.includes(p));
      selPilas.clear(); selPilas.add(primera.id);
      abierta = primera.id;
      pintar();
    }

    function deshojarSeleccion() {
      const sel = pilasSeleccionadas().filter((p) => p.paginas.length > 1);
      if (!sel.length) { avisar('Selecciona una pila con varias hojas para deshojarla.', 'info'); return; }
      guardarHistorial();
      selPilas.clear();
      for (const p of sel) {
        pilas.splice(pilas.indexOf(p), 1);
        const sueltas = p.paginas.map((x, i) => ({ id: nuevoId('p'), nombre: `${p.nombre} - hoja ${i + 1}`, x: null, y: null, paginas: [x] }));
        // La primera hoja se queda en el sitio de la pila; las demás buscan hueco.
        sueltas[0].x = p.x; sueltas[0].y = p.y;
        pilas.push(sueltas[0]);
        for (const s of sueltas.slice(1)) { pilas.push(s); colocar(s); }
        sueltas.forEach((s) => selPilas.add(s.id));
        if (abierta === p.id) abierta = sueltas[0].id;
      }
      pintar();
    }

    function girarPilas(d, lista = pilasSeleccionadas()) {
      if (!lista.length) { avisar('Selecciona una pila para girarla.', 'info'); return; }
      guardarHistorial();
      lista.forEach((p) => p.paginas.forEach((x) => { x.giro = (x.giro + d + 360) % 360; }));
      pintar();
    }

    function duplicarPilas() {
      const sel = pilasSeleccionadas();
      if (!sel.length) return;
      guardarHistorial();
      selPilas.clear();
      for (const p of sel) selPilas.add(pilaNueva(`${p.nombre} (copia)`, p.paginas.map(copiaHoja), p).id);
      pintar();
    }

    function eliminarPilas() {
      const sel = pilasSeleccionadas();
      if (!sel.length) return;
      guardarHistorial();
      pilas = pilas.filter((p) => !sel.includes(p));
      selPilas.clear();
      limpiarVacias();
      pintar();
      avisar(`Se ${sel.length > 1 ? `quitaron ${sel.length} pilas` : 'quitó la pila'} de la mesa. Puedes deshacerlo con Ctrl+Z.`, 'info');
    }

    function ordenarPilas() {
      if (pilas.length < 2) return;
      guardarHistorial();
      acomodar([...pilas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })));
      pintar();
    }

    function renombrar(p) {
      const etiqueta = superficie.querySelector(`[data-id="${p.id}"] .lz-nombre`);
      if (!etiqueta) return;
      const campo = h('input', { type: 'text', value: p.nombre, class: 'lz-renombrar', 'aria-label': 'Nombre de la pila' });
      let hecho = false;
      const terminar = (ok) => {
        if (hecho) return; hecho = true;
        const v = campo.value.trim();
        if (ok && v && v !== p.nombre) { guardarHistorial(); p.nombre = v.replace(/[\\/:*?"<>|]/g, '-'); }
        pintar();
      };
      campo.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') terminar(true); if (e.key === 'Escape') terminar(false); });
      campo.addEventListener('blur', () => terminar(true));
      campo.addEventListener('pointerdown', (e) => e.stopPropagation());
      campo.addEventListener('dblclick', (e) => e.stopPropagation());
      etiqueta.replaceWith(campo);
      campo.focus(); campo.select();
    }

    // ---------------- Acciones sobre hojas de la pila abierta ----------------
    function necesitaSel() {
      const s = hojasSel();
      if (!s.length) avisar('Primero selecciona una o varias hojas (clic, Ctrl+clic o Mayús+clic).', 'info');
      return s;
    }
    function girarHojas(d) {
      const s = necesitaSel(); if (!s.length) return;
      guardarHistorial();
      s.forEach((x) => { x.giro = (x.giro + d + 360) % 360; });
      pintar();
    }
    function anularHojas() {
      const s = necesitaSel(); if (!s.length) return;
      guardarHistorial();
      const marcar = !s.every((x) => x.anulada);
      s.forEach((x) => { x.anulada = marcar; });
      pintar();
    }
    function eliminarHojas() {
      const s = necesitaSel(); if (!s.length) return;
      guardarHistorial();
      extraerHojas(new Set(s.map((x) => x.id)));
      selHojas.clear();
      limpiarVacias();
      pintar();
    }
    function sacarHojas() {
      const p = pilaAbierta(); const s = necesitaSel(); if (!s.length) return;
      guardarHistorial();
      const nueva = pilaNueva(`${p.nombre} - extracto`, extraerHojas(new Set(s.map((x) => x.id))), p);
      selHojas.clear();
      abierta = nueva.id;
      limpiarVacias();
      pintar();
    }
    function separarAqui() {
      const p = pilaAbierta(); const s = necesitaSel(); if (!s.length) return;
      const k = p.paginas.indexOf(s[0]);
      if (k === 0) { avisar('Elige una hoja que no sea la primera: la pila se parte justo antes de ella.', 'info'); return; }
      guardarHistorial();
      pilaNueva(`${p.nombre} - parte 2`, p.paginas.splice(k), p);
      selHojas.clear();
      pintar();
    }
    function duplicarHojas() {
      const p = pilaAbierta(); const s = necesitaSel(); if (!s.length) return;
      guardarHistorial();
      const copias = s.map(copiaHoja);
      p.paginas.splice(p.paginas.indexOf(s[s.length - 1]) + 1, 0, ...copias);
      selHojas.clear(); copias.forEach((x) => selHojas.add(x.id));
      pintar();
    }
    function insertarBlanca() {
      const p = pilaAbierta(); if (!p) return;
      guardarHistorial();
      const s = hojasSel();
      const blanca = { id: nuevoId('h'), f: 'blanca', i: 0, giro: 0, anulada: false };
      p.paginas.splice(s.length ? p.paginas.indexOf(s[s.length - 1]) + 1 : p.paginas.length, 0, blanca);
      selHojas.clear(); selHojas.add(blanca.id);
      pintar();
    }
    function invertirOrden() {
      const p = pilaAbierta(); if (!p || p.paginas.length < 2) return;
      guardarHistorial();
      p.paginas.reverse();
      pintar();
    }

    // ---------------- Copiar, cortar y pegar ----------------
    function copiar(silencio = false) {
      if (foco === 'banco' && hojasSel().length) {
        portapapeles = { tipo: 'hojas', hojas: structuredClone(hojasSel()), nombre: pilaAbierta().nombre };
        if (!silencio) avisar(`${plural(portapapeles.hojas.length, 'hoja copiada', 'hojas copiadas')}. Pégalas con Ctrl+V.`, 'info');
        return true;
      }
      const sel = pilasSeleccionadas();
      if (!sel.length) return false;
      portapapeles = { tipo: 'pilas', pilas: structuredClone(sel) };
      if (!silencio) avisar(`${plural(sel.length, 'pila copiada', 'pilas copiadas')}. Pégalas con Ctrl+V.`, 'info');
      return true;
    }
    function cortar() {
      const tipo = foco === 'banco' && hojasSel().length ? 'hojas' : 'pilas';
      if (!copiar(true)) return;
      if (tipo === 'hojas') eliminarHojas(); else {
        guardarHistorial();
        pilas = pilas.filter((p) => !selPilas.has(p.id));
        selPilas.clear();
        limpiarVacias();
        pintar();
      }
      avisar('Cortado. Pégalo donde quieras con Ctrl+V.', 'info');
    }
    function pegar() {
      if (!portapapeles) return;
      guardarHistorial();
      if (portapapeles.tipo === 'hojas') {
        const nuevas = portapapeles.hojas.map(copiaHoja);
        const p = pilaAbierta();
        if (foco === 'banco' && p) {
          const s = hojasSel();
          p.paginas.splice(s.length ? p.paginas.indexOf(s[s.length - 1]) + 1 : p.paginas.length, 0, ...nuevas);
        } else {
          const nueva = pilaNueva(`${portapapeles.nombre} - copia`, nuevas);
          selPilas.clear(); selPilas.add(nueva.id);
          abierta = nueva.id;
        }
        selHojas.clear(); nuevas.forEach((x) => selHojas.add(x.id));
      } else {
        selPilas.clear();
        for (const orig of portapapeles.pilas) {
          const nueva = pilaNueva(orig.nombre, orig.paginas.map(copiaHoja));
          if (!solapa(orig.x + 24, orig.y + 24, new Set([nueva.id]))) { nueva.x = orig.x + 24; nueva.y = orig.y + 24; }
          selPilas.add(nueva.id);
        }
      }
      pintar();
    }
    function alPegar(e) {
      if (!activo() || e.target.closest?.('input, textarea, [contenteditable=true]')) return;
      const archivos = [...(e.clipboardData?.files || [])];
      // Si lo último copiado salió del lienzo (y no se copió nada fuera desde entonces), se pega lo propio;
      // si no, se pegan los archivos o imágenes copiados en otro programa o en una carpeta del sistema.
      if (portapapeles && (copiaPropia || !archivos.length)) { e.preventDefault(); pegar(); return; }
      if (archivos.length) { e.preventDefault(); agregarArchivos(archivos); }
    }

    // ---------------- Portapapeles del sistema ----------------
    // El navegador solo deja poner texto e imágenes en el portapapeles del sistema, no archivos PDF.
    // Por eso, al copiar una sola hoja también se copia como imagen (para pegarla en Word, WhatsApp, Paint…).
    // Para llevar un PDF a una carpeta: arrastrar el nombre del panel de hojas fuera del navegador o guardarlo.
    let copiaPropia = false;
    const copiaAjena = () => { copiaPropia = false; };
    window.addEventListener('blur', copiaAjena);       // al ir a otro programa o carpeta se pudo copiar algo allí
    document.addEventListener('copy', copiaAjena);     // texto copiado dentro de la página
    function copiarAlSistema() {
      if (!portapapeles) return;
      copiaPropia = true;
      const lista = portapapeles.tipo === 'hojas' ? portapapeles.hojas : portapapeles.pilas.flatMap((q) => q.paginas);
      if (lista.length !== 1 || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return;
      const x = lista[0];
      const png = dibujarHoja(x.f, x.i, 2000, x.giro).then((cv) => canvasABlob(cv, 'image/png'));
      navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).catch((err) => console.warn('No se pudo copiar la imagen al portapapeles del sistema', err));
    }

    // ---------------- Arrastrar el archivo abierto fuera del navegador ----------------
    // Chrome y Edge permiten soltar un archivo en el escritorio o en una carpeta (formato «DownloadURL»).
    // El PDF se prepara al pasar el ratón por el nombre, porque al empezar a arrastrar ya tiene que estar listo.
    let pdfListo = null, sacando = false;
    const claveDe = (p) => JSON.stringify([p.nombre, p.paginas]);
    async function prepararSalida() {
      const p = pilaAbierta();
      if (!p || pdfListo?.clave === claveDe(p) || pdfListo?.preparando === claveDe(p)) return;
      const clave = claveDe(p);
      pdfListo = { preparando: clave };
      try {
        const blob = pdfBlob(await pilaAPdf(p, await pdfLib()));
        if (pdfListo?.preparando !== clave) return;
        pdfListo = { clave, url: URL.createObjectURL(blob), nombre: `${p.nombre}.pdf` };
      } catch (err) { console.warn(err); pdfListo = null; }
    }
    tituloBanco.draggable = true;
    tituloBanco.title = 'Arrastra este nombre al escritorio o a una carpeta para guardar ahí el PDF';
    tituloBanco.addEventListener('pointerenter', prepararSalida);
    tituloBanco.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      const p = pilaAbierta();
      if (!p || pdfListo?.clave !== claveDe(p)) {
        e.preventDefault();
        prepararSalida();
        avisar('Preparando el PDF… vuelve a arrastrar el nombre en un momento.', 'info');
        return;
      }
      sacando = true;
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('DownloadURL', `application/pdf:${pdfListo.nombre.replace(/:/g, '-')}:${pdfListo.url}`);
      e.dataTransfer.setData('text/plain', pdfListo.nombre);
    });
    tituloBanco.addEventListener('dragend', () => { sacando = false; });

    // ---------------- Miniaturas (se dibujan solo cuando se ven) ----------------
    const miniaturas = new Map();   // "fuente:índice" → URL de la imagen
    const pendientes = new Map();
    const cola = [];
    let trabajando = 0;
    const observador = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        observador.unobserve(e.target);
        pedirMiniatura(e.target._clave).then((url) => { e.target.src = url; e.target.classList.add('lista'); }).catch(() => e.target.classList.add('fallo'));
      }
    }, { rootMargin: '400px' });

    function pedirMiniatura(clave) {
      if (!pendientes.has(clave)) pendientes.set(clave, new Promise((ok, mal) => { cola.push({ clave, ok, mal }); siguiente(); }));
      return pendientes.get(clave);
    }
    async function siguiente() {
      if (trabajando >= 2 || !cola.length) return;
      trabajando++;
      const { clave, ok, mal } = cola.shift();
      try {
        const [fid, i] = clave.split(':');
        const url = URL.createObjectURL(await canvasABlob(await dibujarHoja(fid, +i, 320), 'image/jpeg', 0.85));
        miniaturas.set(clave, url);
        ok(url);
      } catch (e) { console.warn('Sin miniatura', clave, e); mal(e); }
      trabajando--;
      siguiente();
    }
    /** Dibuja una hoja con su lado mayor de «lado» píxeles (y el giro extra indicado). */
    async function dibujarHoja(fid, idx, lado, giro = 0) {
      const f = fuentes.get(fid);
      if (f.tipo === 'pdf') {
        const pag = await f.doc.getPage(idx + 1);
        const v = pag.getViewport({ scale: 1, rotation: pag.rotate });
        return renderPagina(f.doc, idx + 1, lado / Math.max(v.width, v.height), giro);
      }
      let canvas;
      if (f.tipo === 'imagen') {
        const k = Math.min(1, lado / Math.max(f.ancho, f.alto));
        canvas = imagenACanvas(f.img, f.ancho * k, f.alto * k, '#fff');
      } else {
        canvas = h('canvas', { width: Math.round(lado * A4[0] / A4[1]), height: lado });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      if (!giro) return canvas;
      const r = h('canvas', giro % 180 ? { width: canvas.height, height: canvas.width } : { width: canvas.width, height: canvas.height });
      const ctx = r.getContext('2d');
      ctx.translate(r.width / 2, r.height / 2);
      ctx.rotate(giro * Math.PI / 180);
      ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
      return r;
    }

    function imagenHoja(x) {
      const clave = `${x.f}:${x.i}`;
      const img = h('img', { class: 'lz-img', alt: '', draggable: 'false', style: x.giro ? `transform: rotate(${x.giro}deg)` : null });
      img._clave = clave;
      if (miniaturas.has(clave)) { img.src = miniaturas.get(clave); img.classList.add('lista'); } else observador.observe(img);
      return img;
    }

    // ---------------- Dibujar ----------------
    const activo = () => raiz.isConnected && !raiz.classList.contains('oculto') && !document.querySelector('.lz-visor');

    function pintar() {
      const hay = pilas.length > 0;
      const estaba = !raiz.classList.contains('oculto');
      zona.classList.toggle('oculto', hay);
      raiz.classList.toggle('oculto', !hay);
      if (hay) raiz.dataset.sinGuardar = 'si'; else delete raiz.dataset.sinGuardar;
      // La barra principal va en la cinta superior, para dejar la pantalla libre.
      if (hay && !barra.isConnected) alCinta(barra); else if (!hay && barra.isConnected) alCinta();
      if (hay && !estaba) ajustarAlto();
      pintarMesa();
      pintarBanco();
      actualizarBotones();
    }

    /** Solo cambió la selección: se actualizan las marcas sin volver a dibujar (así funciona el doble clic). */
    function refrescar() {
      for (const el of superficie.children) {
        el.classList.toggle('sel', selPilas.has(el._id));
        el.classList.toggle('abierta', el._id === abierta);
      }
      for (const el of hojas.children) el.classList.toggle('sel', selHojas.has(el._id));
      tituloDelBanco();
      actualizarBotones();
    }

    function actualizarBotones() {
      const nSel = selPilas.size;
      btn.deshacer.disabled = !historial.length;
      btn.rehacer.disabled = !rehacerPila.length;
      btn.unir.disabled = nSel < 2;
      btn.deshojar.disabled = !pilasSeleccionadas().some((p) => p.paginas.length > 1);
      btn.izq.disabled = btn.der.disabled = btn.duplicar.disabled = btn.eliminar.disabled = btn.guardar.disabled = !nSel;
      btn.ver.disabled = btn.editar.disabled = !nSel && !abierta;
      btn.guardar.textContent = nSel > 1 ? `💾 Guardar ${nSel}` : '💾 Guardar selección';
      const nh = hojasSel().length;
      for (const k of ['izq', 'der', 'anular', 'eliminar', 'sacar', 'separar', 'duplicar']) bb[k].disabled = !nh;
    }

    function pintarMesa() {
      const { w, h: alto } = medida();
      let maxX = 0, maxY = 0;
      superficie.replaceChildren(...pilas.map((p, z) => {
        if (p.x == null) colocar(p);
        maxX = Math.max(maxX, p.x + w); maxY = Math.max(maxY, p.y + alto);
        const capas = Math.min(p.paginas.length, 4);
        const nombre = h('span', { class: 'lz-nombre', title: `${p.nombre} · doble clic para renombrar (F2)` }, p.nombre);
        nombre.addEventListener('dblclick', (e) => { e.stopPropagation(); renombrar(p); });
        const accion = (texto, titulo, fn) => h('button', { type: 'button', class: 'mini-btn', title: titulo, onpointerdown: (e) => e.stopPropagation(), ondblclick: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); fn(); } }, texto);
        const pila = h('div', {
          class: `lz-pila${selPilas.has(p.id) ? ' sel' : ''}${abierta === p.id ? ' abierta' : ''}`, 'data-capas': capas, 'data-id': p.id, tabindex: 0,
          style: `left:${p.x}px;top:${p.y}px;z-index:${z + 1}`, 'aria-label': `${p.nombre}, ${plural(p.paginas.length, 'hoja', 'hojas')}`,
        },
        h('div', { class: 'lz-marco' }, imagenHoja(p.paginas[0]),
          p.paginas[0].anulada ? h('span', { class: 'lz-sello' }, 'ANULADA') : null,
          h('span', { class: 'lz-cuenta' }, plural(p.paginas.length, 'hoja', 'hojas'))),
        nombre,
        h('div', { class: 'lz-acciones' },
          accion('↻', 'Girar toda la pila', () => girarPilas(90, [p])),
          accion('✏️', 'Editar este archivo', () => editarPila(p)),
          accion('💾', 'Guardar como PDF', () => guardar([p.id])),
          accion('✕', 'Quitar de la mesa', () => { selPilas.clear(); selPilas.add(p.id); eliminarPilas(); })));
        pila._id = p.id;
        pila.addEventListener('pointerdown', (e) => empezarArrastrePila(e, p));
        pila.addEventListener('dblclick', () => verArchivo(p, 0));
        return pila;
      }));
      superficie.style.width = maxX + 60 + 'px';
      superficie.style.height = maxY + 60 + 'px';
    }

    function clicPila(e, p) {
      if (e.shiftKey && ultimaPila && pilaPorId(ultimaPila)) {
        const orden = ordenLectura();
        const [a, z] = [orden.indexOf(pilaPorId(ultimaPila)), orden.indexOf(p)].sort((m, n) => m - n);
        if (!e.ctrlKey && !e.metaKey) selPilas.clear();
        orden.slice(a, z + 1).forEach((x) => selPilas.add(x.id));
      } else if (e.ctrlKey || e.metaKey) {
        alternar(selPilas, p.id);
        ultimaPila = p.id;
      } else {
        selPilas.clear(); selPilas.add(p.id);
        ultimaPila = p.id;
        if (abierta !== p.id) { abierta = p.id; selHojas.clear(); pintarBanco(); }
      }
      refrescar();
    }

    function pintarBanco() {
      const p = pilaAbierta();
      banco.classList.toggle('vacio', !p);
      if (!p) { tituloBanco.textContent = 'Haz clic en un archivo de la mesa para ver sus hojas aquí'; hojas.replaceChildren(); return; }
      for (const id of [...selHojas]) if (!p.paginas.some((x) => x.id === id)) selHojas.delete(id);
      tituloDelBanco();
      hojas.replaceChildren(...p.paginas.map((x, k) => {
        const accion = (texto, titulo, fn) => h('button', { type: 'button', class: 'mini-btn', title: titulo, ondblclick: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); guardarHistorial(); fn(); pintar(); } }, texto);
        const el = h('div', { class: `lz-hoja${selHojas.has(x.id) ? ' sel' : ''}${x.anulada ? ' anulada' : ''}`, draggable: 'true', tabindex: 0, 'aria-label': `Hoja ${k + 1}` },
          h('div', { class: 'lz-marco' }, imagenHoja(x), x.anulada ? h('span', { class: 'lz-sello' }, 'ANULADA') : null),
          h('span', { class: 'lz-num' }, String(k + 1)),
          h('div', { class: 'lz-acciones' },
            accion('↻', 'Girar', () => { x.giro = (x.giro + 90) % 360; }),
            accion('🚫', x.anulada ? 'Quitar anulación' : 'Anular', () => { x.anulada = !x.anulada; }),
            accion('✕', 'Eliminar hoja', () => { extraerHojas(new Set([x.id])); limpiarVacias(); })));
        el._id = x.id;
        el.addEventListener('click', (e) => clicHoja(e, p, x));
        el.addEventListener('dblclick', () => verArchivo(p, k));
        return el;
      }));
    }

    function tituloDelBanco() {
      const p = pilaAbierta();
      if (!p) return;
      const nSel = hojasSel().length;
      tituloBanco.replaceChildren('📂 ', h('span', { class: 'lz-titulo-pila' }, p.nombre), h('small', {}, ` · ${plural(p.paginas.length, 'hoja', 'hojas')}${nSel ? ` · ${nSel} seleccionada${nSel === 1 ? '' : 's'}` : ''}`));
    }

    function clicHoja(e, p, x) {
      foco = 'banco';
      if (e.shiftKey && ultimaHoja && p.paginas.some((y) => y.id === ultimaHoja)) {
        const [a, z] = [p.paginas.findIndex((y) => y.id === ultimaHoja), p.paginas.indexOf(x)].sort((m, n) => m - n);
        if (!e.ctrlKey && !e.metaKey) selHojas.clear();
        p.paginas.slice(a, z + 1).forEach((y) => selHojas.add(y.id));
      } else if (e.ctrlKey || e.metaKey) {
        alternar(selHojas, x.id);
        ultimaHoja = x.id;
      } else {
        selHojas.clear();
        selHojas.add(x.id);
        ultimaHoja = x.id;
      }
      refrescar();
    }

    function alternar(set, id) { if (set.has(id)) set.delete(id); else set.add(id); }

    // ---------------- Mover pilas libremente por la mesa ----------------
    const limpiarMarcas = () => raiz.querySelectorAll('.antes, .despues, .unir, .destino').forEach((el) => el.classList.remove('antes', 'despues', 'unir', 'destino'));

    function empezarArrastrePila(e, p) {
      if (e.button !== 0 || e.target.closest('button, input')) return;
      e.preventDefault();
      mesa.focus({ preventScroll: true });
      foco = 'mesa';
      const x0 = e.clientX, y0 = e.clientY, sx0 = mesa.scrollLeft, sy0 = mesa.scrollTop;
      let grupo = null, destino = null, nombreGrupo = '';
      // Etiqueta que sigue al ratón y dice qué pasará al soltar
      const etiqueta = h('div', { class: 'lz-etiqueta-arrastre' });
      const mover = (ev) => {
        if (!grupo) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
          // Arrastrar no cambia la pila abierta abajo: así se puede soltar una pila en las hojas de otra.
          if (!selPilas.has(p.id)) { selPilas.clear(); selPilas.add(p.id); refrescar(); }
          grupo = [...superficie.children].filter((x) => selPilas.has(x._id)).map((x) => ({ el: x, p: pilaPorId(x._id), x: pilaPorId(x._id).x, y: pilaPorId(x._id).y }));
          grupo.forEach((g) => g.el.classList.add('moviendo'));
          nombreGrupo = grupo.length > 1 ? `${grupo.length} pilas` : `«${p.nombre}»`;
          const ab = pilaAbierta();
          banco.dataset.pista = !ab ? `⬇ Suelta aquí para abrir ${nombreGrupo} en este panel`
            : selPilas.has(ab.id) ? `${nombreGrupo} ya está abierta en este panel. Abre otra pila (clic) para pasarle hojas.`
              : `⬇ Suelta aquí para pasar las hojas de ${nombreGrupo} a «${ab.nombre}»`;
          raiz.classList.add('pila-en-vuelo');
          document.body.append(etiqueta);
        }
        const r = mesa.getBoundingClientRect();
        const enMesa = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
        if (enMesa) {
          // Desplaza la mesa solo si el ratón está dentro de ella, cerca del borde
          if (ev.clientY > r.bottom - 24) mesa.scrollTop += 12; else if (ev.clientY < r.top + 24) mesa.scrollTop -= 12;
          if (ev.clientX > r.right - 24) mesa.scrollLeft += 12; else if (ev.clientX < r.left + 24) mesa.scrollLeft -= 12;
          const dx = ev.clientX - x0 + mesa.scrollLeft - sx0, dy = ev.clientY - y0 + mesa.scrollTop - sy0;
          grupo.forEach((g) => { g.el.style.left = Math.max(0, g.x + dx) + 'px'; g.el.style.top = Math.max(0, g.y + dy) + 'px'; g.el.classList.remove('fuera'); });
        } else {
          // Fuera de la mesa la pila vuelve a su sitio (por si se suelta en otra parte) y solo la sigue la etiqueta.
          grupo.forEach((g) => { g.el.style.left = g.x + 'px'; g.el.style.top = g.y + 'px'; g.el.classList.add('fuera'); });
        }
        limpiarMarcas();
        destino = null;
        const bajo = document.elementFromPoint(ev.clientX, ev.clientY);
        const otra = bajo?.closest('.lz-pila');
        const hoja = bajo?.closest('.lz-hoja');
        const enBanco = bajo?.closest('.lz-banco');
        let texto = '✥ Mover en la mesa';
        if (otra && !selPilas.has(otra._id)) {
          destino = { tipo: 'pila', id: otra._id }; otra.classList.add('unir');
          texto = `🧩 Unir con «${pilaPorId(otra._id).nombre}»`;
        } else if (enBanco) {
          const ab = pilaAbierta();
          if (!ab) { destino = { tipo: 'abrir' }; texto = '⬇ Abrir en el panel de hojas'; banco.classList.add('destino'); }
          else if (selPilas.has(ab.id)) { texto = '🚫 Ya está abierta abajo'; }
          else if (hoja) {
            const rh = hoja.getBoundingClientRect();
            destino = { tipo: 'hoja', id: hoja._id, despues: ev.clientX > rh.left + rh.width / 2 };
            hoja.classList.add(destino.despues ? 'despues' : 'antes');
            banco.classList.add('destino');
            texto = `⬇ Pasar a «${ab.nombre}» en esta posición`;
          } else { destino = { tipo: 'banco' }; banco.classList.add('destino'); texto = `⬇ Pasar al final de «${ab.nombre}»`; }
        } else if (!enMesa) texto = '↩ Suelta en la mesa o en el panel de hojas';
        etiqueta.textContent = `${nombreGrupo}: ${texto}`;
        etiqueta.style.left = ev.clientX + 14 + 'px';
        etiqueta.style.top = ev.clientY + 16 + 'px';
      };
      const soltar = (ev) => {
        window.removeEventListener('pointermove', mover);
        window.removeEventListener('pointerup', soltar);
        window.removeEventListener('pointercancel', soltar);
        limpiarMarcas();
        etiqueta.remove();
        raiz.classList.remove('pila-en-vuelo');
        if (!grupo) { clicPila(ev, p); return; }
        if (destino?.tipo === 'abrir') {
          grupo.forEach((g) => { g.el.style.left = g.x + 'px'; g.el.style.top = g.y + 'px'; });
          abierta = p.id; selHojas.clear(); pintar(); return;
        }
        guardarHistorial();
        const movidas = ordenLectura(grupo.map((g) => g.p));
        if (destino?.tipo === 'pila') {
          const d = pilaPorId(destino.id);
          movidas.forEach((m) => d.paginas.push(...m.paginas));
          pilas = pilas.filter((m) => !movidas.includes(m));
          selPilas.clear(); selPilas.add(d.id);
          abierta = d.id;
          avisar(`Se ${movidas.length > 1 ? 'unieron las pilas' : `unió «${movidas[0].nombre}»`} a «${d.nombre}». Puedes deshacerlo con Ctrl+Z.`, 'info');
        } else if (destino) {
          pilas = pilas.filter((m) => !movidas.includes(m));
          const nuevas = movidas.flatMap((m) => m.paginas);
          if (destino.tipo === 'hoja') insertarHojasEn(nuevas, destino); else pilaAbierta()?.paginas.push(...nuevas);
          selPilas.clear(); if (abierta) selPilas.add(abierta);
          avisar(`Se ${movidas.length > 1 ? 'pasaron las hojas de las pilas' : `pasaron las hojas de «${movidas[0].nombre}»`} a «${pilaAbierta()?.nombre}». Puedes deshacerlo con Ctrl+Z.`, 'info');
        } else {
          grupo.forEach((g) => { g.p.x = parseFloat(g.el.style.left); g.p.y = parseFloat(g.el.style.top); });
          // Las pilas movidas quedan encima de las demás
          pilas = pilas.filter((m) => !movidas.includes(m)).concat(movidas);
        }
        pintar();
      };
      window.addEventListener('pointermove', mover);
      window.addEventListener('pointerup', soltar);
      window.addEventListener('pointercancel', soltar);
    }

    // ---------------- Arrastrar hojas (y archivos desde el equipo) ----------------
    let arrastre = null; // { ids: Set } de hojas
    const conArchivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

    raiz.addEventListener('dragstart', (e) => {
      const hoja = e.target.closest?.('.lz-hoja');
      if (!hoja) return;
      foco = 'banco';
      if (!selHojas.has(hoja._id)) { selHojas.clear(); selHojas.add(hoja._id); refrescar(); }
      arrastre = { ids: new Set(selHojas) };
      hojas.querySelectorAll('.lz-hoja').forEach((el) => { if (arrastre.ids.has(el._id)) el.classList.add('arrastrando'); });
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
      if (arrastre.ids.size > 1) {
        const etiqueta = h('div', { class: 'lz-fantasma' }, plural(arrastre.ids.size, 'hoja', 'hojas'));
        document.body.append(etiqueta);
        e.dataTransfer.setDragImage(etiqueta, 20, 20);
        setTimeout(() => etiqueta.remove(), 0);
      }
    });
    raiz.addEventListener('dragend', () => {
      arrastre = null;
      limpiarMarcas();
      raiz.querySelectorAll('.arrastrando').forEach((el) => el.classList.remove('arrastrando'));
    });

    /** Punto de la mesa (en coordenadas de la superficie) bajo el ratón. */
    function puntoMesa(e) {
      const r = superficie.getBoundingClientRect();
      const { w, h: alto } = medida();
      return { x: Math.max(0, e.clientX - r.left - w / 2), y: Math.max(0, e.clientY - r.top - alto / 3) };
    }

    function destinoDe(e) {
      if (!arrastre && !conArchivos(e)) return null;
      const pila = e.target.closest?.('.lz-pila');
      const hoja = e.target.closest?.('.lz-hoja');
      if (pila) return { tipo: 'pila', id: pila._id, el: pila };
      if (hoja) {
        if (arrastre?.ids.has(hoja._id)) return null;
        const r = hoja.getBoundingClientRect();
        return { tipo: 'hoja', id: hoja._id, despues: e.clientX > r.left + r.width / 2, el: hoja };
      }
      if (e.target.closest?.('.lz-mesa')) return { tipo: 'mesa', el: mesa, ...puntoMesa(e) };
      if (e.target.closest?.('.lz-banco') && pilaAbierta()) return { tipo: 'banco', el: hojas };
      return null;
    }

    raiz.addEventListener('dragover', (e) => {
      if (sacando) return;
      const d = destinoDe(e);
      limpiarMarcas();
      if (!d) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = arrastre ? 'move' : 'copy';
      d.el.classList.add(d.tipo === 'hoja' ? (d.despues ? 'despues' : 'antes') : d.tipo === 'pila' ? 'unir' : 'destino');
    });
    raiz.addEventListener('dragleave', (e) => { if (!raiz.contains(e.relatedTarget)) limpiarMarcas(); });
    raiz.addEventListener('drop', (e) => {
      if (sacando) return;
      const d = destinoDe(e);
      limpiarMarcas();
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      if (!arrastre) {
        agregarArchivos([...e.dataTransfer.files], d.tipo === 'banco' ? { tipo: 'pila', id: abierta } : d);
        return;
      }
      const { ids } = arrastre;
      arrastre = null;
      guardarHistorial();
      const origen = pilaAbierta();
      const sacadas = extraerHojas(ids);
      if (d.tipo === 'hoja') insertarHojasEn(sacadas, d);
      else if (d.tipo === 'banco') pilaAbierta()?.paginas.push(...sacadas);
      else if (d.tipo === 'pila') {
        pilaPorId(d.id).paginas.push(...sacadas);
        selHojas.clear();
        avisar(`${sacadas.length === 1 ? 'La hoja pasó' : `${sacadas.length} hojas pasaron`} a «${pilaPorId(d.id).nombre}».`, 'info');
      } else if (d.tipo === 'mesa') {
        const nueva = pilaNueva(`${origen?.nombre || 'Hojas'} - extracto`, sacadas);
        nueva.x = d.x; nueva.y = d.y;
        selHojas.clear();
        selPilas.clear(); selPilas.add(nueva.id);
        abierta = nueva.id;
      }
      limpiarVacias();
      pintar();
    });

    // ---------------- Menú del clic derecho ----------------
    let menuAbierto = null;
    function cerrarMenu() {
      if (!menuAbierto) return;
      menuAbierto.remove(); menuAbierto = null;
      document.removeEventListener('pointerdown', fueraDelMenu, true);
      document.removeEventListener('keydown', teclasMenu, true);
      window.removeEventListener('blur', cerrarMenu);
    }
    function fueraDelMenu(e) { if (!menuAbierto?.contains(e.target)) cerrarMenu(); }
    function teclasMenu(e) {
      const botones = [...menuAbierto.querySelectorAll('button:not(:disabled)')];
      const k = botones.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrarMenu(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); botones[(k + 1) % botones.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); botones[(k - 1 + botones.length) % botones.length]?.focus(); }
    }
    /** items: [{ texto, atajo, fn, desactivado, peligro }] o '-' para una línea separadora. */
    function abrirMenu(x, y, titulo, items) {
      cerrarMenu();
      const menu = h('div', { class: 'lz-menu', role: 'menu', 'aria-label': titulo },
        h('div', { class: 'lz-menu-titulo' }, titulo),
        items.filter(Boolean).map((it) => (it === '-' ? h('div', { class: 'lz-menu-sep', role: 'separator' })
          : h('button', { type: 'button', role: 'menuitem', class: it.peligro ? 'peligro' : '', disabled: it.desactivado || null, onclick: () => { cerrarMenu(); it.fn(); } },
            h('span', {}, it.texto), it.atajo ? h('kbd', {}, it.atajo) : null))));
      document.body.append(menu);
      const r = menu.getBoundingClientRect();
      menu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
      menu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
      menuAbierto = menu;
      document.addEventListener('pointerdown', fueraDelMenu, true);
      document.addEventListener('keydown', teclasMenu, true);
      window.addEventListener('blur', cerrarMenu);
      menu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    }

    raiz.addEventListener('contextmenu', (e) => {
      if (e.target.closest('input, textarea')) return;
      const pilaEl = e.target.closest('.lz-pila');
      const hojaEl = e.target.closest('.lz-hoja');
      if (pilaEl) {
        e.preventDefault();
        foco = 'mesa';
        // Si se hace clic derecho fuera de la selección, se elige solo esa pila.
        if (!selPilas.has(pilaEl._id)) { selPilas.clear(); selPilas.add(pilaEl._id); ultimaPila = pilaEl._id; refrescar(); }
        menuPilas(e.clientX, e.clientY, pilaPorId(pilaEl._id));
      } else if (hojaEl) {
        e.preventDefault();
        foco = 'banco';
        if (!selHojas.has(hojaEl._id)) { selHojas.clear(); selHojas.add(hojaEl._id); ultimaHoja = hojaEl._id; refrescar(); }
        menuHojas(e.clientX, e.clientY);
      } else if (e.target.closest('.lz-mesa')) {
        e.preventDefault();
        foco = 'mesa';
        const punto = puntoMesa(e);
        abrirMenu(e.clientX, e.clientY, 'Mesa', [
          { texto: '📥 Pegar aquí', atajo: 'Ctrl+V', desactivado: !portapapeles, fn: () => { pegar(); if (portapapeles?.tipo === 'pilas' || portapapeles?.tipo === 'hojas') moverSeleccionA(punto); } },
          { texto: '➕ Añadir archivos…', fn: () => entrada.click() },
          '-',
          { texto: '☑️ Seleccionar todo', atajo: 'Ctrl+A', fn: () => { pilas.forEach((p) => selPilas.add(p.id)); refrescar(); } },
          { texto: '▦ Acomodar en filas', fn: () => { guardarHistorial(); acomodar(ordenLectura()); pintar(); } },
          { texto: 'A↓Z Acomodar por nombre', fn: ordenarPilas },
          '-',
          { texto: '⬇️ Guardar todo', fn: () => guardar(ordenLectura().map((p) => p.id)) },
        ]);
      }
    });

    /** Lleva las pilas recién pegadas al punto donde se hizo clic derecho. */
    function moverSeleccionA(punto) {
      const sel = pilasSeleccionadas();
      if (!sel.length) return;
      const x0 = Math.min(...sel.map((p) => p.x)), y0 = Math.min(...sel.map((p) => p.y));
      sel.forEach((p) => { p.x = Math.max(0, punto.x + p.x - x0); p.y = Math.max(0, punto.y + p.y - y0); });
      pintarMesa();
    }

    function menuPilas(x, y, p) {
      const sel = pilasSeleccionadas();
      const n = sel.length;
      const conVarias = sel.some((q) => q.paginas.length > 1);
      if (n > 1) {
        const hojasTotal = sel.reduce((t, q) => t + q.paginas.length, 0);
        abrirMenu(x, y, `${n} pilas seleccionadas · ${plural(hojasTotal, 'hoja', 'hojas')}`, [
          { texto: `🧩 Unir en una sola pila`, atajo: 'Ctrl+M', fn: unirSeleccion },
          { texto: '🍃 Desapilar todas (deshojar)', desactivado: !conVarias, fn: deshojarSeleccion },
          '-',
          { texto: '↻ Girar a la derecha', atajo: 'R', fn: () => girarPilas(90) },
          { texto: '↺ Girar a la izquierda', atajo: 'Mayús+R', fn: () => girarPilas(-90) },
          { texto: '🔃 Girar 180°', fn: () => girarPilas(180) },
          '-',
          { texto: '💾 Guardar cada una como PDF (ZIP)', atajo: 'Ctrl+S', fn: () => guardar(sel.map((q) => q.id)) },
          { texto: '📄 Unir y guardar en un solo PDF', fn: () => { unirSeleccion(); guardar([sel[0].id]); } },
        ]);
        return;
      }
      const varias = p.paginas.length > 1;
      abrirMenu(x, y, `${p.nombre} · ${plural(p.paginas.length, 'hoja', 'hojas')}`, [
        { texto: '✏️ Editar', atajo: 'Ctrl+E', fn: () => editarPila(p) },
        '-',
        { texto: '↻ Girar a la derecha', atajo: 'R', fn: () => girarPilas(90, [p]) },
        { texto: '↺ Girar a la izquierda', atajo: 'Mayús+R', fn: () => girarPilas(-90, [p]) },
        { texto: '🔃 Girar 180°', fn: () => girarPilas(180, [p]) },
        varias ? '-' : null,
        varias ? { texto: '🍃 Desapilar (una pila por hoja)', fn: () => { selPilas.clear(); selPilas.add(p.id); deshojarSeleccion(); } } : null,
        varias ? { texto: '⇅ Invertir el orden de las hojas', fn: () => { guardarHistorial(); p.paginas.reverse(); pintar(); } } : null,
        '-',
        portapapeles ? { texto: '📥 Pegar dentro (al final)', fn: () => pegarDentro(p) } : null,
        { texto: '💾 Guardar como PDF', atajo: 'Ctrl+S', fn: () => guardar([p.id]) },
      ]);
    }

    /** Pega lo copiado (hojas o pilas) al final de una pila. */
    function pegarDentro(p) {
      if (!portapapeles) return;
      guardarHistorial();
      const nuevas = (portapapeles.tipo === 'hojas' ? portapapeles.hojas : portapapeles.pilas.flatMap((q) => q.paginas)).map(copiaHoja);
      p.paginas.push(...nuevas);
      abierta = p.id;
      pintar();
      avisar(`Se ${nuevas.length === 1 ? 'pegó 1 hoja' : `pegaron ${nuevas.length} hojas`} al final de «${p.nombre}».`, 'info');
    }

    function menuHojas(x, y) {
      const s = hojasSel();
      const p = pilaAbierta();
      const n = s.length;
      abrirMenu(x, y, `${plural(n, 'hoja seleccionada', 'hojas seleccionadas')} de «${p.nombre}»`, [
        { texto: '↻ Girar a la derecha', atajo: 'R', fn: () => girarHojas(90) },
        { texto: '↺ Girar a la izquierda', atajo: 'Mayús+R', fn: () => girarHojas(-90) },
        { texto: s.every((q) => q.anulada) ? '✅ Quitar anulación' : '🚫 Anular', fn: anularHojas },
        '-',
        portapapeles ? { texto: '📥 Pegar después', atajo: 'Ctrl+V', fn: () => { foco = 'banco'; pegar(); } } : null,
        { texto: '📄 Insertar hoja en blanco después', fn: insertarBlanca },
        '-',
        { texto: '📤 Mover a una pila nueva', fn: sacarHojas },
        { texto: '✂️ Separar la pila aquí', desactivado: p.paginas.indexOf(s[0]) === 0, fn: separarAqui },
      ]);
    }

    // ---------------- Vista previa grande (doble clic) ----------------
    function verArchivo(p, inicio = 0) {
      if (!p) return;
      let zoom = 1;
      const marco = h('div', { class: 'lz-visor-paginas' });
      const info = h('span', { class: 'lz-visor-info' });
      const urls = [];
      const cerrar = () => { visor.remove(); obs.disconnect(); document.removeEventListener('keydown', teclasVisor, true); urls.forEach((u) => URL.revokeObjectURL(u)); };
      const zoomTxt = h('span', { class: 'lz-visor-zoom' }, '100%');
      const ponerZoom = (z) => { zoom = Math.max(0.4, Math.min(3, z)); marco.style.setProperty('--zoom', zoom); zoomTxt.textContent = Math.round(zoom * 100) + '%'; };
      const vb = (t, titulo, fn) => h('button', { type: 'button', class: 'lz-btn', title: titulo, onclick: fn }, t);
      const visor = h('div', { class: 'lz-visor', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Vista previa de ${p.nombre}` },
        h('div', { class: 'lz-visor-barra' },
          h('strong', { class: 'lz-visor-titulo', title: p.nombre }, p.nombre), info,
          h('span', { class: 'lz-hueco' }),
          vb('−', 'Alejar (−)', () => ponerZoom(zoom - 0.2)), zoomTxt, vb('+', 'Acercar (+)', () => ponerZoom(zoom + 0.2)), vb('Ajustar', 'Ajustar al ancho', () => ponerZoom(1)),
          vb('✏️ Editar', 'Editar este archivo', () => { cerrar(); editarPila(p); }),
          h('button', { type: 'button', class: 'lz-btn primario', title: 'Cerrar (Esc)', onclick: cerrar }, '✕ Cerrar')),
        marco);
      const obs = new IntersectionObserver((entradas) => {
        for (const e of entradas) {
          const fig = e.target;
          if (!e.isIntersecting) continue;
          if (fig._hecho) continue;
          fig._hecho = true;
          const x = fig._hoja;
          const lado = Math.min(2600, Math.round(Math.max(900, marco.clientWidth * 1.2) * Math.min(2, window.devicePixelRatio || 1)));
          dibujarHoja(x.f, x.i, lado, x.giro).then((cv) => canvasABlob(cv, 'image/jpeg', 0.9)).then((blob) => {
            const url = URL.createObjectURL(blob); urls.push(url);
            fig.querySelector('.lz-visor-hoja').replaceChildren(h('img', { src: url, alt: `Hoja ${fig._n}` }), x.anulada ? h('span', { class: 'lz-sello grande' }, 'ANULADA') : '');
          }).catch(() => { fig.querySelector('.lz-visor-hoja').textContent = 'No se pudo mostrar esta hoja.'; });
        }
      }, { root: marco, rootMargin: '600px 0px' });
      p.paginas.forEach((x, k) => {
        const fig = h('figure', { class: 'lz-visor-fig' }, h('div', { class: 'lz-visor-hoja' }, h('div', { class: 'cargando' })), h('figcaption', {}, `Hoja ${k + 1} de ${p.paginas.length}`));
        fig._hoja = x; fig._n = k + 1;
        marco.append(fig);
      });
      function teclasVisor(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
        else if (e.key === '+' || e.key === '=') { e.stopPropagation(); ponerZoom(zoom + 0.2); }
        else if (e.key === '-') { e.stopPropagation(); ponerZoom(zoom - 0.2); }
      }
      // Indica qué hoja se está viendo según el desplazamiento
      marco.addEventListener('scroll', () => {
        const arriba = marco.getBoundingClientRect().top + marco.clientHeight / 3;
        const fig = [...marco.children].find((f) => f.getBoundingClientRect().bottom > arriba);
        if (fig) info.textContent = `· hoja ${fig._n} de ${p.paginas.length}`;
      }, { passive: true });
      document.addEventListener('keydown', teclasVisor, true);
      document.body.append(visor);
      ponerZoom(1);
      info.textContent = `· hoja ${inicio + 1} de ${p.paginas.length}`;
      marco.children[inicio]?.scrollIntoView({ block: 'start' });
      [...marco.children].forEach((fig) => obs.observe(fig));
      marco.tabIndex = 0;
      marco.focus({ preventScroll: true });
    }

    // ---------------- Editar con el editor de PDF ----------------
    async function editarPila(p) {
      if (!p) { avisar('Selecciona un archivo de la mesa para editarlo.', 'info'); return; }
      estado.mensaje('Preparando el archivo para editarlo…');
      let archivo;
      try {
        archivo = new File([await pilaAPdf(p, await pdfLib())], `${p.nombre}.pdf`, { type: 'application/pdf' });
      } catch (e) { estado.mensaje('⚠️ ' + e.message, true); return; }
      estado.limpiar();
      const editorEstado = crearEstado();
      const area = h('div', { class: 'lz-editor' }, editorEstado.el);
      raiz.classList.add('oculto');
      c.append(area);
      window.scrollTo(0, 0);
      const volver = () => {
        area.remove();
        raiz.classList.remove('oculto');
        alCinta(barra);
        window.scrollTo(0, 0);
        ajustarAlto();
        pintar();
      };
      const ok = await abrirEditorPdf(area, archivo, {
        estado: editorEstado,
        textoGuardar: '💾 Guardar en el lienzo',
        alSalir: volver,
        alGuardar: async (blob, aviso) => {
          const nuevo = new File([blob], archivo.name, { type: 'application/pdf' });
          const { id, n } = await abrirFuente(nuevo);
          guardarHistorial();
          const destino = pilaPorId(p.id) || pilaNueva(p.nombre, []);
          destino.paginas = Array.from({ length: n }, (_, i) => ({ id: nuevoId('h'), f: id, i, giro: 0, anulada: false }));
          abierta = destino.id;
          selPilas.clear(); selPilas.add(destino.id);
          volver();
          avisar(`Cambios guardados en «${destino.nombre}».${aviso ? ' ' + aviso : ''} Puedes deshacerlo con Ctrl+Z.`, 'info');
        },
      });
      if (ok === false) setTimeout(volver, 2500);
    }

    // ---------------- Teclado ----------------
    function teclas(e) {
      if (!activo()) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable=true]')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const enHojas = foco === 'banco' && hojasSel().length > 0;
      if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); deshacer(); }
      else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); rehacer(); }
      else if (ctrl && k === 'c') { if (copiar()) { e.preventDefault(); copiarAlSistema(); } }
      else if (ctrl && k === 'x') { e.preventDefault(); cortar(); copiarAlSistema(); }
      else if (ctrl && k === 'd') { e.preventDefault(); if (enHojas) duplicarHojas(); else duplicarPilas(); }
      else if (ctrl && k === 'm') { e.preventDefault(); unirSeleccion(); }
      else if (ctrl && k === 'e') { e.preventDefault(); editarPila(foco === 'banco' ? pilaAbierta() : pilaPorId([...selPilas].pop() || abierta)); }
      else if (ctrl && k === 's') { e.preventDefault(); guardar(foco === 'banco' || !selPilas.size ? [abierta] : [...selPilas]); }
      else if (ctrl && k === 'a') {
        e.preventDefault();
        if (foco === 'mesa') pilas.forEach((p) => selPilas.add(p.id)); else pilaAbierta()?.paginas.forEach((x) => selHojas.add(x.id));
        refrescar();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (enHojas) eliminarHojas(); else if (selPilas.size) eliminarPilas();
      } else if (!ctrl && !e.altKey && k === 'r') {
        const d = e.shiftKey ? -90 : 90;
        if (enHojas) girarHojas(d); else girarPilas(d);
      } else if (e.key === 'F2') {
        e.preventDefault();
        const p = pilaPorId([...selPilas].pop() || abierta);
        if (p) renombrar(p);
      } else if (e.key === 'Enter') {
        const p = foco === 'banco' ? pilaAbierta() : pilaPorId([...selPilas].pop() || abierta);
        if (p) { e.preventDefault(); verArchivo(p, foco === 'banco' ? Math.max(0, p.paginas.findIndex((x) => selHojas.has(x.id))) : 0); }
      } else if (!ctrl && !e.altKey && k === 'h') { minimizarBanco(); }
      else if (e.key === 'Escape') { selHojas.clear(); selPilas.clear(); refrescar(); }
    }

    // ---------------- Guardar ----------------
    async function pilaAPdf(p, PL) {
      const { PDFDocument, degrees, rgb, StandardFonts } = PL;
      const doc = await PDFDocument.create();
      const origenes = new Map();
      const imagenes = new Map();
      // Se copian juntas las hojas de cada PDF de origen para no repetir sus fuentes e imágenes internas.
      const copiadas = new Map();
      for (const fid of new Set(p.paginas.filter((x) => fuentes.get(x.f).tipo === 'pdf').map((x) => x.f))) {
        const f = fuentes.get(fid);
        let orig;
        try { orig = await PDFDocument.load(f.bytes, { ignoreEncryption: true }); } catch { throw new Error(`No se pudo leer «${f.archivo.name}».`); }
        origenes.set(fid, orig);
        const unicos = [...new Set(p.paginas.filter((x) => x.f === fid).map((x) => x.i))];
        const pags = await doc.copyPages(orig, unicos);
        copiadas.set(fid, new Map(unicos.map((i, k) => [i, pags[k]])));
      }
      let fuenteSello = null;
      for (const x of p.paginas) {
        const f = fuentes.get(x.f);
        let pag;
        if (f.tipo === 'pdf') {
          const usadas = copiadas.get(x.f);
          pag = usadas.get(x.i);
          if (pag) usadas.delete(x.i); else [pag] = await doc.copyPages(origenes.get(x.f), [x.i]); // hoja repetida
          doc.addPage(pag);
        } else if (f.tipo === 'imagen') {
          let emb = imagenes.get(x.f);
          if (!emb) { emb = await incrustarImagen(doc, f); imagenes.set(x.f, emb); }
          // La imagen se ajusta al tamaño A4 (vertical u horizontal según la foto), sin agrandarla.
          const [lc, ll] = f.ancho > f.alto ? [A4[1], A4[0]] : A4;
          const k = Math.min(1, lc / (f.ancho * 0.75), ll / (f.alto * 0.75)) * 0.75;
          pag = doc.addPage([f.ancho * k, f.alto * k]);
          pag.drawImage(emb, { x: 0, y: 0, width: f.ancho * k, height: f.alto * k });
        } else {
          pag = doc.addPage(A4);
        }
        if (x.giro) pag.setRotation(degrees((pag.getRotation().angle + x.giro) % 360));
        if (x.anulada) {
          fuenteSello ??= await doc.embedFont(StandardFonts.HelveticaBold);
          sellarAnulada(pag, fuenteSello, { degrees, rgb });
        }
      }
      return doc.save();
    }

    async function incrustarImagen(doc, f) {
      const a = f.archivo;
      if (/jpe?g$/i.test(a.type) || /\.jpe?g$/i.test(a.name)) { try { return await doc.embedJpg(await leer(a)); } catch { /* se convierte abajo */ } }
      if (a.type === 'image/png' || /\.png$/i.test(a.name)) { try { return await doc.embedPng(await leer(a)); } catch { /* se convierte abajo */ } }
      const canvas = imagenACanvas(f.img, f.ancho, f.alto, '#fff');
      return doc.embedJpg(new Uint8Array(await (await canvasABlob(canvas, 'image/jpeg', 0.92)).arrayBuffer()));
    }

    function sellarAnulada(pag, fuente, { degrees, rgb }) {
      const { x: x0, y: y0, width: w, height: alto } = pag.getCropBox();
      const rojo = rgb(0.8, 0.1, 0.1);
      const borde = Math.min(w, alto) * 0.025;
      pag.drawRectangle({ x: x0 + borde, y: y0 + borde, width: w - 2 * borde, height: alto - 2 * borde, borderColor: rojo, borderWidth: borde * 0.6, borderOpacity: 0.55 });
      const texto = 'ANULADO';
      const ang = Math.atan2(alto, w);
      const tamano = Math.hypot(w, alto) * 0.8 / fuente.widthOfTextAtSize(texto, 1);
      const tw = fuente.widthOfTextAtSize(texto, tamano);
      const th = tamano * 0.7;
      const cx = x0 + w / 2, cy = y0 + alto / 2;
      pag.drawText(texto, {
        x: cx - (tw / 2) * Math.cos(ang) + (th / 2) * Math.sin(ang),
        y: cy - (tw / 2) * Math.sin(ang) - (th / 2) * Math.cos(ang),
        size: tamano, font: fuente, color: rojo, opacity: 0.35, rotate: degrees(ang * 180 / Math.PI),
      });
    }

    async function guardar(ids) {
      const lista = ids.map(pilaPorId).filter(Boolean);
      if (!lista.length) { avisar('No hay ninguna pila seleccionada para guardar.', 'info'); return; }
      const botones = [btn.guardar, btn.guardarTodo, bb.guardar];
      botones.forEach((x) => { x.disabled = true; });
      try {
        const PL = await pdfLib();
        const res = [];
        for (const [k, p] of lista.entries()) {
          estado.mensaje(`Creando PDF ${k + 1} de ${lista.length}: ${p.nombre}…`);
          estado.progreso(k / lista.length);
          res.push({ blob: pdfBlob(await pilaAPdf(p, PL)), nombre: `${p.nombre}.pdf` });
        }
        if (res.length === 1) descargar(res[0].blob, res[0].nombre);
        else { estado.mensaje('Empaquetando en ZIP…'); descargar(await zipBlob(res), 'lienzo-taller-de-archivos.zip'); }
        estado.limpiar();
        avisar(res.length === 1 ? `Listo: se descargó «${res[0].nombre}».` : `Listo: se descargó un ZIP con ${res.length} PDF.`, 'info');
      } catch (e) {
        console.error(e);
        estado.progreso(null);
        estado.mensaje('⚠️ ' + (e.message || 'No se pudo guardar.'), true);
      } finally {
        botones.forEach((x) => { x.disabled = false; });
        actualizarBotones();
      }
    }

    pintar();
  },
};

export default [lienzo];
