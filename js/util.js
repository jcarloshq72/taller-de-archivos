// Utilidades comunes. Todo ocurre en el navegador: nada se envía a ningún servidor.

const base = new URL('../', import.meta.url);
export const ruta = (p) => new URL(p, base).href;

/** Crea un elemento: h('div', {class: 'x', onclick: fn}, 'texto', otroNodo) */
export function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const hijo of hijos.flat()) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    el.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
  }
  return el;
}

// ---------- Carga perezosa de librerías (solo se descargan cuando hacen falta) ----------
const scripts = {};
export function cargarScript(archivo) {
  const src = ruta('vendor/' + archivo);
  return (scripts[src] ??= new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => mal(new Error('No se pudo cargar ' + archivo));
    document.head.append(s);
  }));
}

/** Carga Fabric.js (editor gráfico) y pone el origen de los objetos arriba a la izquierda. */
export async function cargarFabric() {
  await cargarScript('fabric.min.js');
  const { fabric } = window;
  if (!fabric._configurado) {
    fabric.FabricObject.ownDefaults.originX = 'left';
    fabric.FabricObject.ownDefaults.originY = 'top';
    fabric._configurado = true;
  }
  return fabric;
}

let mupdfPromesa;
/** MuPDF (WebAssembly, unos 10 MB): edición avanzada, contraseñas, censura y reparación de PDF. */
export const cargarMupdf = () => (mupdfPromesa ??= import('../vendor/mupdf/mupdf.js'));

export const pdfLib = () => import('../vendor/pdf-lib.esm.min.js');

let pdfjsPromesa;
export function pdfjs() {
  return (pdfjsPromesa ??= import('../vendor/pdfjs/pdf.min.mjs').then((m) => {
    m.GlobalWorkerOptions.workerSrc = ruta('vendor/pdfjs/pdf.worker.min.mjs');
    return m;
  }));
}

export async function abrirPdfjs(bytes) {
  const lib = await pdfjs();
  return lib.getDocument({
    data: bytes.slice(0),
    standardFontDataUrl: ruta('vendor/pdfjs/standard_fonts/'),
    cMapUrl: ruta('vendor/pdfjs/cmaps/'),
    cMapPacked: true,
    isEvalSupported: false,
  }).promise;
}

/** Dibuja la página n (empieza en 1) en un canvas. */
export async function renderPagina(pdf, n, escala = 1, rotacionExtra = 0) {
  const pagina = await pdf.getPage(n);
  const viewport = pagina.getViewport({ scale: escala, rotation: (pagina.rotate + rotacionExtra) % 360 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pagina.render({ canvasContext: ctx, canvas, viewport }).promise;
  return canvas;
}

export async function abrirPdfLib(archivo) {
  const { PDFDocument } = await pdfLib();
  const bytes = await leer(archivo);
  try {
    return await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (e) {
    if (/encrypt/i.test(e.message)) throw new Error(mensajeCifrado(archivo.name));
    throw new Error(`"${archivo.name}" no parece un PDF válido.`);
  }
}

// ---------- Archivos ----------
export const leer = async (f) => new Uint8Array(await f.arrayBuffer());
export const nombreBase = (n) => n.replace(/\.[^.]+$/, '');
export const extension = (n) => (n.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();

export function tamano(b) {
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1024 / 1024).toFixed(2) + ' MB';
}

const esIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Descarga clásica: un enlace con «download» que se pulsa solo. */
export function descargarConEnlace(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nombre });
  document.body.append(a);
  a.click();
  a.remove();
  // Margen amplio: algunos navegadores preguntan antes de guardar y siguen necesitando la dirección.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

/**
 * Entrega el archivo al usuario. En iPhone y iPad se abre el menú Compartir («Guardar en Archivos»), porque
 * varios navegadores de iOS ignoran la descarga por enlace sin avisar. En los demás, descarga normal.
 * Devuelve 'enlace', 'compartido', 'cancelado' o 'pulsar' (iOS exige otro toque para abrir el menú).
 */
export async function entregarArchivo(blob, nombre) {
  if (esIOS() && navigator.canShare) {
    const archivo = new File([blob], nombre, { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare({ files: [archivo] })) {
      try {
        await navigator.share({ files: [archivo] });
        return 'compartido';
      } catch (e) {
        if (e.name === 'AbortError') return 'cancelado';
        if (e.name === 'NotAllowedError') return 'pulsar';
        console.warn('No se pudo compartir; se descarga con enlace', e);
      }
    }
  }
  descargarConEnlace(blob, nombre);
  return 'enlace';
}

/** pdf-lib no puede guardar PDF cifrados, aunque se abran sin pedir contraseña (p. ej. con impresión restringida). */
export const mensajeCifrado = (nombre) => `«${nombre}» tiene contraseña o restricciones y no se puede guardar así. Pásalo primero por la herramienta «Quitar contraseña».`;
export const estaCifrado = async (pdf) => !!(await pdf.getMetadata()).info?.EncryptFilterName;

export const pdfBlob = (bytes) => new Blob([bytes], { type: 'application/pdf' });

export function canvasABlob(canvas, tipo = 'image/png', calidad = 0.92) {
  return new Promise((ok, mal) => canvas.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo crear la imagen'))), tipo, calidad));
}

/** Interpreta "1-3, 5, 8-" → [[0,1,2],[4],[7..total-1]] (índices desde 0). */
export function parseRangos(texto, total) {
  const grupos = [];
  for (const parte of texto.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
    const m = parte.match(/^(\d*)\s*-\s*(\d*)$/);
    let ini, fin;
    if (m) {
      ini = m[1] ? parseInt(m[1], 10) : 1;
      fin = m[2] ? parseInt(m[2], 10) : total;
    } else if (/^\d+$/.test(parte)) {
      ini = fin = parseInt(parte, 10);
    } else {
      throw new Error(`No entiendo "${parte}". Usa números y guiones, por ejemplo: 1-3, 5, 8-10`);
    }
    if (ini < 1 || fin > total || ini > fin) throw new Error(`El rango "${parte}" no es válido: el documento tiene ${total} páginas.`);
    grupos.push(Array.from({ length: fin - ini + 1 }, (_, i) => ini - 1 + i));
  }
  if (!grupos.length) throw new Error('Escribe al menos una página o rango.');
  return grupos;
}

const TIPOS_IMAGEN_NATIVOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif', 'image/svg+xml'];
export const esHeic = (f) => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);

/** Devuelve un ImageBitmap/HTMLImageElement de cualquier imagen (incluye HEIC del iPhone). */
export async function cargarImagen(archivo) {
  let blob = archivo;
  if (esHeic(archivo)) {
    await cargarScript('heic2any.min.js');
    const r = await window.heic2any({ blob: archivo, toType: 'image/png' });
    blob = Array.isArray(r) ? r[0] : r;
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error(`No se pudo leer la imagen "${archivo.name}".`);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function imagenACanvas(img, ancho = img.naturalWidth || img.width, alto = img.naturalHeight || img.height, fondo = null) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(ancho));
  c.height = Math.max(1, Math.round(alto));
  const ctx = c.getContext('2d');
  if (fondo) { ctx.fillStyle = fondo; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export const esperar = () => new Promise((r) => setTimeout(r, 0));

/** Convierte "#rrggbb" a rgb de pdf-lib (0-1). */
export function hexARgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

export async function zipBlob(archivos) {
  const { zipSync } = await import('../vendor/fflate.js');
  const datos = {};
  const usados = new Set();
  for (const { blob, nombre } of archivos) {
    let n = nombre, i = 1;
    while (usados.has(n)) n = `${nombreBase(nombre)} (${i++}).${extension(nombre)}`;
    usados.add(n);
    datos[n] = [new Uint8Array(await blob.arrayBuffer()), { level: 6 }];
  }
  return new Blob([zipSync(datos)], { type: 'application/zip' });
}
