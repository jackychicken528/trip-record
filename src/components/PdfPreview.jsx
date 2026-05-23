import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString();

function PdfPage({ pdf, pageNumber, containerWidth }) {
  const canvasRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let renderTask;

    async function renderPage() {
      if (!pdf || !canvasRef.current || !containerWidth) return;
      try {
        setError('');
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const cssWidth = Math.max(280, containerWidth - 32);
        const scale = cssWidth / baseViewport.width;
        const pixelRatio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * pixelRatio });
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / pixelRatio)}px`;
        canvas.style.height = `${Math.floor(viewport.height / pixelRatio)}px`;

        renderTask = page.render({ canvasContext: context, viewport });
        await renderTask.promise;
      } catch (err) {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setError(err?.message || 'PDF 頁面無法顯示');
        }
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, containerWidth]);

  return (
    <div className="flex justify-center px-4 py-3">
      {error ? (
        <div className="w-full rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">
          {error}
        </div>
      ) : (
        <canvas ref={canvasRef} className="bg-white shadow-lg max-w-full" />
      )}
    </div>
  );
}

export default function PdfPreview({ url }) {
  const containerRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [pdf, setPdf] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return undefined;

    const updateWidth = () => setContainerWidth(element.clientWidth);
    updateWidth();

    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let task;

    async function loadPdf() {
      setLoading(true);
      setError('');
      setPdf(null);
      setPageCount(0);

      try {
        task = pdfjs.getDocument({ url });
        const loadedPdf = await task.promise;
        if (cancelled) {
          loadedPdf.destroy();
          return;
        }
        setPdf(loadedPdf);
        setPageCount(loadedPdf.numPages);
      } catch (err) {
        if (!cancelled) setError(err?.message || 'PDF 無法載入');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    if (url) loadPdf();

    return () => {
      cancelled = true;
      task?.destroy();
    };
  }, [url]);

  return (
    <div ref={containerRef} className="h-full overflow-auto bg-slate-200">
      {loading && (
        <div className="h-full flex items-center justify-center text-sm text-slate-600">
          載入 PDF 中...
        </div>
      )}

      {!loading && error && (
        <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center text-slate-700">
          <p className="text-sm">{error}</p>
          <a href={url} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:text-blue-500 underline">
            在新分頁開啟訂位確認書
          </a>
        </div>
      )}

      {!loading && !error && pdf && (
        <div className="py-2">
          {Array.from({ length: pageCount }, (_, index) => (
            <PdfPage key={index + 1} pdf={pdf} pageNumber={index + 1} containerWidth={containerWidth} />
          ))}
        </div>
      )}
    </div>
  );
}
