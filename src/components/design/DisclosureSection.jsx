import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function DisclosureSection({ title, description = '', children, defaultOpen = false, className = '' }) {
  return (
    <details className={cn('group rounded-2xl border border-app-separator/25 bg-app-fg/[0.025]', className)} open={defaultOpen || undefined}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-app-fg">{title}</span>
          {description && <span className="mt-0.5 block text-[12px] leading-relaxed text-app-secondary">{description}</span>}
        </span>
        <ChevronDown className="h-4 w-4 flex-none text-app-tertiary transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="border-t border-app-separator/25 p-4">{children}</div>
    </details>
  );
}
