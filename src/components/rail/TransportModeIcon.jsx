import { TransportGlyph } from '../CategoryIcon';
import { getRouteModeIcon } from '../../lib/transportIcons';
import { trainBadgeClass, trainTypeLabel } from '../../lib/railPlanner/journey-planner.js';

// Icons come from the trip-type set so a saved train looks the same in the trip list.
const MODE_ICONS = {
    AIRPLANE: 'plane', AERIAL_LIFT: 'cable-car', FUNICULAR: 'cable-car', TRAM: 'tram', SUBWAY: 'metro', METRO: 'metro',
};
const CLASS_ICONS = {
    'high-speed': 'train-fast', intercity: 'train', 'regional-express': 'train', regional: 'train', night: 'night',
    'city-transit': 'tram', bus: 'bus', ferry: 'ferry',
};
export function transportModeIconKey(leg) {
    return MODE_ICONS[leg.transport?.mode] ?? CLASS_ICONS[trainBadgeClass(leg)] ?? 'train';
}
export function ModeGlyph({ iconKey }) {
    return <TransportGlyph glyph={getRouteModeIcon(iconKey)} className=""/>;
}
// `responsive` badges drop their label to an icon on narrow screens.
export function TransportModeBadge({ leg, responsive = false }) {
    const modeClass = trainBadgeClass(leg);
    const label = trainTypeLabel(leg);
    return (<span className={`mode-badge mode-${modeClass}${responsive ? ' responsive' : ''}`} title={label}>
      <ModeGlyph iconKey={transportModeIconKey(leg)}/>
      <span className="mode-badge-label">{label}</span>
    </span>);
}
// One badge per leg in travel order; back-to-back legs of the same service type share a badge.
export function TransportModeList({ legs }) {
    let previousKey = null;
    const sequence = legs.filter((leg) => {
        if (leg.type !== 'TRAIN_TRAVEL')
            return false;
        const key = `${trainBadgeClass(leg)}:${leg.transport?.mode ?? ''}`;
        if (key === previousKey)
            return false;
        previousKey = key;
        return true;
    });
    return (<span className="mode-list">{sequence.map((leg, index) => <TransportModeBadge leg={leg} responsive key={`${index}:${trainBadgeClass(leg)}:${leg.transport?.mode ?? ''}`}/>)}</span>);
}
