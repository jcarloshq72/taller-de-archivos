import { h } from './util.js';
import pdf from './herramientas/pdf.js';
import convertir from './herramientas/convertir.js';
import imagenes from './herramientas/imagenes.js';
import otros from './herramientas/otros.js';
import seguridad from './herramientas/seguridad.js';

const CATEGORIAS = [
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
        h('span', { class: 'icono' }, t.icono), h('strong', {}, t.titulo), h('span', { class: 'desc' }, t.desc));
      a._texto = (t.titulo + ' ' + t.desc + ' ' + (t.claves || '')).toLowerCase();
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
      h('div', { class: 'buscador' }, buscador)),
    ...secciones);
}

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
