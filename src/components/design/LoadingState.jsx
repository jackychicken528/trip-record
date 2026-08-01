import { LoaderCircle } from 'lucide-react';

export default function LoadingState({ label = '正在載入…', fullScreen = false }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`${fullScreen ? 'fixed inset-0' : 'h-full min-h-48'} flex items-center justify-center bg-app-bg`}
    >
      <div className="flex flex-col items-center gap-3 text-app-secondary">
        <LoaderCircle className="h-6 w-6 animate-spin text-app-accent" aria-hidden="true" />
        <span className="text-sm">{label}</span>
      </div>
    </div>
  );
}
