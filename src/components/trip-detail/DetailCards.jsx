import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { cn } from '@/lib/utils';
import { useEffect, useRef } from 'react';
import { ArrowDownRight, ArrowUpRight, Pencil } from 'lucide-react';
import { Button as LegacyButton } from '../ui/button';
import { getRailTimePresentation } from '../RailRealtimeInfo';

const Button = /** @type {import('react').ComponentType<any>} */ (LegacyButton);

// A card that shows a summary and turns into its own editor when pressed.
// The whole card is one button underneath the content; inner actions opt back
// in with `pointer-events-auto relative z-[2]`.
export function EditableCard({
  title,
  icon: Icon = null,
  editing = false,
  canEdit = false,
  onEdit,
  onDone,
  editLabel,
  invalid = false,
  bare = false,
  hint = true,
  className = '',
  editor = null,
  children,
}) {
  useLanguage();
  const sectionRef = useRef(/** @type {HTMLElement | null} */ (null));
  const wasEditing = useRef(editing);
  // A card opened by the user scrolls into view and focuses its first field;
  // cards that start open (new trips) leave focus where it is.
  useEffect(() => {
    if (editing && !wasEditing.current && sectionRef.current) {
      sectionRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      /** @type {HTMLElement | null} */ (sectionRef.current.querySelector('input, textarea, button[role="combobox"]'))?.focus({ preventScroll: true });
    }
    wasEditing.current = editing;
  }, [editing]);
  const frame = bare
    ? 'rounded-xl'
    : 'rounded-2xl border bg-app-fg/[0.035]';
  if (editing) {
    return (
      <section ref={sectionRef} className={cn(frame, 'scroll-my-3', bare ? 'bg-app-fg/[0.035] p-3' : 'border-app-accent/45 p-4', className)} aria-label={title}>
        <div className="mb-3 flex items-center gap-2">
          {Icon && <Icon className="h-4 w-4 flex-none text-app-secondary" aria-hidden="true" />}
          <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-app-fg">{title}</h3>
          <Button type="button" size="sm" variant="outline" onClick={onDone}>{t("完成")}</Button>
        </div>
        <div className="space-y-4">{editor}</div>
      </section>
    );
  }
  return (
    <section
      className={cn(
        'group relative',
        frame,
        bare ? 'p-3' : 'p-4',
        !bare && (invalid ? 'border-app-danger/60' : 'border-app-separator/25'),
        canEdit && 'transition-colors hover:bg-app-fg/[0.06]',
        className,
      )}
      aria-label={title}
    >
      {canEdit && (
        <button
          type="button"
          onClick={onEdit}
          aria-label={editLabel}
          title={editLabel}
          className="absolute inset-0 z-[1] rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-accent"
        />
      )}
      <div className="pointer-events-none relative z-[1]">
        {children}
        {invalid && <p className="mt-2 text-[12px] font-medium text-app-danger">{t("有無效欄位，尚未儲存")}</p>}
      </div>
      {canEdit && hint && (
        <Pencil className="pointer-events-none absolute right-3 top-3 z-[1] h-3.5 w-3.5 text-app-tertiary opacity-50 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      )}
    </section>
  );
}

// Small Flighty-style tile used inside an EditableCard.
/** @param {{ icon?: any, label: string, value?: import('react').ReactNode, detail?: string, placeholder?: string, action?: import('react').ReactNode }} props */
export function TileContent({ icon: Icon, label, value = '', detail = '', placeholder = '', action = null }) {
  return (
    <div className="flex min-h-[72px] flex-col">
      <div className="mb-2 flex items-center gap-2 pr-5">
        {Icon && <Icon className="h-5 w-5 flex-none text-app-secondary" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-app-secondary">{label}</span>
        {action}
      </div>
      {(value || placeholder) && <div className={cn('break-words text-[17px] font-semibold leading-snug', value ? 'text-app-fg' : 'text-app-tertiary')}>{value || placeholder}</div>}
      {detail && <p className="mt-0.5 break-words text-[13px] leading-snug text-app-secondary">{detail}</p>}
    </div>
  );
}

const timezoneLabel = timezone => timezone !== undefined && timezone !== null && timezone !== ''
  ? `UTC${Number(timezone) >= 0 ? '+' : ''}${timezone}`
  : '';

// Departure or arrival stop: station and time share one font size, as asked,
// with live times, delay status and the platform badge when available.
/** @param {{ kind: 'departure' | 'arrival', station: string, country?: string, time?: string, tzOffset?: string | number, dayOffset?: string | number, event?: any, date?: string, color: string }} props */
export function StationStop({ kind, station, country, time, tzOffset, dayOffset = 0, event = null, date, color }) {
  useLanguage();
  const Arrow = kind === 'departure' ? ArrowUpRight : ArrowDownRight;
  const live = event ? getRailTimePresentation({ event, activity: kind, date, plannedTime: time, dayOffset: Number(dayOffset) || 0 }) : null;
  const plannedDayLabel = Number(dayOffset) ? t("+{0} 日", { 0: dayOffset }) : '';
  const mainTime = live && !live.cancelled && live.live
    ? `${live.live}${live.liveDay}`
    : [time || '—', plannedDayLabel].filter(Boolean).join(' ');
  const timeColor = live ? live.color : 'text-app-fg';
  const label = kind === 'departure' ? t("出發") : t("到達");
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full" style={{ backgroundColor: color }} aria-hidden="true">
        <Arrow className="h-4 w-4 text-white" strokeWidth={2.5} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold text-app-secondary">{[label, country].filter(Boolean).join(' · ')}</p>
        <p className={cn('break-words text-[20px] font-bold leading-tight tracking-[-0.01em]', 'text-app-fg')}>{station}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn('text-[20px] font-bold leading-tight tracking-[-0.01em]', timeColor)}>{mainTime}</span>
          {live && (live.changed || live.cancelled) && (
            <span className="text-[13px] font-medium text-app-tertiary line-through">{live.planned}{live.plannedDay}</span>
          )}
          {timezoneLabel(tzOffset) && <span className="text-[12px] font-medium text-app-secondary">{timezoneLabel(tzOffset)}</span>}
        </p>
        {live && <p className={cn('mt-0.5 text-[13px] font-semibold', live.color)} title={live.description}>{live.status}</p>}
      </div>
      {live?.platform && (
        <div className="flex flex-none flex-col items-end gap-1" title={live.platformDescription} aria-label={live.platformDescription}>
          <span className={cn('min-w-[2.5rem] rounded-lg px-2.5 py-1 text-center text-[18px] font-bold leading-tight', live.platformConfirmed ? 'bg-amber-400 text-black' : 'border-2 border-dashed border-amber-400 text-app-fg')}>{live.platform}</span>
          <span className="text-[11px] text-app-secondary">{live.platformConfirmed ? t("月台") : `${t("月台")}${t("（暫定）")}`}</span>
        </div>
      )}
    </div>
  );
}
