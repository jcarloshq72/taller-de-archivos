// Lienzo de archivos: una mesa de trabajo donde cada archivo es una pila de hojas.
// Se pueden unir pilas, deshojarlas, mover hojas de una pila a otra, girarlas, anularlas,
// eliminarlas y guardar el resultado como PDF. Todo ocurre en el navegador.
import { h, pdfLib, abrirPdfjs, renderPagina, leer, nombreBase, pdfBlob, cargarImagen, imagenACanvas, canvasABlob, descargar, zipBlob, esHeic } from '../util.js?v=202612110045';
import { zonaArchivos, crearEstado, avisar } from '../ui.js?v=202612110045';

const ACEPTA = '.pdf,application/pdf,image/*,.heic,.heif';
const A4 = [595.28, 841.89];
const esPdf = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const esImagen = (f) => f.type.startsWith('image/') || esHeic(f) || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(f.name);

// Hoja de estilos propia (lleva la misma versión que este archivo, para que la caché no la deje vieja).
function cargarEstilos() {
  const href = new URL('../../css/lienzo.css' + new URL(import.meta.url).search, import.meta.url).href;
  if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
}

let contador = 0;
const nuevoId = (p) => `${p}${++contador}`;

const lienzo = {
  id: 'lienzo', acepta: ACEPTA, varios: true, icono: '🗃️', titulo: 'Lienzo de archivos',
  claves: 'paperport mesa escritorio organizar varios archivos pilas deshojar unir juntar separar rotar girar anular eliminar mover hojas paginas imagenes',
  desc: 'Pon muchos PDF e imágenes sobre una mesa: únelos, deshójalos, mueve hojas entre ellos, gíralos, anúlalos y guarda el resultado.',
  async montar(c) {
    cargarEstilos();
    const vista = document.getElementById('vista');
    vista.classList.add('vista-lienzo');
    const alSalir = () => { vista.classList.remove('vista-lienzo'); window.removeEventListener('hashchange', alSalir); document.removeEventListener('keydown', teclas); };
    window.addEventListener('hashchange', alSalir);

    // ---------------- Estado ----------------
    const fuentes = new Map();     // id → { tipo: 'pdf'|'imagen'|'blanca', archivo, bytes, doc, ancho, alto }
    let pilas = [];                // [{ id, nombre, paginas: [{ id, f, i, giro, anulada }] }]
    let abierta = null;            // id de la pila que se ve en la mesa de trabajo
    const selPilas = new Set();
    const selHojas = new Set();
    let ultimaPila = null, ultimaHoja = null; // para seleccionar rangos con Mayús
    const historial = [], rehacerPila = [];
    fuentes.set('blanca', { tipo: 'blanca' });

    const estado = crearEstado();
    const entrada = h('input', { type: 'file', accept: ACEPTA, multiple: true, class: 'oculto', onchange: () => { if (entrada.files.length) agregarArchivos([...entrada.files]); entrada.value = ''; } });
    const zona = zonaArchivos({ accept: ACEPTA, multiple: true, texto: 'Arrastra aquí tus PDF e imágenes (todos los que quieras) o haz clic para elegirlos', alElegir: agregarArchivos });

    const b = (texto, titulo, fn, clase = '') => h('button', { type: 'button', class: 'lz-btn ' + clase, title: titulo, onclick: fn }, texto);
    const btn = {
      anadir: b('➕ Añadir', 'Añadir más archivos', () => entrada.click(), 'primario'),
      deshacer: b('↶', 'Deshacer (Ctrl+Z)', deshacer),
      rehacer: b('↷', 'Rehacer (Ctrl+Y)', rehacer),
      unir: b('🧩 Unir', 'Unir las pilas seleccionadas en una sola (en el orden de la mesa)', unirSeleccion),
      deshojar: b('🍃 Deshojar', 'Separar cada hoja en su propia pila', deshojarSeleccion),
      izq: b('↺', 'Girar a la izquierda (Mayús+R)', () => girarSeleccion(-90)),
      der: b('↻', 'Girar a la derecha (R)', () => girarSeleccion(90)),
      duplicar: b('⧉ Duplicar', 'Duplicar las pilas seleccionadas', duplicarPilas),
      eliminar: b('🗑️ Eliminar', 'Quitar las pilas seleccionadas de la mesa (Supr)', eliminarPilas),
      ordenar: b('A↓Z', 'Ordenar las pilas por nombre', ordenarPilas),
      guardar: b('💾 Guardar selección', 'Descargar las pilas seleccionadas como PDF', () => guardar([...selPilas])),
      guardarTodo: b('⬇️ Guardar todo', 'Descargar todas las pilas (una sola: PDF; varias: ZIP con un PDF por pila)', () => guardar(pilas.map((p) => p.id)), 'primario'),
    };
    const tam = h('input', { type: 'range', min: 90, max: 260, step: 10, value: 150, title: 'Tamaño de las miniaturas', oninput: () => raiz.style.setProperty('--tam', tam.value + 'px') });
    const barra = h('div', { class: 'lz-barra', role: 'toolbar', 'aria-label': 'Herramientas del lienzo' },
      btn.anadir, entrada, h('span', { class: 'lz-sep' }),
      btn.deshacer, btn.rehacer, h('span', { class: 'lz-sep' }),
      btn.unir, btn.deshojar, btn.izq, btn.der, btn.duplicar, btn.eliminar, btn.ordenar,
      h('span', { class: 'lz-hueco' }),
      h('label', { class: 'lz-tam', title: 'Tamaño de las miniaturas' }, '🔍', tam),
      btn.guardar, btn.guardarTodo);

    const mesa = h('div', { class: 'lz-mesa', tabindex: 0, 'aria-label': 'Mesa con las pilas de archivos' });
    const ayudaMesa = h('p', { class: 'lz-ayuda' }, 'Clic: seleccionar y abrir · Ctrl/Mayús+clic: seleccionar varias · Arrastra una pila sobre otra para unirlas · Arrastra al borde para reordenar · Doble clic en el nombre: renombrar');
    const tituloBanco = h('h3', {});
    const bb = {
      izq: b('↺', 'Girar las hojas seleccionadas a la izquierda', () => girarHojas(-90)),
      der: b('↻', 'Girar las hojas seleccionadas a la derecha', () => girarHojas(90)),
      anular: b('🚫 Anular', 'Marcar o desmarcar las hojas seleccionadas como ANULADAS (se guardan con un sello rojo)', anularHojas),
      eliminar: b('🗑️ Eliminar', 'Eliminar las hojas seleccionadas (Supr)', eliminarHojas),
      sacar: b('📤 Sacar a pila nueva', 'Mover las hojas seleccionadas a una pila nueva', sacarHojas),
      separar: b('✂️ Separar aquí', 'Partir la pila en dos: desde la primera hoja seleccionada empieza una pila nueva', separarAqui),
      duplicar: b('⧉ Duplicar', 'Duplicar las hojas seleccionadas', duplicarHojas),
      blanca: b('📄 Hoja en blanco', 'Insertar una hoja en blanco (después de la selección o al final)', insertarBlanca),
      invertir: b('⇅ Invertir orden', 'Invertir el orden de las hojas de esta pila', invertirOrden),
      todas: b('☑️ Todas', 'Seleccionar todas las hojas (Ctrl+A)', () => { const p = pilaAbierta(); if (p) { p.paginas.forEach((x) => selHojas.add(x.id)); pintar(); } }),
      guardar: b('💾 Guardar esta pila', 'Descargar esta pila como PDF', () => abierta && guardar([abierta]), 'primario'),
    };
    const hojas = h('div', { class: 'lz-hojas' });
    const banco = h('section', { class: 'lz-banco' },
      h('div', { class: 'lz-banco-cab' }, tituloBanco,
        h('div', { class: 'lz-banco-herr' }, bb.izq, bb.der, bb.anular, bb.eliminar, bb.sacar, bb.separar, bb.duplicar, bb.blanca, bb.invertir, bb.todas, bb.guardar)),
      h('p', { class: 'lz-ayuda' }, 'Arrastra las hojas para ordenarlas, o suéltalas sobre otra pila de la mesa para moverlas allí (o en un espacio libre de la mesa para crear una pila nueva). Doble clic: ver en grande.'),
      hojas);

    const raiz = h('div', { class: 'lz', style: '--tam:150px' }, barra, mesa, ayudaMesa, banco, estado.el);
    c.append(zona, raiz);
    ajustarAltoCabecera();
    window.addEventListener('resize', ajustarAltoCabecera);
    document.addEventListener('keydown', teclas);

    function ajustarAltoCabecera() {
      const cab = document.querySelector('.cabecera');
      const fija = cab && getComputedStyle(cab).position === 'sticky';
      raiz.style.setProperty('--cab', (fija ? cab.offsetHeight : 0) + 'px');
    }

    // ---------------- Cargar archivos ----------------
    async function agregarArchivos(lista, destino = null) {
      const validos = lista.filter((f) => esPdf(f) || esImagen(f));
      if (validos.length < lista.length) avisar(`Se ignoraron ${lista.length - validos.length} archivo(s): el lienzo admite PDF e imágenes.`);
      if (!validos.length) return;
      const nuevas = [];
      for (const [k, f] of validos.entries()) {
        estado.mensaje(`Abriendo ${k + 1} de ${validos.length}: ${f.name}…`);
        estado.progreso(k / validos.length);
        try {
          const id = nuevoId('f');
          let n = 1;
          if (esPdf(f)) {
            const bytes = await leer(f);
            const doc = await abrirPdfjs(bytes);
            n = doc.numPages;
            fuentes.set(id, { tipo: 'pdf', archivo: f, bytes, doc });
          } else {
            const img = await cargarImagen(f);
            fuentes.set(id, { tipo: 'imagen', archivo: f, img, ancho: img.naturalWidth, alto: img.naturalHeight });
          }
          nuevas.push({ id: nuevoId('p'), nombre: nombreBase(f.name), paginas: Array.from({ length: n }, (_, i) => ({ id: nuevoId('h'), f: id, i, giro: 0, anulada: false })) });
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
        pilas.push(...nuevas);
        if (!abierta || !pilaPorId(abierta)) abierta = nuevas[0].id;
      }
      pintar();
    }

    // ---------------- Utilidades del modelo ----------------
    const pilaPorId = (id) => pilas.find((p) => p.id === id);
    const pilaAbierta = () => pilaPorId(abierta);
    const copiaHoja = (x) => ({ ...x, id: nuevoId('h') });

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
      if (!pilaPorId(abierta)) abierta = pilas[0]?.id ?? null;
    }

    /** Saca de sus pilas las hojas indicadas y las devuelve en orden de pila. */
    function extraerHojas(ids) {
      const sacadas = [];
      for (const p of pilas) {
        p.paginas = p.paginas.filter((x) => (ids.has(x.id) ? (sacadas.push(x), false) : true));
      }
      return sacadas;
    }

    function insertarHojasEn(lista, { id, despues }) {
      for (const p of pilas) {
        const k = p.paginas.findIndex((x) => x.id === id);
        if (k >= 0) { p.paginas.splice(k + (despues ? 1 : 0), 0, ...lista); abierta = p.id; return; }
      }
      pilaAbierta()?.paginas.push(...lista);
    }

    const pilasSeleccionadas = () => pilas.filter((p) => selPilas.has(p.id));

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
        const sueltas = p.paginas.map((x, i) => ({ id: nuevoId('p'), nombre: `${p.nombre} - hoja ${i + 1}`, paginas: [x] }));
        pilas.splice(pilas.indexOf(p), 1, ...sueltas);
        sueltas.forEach((s) => selPilas.add(s.id));
        if (abierta === p.id) abierta = sueltas[0].id;
      }
      pintar();
    }

    function girarSeleccion(d) {
      const sel = pilasSeleccionadas();
      if (!sel.length) { avisar('Selecciona una pila u hojas para girarlas.', 'info'); return; }
      guardarHistorial();
      sel.forEach((p) => p.paginas.forEach((x) => { x.giro = (x.giro + d + 360) % 360; }));
      pintar();
    }

    function duplicarPilas() {
      const sel = pilasSeleccionadas();
      if (!sel.length) return;
      guardarHistorial();
      for (const p of sel) {
        const copia = { id: nuevoId('p'), nombre: `${p.nombre} (copia)`, paginas: p.paginas.map(copiaHoja) };
        pilas.splice(pilas.indexOf(p) + 1, 0, copia);
      }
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
      avisar(`Se ${sel.length > 1 ? `quitaron ${sel.length} pilas` : 'quitó la pila'} de la mesa. Puedes deshacerlo con ↶ (Ctrl+Z).`, 'info');
    }

    function ordenarPilas() {
      if (pilas.length < 2) return;
      guardarHistorial();
      pilas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
      pintar();
    }

    function renombrar(p, etiqueta) {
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
      campo.addEventListener('click', (e) => e.stopPropagation());
      etiqueta.replaceWith(campo);
      campo.focus(); campo.select();
    }

    // ---------------- Acciones sobre hojas de la pila abierta ----------------
    const hojasSel = () => (pilaAbierta()?.paginas || []).filter((x) => selHojas.has(x.id));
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
      const nueva = { id: nuevoId('p'), nombre: `${p.nombre} - extracto`, paginas: extraerHojas(new Set(s.map((x) => x.id))) };
      pilas.splice(pilas.indexOf(p) + 1, 0, nueva);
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
      const nueva = { id: nuevoId('p'), nombre: `${p.nombre} - parte 2`, paginas: p.paginas.splice(k) };
      pilas.splice(pilas.indexOf(p) + 1, 0, nueva);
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
      if (!pendientes.has(clave)) {
        pendientes.set(clave, new Promise((ok, mal) => { cola.push({ clave, ok, mal }); siguiente(); }));
      }
      return pendientes.get(clave);
    }
    async function siguiente() {
      if (trabajando >= 2 || !cola.length) return;
      trabajando++;
      const { clave, ok, mal } = cola.shift();
      try {
        const url = await dibujarMiniatura(clave);
        miniaturas.set(clave, url);
        ok(url);
      } catch (e) { console.warn('Sin miniatura', clave, e); mal(e); }
      trabajando--;
      siguiente();
    }
    async function dibujarMiniatura(clave, lado = 320) {
      const [fid, idx] = clave.split(':');
      const f = fuentes.get(fid);
      let canvas;
      if (f.tipo === 'pdf') {
        const pag = await f.doc.getPage(+idx + 1);
        const v = pag.getViewport({ scale: 1, rotation: pag.rotate });
        canvas = await renderPagina(f.doc, +idx + 1, lado / Math.max(v.width, v.height));
      } else if (f.tipo === 'imagen') {
        const k = Math.min(1, lado / Math.max(f.ancho, f.alto));
        canvas = imagenACanvas(f.img, f.ancho * k, f.alto * k, '#fff');
      } else {
        canvas = h('canvas', { width: Math.round(lado * A4[0] / A4[1]), height: lado });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      return URL.createObjectURL(await canvasABlob(canvas, 'image/jpeg', 0.85));
    }

    function imagenHoja(x, clase = '') {
      const clave = `${x.f}:${x.i}`;
      const img = h('img', { class: 'lz-img ' + clase, alt: '', draggable: 'false', style: x.giro ? `transform: rotate(${x.giro}deg)` : null });
      img._clave = clave;
      if (miniaturas.has(clave)) { img.src = miniaturas.get(clave); img.classList.add('lista'); } else observador.observe(img);
      return img;
    }

    // ---------------- Dibujar ----------------
    function pintar() {
      const hay = pilas.length > 0;
      zona.classList.toggle('oculto', hay);
      raiz.classList.toggle('oculto', !hay);
      if (hay) raiz.dataset.sinGuardar = 'si'; else delete raiz.dataset.sinGuardar;
      pintarMesa();
      pintarBanco();
      actualizarBotones();
    }

    /** Solo cambió la selección: se actualizan las marcas sin volver a dibujar (así funciona el doble clic). */
    function refrescar() {
      for (const el of mesa.children) {
        const sel = selPilas.has(el._id);
        el.classList.toggle('sel', sel);
        el.classList.toggle('abierta', el._id === abierta);
        const chk = el.querySelector('.lz-check');
        chk.textContent = sel ? '✓' : '';
        chk.setAttribute('aria-pressed', String(sel));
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
      btn.izq.disabled = btn.der.disabled = !nSel;
      btn.duplicar.disabled = btn.eliminar.disabled = btn.guardar.disabled = !nSel;
      btn.guardar.textContent = nSel > 1 ? `💾 Guardar ${nSel} pilas` : '💾 Guardar selección';
      const nh = hojasSel().length;
      for (const k of ['izq', 'der', 'anular', 'eliminar', 'sacar', 'separar', 'duplicar']) bb[k].disabled = !nh;
    }

    function pintarMesa() {
      mesa.replaceChildren(...pilas.map((p) => {
        const sel = selPilas.has(p.id);
        const nombre = h('span', { class: 'lz-nombre', title: p.nombre + ' · doble clic para renombrar' }, p.nombre);
        nombre.addEventListener('dblclick', (e) => { e.stopPropagation(); renombrar(p, nombre); });
        const capas = Math.min(p.paginas.length, 4);
        const pila = h('div', {
          class: `lz-pila${sel ? ' sel' : ''}${abierta === p.id ? ' abierta' : ''}`, draggable: 'true', 'data-capas': capas, tabindex: 0,
          'aria-label': `${p.nombre}, ${p.paginas.length} hoja${p.paginas.length === 1 ? '' : 's'}`,
        },
        h('button', { type: 'button', class: 'lz-check', title: sel ? 'Quitar de la selección' : 'Añadir a la selección', 'aria-pressed': String(sel), onclick: (e) => { e.stopPropagation(); alternar(selPilas, p.id); ultimaPila = p.id; refrescar(); } }, sel ? '✓' : ''),
        h('div', { class: 'lz-marco' }, imagenHoja(p.paginas[0]),
          p.paginas[0].anulada ? h('span', { class: 'lz-sello' }, 'ANULADA') : null,
          h('span', { class: 'lz-cuenta' }, p.paginas.length === 1 ? '1 hoja' : `${p.paginas.length} hojas`)),
        nombre,
        h('div', { class: 'lz-acciones' },
          h('button', { type: 'button', class: 'mini-btn', title: 'Girar toda la pila', onclick: (e) => { e.stopPropagation(); guardarHistorial(); p.paginas.forEach((x) => { x.giro = (x.giro + 90) % 360; }); pintar(); } }, '↻'),
          p.paginas.length > 1 ? h('button', { type: 'button', class: 'mini-btn', title: 'Deshojar esta pila', onclick: (e) => { e.stopPropagation(); selPilas.clear(); selPilas.add(p.id); deshojarSeleccion(); } }, '🍃') : null,
          h('button', { type: 'button', class: 'mini-btn', title: 'Guardar como PDF', onclick: (e) => { e.stopPropagation(); guardar([p.id]); } }, '💾'),
          h('button', { type: 'button', class: 'mini-btn', title: 'Quitar de la mesa', onclick: (e) => { e.stopPropagation(); selPilas.clear(); selPilas.add(p.id); eliminarPilas(); } }, '✕')));
        pila._id = p.id;
        pila.addEventListener('click', (e) => clicPila(e, p));
        pila.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clicPila(e, p); } });
        return pila;
      }));
    }

    function clicPila(e, p) {
      if (e.shiftKey && ultimaPila && pilaPorId(ultimaPila)) {
        const [a, z] = [pilas.indexOf(pilaPorId(ultimaPila)), pilas.indexOf(p)].sort((m, n) => m - n);
        if (!e.ctrlKey && !e.metaKey) selPilas.clear();
        pilas.slice(a, z + 1).forEach((x) => selPilas.add(x.id));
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
      banco.classList.toggle('oculto', !p);
      if (!p) return;
      for (const id of [...selHojas]) if (!p.paginas.some((x) => x.id === id)) selHojas.delete(id);
      tituloDelBanco();
      hojas.replaceChildren(...p.paginas.map((x, k) => {
        const sel = selHojas.has(x.id);
        const el = h('div', { class: `lz-hoja${sel ? ' sel' : ''}${x.anulada ? ' anulada' : ''}`, draggable: 'true', tabindex: 0, 'aria-label': `Hoja ${k + 1}` },
          h('div', { class: 'lz-marco' }, imagenHoja(x), x.anulada ? h('span', { class: 'lz-sello' }, 'ANULADA') : null),
          h('span', { class: 'lz-num' }, String(k + 1)),
          h('div', { class: 'lz-acciones' },
            h('button', { type: 'button', class: 'mini-btn', title: 'Girar', onclick: (e) => { e.stopPropagation(); guardarHistorial(); x.giro = (x.giro + 90) % 360; pintar(); } }, '↻'),
            h('button', { type: 'button', class: 'mini-btn', title: x.anulada ? 'Quitar anulación' : 'Anular', onclick: (e) => { e.stopPropagation(); guardarHistorial(); x.anulada = !x.anulada; pintar(); } }, '🚫'),
            h('button', { type: 'button', class: 'mini-btn', title: 'Eliminar hoja', onclick: (e) => { e.stopPropagation(); guardarHistorial(); extraerHojas(new Set([x.id])); limpiarVacias(); pintar(); } }, '✕')));
        el._id = x.id;
        el.addEventListener('click', (e) => clicHoja(e, p, x));
        el.addEventListener('dblclick', () => verGrande(p, k));
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter') verGrande(p, k); else if (e.key === ' ') { e.preventDefault(); clicHoja(e, p, x); } });
        return el;
      }));
    }

    function tituloDelBanco() {
      const p = pilaAbierta();
      if (!p) return;
      const nSel = hojasSel().length;
      tituloBanco.replaceChildren('📂 ', h('span', { class: 'lz-titulo-pila' }, p.nombre), h('small', {}, ` · ${p.paginas.length} hoja${p.paginas.length === 1 ? '' : 's'}${nSel ? ` · ${nSel} seleccionada${nSel === 1 ? '' : 's'}` : ''}`));
    }

    function clicHoja(e, p, x) {
      if (e.shiftKey && ultimaHoja && p.paginas.some((y) => y.id === ultimaHoja)) {
        const [a, z] = [p.paginas.findIndex((y) => y.id === ultimaHoja), p.paginas.indexOf(x)].sort((m, n) => m - n);
        if (!e.ctrlKey && !e.metaKey) selHojas.clear();
        p.paginas.slice(a, z + 1).forEach((y) => selHojas.add(y.id));
      } else if (e.ctrlKey || e.metaKey) {
        alternar(selHojas, x.id);
        ultimaHoja = x.id;
      } else {
        const solo = selHojas.size === 1 && selHojas.has(x.id);
        selHojas.clear();
        if (!solo) selHojas.add(x.id);
        ultimaHoja = x.id;
      }
      selPilas.clear(); selPilas.add(p.id);
      refrescar();
    }

    function alternar(set, id) { if (set.has(id)) set.delete(id); else set.add(id); }

    // ---------------- Arrastrar y soltar ----------------
    let arrastre = null; // { tipo: 'pilas'|'hojas', ids: Set }
    const conArchivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const limpiarMarcas = () => raiz.querySelectorAll('.antes, .despues, .unir, .destino').forEach((el) => el.classList.remove('antes', 'despues', 'unir', 'destino'));

    raiz.addEventListener('dragstart', (e) => {
      const pila = e.target.closest?.('.lz-pila');
      const hoja = e.target.closest?.('.lz-hoja');
      if (pila) {
        if (!selPilas.has(pila._id)) { selPilas.clear(); selPilas.add(pila._id); }
        arrastre = { tipo: 'pilas', ids: new Set(selPilas) };
        refrescar();
        mesa.querySelectorAll('.lz-pila').forEach((el) => { if (arrastre.ids.has(el._id)) el.classList.add('arrastrando'); });
      } else if (hoja) {
        if (!selHojas.has(hoja._id)) { selHojas.clear(); selHojas.add(hoja._id); }
        arrastre = { tipo: 'hojas', ids: new Set(selHojas) };
        refrescar();
        hojas.querySelectorAll('.lz-hoja').forEach((el) => { if (arrastre.ids.has(el._id)) el.classList.add('arrastrando'); });
      } else return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
      if (arrastre.ids.size > 1) {
        const etiqueta = h('div', { class: 'lz-fantasma' }, `${arrastre.ids.size} ${arrastre.tipo === 'pilas' ? 'pilas' : 'hojas'}`);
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

    /** Decide qué pasaría si se suelta en este punto. */
    function destinoDe(e) {
      const pila = e.target.closest?.('.lz-pila');
      const hoja = e.target.closest?.('.lz-hoja');
      const archivos = !arrastre && conArchivos(e);
      if (!arrastre && !archivos) return null;
      if (pila) {
        if (arrastre?.tipo === 'pilas' && arrastre.ids.has(pila._id)) return null;
        const r = pila.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        if (arrastre?.tipo === 'pilas' && (x < 0.22 || x > 0.78)) return { tipo: 'orden', id: pila._id, despues: x > 0.5, el: pila };
        return { tipo: 'pila', id: pila._id, el: pila };
      }
      if (hoja) {
        if (arrastre?.tipo === 'hojas' && arrastre.ids.has(hoja._id)) return null;
        const r = hoja.getBoundingClientRect();
        return { tipo: 'hoja', id: hoja._id, despues: e.clientX > r.left + r.width / 2, el: hoja };
      }
      if (e.target.closest?.('.lz-mesa')) return { tipo: 'mesa', el: mesa };
      if (e.target.closest?.('.lz-banco')) return { tipo: 'banco', el: hojas };
      return null;
    }

    raiz.addEventListener('dragover', (e) => {
      const d = destinoDe(e);
      limpiarMarcas();
      if (!d) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = arrastre ? 'move' : 'copy';
      d.el.classList.add(d.tipo === 'orden' || d.tipo === 'hoja' ? (d.despues ? 'despues' : 'antes') : d.tipo === 'pila' ? 'unir' : 'destino');
    });
    raiz.addEventListener('dragleave', (e) => { if (!raiz.contains(e.relatedTarget)) limpiarMarcas(); });
    raiz.addEventListener('drop', (e) => {
      const d = destinoDe(e);
      limpiarMarcas();
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      if (!arrastre) {
        const destino = d.tipo === 'pila' ? d : d.tipo === 'hoja' ? d : d.tipo === 'banco' ? { tipo: 'pila', id: abierta } : null;
        agregarArchivos([...e.dataTransfer.files], destino);
        return;
      }
      const { tipo, ids } = arrastre;
      arrastre = null;
      guardarHistorial();
      if (tipo === 'pilas') soltarPilas(ids, d); else soltarHojas(ids, d);
      limpiarVacias();
      pintar();
    });

    function soltarPilas(ids, d) {
      const movidas = pilas.filter((p) => ids.has(p.id));
      if (d.tipo === 'pila') {
        // Unir: las pilas arrastradas se ponen debajo de la pila destino.
        const destino = pilaPorId(d.id);
        movidas.forEach((p) => destino.paginas.push(...p.paginas));
        pilas = pilas.filter((p) => !ids.has(p.id));
        selPilas.clear(); selPilas.add(destino.id);
        abierta = destino.id;
        avisar(`Se ${movidas.length > 1 ? 'unieron las pilas' : `unió «${movidas[0].nombre}»`} a «${destino.nombre}». Puedes deshacerlo con ↶.`, 'info');
      } else if (d.tipo === 'orden' || d.tipo === 'mesa') {
        pilas = pilas.filter((p) => !ids.has(p.id));
        const k = d.tipo === 'mesa' ? pilas.length : pilas.findIndex((p) => p.id === d.id) + (d.despues ? 1 : 0);
        pilas.splice(k, 0, ...movidas);
      } else if (d.tipo === 'hoja' || d.tipo === 'banco') {
        // Pila soltada dentro de la pila abierta: sus hojas se insertan en ese punto.
        const abiertaAntes = abierta;
        if (ids.has(abiertaAntes)) return;
        pilas = pilas.filter((p) => !ids.has(p.id));
        const nuevas = movidas.flatMap((p) => p.paginas);
        if (d.tipo === 'hoja') insertarHojasEn(nuevas, d); else pilaAbierta()?.paginas.push(...nuevas);
      }
    }

    function soltarHojas(ids, d) {
      const sacadas = extraerHojas(ids);
      if (d.tipo === 'hoja') insertarHojasEn(sacadas, d);
      else if (d.tipo === 'banco') pilaAbierta()?.paginas.push(...sacadas);
      else if (d.tipo === 'pila' || d.tipo === 'orden') {
        pilaPorId(d.id).paginas.push(...sacadas);
        selHojas.clear();
        avisar(`${sacadas.length === 1 ? 'La hoja pasó' : `${sacadas.length} hojas pasaron`} a «${pilaPorId(d.id).nombre}».`, 'info');
      } else if (d.tipo === 'mesa') {
        const origen = pilaAbierta();
        const nueva = { id: nuevoId('p'), nombre: `${origen?.nombre || 'Hojas'} - extracto`, paginas: sacadas };
        pilas.push(nueva);
        selHojas.clear();
        abierta = nueva.id;
      }
    }

    // ---------------- Vista grande ----------------
    async function verGrande(p, k) {
      let indice = k;
      const lienzoGrande = h('div', { class: 'lz-grande-hoja' });
      const pie = h('div', { class: 'lz-grande-pie' });
      const cerrar = () => { capa.remove(); document.removeEventListener('keydown', teclasGrande, true); };
      const mover = (d) => { indice = Math.max(0, Math.min(p.paginas.length - 1, indice + d)); mostrar(); };
      const capa = h('div', { class: 'lz-grande', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Vista grande', onclick: (e) => { if (e.target === capa) cerrar(); } },
        h('button', { type: 'button', class: 'lz-grande-cerrar', title: 'Cerrar (Esc)', onclick: cerrar }, '✕'),
        h('button', { type: 'button', class: 'lz-grande-flecha izq', title: 'Anterior (←)', onclick: () => mover(-1) }, '‹'),
        lienzoGrande,
        h('button', { type: 'button', class: 'lz-grande-flecha der', title: 'Siguiente (→)', onclick: () => mover(1) }, '›'),
        pie);
      function teclasGrande(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
        if (e.key === 'ArrowLeft') { e.stopPropagation(); mover(-1); }
        if (e.key === 'ArrowRight') { e.stopPropagation(); mover(1); }
      }
      document.addEventListener('keydown', teclasGrande, true);
      document.body.append(capa);
      async function mostrar() {
        const x = p.paginas[indice];
        pie.textContent = `${p.nombre} · hoja ${indice + 1} de ${p.paginas.length}${x.anulada ? ' · ANULADA' : ''}`;
        lienzoGrande.replaceChildren(h('div', { class: 'cargando' }));
        try {
          const lado = Math.min(2400, Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 1));
          const url = await dibujarMiniatura(`${x.f}:${x.i}`, lado);
          if (p.paginas[indice] !== x) return;
          const img = h('img', { src: url, alt: `Hoja ${indice + 1}`, style: x.giro ? `transform: rotate(${x.giro}deg)` : null, class: x.giro % 180 ? 'girada' : '' });
          img.onload = () => setTimeout(() => URL.revokeObjectURL(url), 1000);
          lienzoGrande.replaceChildren(img, x.anulada ? h('span', { class: 'lz-sello grande' }, 'ANULADA') : '');
        } catch { lienzoGrande.textContent = 'No se pudo mostrar esta hoja.'; }
      }
      mostrar();
    }

    // ---------------- Teclado ----------------
    function teclas(e) {
      if (!document.contains(raiz) || raiz.classList.contains('oculto')) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable=true]')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); deshacer(); }
      else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); rehacer(); }
      else if (ctrl && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (raiz.contains(document.activeElement) && document.activeElement.closest('.lz-mesa')) pilas.forEach((p) => selPilas.add(p.id));
        else pilaAbierta()?.paginas.forEach((x) => selHojas.add(x.id));
        pintar();
      } else if (e.key === 'Delete' || e.key === 'Supr') {
        if (hojasSel().length && !document.activeElement?.closest?.('.lz-mesa')) eliminarHojas(); else if (selPilas.size) eliminarPilas();
      } else if (!ctrl && e.key.toLowerCase() === 'r') {
        const d = e.shiftKey ? -90 : 90;
        if (hojasSel().length) girarHojas(d); else girarSeleccion(d);
      } else if (e.key === 'Escape') { selHojas.clear(); pintar(); }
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
        let orig = origenes.get(fid);
        if (!orig) {
          try { orig = await PDFDocument.load(f.bytes, { ignoreEncryption: true }); } catch { throw new Error(`No se pudo leer «${f.archivo.name}».`); }
          origenes.set(fid, orig);
        }
        const unicos = [...new Set(p.paginas.filter((x) => x.f === fid).map((x) => x.i))];
        const pags = await doc.copyPages(orig, unicos);
        copiadas.set(fid, new Map(unicos.map((i, k) => [i, pags[k]])));
      }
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
        if (x.anulada) await sellarAnulada(doc, pag, { degrees, rgb, StandardFonts });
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

    let fuenteSello;
    async function sellarAnulada(doc, pag, { degrees, rgb, StandardFonts }) {
      if (!fuenteSello || fuenteSello.doc !== doc) fuenteSello = { doc, f: await doc.embedFont(StandardFonts.HelveticaBold) };
      const { x: x0, y: y0, width: w, height: alto } = pag.getCropBox();
      const rojo = rgb(0.8, 0.1, 0.1);
      const borde = Math.min(w, alto) * 0.025;
      pag.drawRectangle({ x: x0 + borde, y: y0 + borde, width: w - 2 * borde, height: alto - 2 * borde, borderColor: rojo, borderWidth: borde * 0.6, borderOpacity: 0.55 });
      const texto = 'ANULADO';
      const diag = Math.hypot(w, alto);
      const ang = Math.atan2(alto, w);
      const tamano = diag * 0.8 / fuenteSello.f.widthOfTextAtSize(texto, 1);
      const tw = fuenteSello.f.widthOfTextAtSize(texto, tamano);
      const th = tamano * 0.7;
      const cx = x0 + w / 2, cy = y0 + alto / 2;
      pag.drawText(texto, {
        x: cx - (tw / 2) * Math.cos(ang) + (th / 2) * Math.sin(ang),
        y: cy - (tw / 2) * Math.sin(ang) - (th / 2) * Math.cos(ang),
        size: tamano, font: fuenteSello.f, color: rojo, opacity: 0.35, rotate: degrees(ang * 180 / Math.PI),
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
        pintar();
        botones.forEach((x) => { if (x !== btn.guardar) x.disabled = false; });
      }
    }

    pintar();
  },
};

export default [lienzo];
