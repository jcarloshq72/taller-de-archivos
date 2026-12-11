import { h, nombreBase, extension, cargarScript, descargar, leer } from '../util.js?v=202612110140';
import { herramientaEstandar, zonaArchivos, crearEstado, panelResultados, alCinta } from '../ui.js?v=202612110140';
import { docxAHtml, hojaParaPdf, htmlAPdf } from './convertir.js?v=202612110140';

const TEXTO = '.txt,.csv,.tsv,.json,.md,.html,.htm,.xml,.css,.js,.log,.ini,.yml,.yaml,.srt,text/*';
const ZIP = '.zip,application/zip,application/x-zip-compressed';
const WORD = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ---------------- Editor de Word ----------------
async function htmlADocx(html) {
  await cargarScript('docx.iife.js');
  await cargarScript('docx-math.iife.js');
  await cargarScript('docx-html.iife.js');
  const { Document, Packer } = window.docx;
  const contenido = window.docxHtml.htmlToContent(html, { maxImageWidth: 600 });
  const doc = new Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 23 } } } },
    sections: [{ children: [...contenido] }],
  });
  return Packer.toBlob(doc);
}

const editarWord = {
  id: 'editar-word', acepta: WORD, varios: false, icono: '📘', titulo: 'Editar Word', claves: 'docx documento escribir crear texto',
  desc: 'Abre un documento de Word (o crea uno nuevo), edítalo y guárdalo como Word o PDF.',
  aviso: 'Ideal para cambiar textos, títulos, listas, tablas e imágenes. Los diseños muy complejos de Word (cuadros de texto, columnas, encabezados) pueden simplificarse.',
  async montar(c) {
    const estado = crearEstado();
    const zona = zonaArchivos({ accept: WORD, texto: 'Arrastra aquí tu documento .docx o haz clic para elegirlo', alElegir: ([f]) => abrir(f) });
    const nuevo = h('div', { class: 'acciones' }, h('button', { class: 'boton secundario', onclick: () => abrir(null) }, '📄 Crear un documento en blanco'));
    const area = h('div');
    c.append(zona, nuevo, area, estado.el);

    async function abrir(f) {
      let html = '<h1>Título del documento</h1><p>Empieza a escribir aquí…</p>';
      if (f) {
        estado.mensaje('Abriendo documento…');
        try { html = await docxAHtml(f); } catch { estado.mensaje('⚠️ No se pudo leer el documento. ¿Es un .docx válido?', true); return; }
      }
      const nombre = f ? nombreBase(f.name) : 'documento';
      zona.classList.add('oculto'); nuevo.classList.add('oculto');
      estado.limpiar();
      const hoja = h('div', { class: 'hoja', contenteditable: 'true', spellcheck: 'true', html });
      const cmd = (c, v = null) => () => { hoja.focus(); document.execCommand(c, false, v); };
      const b = (txt, titulo, fn) => h('button', { class: 'boton secundario peque', title: titulo, onmousedown: (e) => e.preventDefault(), onclick: fn }, txt);
      const bloque = h('select', { title: 'Estilo de párrafo', onchange: (e) => { cmd('formatBlock', e.target.value)(); e.target.value = 'p'; } },
        h('option', { value: 'p' }, 'Párrafo'), h('option', { value: 'h1' }, 'Título 1'), h('option', { value: 'h2' }, 'Título 2'), h('option', { value: 'h3' }, 'Título 3'));
      const colorTexto = h('input', { type: 'color', value: '#c0392b', title: 'Color del texto', oninput: (e) => cmd('foreColor', e.target.value)() });
      const inputImg = h('input', { type: 'file', accept: 'image/*', class: 'oculto', onchange: async () => {
        const img = inputImg.files[0]; inputImg.value = '';
        if (!img) return;
        const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(img); });
        cmd('insertImage', url)();
      } });
      const resultados = h('div');
      const guardar = async (tipo) => {
        estado.mensaje('Guardando…');
        try {
          const contenido = hoja.innerHTML;
          const blob = tipo === 'pdf' ? await htmlAPdf(hojaParaPdf(contenido)) : await htmlADocx(contenido);
          estado.limpiar();
          resultados.replaceChildren(panelResultados([{ blob, nombre: `${nombre}.${tipo}` }]));
          resultados.scrollIntoView({ behavior: 'smooth' });
        } catch (e) { console.error(e); estado.mensaje('⚠️ ' + e.message, true); }
      };
      area.replaceChildren(h('div', { 'data-sin-guardar': 'si' },
        alCinta(h('div', { class: 'barra-herr' },
          bloque,
          b('𝐁', 'Negrita', cmd('bold')), b('𝐼', 'Cursiva', cmd('italic')), b('U̲', 'Subrayado', cmd('underline')), colorTexto,
          h('span', { class: 'sep' }),
          b('• Lista', 'Lista con viñetas', cmd('insertUnorderedList')), b('1. Lista', 'Lista numerada', cmd('insertOrderedList')),
          b('⯇', 'Alinear a la izquierda', cmd('justifyLeft')), b('≡', 'Centrar', cmd('justifyCenter')), b('⯈', 'Alinear a la derecha', cmd('justifyRight')),
          h('span', { class: 'sep' }),
          b('🖼️ Imagen', 'Insertar imagen', () => inputImg.click()), inputImg,
          b('▦ Tabla', 'Insertar tabla 3×3', cmd('insertHTML', '<table><tbody>' + '<tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>'.repeat(3) + '</tbody></table><p></p>')),
          b('↶', 'Deshacer', cmd('undo')), b('↷', 'Rehacer', cmd('redo')),
          h('span', { class: 'sep' }),
          h('button', { class: 'boton peque', onclick: () => guardar('docx') }, '💾 Guardar Word'),
          h('button', { class: 'boton peque', onclick: () => guardar('pdf') }, '📄 Guardar PDF'))),
        hoja), resultados);
      hoja.focus();
    }
  },
};

// ---------------- Editor de texto ----------------
const editarTexto = {
  id: 'editar-texto', acepta: TEXTO, varios: false, icono: '🗒️', titulo: 'Editor de texto', claves: 'txt csv json html md notas bloc',
  desc: 'Abre, edita y guarda archivos de texto: TXT, CSV, JSON, HTML, Markdown y más.',
  async montar(c) {
    const estado = crearEstado();
    const zona = zonaArchivos({ accept: TEXTO, texto: 'Arrastra aquí tu archivo de texto o haz clic para elegirlo', alElegir: ([f]) => abrir(f) });
    const nuevo = h('div', { class: 'acciones' }, h('button', { class: 'boton secundario', onclick: () => abrir(null) }, '📄 Crear un texto nuevo'));
    const area = h('div');
    c.append(zona, nuevo, area, estado.el);

    async function abrir(f) {
      let texto = '', nombre = 'nuevo.txt';
      if (f) {
        const bytes = await leer(f);
        texto = new TextDecoder('utf-8').decode(bytes);
        if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(bytes);
        nombre = f.name;
      }
      zona.classList.add('oculto'); nuevo.classList.add('oculto');
      const ta = h('textarea', { class: 'editor-texto', spellcheck: 'false' });
      ta.value = texto;
      const info = h('span', { class: 'ayuda' });
      const contar = () => { info.textContent = `${ta.value.length} caracteres · ${ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0} palabras · ${ta.value.split('\n').length} líneas`; };
      ta.addEventListener('input', contar); contar();
      const buscar = h('input', { type: 'text', placeholder: 'Buscar', style: 'width:130px' });
      const reemplazar = h('input', { type: 'text', placeholder: 'Reemplazar por', style: 'width:130px' });
      const nombreIn = h('input', { type: 'text', value: nombre, style: 'width:160px', title: 'Nombre del archivo' });
      const buscarSiguiente = () => {
        const q = buscar.value; if (!q) return;
        let i = ta.value.toLowerCase().indexOf(q.toLowerCase(), ta.selectionEnd);
        if (i < 0) i = ta.value.toLowerCase().indexOf(q.toLowerCase());
        if (i < 0) { estado.mensaje(`No se encontró «${q}».`); return; }
        estado.limpiar(); ta.focus(); ta.setSelectionRange(i, i + q.length);
      };
      const reemplazarTodo = () => {
        const q = buscar.value; if (!q) return;
        const partes = ta.value.split(q);
        ta.value = partes.join(reemplazar.value);
        estado.mensaje(`${partes.length - 1} reemplazo(s).`);
        contar();
      };
      area.replaceChildren(h('div', { 'data-sin-guardar': 'si' },
        alCinta(h('div', { class: 'barra-herr' },
          buscar, h('button', { class: 'boton secundario peque', onclick: buscarSiguiente }, '🔎 Buscar'),
          reemplazar, h('button', { class: 'boton secundario peque', onclick: reemplazarTodo }, 'Reemplazar todo'),
          h('span', { class: 'sep' }), info,
          h('span', { class: 'sep' }), nombreIn,
          h('button', { class: 'boton peque', onclick: () => {
            const n = nombreIn.value.trim() || 'texto.txt';
            descargar(new Blob([ta.value], { type: 'text/plain;charset=utf-8' }), extension(n) ? n : n + '.txt');
          } }, '💾 Guardar'))),
        ta));
      ta.focus();
    }
  },
};

// ---------------- Comprimir en ZIP ----------------
const crearZip = {
  id: 'crear-zip', acepta: '', varios: true, icono: '📦', titulo: 'Comprimir en ZIP', claves: 'zip empaquetar juntar archivos carpeta',
  desc: 'Empaqueta varios archivos de cualquier tipo en un único ZIP.',
  montar: (c) => herramientaEstandar(c, {
    multiple: true, boton: 'Crear ZIP',
    opciones: '<label>Nombre del ZIP <input type="text" name="nombre" value="archivos"></label>',
    async ejecutar(archivos, o, estado) {
      const { zip } = await import('../../vendor/fflate.js');
      estado.mensaje('Comprimiendo…');
      const datos = {};
      for (const f of archivos) {
        let n = f.name, i = 1;
        while (datos[n]) n = `${nombreBase(f.name)} (${i++}).${extension(f.name)}`;
        datos[n] = [await leer(f), { level: /\.(jpe?g|png|webp|zip|mp4|mp3|docx|xlsx|pptx|gz)$/i.test(f.name) ? 0 : 9 }];
      }
      const salida = await new Promise((ok, mal) => zip(datos, (e, r) => (e ? mal(e) : ok(r))));
      const total = archivos.reduce((s, f) => s + f.size, 0);
      return [{ blob: new Blob([salida], { type: 'application/zip' }), nombre: (o.nombre.trim() || 'archivos').replace(/\.zip$/i, '') + '.zip', original: total }];
    },
  }),
};

// ---------------- Extraer ZIP ----------------
const extraerZip = {
  id: 'extraer-zip', acepta: ZIP, varios: true, icono: '📂', titulo: 'Extraer ZIP', claves: 'descomprimir unzip abrir',
  desc: 'Abre un archivo ZIP y descarga los archivos que contiene.',
  montar: (c) => herramientaEstandar(c, {
    lotes: true,
    accept: ZIP, boton: 'Extraer',
    async ejecutar([f], _o, estado) {
      const { unzip } = await import('../../vendor/fflate.js');
      estado.mensaje('Descomprimiendo…');
      const bytes = await leer(f);
      const datos = await new Promise((ok, mal) => unzip(bytes, (e, r) => (e ? mal(new Error('El ZIP está dañado o protegido con contraseña.')) : ok(r))));
      const res = Object.entries(datos)
        .filter(([n, d]) => !n.endsWith('/') && !n.startsWith('__MACOSX/') && d.length)
        .map(([n, d]) => ({ blob: new Blob([d]), nombre: n.split('/').pop() }));
      if (!res.length) throw new Error('El ZIP está vacío.');
      return res;
    },
  }),
};
export default [editarWord, editarTexto, crearZip, extraerZip];
