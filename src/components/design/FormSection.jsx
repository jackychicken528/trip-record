import { cn } from '@/lib/utils';

export default function FormSection({ title, description = '', action = null, children, className = '' }) {
  return (
    <section className={cn('rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] p-4', className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-app-fg">{title}</h3>
          {description && <p className="mt-1 text-[13px] leading-relaxed text-app-secondary">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
