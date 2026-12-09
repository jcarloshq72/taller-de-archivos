// Componentes de interfaz reutilizables: zona para soltar archivos, lista, opciones y resultados.
import { h, tamano, descargar, zipBlob } from './util.js';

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
        try { descargar(await zipBlob(resultados), 'taller-de-archivos.zip'); } finally { e.target.disabled = false; }
      },
    }, '⬇️ Descargar todo (ZIP)'));
  } else if (resultados.length === 1) {
    acciones.append(h('button', { class: 'boton', onclick: () => descargar(resultados[0].blob, resultados[0].nombre) }, '⬇️ Descargar'));
  }
  return h('div', { class: 'panel' }, h('h3', {}, resultados.length > 1 ? `Listo: ${resultados.length} archivos` : 'Listo'), lista, acciones);
}

/**
 * Flujo estándar de una herramienta:
 * elegir archivos → (ordenar) → opciones → procesar → descargar.
 * cfg.ejecutar(archivos, opciones, estado) debe devolver [{blob, nombre, original?}].
 */
export function herramientaEstandar(cont, cfg) {
  let archivos = [];
  const estado = crearEstado();
  const resultadosCont = h('div');
  const lista = h('ul', { class: 'lista' });
  const form = h('form', { class: 'opciones', onsubmit: (e) => e.preventDefault() });
  if (cfg.opciones) form.innerHTML = cfg.opciones;
  const botonProcesar = h('button', { class: 'boton', type: 'button', onclick: procesar }, cfg.boton || 'Procesar');
  const botonMas = cfg.multiple ? h('button', { class: 'boton secundario', type: 'button', onclick: () => zona.abrir() }, '➕ Añadir más') : null;
  const botonLimpiar = h('button', { class: 'boton secundario', type: 'button', onclick: reiniciar }, '🗑️ Quitar todo');
  const panel = h('div', { class: 'panel oculto' },
    h('h3', {}, cfg.multiple && cfg.ordenable ? 'Archivos (arrastra para cambiar el orden)' : 'Archivos'),
    lista, cfg.opciones ? form : null,
    h('div', { class: 'acciones' }, botonMas, botonLimpiar, botonProcesar), estado.el);

  const zona = zonaArchivos({ accept: cfg.accept, multiple: cfg.multiple, texto: cfg.textoZona, alElegir: agregar });
  if (cfg.ordenable) hacerOrdenable(lista, 'li', () => {
    archivos = [...lista.children].map((li) => li._archivo);
  });
  cont.append(zona, panel, resultadosCont);
  cfg.alMontar?.(form);

  function agregar(nuevos) {
    const validos = nuevos.filter((f) => aceptado(f, cfg.accept));
    if (validos.length < nuevos.length) estado.mensaje(`Se ignoraron ${nuevos.length - validos.length} archivo(s) de un tipo no admitido.`, true);
    else estado.limpiar();
    archivos = cfg.multiple ? archivos.concat(validos) : validos.slice(0, 1);
    pintar();
    cfg.alCambiarArchivos?.(archivos, form);
  }

  function pintar() {
    lista.replaceChildren(...archivos.map((f, i) => {
      const li = h('li', { class: cfg.ordenable ? 'arrastrable' : '', draggable: cfg.ordenable ? 'true' : null },
        cfg.ordenable ? h('span', { title: 'Arrastra para mover' }, '☰') : null,
        h('span', { class: 'nombre', title: f.name }, f.name),
        h('span', { class: 'peso' }, tamano(f.size)),
        h('button', { class: 'icon-btn', type: 'button', title: 'Quitar', onclick: () => { archivos.splice(archivos.indexOf(f), 1); pintar(); } }, '✖'));
      li._archivo = f;
      return li;
    }));
    panel.classList.toggle('oculto', archivos.length === 0);
    zona.classList.toggle('oculto', archivos.length > 0 && !cfg.multiple);
    resultadosCont.replaceChildren();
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
      const res = await cfg.ejecutar(archivos, opciones, estado);
      estado.limpiar();
      if (res?.length) {
        resultadosCont.replaceChildren(panelResultados(res));
        resultadosCont.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
