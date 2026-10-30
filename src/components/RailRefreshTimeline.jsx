import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  RAIL_ARRIVAL_BREAK_MIN,
  RAIL_BREAK_STEP,
  RAIL_ENQUIRY_WINDOW_MINUTES,
  RAIL_REFRESH_INTERVALS,
  estimateRailRefreshCount,
  isDefaultRailRefreshProfile,
  normalizeRailRefreshProfile,
} from '../lib/railRefreshProfile';
import { Button } from './ui/button';

const HEIGHT = 230;
const MARGIN = { top: 26, right: 12, bottom: 42, left: 52 };
// Horizontal layout as fractions of the plot. The journey itself is compressed
// because train lengths differ; both phases use a logarithmic scale so the
// minutes just before departure/arrival stay wide enough to drag on a phone.
const DEPARTURE_END = 0.56;
const ARRIVAL_START = 0.66;
const ARRIVAL_END = 0.92;
const SCALE_MINUTES = 20;
const toPosition = (minutes, range) => 1 - Math.log1p(-minutes / SCALE_MINUTES) / Math.log1p(range / SCALE_MINUTES);
const fromPosition = (position, range) => -SCALE_MINUTES * Math.expm1((1 - Math.min(1, Math.max(0, position))) * Math.log1p(range / SCALE_MINUTES));

function intervalLabel(minutes) {
  return minutes >= 60 ? t("每 {0} 小時", { 0: minutes / 60 }) : t("每 {0} 分", { 0: minutes });
}

function offsetLabel(minutes, anchor) {
  if (minutes === 0) return anchor === 'departure' ? t("出發") : t("到達");
  return anchor === 'departure' ? t("出發前 {0} 分", { 0: -minutes }) : t("到達前 {0} 分", { 0: -minutes });
}

export default function RailRefreshTimeline({ value, onChange }) {
  useLanguage();
  const profile = normalizeRailRefreshProfile(value);
  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState(null);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return undefined;
    const update = () => setWidth(Math.max(280, element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const departureX = minutes => MARGIN.left + toPosition(minutes, RAIL_ENQUIRY_WINDOW_MINUTES) * DEPARTURE_END * plotWidth;
  const arrivalX = minutes => MARGIN.left + (ARRIVAL_START + toPosition(minutes, -RAIL_ARRIVAL_BREAK_MIN) * (ARRIVAL_END - ARRIVAL_START)) * plotWidth;
  const intervalY = interval => MARGIN.top + (RAIL_REFRESH_INTERVALS.indexOf(interval) / (RAIL_REFRESH_INTERVALS.length - 1)) * plotHeight;

  const update = changes => onChange(normalizeRailRefreshProfile({ ...profile, ...changes }));
  const setSegmentInterval = (phase, index, interval) => {
    const key = `${phase}_intervals`;
    if (profile[key][index] === interval) return;
    update({ [key]: profile[key].map((item, itemIndex) => itemIndex === index ? interval : item) });
  };
  const setBreak = (phase, index, minutes) => {
    const key = `${phase}_breaks`;
    const breaks = profile[key];
    const lower = index > 0 ? breaks[index - 1] + RAIL_BREAK_STEP : (phase === 'departure' ? -RAIL_ENQUIRY_WINDOW_MINUTES + RAIL_BREAK_STEP : RAIL_ARRIVAL_BREAK_MIN);
    const upper = index < breaks.length - 1 ? breaks[index + 1] - RAIL_BREAK_STEP : 0;
    const next = Math.min(upper, Math.max(lower, Math.round(minutes / RAIL_BREAK_STEP) * RAIL_BREAK_STEP));
    if (breaks[index] === next) return;
    update({ [key]: breaks.map((item, itemIndex) => itemIndex === index ? next : item) });
  };

  const segments = [
    ...profile.departure_intervals.map((interval, index) => {
      const bounds = [-RAIL_ENQUIRY_WINDOW_MINUTES, ...profile.departure_breaks, 0];
      return {
        id: `departure-${index}`, phase: 'departure', index, interval,
        x1: departureX(bounds[index]), x2: departureX(bounds[index + 1]),
        label: t("{0}至{1}", { 0: offsetLabel(bounds[index], 'departure'), 1: offsetLabel(bounds[index + 1], 'departure') }),
      };
    }),
    ...profile.arrival_intervals.map((interval, index) => {
      const start = index === 0 ? departureX(0) : arrivalX(profile.arrival_breaks[index - 1]);
      const end = index === profile.arrival_intervals.length - 1 ? MARGIN.left + plotWidth : arrivalX(profile.arrival_breaks[index]);
      return {
        id: `arrival-${index}`, phase: 'arrival', index, interval, x1: start, x2: end,
        label: index === 0
          ? t("{0}至{1}", { 0: t("出發後"), 1: offsetLabel(profile.arrival_breaks[0], 'arrival') })
          : t("{0}至確認到達", { 0: offsetLabel(profile.arrival_breaks[index - 1], 'arrival') }),
      };
    }),
  ];
  const breaks = [
    ...profile.departure_breaks.map((minutes, index) => ({ id: `departure-break-${index}`, phase: 'departure', index, minutes, x: departureX(minutes) })),
    ...profile.arrival_breaks.map((minutes, index) => ({ id: `arrival-break-${index}`, phase: 'arrival', index, minutes, x: arrivalX(minutes) })),
  ];

  const pointer = event => {
    const rect = svgRef.current.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const applyDrag = event => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = pointer(event);
    if (drag.kind === 'segment') {
      const step = Math.round(((y - MARGIN.top) / plotHeight) * (RAIL_REFRESH_INTERVALS.length - 1));
      setSegmentInterval(drag.phase, drag.index, RAIL_REFRESH_INTERVALS[Math.min(RAIL_REFRESH_INTERVALS.length - 1, Math.max(0, step))]);
    } else if (drag.phase === 'departure') {
      setBreak('departure', drag.index, fromPosition((x - MARGIN.left) / (DEPARTURE_END * plotWidth), RAIL_ENQUIRY_WINDOW_MINUTES));
    } else {
      setBreak('arrival', drag.index, fromPosition((x - MARGIN.left - ARRIVAL_START * plotWidth) / ((ARRIVAL_END - ARRIVAL_START) * plotWidth), -RAIL_ARRIVAL_BREAK_MIN));
    }
  };
  const startDrag = (event, drag) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
    dragRef.current = drag;
    setActive(drag.id);
    applyDrag(event);
  };
  const endDrag = () => { dragRef.current = null; };

  const segmentKeys = (event, segment) => {
    const position = RAIL_REFRESH_INTERVALS.indexOf(segment.interval);
    const delta = { ArrowUp: -1, ArrowRight: -1, ArrowDown: 1, ArrowLeft: 1 }[event.key];
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? RAIL_REFRESH_INTERVALS.length - 1 : delta == null ? null : position + delta;
    if (target == null) return;
    event.preventDefault();
    setSegmentInterval(segment.phase, segment.index, RAIL_REFRESH_INTERVALS[Math.min(RAIL_REFRESH_INTERVALS.length - 1, Math.max(0, target))]);
  };
  const breakKeys = (event, item) => {
    const delta = { ArrowLeft: -RAIL_BREAK_STEP, ArrowDown: -RAIL_BREAK_STEP, ArrowRight: RAIL_BREAK_STEP, ArrowUp: RAIL_BREAK_STEP }[event.key];
    if (delta == null) return;
    event.preventDefault();
    setBreak(item.phase, item.index, item.minutes + delta);
  };

  const ticks = [
    ...[-240, -180, -120, -60].map(minutes => ({ x: departureX(minutes), label: `−${-minutes / 60}h`, strong: false, minor: minutes === -180 })),
    { x: departureX(-30), label: '−30m', strong: false, minor: false },
    { x: departureX(0), label: t("出發"), strong: true, minor: false },
    { x: arrivalX(-60), label: '−1h', strong: false, minor: false },
    { x: arrivalX(-30), label: '−30m', strong: false, minor: true },
    { x: arrivalX(0), label: t("到達"), strong: true, minor: false },
  ];
  const total = estimateRailRefreshCount(profile, 120);

  return (
    <div className="space-y-3">
      <div ref={containerRef} className="w-full select-none">
        <svg
          ref={svgRef}
          width={width}
          height={HEIGHT}
          role="group"
          aria-label={t("RTT 更新頻率時間線")}
          className="block touch-none overflow-visible"
          onPointerMove={applyDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {RAIL_REFRESH_INTERVALS.map(interval => (
            <g key={interval}>
              <line x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={intervalY(interval)} y2={intervalY(interval)} className="stroke-app-separator/25" strokeWidth={1} />
              <text x={MARGIN.left - 8} y={intervalY(interval)} dy="0.35em" textAnchor="end" className="fill-app-secondary text-[10px] tabular-nums">
                {interval >= 60 ? `${interval / 60}h` : `${interval}m`}
              </text>
            </g>
          ))}
          <rect x={departureX(0)} y={MARGIN.top} width={arrivalX(RAIL_ARRIVAL_BREAK_MIN) - departureX(0)} height={plotHeight} className="fill-app-fg/[0.04]" />
          <text x={(departureX(0) + arrivalX(RAIL_ARRIVAL_BREAK_MIN)) / 2} y={MARGIN.top - 10} textAnchor="middle" className="fill-app-tertiary text-[10px]">{t("行駛中")}</text>
          <rect x={arrivalX(0)} y={MARGIN.top} width={MARGIN.left + plotWidth - arrivalX(0)} height={plotHeight} className="fill-app-fg/[0.04]" />
          {ticks.map(tick => (
            <g key={`${tick.label}-${tick.x}`}>
              <line x1={tick.x} x2={tick.x} y1={MARGIN.top} y2={MARGIN.top + plotHeight + 4} className={tick.strong ? 'stroke-app-secondary/60' : 'stroke-app-separator/30'} strokeWidth={1} />
              {(!tick.minor || width >= 520) && <text x={tick.x} y={MARGIN.top + plotHeight + 18} textAnchor="middle" className={`text-[10px] ${tick.strong ? 'fill-app-fg font-semibold' : 'fill-app-secondary'}`}>{tick.label}</text>}
            </g>
          ))}
          <text x={MARGIN.left + plotWidth / 2} y={HEIGHT - 4} textAnchor="middle" className="fill-app-tertiary text-[10px]">{t("相對列車出發／到達時間")}</text>
          <text x={12} y={MARGIN.top + plotHeight / 2} textAnchor="middle" transform={`rotate(-90 12 ${MARGIN.top + plotHeight / 2})`} className="fill-app-tertiary text-[10px]">{t("更新間隔（越高越頻繁）")}</text>

          {segments.slice(0, -1).map((segment, index) => (
            <line key={`step-${segment.id}`} x1={segment.x2} x2={segment.x2} y1={intervalY(segment.interval)} y2={intervalY(segments[index + 1].interval)} className="stroke-app-accent/50" strokeWidth={2} strokeDasharray={segment.phase !== segments[index + 1].phase ? '3 3' : undefined} />
          ))}
          {segments.map(segment => {
            const y = intervalY(segment.interval);
            const focused = active === segment.id;
            return (
              <g
                key={segment.id}
                tabIndex={0}
                role="slider"
                aria-label={t("{0}的更新間隔", { 0: segment.label })}
                aria-valuemin={RAIL_REFRESH_INTERVALS[0]}
                aria-valuemax={RAIL_REFRESH_INTERVALS.at(-1)}
                aria-valuenow={segment.interval}
                aria-valuetext={intervalLabel(segment.interval)}
                aria-orientation="vertical"
                className="cursor-ns-resize outline-none"
                onPointerDown={event => startDrag(event, { kind: 'segment', id: segment.id, phase: segment.phase, index: segment.index })}
                onKeyDown={event => segmentKeys(event, segment)}
                onFocus={() => setActive(segment.id)}
                onBlur={() => setActive(current => current === segment.id ? null : current)}
              >
                <title>{`${segment.label}：${intervalLabel(segment.interval)}`}</title>
                <rect x={Math.min(segment.x1, (segment.x1 + segment.x2) / 2 - 9)} y={y - 14} width={Math.max(18, segment.x2 - segment.x1)} height={28} fill="transparent" />
                <line x1={segment.x1} x2={segment.x2} y1={y} y2={y} className="stroke-app-accent" strokeWidth={focused ? 6 : 4} strokeLinecap="round" />
                {segment.x2 - segment.x1 > 44 && (
                  <text x={(segment.x1 + segment.x2) / 2} y={y - 8} textAnchor="middle" className="pointer-events-none fill-app-fg text-[10px] font-semibold tabular-nums">
                    {segment.interval >= 60 ? `${segment.interval / 60}h` : `${segment.interval}m`}
                  </text>
                )}
              </g>
            );
          })}
          {breaks.map(item => {
            const focused = active === item.id;
            const label = offsetLabel(item.minutes, item.phase);
            return (
              <g
                key={item.id}
                tabIndex={0}
                role="slider"
                aria-label={t("更新頻率分界點")}
                aria-valuemin={item.phase === 'departure' ? -RAIL_ENQUIRY_WINDOW_MINUTES : RAIL_ARRIVAL_BREAK_MIN}
                aria-valuemax={0}
                aria-valuenow={item.minutes}
                aria-valuetext={label}
                className="cursor-ew-resize outline-none"
                onPointerDown={event => startDrag(event, { kind: 'break', id: item.id, phase: item.phase, index: item.index })}
                onKeyDown={event => breakKeys(event, item)}
                onFocus={() => setActive(item.id)}
                onBlur={() => setActive(current => current === item.id ? null : current)}
              >
                <title>{label}</title>
                <rect x={item.x - 10} y={MARGIN.top} width={20} height={plotHeight} fill="transparent" />
                <line x1={item.x} x2={item.x} y1={MARGIN.top} y2={MARGIN.top + plotHeight} className="stroke-app-accent/70" strokeWidth={focused ? 2 : 1.5} strokeDasharray="4 3" />
                <circle cx={item.x} cy={MARGIN.top + plotHeight} r={focused ? 7 : 6} className="fill-app-bg stroke-app-accent" strokeWidth={2} />
                {focused && (
                  <text x={item.x} y={MARGIN.top - 10} textAnchor="middle" className="fill-app-accent text-[10px] font-semibold tabular-nums">{item.minutes}m</text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 text-[12px] leading-relaxed text-app-secondary">
          <p>{t("上下拖曳橫線調整更新間隔，左右拖曳虛線調整切換時間；亦可聚焦後使用方向鍵。")}</p>
          <p role="status">{t("以 2 小時車程估算，每班列車約查詢 RTT {0} 次。伺服器共用額度為每分鐘 10 次、每小時 100 次。", { 0: total })}</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={isDefaultRailRefreshProfile(profile)} onClick={() => onChange(normalizeRailRefreshProfile(null))}>
          <RotateCcw aria-hidden="true" />{t("恢復預設")}
        </Button>
      </div>
    </div>
  );
}
