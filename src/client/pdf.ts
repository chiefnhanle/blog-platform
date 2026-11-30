// Turns a PDF into one image per page, in the browser, using Mozilla's pdf.js.
// The pages are then uploaded like any other photo, so a PDF post is just a
// carousel of images: visitors never download the PDF or the pdf.js library.
// pdf.js is imported lazily, so it only loads when the owner adds a PDF.

const MAX_SIDE = 2048; // same cap as photos (prepareImage)

export interface PdfPage {
  blob: Blob;
  width: number;
  height: number;
  page: number;
  total: number;
}

/** Renders pages in order, up to `limit` of them, reporting each as it's done. */
export async function renderPdfPages(file: File, limit: number, onPage: (page: PdfPage) => void): Promise<{ total: number }> {
  const pdfjs = await import("pdfjs-dist");
  const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const total = doc.numPages;
    for (let n = 1; n <= Math.min(total, limit); n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(base.width, base.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      // White behind the page: many PDFs have a transparent background
      await page.render({ canvas, viewport, background: "#ffffff" }).promise;
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't render page"))), "image/webp", 0.9),
      );
      page.cleanup();
      onPage({ blob, width: canvas.width, height: canvas.height, page: n, total });
    }
    return { total };
  } finally {
    await task.destroy();
  }
}
