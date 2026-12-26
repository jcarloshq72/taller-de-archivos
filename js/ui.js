// Componentes de interfaz reutilizables: zona para soltar archivos, lista, opciones y resultados.
import { h, tamano, entregarArchivo, descargarConEnlace, abrirPdfLib, zipBlob, abrirPdfjs, renderPagina, leer, cargarImagen, imagenACanvas, extension, pdfLib, canvasABlob, esHeic } from './util.js?v=202612261407';

// Archivos soltados sobre una tarjeta de la portada: los recoge la primera zona que se monte.
let pendientes = null;
export function entregarAlAbrir(archivos) { pendientes = archivos; }

/** Mensaje flotante breve (avisos que no pertenecen a una herramienta concreta). */
export function avisar(texto, tipo = 'error') {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: `toast ${tipo}`, role: 'alert' }, texto, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: () => t.remove() }, '✕'));
  document.body.append(t);
  setTimeout(() => t.remove(), 6000);
}

/** Descarga un archivo y lo confirma en pantalla, con otra vía por si el navegador no lo guardó. */
export async function descargar(blob, nombre) {
  const resultado = await entregarArchivo(blob, nombre);
  document.querySelector('.toast')?.remove();
  if (resultado === 'compartido' || resultado === 'cancelado') return;
  const t = h('div', { class: 'toast info descarga', role: 'status', style: `top:${document.querySelector('.cabecera').getBoundingClientRect().bottom + 10}px` },
    h('span', {}, resultado === 'pulsar' ? `«${nombre}» está listo.` : `«${nombre}» se envió a tus descargas. ¿No aparece?`),
    h('button', { type: 'button', class: 'boton peque', onclick: () => { t.remove(); resultado === 'pulsar' ? descargar(blob, nombre) : guardarComo(blob, nombre); } },
      resultado === 'pulsar' ? '⬇️ Guardar' : window.showSaveFilePicker ? 'Elegir dónde guardarlo' : 'Reintentar'),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: () => t.remove() }, '✕'));
  document.body.append(t);
  if (resultado !== 'pulsar') setTimeout(() => t.remove(), 12_000);
}

/** Segunda vía: el diálogo «Guardar como» del sistema (Chrome y Edge), que no pasa por el gestor de descargas. */
async function guardarComo(blob, nombre) {
  if (!window.showSaveFilePicker) { descargarConEnlace(blob, nombre); return; }
  try {
    const destino = await (await window.showSaveFilePicker({ suggestedName: nombre })).createWritable();
    await destino.write(blob);
    await destino.close();
    avisar(`Guardado: «${nombre}».`, 'info');
  } catch (e) {
    if (e.name === 'AbortError') return;
    console.error(e);
    avisar(`No se pudo guardar «${nombre}»: ${e.message}`);
  }
}

/** Pone el panel de resultados y lo lleva a la vista, para que el botón de descarga no quede fuera de la pantalla. */
export function mostrarResultados(cont, resultados) {
  cont.replaceChildren(panelResultados(resultados));
  cont.scrollIntoView({ behavior: 'smooth', block: resultados.length > 3 ? 'start' : 'center' });
}

/** Zona para arrastrar o elegir archivos. */
export function zonaArchivos({ accept, multiple, texto, alElegir }) {
  const input = h('input', { type: 'file', accept, multiple, class: 'oculto' });
  const zona = h('div', { class: 'zona', tabindex: 0, role: 'button' },
    h('span', { class: 'grande' }, '📂'),
    h('strong', {}, texto || (multiple ? 'Arrastra aquí tus archivos o haz clic para elegirlos' : 'Arrastra aquí tu archivo o haz clic para elegirlo')),
    h('small', {}, 'Se procesan en tu navegador: no se suben a internet.'),
    input);
  const abrir = () => input.click();
  zona.addEventListener('click', (e) => { if (e.target !== input) abrir(); });
  zona.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('encima'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('encima'));
  zona.addEventListener('drop', (e) => {
    e.preventDefault();
    zona.classList.remove('encima');
    const fs = [...e.dataTransfer.files];
    if (fs.length) alElegir(multiple ? fs : fs.slice(0, 1));
  });
  input.addEventListener('change', () => { if (input.files.length) alElegir([...input.files]); input.value = ''; });
  zona.abrir = abrir;
  if (pendientes) {
    // Se espera a que la herramienta termine de montarse antes de entregar los archivos.
    const fs = pendientes;
    pendientes = null;
    setTimeout(() => alElegir(multiple ? fs : fs.slice(0, 1)), 0);
  }
  return zona;
}

/** Comprueba que el archivo coincide con "accept" (por extensión o tipo MIME). */
export function aceptado(archivo, accept) {
  if (!accept) return true;
  const nombre = archivo.name.toLowerCase();
  return accept.split(',').map((s) => s.trim().toLowerCase()).some((a) =>
    a.startsWith('.') ? nombre.endsWith(a) : a.endsWith('/*') ? archivo.type.startsWith(a.slice(0, -1)) : archivo.type === a);
}

/** Lista que se puede reordenar arrastrando. */
export function hacerOrdenable(contenedor, selector, alCambiar) {
  let arrastrado = null;
  contenedor.addEventListener('dragstart', (e) => {
    arrastrado = e.target.closest(selector);
    if (!arrastrado) return;
    arrastrado.classList.add('arrastrando');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
  });
  contenedor.addEventListener('dragend', () => { arrastrado?.classList.remove('arrastrando'); arrastrado = null; alCambiar(); });
  contenedor.addEventListener('dragover', (e) => {
    if (!arrastrado) return;
    e.preventDefault();
    const destino = e.target.closest(selector);
    if (!destino || destino === arrastrado) return;
    const r = destino.getBoundingClientRect();
    const despues = r.width > r.height * 1.5 ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
    destino[despues ? 'after' : 'before'](arrastrado);
  });
}

export function crearEstado() {
  const texto = h('div', { class: 'estado', 'aria-live': 'polite' });
  const barra = h('div', { class: 'barra oculto' }, h('div'));
  const el = h('div', {}, texto, barra);
  return {
    el,
    mensaje(m, error = false) { texto.textContent = m; texto.classList.toggle('error', error); },
    progreso(p) {
      if (p == null) { barra.classList.add('oculto'); return; }
      barra.classList.remove('oculto');
      barra.firstChild.style.width = Math.round(p * 100) + '%';
    },
    limpiar() { this.mensaje(''); this.progreso(null); },
  };
}

/** Muestra los archivos resultantes con botones de descarga. */
export function panelResultados(resultados) {
  const lista = h('ul', { class: 'lista resultado' });
  for (const r of resultados) {
    let ahorro = null;
    if (r.original) {
      const p = Math.round((1 - r.blob.size / r.original) * 100);
      ahorro = h('span', { class: 'ahorro' }, p > 0 ? `−${p}%` : 'sin reducción');
    }
    lista.append(h('li', {},
      h('span', {}, '✅'),
      h('span', { class: 'nombre', title: r.nombre }, r.nombre),
      ahorro,
      h('span', { class: 'peso' }, tamano(r.blob.size)),
      h('button', { class: 'boton peque', onclick: () => descargar(r.blob, r.nombre) }, 'Descargar')));
  }
  const acciones = h('div', { class: 'acciones' });
  if (resultados.length > 1) {
    acciones.append(h('button', {
      class: 'boton', onclick: async (e) => {
        e.target.disabled = true;
        try { await descargar(await zipBlob(resultados), 'taller-de-archivos.zip'); } catch (err) { console.error(err); avisar('No se pudo crear el ZIP. Descarga los archivos uno por uno.'); } finally { e.target.disabled = false; }
      },
    }, '⬇️ Descargar todo (ZIP)'));
  } else if (resultados.length === 1) {
    acciones.append(h('button', { class: 'boton', onclick: () => descargar(resultados[0].blob, resultados[0].nombre) }, '⬇️ Descargar'));
  }
  return h('div', { class: 'panel' }, h('h3', {}, resultados.length > 1 ? `Listo: ${resultados.length} archivos` : 'Listo'), lista, acciones);
}

// ---------- Miniaturas de archivos ----------
const esPdf = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const esImagen = (f) => f.type.startsWith('image/') || esHeic(f);
const ICONOS = { docx: '📘', doc: '📘', zip: '📦', txt: '🗒️', csv: '📊', xlsx: '📊', pptx: '📙', json: '🔣', html: '🌐', md: '🗒️' };

/** Dibuja la vista previa de un archivo: primera página de un PDF, la propia imagen, o un icono. */
async function miniatura(f) {
  try {
    if (esPdf(f)) {
      const pdf = await abrirPdfjs(await leer(f));
      const pag = await pdf.getPage(1);
      const escala = 150 / Math.max(pag.getViewport({ scale: 1 }).width, pag.getViewport({ scale: 1 }).height);
      const c = await renderPagina(pdf, 1, escala);
      f._paginas = pdf.numPages;
      pdf.cleanup?.();
      return c;
    }
    if (esImagen(f)) {
      const img = await cargarImagen(f);
      const k = 150 / Math.max(img.naturalWidth, img.naturalHeight);
      return imagenACanvas(img, img.naturalWidth * k, img.naturalHeight * k);
    }
  } catch (e) { console.warn('Sin vista previa:', e); }
  return h('div', { class: 'icono-archivo' }, ICONOS[extension(f.name)] || '📄', h('small', {}, extension(f.name).toUpperCase()));
}

/** Aplica el giro elegido en la vista previa (PDF: todas las páginas; imagen: la imagen). */
async function aplicarGiro(f) {
  if (!f._giro) return f;
  if (esPdf(f)) {
    const { degrees } = await pdfLib();
    const doc = await abrirPdfLib(f);
    doc.getPages().forEach((p) => p.setRotation(degrees((p.getRotation().angle + f._giro) % 360)));
    return new File([await doc.save()], f.name, { type: 'application/pdf' });
  }
  if (esImagen(f)) {
    const img = await cargarImagen(f);
    const giro = f._giro % 180 !== 0;
    const c = document.createElement('canvas');
    c.width = giro ? img.naturalHeight : img.naturalWidth;
    c.height = giro ? img.naturalWidth : img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(f._giro * Math.PI / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    const tipo = /png|webp/.test(f.type) ? f.type : 'image/jpeg';
    const nombre = esHeic(f) ? f.name.replace(/\.(heic|heif)$/i, '.jpg') : f.name;
    return new File([await canvasABlob(c, tipo, 0.92)], nombre, { type: tipo });
  }
  return f;
}

/**
 * Flujo estándar de una herramienta:
 * elegir archivos → vista previa (ordenar, girar, quitar) → opciones → procesar → descargar.
 * cfg.ejecutar(archivos, opciones, estado) debe devolver [{blob, nombre, original?}].
 */
export function herramientaEstandar(cont, cfg) {
  if (cfg.lotes) {
    // Procesamiento por lotes: la herramienta trabaja con un archivo, aquí se repite para cada uno
    const unoSolo = cfg.ejecutar;
    cfg = { ...cfg, multiple: true, ejecutar: async (archivos, o, estado) => {
      const res = [];
      for (const [i, f] of archivos.entries()) {
        const mensaje = estado.mensaje.bind(estado);
        const estadoLote = { ...estado, mensaje: (m, e) => mensaje(archivos.length > 1 ? `[${i + 1}/${archivos.length}] ${f.name}: ${m}` : m, e) };
        estadoLote.mensaje('procesando…');
        res.push(...await unoSolo([f], o, estadoLote));
      }
      return res;
    } };
  }
  let archivos = [];
  const estado = crearEstado();
  const resultadosCont = h('div');
  const rejilla = h('div', { class: 'previas' });
  const form = h('form', { class: 'opciones', onsubmit: (e) => e.preventDefault() });
  if (cfg.opciones) form.innerHTML = cfg.opciones;
  const ordenable = cfg.multiple;
  const girable = cfg.girable !== false && /pdf|image/.test(cfg.accept || '');
  const botonProcesar = h('button', { class: 'boton grande', type: 'button', onclick: procesar }, cfg.boton || 'Procesar');
  const contador = h('span', { class: 'insignia' }, '0');
  const flotantes = h('div', { class: 'flotantes' },
    cfg.multiple ? h('button', { class: 'flotante principal', type: 'button', title: 'Añadir más archivos', onclick: () => zona.abrir() }, '+', contador) : null,
    ordenable ? h('button', { class: 'flotante', type: 'button', title: 'Ordenar por nombre (A-Z)', onclick: ordenarAZ }, 'A↓Z') : null,
    h('button', { class: 'flotante', type: 'button', title: 'Quitar todos', onclick: reiniciar }, '🗑️'));
  const panel = h('div', { class: 'panel ancho oculto' },
    h('div', { class: 'cabecera-previas' },
      h('h3', {}, ordenable ? 'Vista previa · arrastra para cambiar el orden' : 'Vista previa'), flotantes),
    rejilla, cfg.opciones ? form : null,
    h('div', { class: 'acciones' }, botonProcesar), estado.el);

  const zona = zonaArchivos({ accept: cfg.accept, multiple: cfg.multiple, texto: cfg.textoZona, alElegir: agregar });
  if (ordenable) hacerOrdenable(rejilla, '.previa', () => { archivos = [...rejilla.children].map((el) => el._archivo); });
  cont.append(zona, panel, resultadosCont);
  cfg.alMontar?.(form);

  function agregar(nuevos) {
    const validos = nuevos.filter((f) => aceptado(f, cfg.accept));
    if (validos.length < nuevos.length) estado.mensaje(`Se ignoraron ${nuevos.length - validos.length} archivo(s) de un tipo no admitido.`, true);
    else estado.limpiar();
    if (!validos.length) return;
    archivos = cfg.multiple ? archivos.concat(validos) : validos.slice(0, 1);
    pintar();
    cfg.alCambiarArchivos?.(archivos, form);
  }

  function tarjeta(f) {
    const marco = h('div', { class: 'marco-previa' }, h('div', { class: 'cargando' }));
    const info = h('span', { class: 'detalle' }, tamano(f.size));
    const el = h('div', { class: 'previa', draggable: ordenable ? 'true' : null, title: f.name },
      h('div', { class: 'herrs-previa' },
        girable && (esPdf(f) || esImagen(f)) ? h('button', { type: 'button', class: 'mini-btn', title: 'Girar', onclick: () => {
          f._giro = ((f._giro || 0) + 90) % 360;
          const v = marco.firstChild; if (v) v.style.transform = `rotate(${f._giro}deg)`;
        } }, '↻') : null,
        h('button', { type: 'button', class: 'mini-btn', title: 'Quitar', onclick: () => { archivos.splice(archivos.indexOf(f), 1); pintar(); } }, '✕')),
      marco,
      h('span', { class: 'nombre-previa' }, f.name), info);
    el._archivo = f;
    (f._miniatura ??= miniatura(f)).then((v) => {
      const copia = v.tagName === 'CANVAS' ? clonarCanvas(v) : v.cloneNode(true);
      if (f._giro) copia.style.transform = `rotate(${f._giro}deg)`;
      marco.replaceChildren(copia);
      if (f._paginas) info.textContent = `${f._paginas} pág. · ${tamano(f.size)}`;
    });
    return el;
  }

  function pintar() {
    rejilla.replaceChildren(...archivos.map(tarjeta));
    contador.textContent = archivos.length;
    panel.classList.toggle('oculto', archivos.length === 0);
    zona.classList.toggle('oculto', archivos.length > 0);
    resultadosCont.replaceChildren();
  }

  function ordenarAZ() {
    archivos.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    pintar();
  }

  function reiniciar() {
    archivos = [];
    pintar();
    estado.limpiar();
  }

  async function procesar() {
    const minimo = cfg.minimo || 1;
    if (archivos.length < minimo) { estado.mensaje(`Necesitas al menos ${minimo} archivos.`, true); return; }
    const opciones = Object.fromEntries(new FormData(form));
    form.querySelectorAll('input[type=checkbox]').forEach((c) => { opciones[c.name] = c.checked; });
    botonProcesar.disabled = true;
    resultadosCont.replaceChildren();
    estado.mensaje('Procesando…');
    try {
      const listos = await Promise.all(archivos.map(aplicarGiro));
      const res = await cfg.ejecutar(listos, opciones, estado);
      estado.limpiar();
      if (res?.length) {
        mostrarResultados(resultadosCont, res);
      }
    } catch (e) {
      console.error(e);
      estado.progreso(null);
      estado.mensaje('⚠️ ' + (e.message || 'Ocurrió un error inesperado.'), true);
    } finally {
      botonProcesar.disabled = false;
    }
  }
}

function clonarCanvas(c) {
  const n = document.createElement('canvas');
  n.width = c.width; n.height = c.height;
  n.getContext('2d').drawImage(c, 0, 0);
  return n;
}

/** Pone la barra (o barras) de herramientas de un editor en la cinta superior, para dejar libre el centro. */
export function alCinta(...barras) {
  document.getElementById('cinta').replaceChildren(...barras);
  return null;
}
