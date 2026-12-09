// Trabajador en segundo plano que ejecuta Ghostscript (compilado a WebAssembly) para comprimir PDF.
// Corre dentro del navegador; el archivo nunca sale del equipo.
import crearGs from '../vendor/gs/gs.mjs';

const carpeta = new URL('../vendor/gs/', import.meta.url).href;
let wasmBinario = null;

self.onmessage = async ({ data }) => {
  const { id, bytes, nivel } = data;
  try {
    wasmBinario ??= await (await fetch(carpeta + 'gs.wasm')).arrayBuffer();
    const gs = await crearGs({
      wasmBinary: wasmBinario,
      locateFile: (p) => carpeta + p,
      print: () => {},
      printErr: () => {},
      noInitialRun: true,
    });
    gs.FS.writeFile('entrada.pdf', bytes);
    const ajustes = {
      alta: ['-dPDFSETTINGS=/screen', '-dColorImageResolution=72', '-dGrayImageResolution=72', '-dMonoImageResolution=150'],
      media: ['-dPDFSETTINGS=/ebook'],
      baja: ['-dPDFSETTINGS=/printer'],
    }[nivel] || ['-dPDFSETTINGS=/ebook'];
    const args = ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.5', ...ajustes,
      '-dDetectDuplicateImages=true', '-dCompressFonts=true', '-dSubsetFonts=true',
      '-dNOPAUSE', '-dQUIET', '-dBATCH', '-dSAFER', '-sOutputFile=salida.pdf', 'entrada.pdf'];
    try { gs.callMain(args); } catch (e) { if (e?.name !== 'ExitStatus' && !/exit/i.test(String(e))) throw e; }
    const salida = gs.FS.readFile('salida.pdf');
    self.postMessage({ id, salida }, [salida.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
