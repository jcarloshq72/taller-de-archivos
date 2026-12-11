import { h } from './util.js?v=202612110045';
import { aceptado, entregarAlAbrir, avisar } from './ui.js?v=202612110045';
import pdf from './herramientas/pdf.js?v=202612110045';
import convertir from './herramientas/convertir.js?v=202612110045';
import imagenes from './herramientas/imagenes.js?v=202612110045';
import otros from './herramientas/otros.js?v=202612110045';
import seguridad from './herramientas/seguridad.js?v=202612110045';
import lienzo from './herramientas/lienzo.js?v=202612110045';

const CATEGORIAS = [
  { nombre: 'Organizar varios archivos', color: '#b5654a', herramientas: lienzo },
  { nombre: 'Herramientas PDF', color: 'var(--pdf)', herramientas: pdf },
  { nombre: 'Seguridad y reparación', color: '#2f4858', herramientas: seguridad },
  { nombre: 'Convertir', color: 'var(--conv)', herramientas: convertir },
  { nombre: 'Imágenes', color: 'var(--img)', herramientas: imagenes },
  { nombre: 'Editar y otros', color: 'var(--otros)', herramientas: otros },
];
const TODAS = CATEGORIAS.flatMap((c) => c.herramientas.map((t) => ({ ...t, color: c.color })));

const vista = document.getElementById('vista');

function portada() {
  document.title = 'Taller de Archivos · Herramientas gratuitas y privadas';
  const buscador = h('input', { type: 'search', placeholder: '🔎 Buscar herramienta (ej. unir, comprimir, Word)…', 'aria-label': 'Buscar herramienta' });
  const secciones = CATEGORIAS.map((c) => {
    const tarjetas = c.herramientas.map((t) => {
      const a = h('a', { class: 'tarjeta', href: '#/' + t.id, style: `--color:${c.color}` },
        h('span', { class: 'icono', 'aria-hidden': 'true' }, t.icono),
        h('span', { class: 'textos' }, h('strong', {}, t.titulo), h('span', { class: 'desc' }, t.desc)),
        h('span', { class: 'soltar-aqui', 'aria-hidden': 'true' }, 'Suelta para empezar'));
      a.title = t.desc;
      a._texto = (t.titulo + ' ' + t.desc + ' ' + (t.claves || '')).toLowerCase();
      prepararSoltar(a, t);
      return a;
    });
    const sec = h('section', { class: 'categoria', style: `--color:${c.color}` }, h('h2', {}, c.nombre), h('div', { class: 'rejilla' }, tarjetas));
    sec._tarjetas = tarjetas;
    return sec;
  });
  buscador.addEventListener('input', () => {
    const q = buscador.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (const sec of secciones) {
      let visibles = 0;
      for (const t of sec._tarjetas) {
        const ok = !q || t._texto.normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q);
        t.classList.toggle('oculto', !ok);
        visibles += ok;
      }
      sec.classList.toggle('oculto', !visibles);
    }
  });
  vista.replaceChildren(
    h('section', { class: 'portada' },
      h('h1', {}, 'Todas las herramientas para tus archivos, en un solo taller'),
      h('p', {}, 'Une, divide, comprime, convierte y edita PDF, Word e imágenes. Gratis, sin registrarte y sin subir nada a internet: todo ocurre en tu navegador.'),
      h('div', { class: 'buscador' }, buscador),
      h('p', { class: 'consejo' }, '💡 Consejo: arrastra tus archivos y suéltalos directamente sobre una herramienta para empezar.')),
    h('div', { class: 'categorias' }, secciones));
}

/** Nombre legible de los tipos que admite una herramienta. */
function tiposAdmitidos(accept) {
  if (accept.includes('.pdf')) return 'archivos PDF';
  if (accept.includes('image/')) return 'imágenes (JPG, PNG, WEBP, HEIC…)';
  if (accept.includes('.docx')) return 'documentos Word (.docx)';
  if (accept.includes('.zip')) return 'archivos ZIP';
  if (accept.includes('.txt')) return 'archivos de texto (TXT, CSV, JSON, HTML…)';
  return 'otros tipos de archivo';
}

const conArchivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

/** Permite soltar archivos sobre la tarjeta: abre la herramienta con ellos ya cargados. */
function prepararSoltar(tarjeta, t) {
  let dentro = 0;
  tarjeta.addEventListener('dragenter', (e) => { if (conArchivos(e)) { dentro++; tarjeta.classList.add('encima'); } });
  tarjeta.addEventListener('dragleave', () => { if (--dentro <= 0) { dentro = 0; tarjeta.classList.remove('encima'); } });
  tarjeta.addEventListener('dragover', (e) => { if (conArchivos(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  tarjeta.addEventListener('drop', (e) => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dentro = 0;
    tarjeta.classList.remove('encima');
    const todos = [...e.dataTransfer.files];
    if (!todos.length) return;
    const validos = todos.filter((f) => aceptado(f, t.acepta));
    if (!validos.length) {
      const que = todos.length === 1 ? `«${todos[0].name}» no se puede usar` : 'Ninguno de esos archivos se puede usar';
      avisar(`${que} en «${t.titulo}». Esta herramienta admite ${tiposAdmitidos(t.acepta)}.`);
      return;
    }
    const usados = t.varios ? validos : validos.slice(0, 1);
    entregarAlAbrir(usados);
    location.hash = '#/' + t.id;
    const ignorados = todos.length - usados.length;
    if (ignorados) {
      const motivo = validos.length < todos.length ? `porque no son ${tiposAdmitidos(t.acepta)}` : 'porque esta herramienta trabaja con un archivo a la vez';
      avisar(`Se cargó${usados.length > 1 ? 'ron' : ''} ${usados.length} archivo(s); se ignoraron ${ignorados} ${motivo}.`, 'info');
    }
  });
}

// Si se suelta un archivo fuera de una zona válida, el navegador no debe abrirlo y salir de la app.
window.addEventListener('dragover', (e) => {
  if (conArchivos(e) && !e.defaultPrevented) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; }
});
window.addEventListener('drop', (e) => { if (conArchivos(e)) e.preventDefault(); });

async function abrirHerramienta(t) {
  document.title = `${t.titulo} · Taller de Archivos`;
  const cuerpo = h('div');
  vista.replaceChildren(
    h('a', { class: 'volver', href: '#/' }, '← Todas las herramientas'),
    h('div', { class: 'titulo-herr' }, h('h1', {}, `${t.icono} ${t.titulo}`), h('p', {}, t.desc)),
    ...(t.aviso ? [h('div', { class: 'aviso' }, t.aviso)] : []),
    cuerpo);
  try {
    await t.montar(cuerpo);
  } catch (e) {
    console.error(e);
    cuerpo.append(h('p', { class: 'estado error' }, '⚠️ No se pudo abrir la herramienta: ' + e.message));
  }
}

function enrutar() {
  const id = location.hash.replace(/^#\/?/, '');
  const t = TODAS.find((x) => x.id === id);
  vista.classList.toggle('portada-ancha', !t);
  if (t) abrirHerramienta(t); else portada();
  window.scrollTo(0, 0);
  vista.focus({ preventScroll: true });
}

window.addEventListener('hashchange', enrutar);
enrutar();

// Aviso si se intenta salir con trabajo en curso (los archivos solo viven en esta pestaña).
window.addEventListener('beforeunload', (e) => {
  if (document.querySelector('[data-sin-guardar="si"]')) { e.preventDefault(); e.returnValue = ''; }
});
