import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString();

function PdfPage({ pdf, pageNumber, containerWidth }) {
  useLanguage();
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
          setError(err?.message || t("PDF 頁面無法顯示"));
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
        <div className="w-full rounded-xl border border-app-danger/20 bg-app-danger/10 px-4 py-3 text-[14px] text-app-danger">
          {t(error)}
        </div>
      ) : (
        <canvas ref={canvasRef} className="max-w-full rounded-sm bg-white shadow-lg" />
      )}
    </div>
  );
}

export default function PdfPreview({ url }) {
  useLanguage();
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
        if (!cancelled) setError(err?.message || t("PDF 無法載入"));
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
    <div ref={containerRef} className="app-scrollbar h-full overflow-auto bg-[#D1D1D6] dark:bg-[#3A3A3C]">
      {loading && (
        <div className="flex h-full items-center justify-center text-[14px] text-app-secondary" role="status">
          {t("載入 PDF 中…")}
        </div>
      )}

      {!loading && error && (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-app-secondary">
          <p className="text-[14px]">{t(error)}</p>
          <a href={url} target="_blank" rel="noopener noreferrer" className="min-h-11 rounded-xl px-3 py-2.5 text-[14px] font-semibold text-app-accent hover:bg-app-accent/10">
            {t("在新分頁開啟訂位確認書")}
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
