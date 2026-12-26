// Tamaños de hoja y ajuste de las páginas de un PDF para que todas midan lo mismo.

export const TAMANOS = { a4: [595.28, 841.89], carta: [612, 792], oficio: [612, 1008] };

/** Opciones para un <select> de tamaño de hoja: [valor, texto]. «original» deja cada hoja como está. */
export const OPCIONES_HOJA = [['a4', 'A4'], ['carta', 'Carta'], ['oficio', 'Oficio'], ['original', 'Sin cambiar']];

/** Coordenadas de las anotaciones que hay que mover junto con la hoja (listas de x, y, x, y…). */
const COORDENADAS = ['Rect', 'QuadPoints', 'L', 'Vertices', 'CL'];

/**
 * Pone todas las páginas del documento al tamaño indicado ('a4', 'carta', 'oficio'; con 'original' no hace nada).
 * Cada hoja conserva su orientación tal como se ve (vertical u horizontal, contando su giro), y su contenido
 * se agranda o reduce sin deformarse y queda centrado. El texto sigue siendo texto.
 */
export async function uniformarHojas(doc, PL, tam) {
  const medida = TAMANOS[tam];
  if (!medida) return;
  const vistas = new Set(); // anotaciones ya ajustadas (por si dos hojas comparten alguna)
  for (const pag of doc.getPages()) await ajustarHoja(doc, pag, PL, medida, vistas);
}

async function ajustarHoja(doc, pag, PL, [corto, largo], vistas) {
  const { PDFName, PDFOperator } = PL;
  // Lo visible es la parte del recorte que cae dentro de la hoja.
  const m = pag.getMediaBox(), r = pag.getCropBox();
  let x0 = Math.max(m.x, r.x), y0 = Math.max(m.y, r.y);
  let w = Math.min(m.x + m.width, r.x + r.width) - x0, alto = Math.min(m.y + m.height, r.y + r.height) - y0;
  if (!(w > 0 && alto > 0)) { x0 = m.x; y0 = m.y; w = m.width; alto = m.height; }
  if (!(w > 0 && alto > 0)) return;

  // Con la hoja girada 90° o 270° se ve horizontal si por dentro es vertical. Como el giro se conserva,
  // basta con mantener la orientación interna para que la hoja se siga viendo igual.
  const [W, H] = w > alto ? [largo, corto] : [corto, largo];
  const unidad = pag.node.lookup(PDFName.of('UserUnit'));
  if (!unidad && Math.abs(w - W) < 0.02 && Math.abs(alto - H) < 0.02) return;

  const k = Math.min(W / w, H / alto);
  const dx = (W - w * k) / 2 - x0 * k, dy = (H - alto * k) / 2 - y0 * k;

  // El contenido pasa a ser un bloque (form XObject) recortado a lo visible: así los degradados y las tramas
  // se ajustan con él y no aparece nada que estuviera fuera del recorte.
  if (pag.node.Contents()) {
    const bloque = await doc.embedPage(pag, { left: x0, bottom: y0, right: x0 + w, top: y0 + alto }, [1, 0, 0, 1, 0, 0]);
    await bloque.embed();
    const { context } = doc;
    // pdf-lib ya dio la página por normalizada: espera estos diccionarios y una lista de contenidos.
    pag.node.set(PDFName.of('Resources'), context.obj({ Font: {}, ExtGState: {}, XObject: { Hoja: bloque.ref } }));
    const num = (n) => PL.PDFNumber.of(n);
    const ops = [
      PDFOperator.of('q'),
      PDFOperator.of('cm', [num(k), num(0), num(0), num(k), num(dx), num(dy)]),
      PDFOperator.of('Do', [PDFName.of('Hoja')]),
      PDFOperator.of('Q'),
    ];
    pag.node.set(PDFName.of('Contents'), context.obj([context.register(context.contentStream(ops))]));
  }

  for (const caja of ['CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'UserUnit']) pag.node.delete(PDFName.of(caja));
  pag.setMediaBox(0, 0, W, H);
  moverAnotaciones(pag, PL, k, dx, dy, vistas);
}

function moverAnotaciones(pag, { PDFName, PDFArray, PDFDict, PDFNumber }, k, dx, dy, vistas) {
  const notas = pag.node.Annots();
  if (!notas) return;
  const mover = (lista) => {
    for (let i = 0; i < lista.size(); i++) {
      const n = lista.lookup(i);
      if (n instanceof PDFNumber) lista.set(i, PDFNumber.of(n.asNumber() * k + (i % 2 ? dy : dx)));
    }
  };
  for (let i = 0; i < notas.size(); i++) {
    const nota = notas.lookup(i);
    if (!(nota instanceof PDFDict) || vistas.has(nota)) continue;
    vistas.add(nota);
    for (const clave of COORDENADAS) {
      const lista = nota.lookup(PDFName.of(clave));
      if (lista instanceof PDFArray) mover(lista);
    }
    const trazos = nota.lookup(PDFName.of('InkList'));
    if (trazos instanceof PDFArray) for (let j = 0; j < trazos.size(); j++) { const t = trazos.lookup(j); if (t instanceof PDFArray) mover(t); }
  }
}
