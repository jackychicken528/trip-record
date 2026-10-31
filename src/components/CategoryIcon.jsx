import { getTransportIcon, TRANSPORT_ICON_STROKE } from '../lib/transportIcons';

export function TransportGlyph({ glyph, className = 'w-full h-full' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={TRANSPORT_ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d={glyph.body} />
      {glyph.holes && <path d={glyph.holes} />}
      {glyph.lines && <path d={glyph.lines} />}
    </svg>
  );
}

export default function CategoryIcon({ icon, className = 'w-5 h-5', style = {} }) {
  return (
    <span className={`inline-flex shrink-0 ${className}`} style={style} aria-hidden="true">
      <TransportGlyph glyph={getTransportIcon(icon)} />
    </span>
  );
}
