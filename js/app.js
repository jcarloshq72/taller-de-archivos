import { h } from './util.js?v=202612110140';
import { aceptado, entregarAlAbrir, avisar } from './ui.js?v=202612110140';
import pdf from './herramientas/pdf.js?v=202612110140';
import convertir from './herramientas/convertir.js?v=202612110140';
import imagenes from './herramientas/imagenes.js?v=202612110140';
import otros from './herramientas/otros.js?v=202612110140';
import seguridad from './herramientas/seguridad.js?v=202612110140';
import lienzo from './herramientas/lienzo.js?v=202612110140';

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

const buscador = document.getElementById('buscador');
const contexto = document.getElementById('contexto');
const sinAcentos = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Título, descripción y ayuda de la vista actual: van en la cinta superior para dejar libre el centro. */
function ponerContexto({ titulo, desc, aviso, volver }) {
  contexto.replaceChildren(...[
    volver ? h('a', { class: 'volver', href: '#/', title: 'Todas las herramientas' }, '←') : null,
    h('div', { class: 'contexto-textos' },
      h('h1', { title: titulo }, titulo),
      desc ? h('p', { title: desc }, desc) : null),
    aviso ? h('details', { class: 'info' },
      h('summary', { title: 'Cómo funciona' }, 'ℹ️', h('span', { class: 'info-texto' }, ' Ayuda')),
      h('div', { class: 'globo' }, aviso)) : null,
  ].filter(Boolean));
}
// La ayuda desplegable se cierra al hacer clic fuera de ella.
document.addEventListener('click', (e) => {
  const abierta = contexto.querySelector('details.info[open]');
  if (abierta && !abierta.contains(e.target)) abierta.open = false;
});

let secciones = [];
function filtrar() {
  const q = sinAcentos(buscador.value.trim());
  for (const sec of secciones) {
    let visibles = 0;
    for (const t of sec._tarjetas) {
      const ok = !q || t._texto.includes(q);
      t.classList.toggle('oculto', !ok);
      visibles += ok;
    }
    sec.classList.toggle('oculto', !visibles);
  }
}
buscador.addEventListener('input', () => {
  // Desde una herramienta, escribir en el buscador vuelve a la lista de herramientas.
  if (location.hash.replace(/^#\/?/, '')) { location.hash = '#/'; return; }
  filtrar();
});
buscador.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const visibles = vista.querySelectorAll('.tarjeta:not(.oculto)');
    if (visibles.length === 1) { buscador.value = ''; location.hash = visibles[0].getAttribute('href'); }
  } else if (e.key === 'Escape') { buscador.value = ''; filtrar(); }
});

function portada() {
  document.title = 'Taller de Archivos · Herramientas gratuitas y privadas';
  ponerContexto({
    titulo: 'Todas las herramientas para tus archivos, en un solo taller',
    desc: 'Une, divide, comprime, convierte y edita PDF, Word e imágenes. Gratis, sin registrarte y sin subir nada a internet: todo ocurre en tu navegador.',
    aviso: '💡 Consejo: arrastra tus archivos y suéltalos directamente sobre una herramienta para empezar. Usa el buscador de arriba para encontrar una herramienta (pulsa Enter si solo queda una).',
  });
  secciones = CATEGORIAS.map((c) => {
    const tarjetas = c.herramientas.map((t) => {
      const a = h('a', { class: 'tarjeta', href: '#/' + t.id, style: `--color:${c.color}` },
        h('span', { class: 'icono', 'aria-hidden': 'true' }, t.icono),
        h('span', { class: 'textos' }, h('strong', {}, t.titulo), h('span', { class: 'desc' }, t.desc)),
        h('span', { class: 'soltar-aqui', 'aria-hidden': 'true' }, 'Suelta para empezar'));
      a.title = t.desc;
      a._texto = sinAcentos(t.titulo + ' ' + t.desc + ' ' + (t.claves || ''));
      prepararSoltar(a, t);
      return a;
    });
    const sec = h('section', { class: 'categoria', style: `--color:${c.color}` }, h('h2', {}, c.nombre), h('div', { class: 'rejilla' }, tarjetas));
    sec._tarjetas = tarjetas;
    return sec;
  });
  vista.replaceChildren(h('div', { class: 'categorias' }, secciones));
  filtrar();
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
  ponerContexto({ titulo: `${t.icono} ${t.titulo}`, desc: t.desc, aviso: t.aviso, volver: true });
  vista.replaceChildren(cuerpo);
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
  vista.classList.toggle('vista-ancha', !!t?.ancha);
  document.getElementById('cinta').replaceChildren();
  if (t) { buscador.value = ''; abrirHerramienta(t); } else portada();
  window.scrollTo(0, 0);
  if (document.activeElement !== buscador) vista.focus({ preventScroll: true });
}

window.addEventListener('hashchange', enrutar);
enrutar();

// Aviso si se intenta salir con trabajo en curso (los archivos solo viven en esta pestaña).
window.addEventListener('beforeunload', (e) => {
  if (document.querySelector('[data-sin-guardar="si"]')) { e.preventDefault(); e.returnValue = ''; }
});
