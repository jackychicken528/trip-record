import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { ExternalLink } from 'lucide-react';
import PdfPreview from './PdfPreview';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';

export default function BookingViewer({ url, onClose }) {
  useLanguage();
  const openAction = (
    <a href={url} target="_blank" rel="noopener noreferrer" className="app-control" aria-label={t("在新分頁開啟確認書")} title={t("在新分頁開啟確認書")}>
      <ExternalLink className="h-[18px] w-[18px]" aria-hidden="true" />
    </a>
  );
  return (
    <ResponsiveTaskSurface title={t("訂位確認書")} description={t("PDF 預覽")} onClose={onClose} headerAction={openAction} size="xl" bodyClassName="overflow-hidden">
      <PdfPreview url={url} />
    </ResponsiveTaskSurface>
  );
}
