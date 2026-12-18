let pdfjsPromise = null;

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../../vendor/pdfjs/pdf.min.mjs').then((mod) => {
      const workerUrl = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      mod.GlobalWorkerOptions.workerSrc = workerUrl;
      return mod;
    });
  }
  return pdfjsPromise;
}

/**
 * Lazy-load PDF.js in the browser and extract text items with layout coordinates.
 * @param {ArrayBuffer | Uint8Array} buffer
 * @param {(progress: { pageNumber: number, totalPages: number }) => void} [onProgress]
 */
export async function extractPdfPagesFromBuffer(buffer, onProgress) {
  const pdfjsLib = await loadPdfJs();
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const totalPages = doc.numPages;
  const pages = [];

  for (let p = 1; p <= totalPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const viewport = page.getViewport({ scale: 1.0 });

    const items = content.items
      .filter((item) => typeof item.str === 'string' && item.str.trim().length > 0)
      .map((item) => ({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width,
        height: item.height,
        fontName: item.fontName,
      }));

    pages.push({
      pageNumber: p,
      pageWidth: viewport.width,
      pageHeight: viewport.height,
      items,
    });

    if (typeof onProgress === 'function') {
      onProgress({ pageNumber: p, totalPages });
    }
  }

  return pages;
}

/**
 * Extract pages from a browser File object.
 * @param {File} file
 * @param {(progress: { pageNumber: number, totalPages: number }) => void} [onProgress]
 */
export async function extractPdfPagesFromFile(file, onProgress) {
  const buffer = await file.arrayBuffer();
  return extractPdfPagesFromBuffer(buffer, onProgress);
}
