import { pdfLib, abrirPdfjs, leer, nombreBase, pdfBlob, cargarMupdf } from '../util.js?v=202612101442';
import { herramientaEstandar } from '../ui.js?v=202612101442';

const PDF = '.pdf,application/pdf';

async function abrirMu(f, clave = '') {
  const mupdf = await cargarMupdf();
  const doc = mupdf.Document.openDocument(await leer(f), 'application/pdf');
  if (doc.needsPassword()) {
    if (!clave) throw new Error(`"${f.name}" tiene contraseña. Escríbela en el campo «Contraseña actual».`);
    if (!doc.authenticatePassword(clave)) throw new Error(`La contraseña de "${f.name}" no es correcta.`);
  }
  return { mupdf, doc };
}

// ---------------- Proteger con contraseña ----------------
const proteger = {
  id: 'proteger-pdf', acepta: PDF, varios: true, icono: '🔒', titulo: 'Proteger PDF', claves: 'contraseña clave cifrar encriptar seguridad',
  desc: 'Pon una contraseña a tus PDF para que nadie pueda abrirlos sin ella.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, lotes: true, boton: 'Proteger PDF', girable: false,
    opciones: `
      <label>Contraseña <input type="password" name="clave" autocomplete="new-password" required></label>
      <label>Repite la contraseña <input type="password" name="clave2" autocomplete="new-password"></label>
      <label class="check"><input type="checkbox" name="restringir"> Impedir también imprimir, copiar y modificar</label>`,
    async ejecutar([f], o) {
      if (!o.clave) throw new Error('Escribe una contraseña.');
      if (o.clave !== o.clave2) throw new Error('Las dos contraseñas no coinciden.');
      if (/[,=]/.test(o.clave)) throw new Error('La contraseña no puede llevar comas ni el signo =.');
      const { doc } = await abrirMu(f);
      // Dueño: contraseña aleatoria distinta, para que las restricciones no se puedan quitar con la del usuario
      const dueño = o.restringir ? crypto.getRandomValues(new Uint32Array(4)).join('') : o.clave;
      const permisos = o.restringir ? -3136 : -4; // -3136 = sin imprimir, copiar ni modificar; -4 = todo permitido
      const bytes = doc.saveToBuffer(`encrypt=aes-256,user-password=${o.clave},owner-password=${dueño},permissions=${permisos},garbage`).asUint8Array();
      return [{ blob: pdfBlob(bytes), nombre: `${nombreBase(f.name)}-protegido.pdf` }];
    },
  }),
};

// ---------------- Quitar contraseña ----------------
const desbloquear = {
  id: 'desbloquear-pdf', acepta: PDF, varios: true, icono: '🔓', titulo: 'Quitar contraseña', claves: 'desbloquear desproteger contraseña clave permisos',
  desc: 'Quita la contraseña y las restricciones (imprimir, copiar) de tus PDF. Necesitas saber la contraseña si el PDF la pide al abrirse.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, lotes: true, boton: 'Quitar contraseña', girable: false,
    opciones: `<label>Contraseña actual <input type="password" name="clave" autocomplete="current-password">
      <span class="ayuda">Déjala vacía si el PDF se abre sin contraseña pero no deja imprimir o copiar.</span></label>`,
    async ejecutar([f], o) {
      const { doc } = await abrirMu(f, o.clave);
      const bytes = doc.saveToBuffer('encrypt=none,garbage').asUint8Array();
      return [{ blob: pdfBlob(bytes), nombre: `${nombreBase(f.name)}-desbloqueado.pdf` }];
    },
  }),
};

// ---------------- Censurar ----------------
const PATRONES = {
  correos: /[\w.+-]+@[\w-]+(\.[\w-]+)+/g,
  numeros: /\b\d[\d .-]{6,}\d\b/g,
};

const censurar = {
  id: 'censurar-pdf', acepta: PDF, varios: true, icono: '⬛', titulo: 'Censurar PDF', claves: 'ocultar tachar borrar datos privados redactar confidencial',
  desc: 'Elimina de verdad palabras o datos privados de tus PDF y los cubre con una franja negra.',
  aviso: 'El texto censurado se borra del archivo (no solo se tapa): nadie podrá copiarlo ni recuperarlo.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, lotes: true, boton: 'Censurar', girable: false,
    opciones: `
      <label style="grid-column:1/-1">Palabras o frases a censurar (una por línea)
        <textarea name="terminos" rows="4" placeholder="Ej.: Juan Pérez&#10;Av. Siempre Viva 123"></textarea></label>
      <label class="check"><input type="checkbox" name="correos"> Todos los correos electrónicos</label>
      <label class="check"><input type="checkbox" name="numeros"> Números largos (DNI, teléfonos, cuentas)</label>
      <label>Color de la franja <select name="color"><option value="negro">Negro</option><option value="blanco">Blanco (invisible)</option></select></label>`,
    async ejecutar([f], o, estado) {
      const terminos = (o.terminos || '').split('\n').map((t) => t.trim()).filter(Boolean);
      if (!terminos.length && !o.correos && !o.numeros) throw new Error('Escribe al menos una palabra o marca una opción.');
      const { mupdf, doc } = await abrirMu(f);
      let total = 0;
      for (let i = 0; i < doc.countPages(); i++) {
        estado.mensaje(`página ${i + 1} de ${doc.countPages()}…`);
        const pagina = doc.loadPage(i);
        const buscar = new Set(terminos);
        if (o.correos || o.numeros) {
          const texto = pagina.toStructuredText().asText();
          if (o.correos) (texto.match(PATRONES.correos) || []).forEach((m) => buscar.add(m));
          if (o.numeros) (texto.match(PATRONES.numeros) || []).forEach((m) => buscar.add(m.trim()));
        }
        let hay = false;
        for (const t of buscar) {
          for (const coincidencia of pagina.search(t) || []) {
            for (const q of coincidencia) {
              const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
              const a = pagina.createAnnotation('Redact');
              a.setRect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
              if (o.color === 'blanco') { try { a.setInteriorColor([1, 1, 1]); } catch { /* sin color */ } }
              hay = true;
            }
            total++;
          }
        }
        if (hay) pagina.applyRedactions(o.color !== 'blanco', mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
      }
      if (!total) throw new Error(`No se encontró nada que censurar en "${f.name}".`);
      estado.mensaje(`${total} coincidencia(s) censurada(s).`);
      return [{ blob: pdfBlob(doc.saveToBuffer('garbage=compact,compress').asUint8Array()), nombre: `${nombreBase(f.name)}-censurado.pdf` }];
    },
  }),
};

// ---------------- Recortar márgenes ----------------
const MM = 72 / 25.4;
const recortar = {
  id: 'recortar-pdf', acepta: PDF, varios: true, icono: '🔲', titulo: 'Recortar márgenes', claves: 'recortar margenes bordes blanco crop tamaño',
  desc: 'Quita los márgenes blancos de las páginas automáticamente o en los milímetros que indiques.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, lotes: true, boton: 'Recortar', girable: false,
    opciones: `
      <label>Modo <select name="modo"><option value="auto">Automático (quitar el blanco)</option><option value="mm">Milímetros</option></select></label>
      <label>Dejar un margen de (mm) <input type="number" name="extra" value="5" min="0" max="50"><span class="ayuda">En modo automático.</span></label>
      <label>Arriba (mm) <input type="number" name="arriba" value="10" min="0"></label>
      <label>Abajo (mm) <input type="number" name="abajo" value="10" min="0"></label>
      <label>Izquierda (mm) <input type="number" name="izq" value="10" min="0"></label>
      <label>Derecha (mm) <input type="number" name="der" value="10" min="0"></label>`,
    async ejecutar([f], o, estado) {
      const { PDFDocument } = await pdfLib();
      const bytes = await leer(f);
      const doc = await PDFDocument.load(bytes);
      const pdf = o.modo === 'auto' ? await abrirPdfjs(bytes) : null;
      for (const [i, p] of doc.getPages().entries()) {
        estado.mensaje(`página ${i + 1} de ${doc.getPageCount()}…`);
        estado.progreso(i / doc.getPageCount());
        const caja = p.getCropBox();
        let x0, y0, x1, y1;
        if (o.modo === 'auto') {
          const pag = await pdf.getPage(i + 1);
          const vista = pag.getViewport({ scale: 1, rotation: 0 }); // sin girar: coincide con las coordenadas PDF
          const esc = Math.min(1.5, 1200 / Math.max(vista.width, vista.height));
          const v = pag.getViewport({ scale: esc, rotation: 0 });
          const cv = document.createElement('canvas');
          cv.width = Math.ceil(v.width); cv.height = Math.ceil(v.height);
          const ctx = cv.getContext('2d', { willReadFrequently: true });
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
          await pag.render({ canvasContext: ctx, canvas: cv, viewport: v }).promise;
          const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
          let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
          for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
            const k = (y * cv.width + x) * 4;
            if (d[k] < 245 || d[k + 1] < 245 || d[k + 2] < 245) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
          }
          if (maxX < 0) continue; // página en blanco
          const extra = (parseFloat(o.extra) || 0) * MM;
          const [ax, ay] = v.convertToPdfPoint(minX, maxY + 1);
          const [bx, by] = v.convertToPdfPoint(maxX + 1, minY);
          x0 = Math.max(caja.x, Math.min(ax, bx) - extra); y0 = Math.max(caja.y, Math.min(ay, by) - extra);
          x1 = Math.min(caja.x + caja.width, Math.max(ax, bx) + extra); y1 = Math.min(caja.y + caja.height, Math.max(ay, by) + extra);
        } else {
          // Márgenes tal como se ve la página (se tienen en cuenta las páginas giradas)
          const m = { t: +o.arriba * MM, b: +o.abajo * MM, l: +o.izq * MM, r: +o.der * MM };
          const rot = p.getRotation().angle % 360;
          const real = { 0: m, 90: { l: m.t, b: m.l, r: m.b, t: m.r }, 180: { l: m.r, r: m.l, t: m.b, b: m.t }, 270: { l: m.b, t: m.l, r: m.t, b: m.r } }[rot] || m;
          x0 = caja.x + real.l; y0 = caja.y + real.b; x1 = caja.x + caja.width - real.r; y1 = caja.y + caja.height - real.t;
        }
        if (x1 - x0 < 20 || y1 - y0 < 20) throw new Error('Los márgenes son demasiado grandes para el tamaño de la página.');
        p.setCropBox(x0, y0, x1 - x0, y1 - y0);
        p.setMediaBox(x0, y0, x1 - x0, y1 - y0);
      }
      return [{ blob: pdfBlob(await doc.save()), nombre: `${nombreBase(f.name)}-recortado.pdf` }];
    },
  }),
};

// ---------------- Reparar ----------------
const reparar = {
  id: 'reparar-pdf', acepta: PDF, varios: true, icono: '🩹', titulo: 'Reparar PDF', claves: 'dañado corrupto arreglar recuperar no abre',
  desc: 'Intenta recuperar PDF dañados que no se abren o dan error.',
  montar: (c) => herramientaEstandar(c, {
    accept: PDF, lotes: true, boton: 'Reparar', girable: false,
    async ejecutar([f]) {
      let doc;
      try { ({ doc } = await abrirMu(f)); } catch (e) {
        if (/contraseña/.test(e.message)) throw e;
        throw new Error(`"${f.name}" está demasiado dañado para recuperarlo.`);
      }
      if (doc.countPages() < 1) throw new Error(`No se encontraron páginas en "${f.name}".`);
      const bytes = doc.saveToBuffer('garbage=compact,compress,clean').asUint8Array();
      return [{ blob: pdfBlob(bytes), nombre: `${nombreBase(f.name)}-reparado.pdf` }];
    },
  }),
};

export default [proteger, desbloquear, censurar, recortar, reparar];
