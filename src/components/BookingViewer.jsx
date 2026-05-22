import { X, ExternalLink } from 'lucide-react';

export default function BookingViewer({ url, onClose }) {
  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-white/10 rounded-2xl w-full max-w-3xl h-[85vh] flex flex-col">
        <div className="flex items-center justify-between p-3 border-b border-white/10">
          <h3 className="text-sm font-medium text-white">訂位確認書</h3>
          <div className="flex items-center gap-2">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/40 hover:text-white"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button onClick={onClose} className="text-white/40 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-hidden">
          <iframe
            src={url}
            className="w-full h-full border-0"
            title="Booking PDF"
          />
        </div>
      </div>
    </div>
  );
}