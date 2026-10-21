import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import IconButton from './IconButton';

// The local Radix wrappers predate this redesign and expose incomplete checkJs
// props. Keep that legacy typing gap at this adapter boundary.
const TaskDialogTitle = /** @type {import('react').ComponentType<any>} */ (DialogTitle);
const TaskDialogDescription = /** @type {import('react').ComponentType<any>} */ (DialogDescription);
const TaskDialogContent = /** @type {import('react').ComponentType<any>} */ (DialogContent);

const SIZE_CLASSES = {
  sm: 'sm:max-w-lg',
  md: 'sm:max-w-2xl',
  lg: 'sm:max-w-3xl',
  xl: 'sm:max-w-5xl',
  full: 'sm:max-w-[min(1280px,calc(100vw-32px))]',
  wide: 'sm:max-w-[min(1720px,calc(100vw-48px))]',
};

function SurfaceFrame({
  title,
  description,
  onClose,
  headerAction = null,
  footer = null,
  children,
  className = '',
  bodyClassName = '',
  bodyScrollable = true,
  busy = false,
  dialog = false,
}) {
  useLanguage();
  const titleNode = dialog
    ? <TaskDialogTitle className="break-words text-[17px] font-semibold leading-snug tracking-[-0.01em] text-app-fg">{title}</TaskDialogTitle>
    : <h2 className="break-words text-[17px] font-semibold leading-snug tracking-[-0.01em] text-app-fg">{title}</h2>;
  const descriptionNode = description && (dialog
    ? <TaskDialogDescription className="mt-0.5 break-words text-[12px] leading-relaxed text-app-secondary">{description}</TaskDialogDescription>
    : <p className="mt-0.5 break-words text-[12px] leading-relaxed text-app-secondary">{description}</p>);
  return (
    <section className={cn('flex h-full min-h-0 min-w-0 flex-col bg-app-panel text-app-fg', className)} aria-busy={busy || undefined}>
      <header className="flex min-h-[64px] flex-none items-start gap-3 border-b border-app-separator/30 px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1">
          {titleNode}
          {descriptionNode}
        </div>
        <div className="flex min-h-10 flex-none items-center gap-1">{headerAction}</div>
        <IconButton label={t("關閉")} onClick={onClose} className="flex-none">
          <X className="h-5 w-5" aria-hidden="true" />
        </IconButton>
      </header>
      <div className={cn(
        'app-scrollbar min-h-0 min-w-0 flex-1 overscroll-contain',
        bodyScrollable ? 'overflow-y-auto' : 'overflow-hidden',
        bodyClassName,
      )}>{children}</div>
      {footer && <footer className="flex-none border-t border-app-separator/30 bg-app-panel px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom,0px))] sm:px-5">{footer}</footer>}
    </section>
  );
}

export default function ResponsiveTaskSurface({
  open = true,
  onClose,
  title,
  description,
  headerAction = null,
  footer = null,
  children,
  size = 'lg',
  inline = false,
  className = '',
  bodyClassName = '',
  bodyScrollable = true,
  busy = false,
}) {
  useLanguage();
  if (inline) {
    return (
      <SurfaceFrame
        title={title}
        description={description}
        onClose={onClose}
        headerAction={headerAction}
        footer={footer}
        className={className}
        bodyClassName={bodyClassName}
        bodyScrollable={bodyScrollable}
        busy={busy}
      >
        {children}
      </SurfaceFrame>
    );
  }

  return (
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen) onClose(); }}>
      <TaskDialogContent
        showClose={false}
        className={cn(
          'h-[calc(100dvh-env(safe-area-inset-top,0px))] max-h-[calc(100dvh-env(safe-area-inset-top,0px))] gap-0 rounded-none border-0 p-0 pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] sm:h-[min(88dvh,920px)] sm:max-h-[calc(100dvh-32px)] sm:rounded-2xl sm:border sm:p-0',
          SIZE_CLASSES[size] || SIZE_CLASSES.lg,
        )}
      >
        <SurfaceFrame
          title={title}
          description={description}
          onClose={onClose}
          headerAction={headerAction}
          footer={footer}
          className={className}
          bodyClassName={bodyClassName}
          bodyScrollable={bodyScrollable}
          busy={busy}
          dialog
        >
          {children}
        </SurfaceFrame>
      </TaskDialogContent>
    </Dialog>
  );
}
