import React, { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Shows one page of a PDF that Nebulore made, as large as the space allows (0.33.1). */
const PdfPage: React.FC<{ bytes: Uint8Array; page: number; onPages: (n: number) => void; onError: (text: string) => void }> = ({ bytes, page, onPages, onError }) => {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [space, setSpace] = useState({ w: 0, h: 0 });
  const tell = useRef({ onPages, onError });
  tell.current = { onPages, onError };

  useEffect(() => {
    // The worker takes the bytes away, and saving still needs them.
    const task = pdfjs.getDocument({ data: bytes.slice(), enableXfa: false, disableAutoFetch: true });
    let over = false;
    task.promise.then(
      (d) => {
        if (over) return;
        setDoc(d);
        tell.current.onPages(d.numPages);
      },
      () => !over && tell.current.onError('The preview can’t be shown. Exporting still works.')
    );
    return () => {
      over = true;
      // The page on screen stays until the next one is drawn.
      setTimeout(() => void task.destroy(), 1500);
    };
  }, [bytes]);

  useEffect(() => {
    const el = frame.current!;
    const watch = new ResizeObserver(() => setSpace({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || !space.w || !space.h) return;
    let over = false;
    let task: RenderTask | null = null;
    void (async () => {
      try {
        const p = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
        if (over) return;
        const full = p.getViewport({ scale: 1 });
        const scale = Math.min((space.w - 4) / full.width, (space.h - 4) / full.height);
        const dense = Math.min(3, window.devicePixelRatio || 1);
        const view = p.getViewport({ scale: scale * dense });
        // Drawn beside the one on screen, so that nothing flickers.
        const next = document.createElement('canvas');
        next.width = Math.max(1, Math.floor(view.width));
        next.height = Math.max(1, Math.floor(view.height));
        task = p.render({ canvas: next, viewport: view });
        await task.promise;
        const c = canvas.current;
        if (over || !c) return;
        c.width = next.width;
        c.height = next.height;
        c.style.width = `${next.width / dense}px`;
        c.style.height = `${next.height / dense}px`;
        c.getContext('2d')!.drawImage(next, 0, 0);
        c.dataset.page = String(page);
      } catch {
        /* another page was asked for, or the document is gone */
      }
    })();
    return () => {
      over = true;
      task?.cancel();
    };
  }, [doc, page, space]);

  return (
    <div ref={frame} className="preview-frame">
      <canvas ref={canvas} role="img" aria-label={`Page ${page}`} />
    </div>
  );
};
export default PdfPage;
