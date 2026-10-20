import { getTransportIcon, TRANSPORT_ICON_STROKE, TRANSPORT_ICON_WINDOW_STROKE } from '../lib/transportIcons';

export default function CategoryIcon({ icon, className = 'w-5 h-5', style = {} }) {
  const glyph = getTransportIcon(icon);
  return (
    <span className={`inline-flex shrink-0 ${className}`} style={style} aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={TRANSPORT_ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="w-full h-full"
        focusable="false"
      >
        <path d={glyph.body} />
        {glyph.holes && <path d={glyph.holes} strokeWidth={TRANSPORT_ICON_WINDOW_STROKE} />}
        {glyph.lines && <path d={glyph.lines} />}
      </svg>
    </span>
  );
}
