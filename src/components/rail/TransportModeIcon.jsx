import { Bus, CableCar, MoonStar, Plane, Ship, TrainFront, TrainFrontTunnel, TramFront } from 'lucide-react';
import { trainBadgeClass, trainTypeLabel } from '../../lib/railPlanner/journey-planner.js';

// Side view of a bullet train, drawn on lucide's 24px stroke grid so it sits
// beside the library icons.
function HighSpeedTrain(props) {
    return (<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M2 17h14.5a5.5 5.5 0 0 0 5.2-3.7c.3-.9-.2-1.8-1.1-2.2L13 7H2"/>
      <path d="M13 7l2.5 4H21"/>
      <path d="M2 11h9"/>
      <path d="M2 21h20"/>
    </svg>);
}
const MODE_ICONS = {
    AIRPLANE: Plane, AERIAL_LIFT: CableCar, FUNICULAR: CableCar, TRAM: TramFront, SUBWAY: TrainFrontTunnel, METRO: TrainFrontTunnel,
};
const CLASS_ICONS = {
    'high-speed': HighSpeedTrain, intercity: TrainFront, 'regional-express': TrainFront, regional: TrainFront, night: MoonStar,
    'city-transit': TramFront, bus: Bus, ferry: Ship,
};
export function transportModeIcon(leg) {
    return MODE_ICONS[leg.transport?.mode] ?? CLASS_ICONS[trainBadgeClass(leg)] ?? TrainFront;
}
export function TransportModeBadge({ leg, compact = false }) {
    const Icon = transportModeIcon(leg);
    const modeClass = trainBadgeClass(leg);
    const label = trainTypeLabel(leg);
    return (<span className={`mode-badge mode-${modeClass}${compact ? ' compact' : ''}`} title={label}>
      <Icon aria-hidden="true" focusable="false"/>
      {compact ? <span className="sr-only">{label}</span> : <span>{label}</span>}
    </span>);
}
// One badge per distinct service type, in travel order.
export function TransportModeList({ legs }) {
    const seen = new Set();
    const unique = legs.filter((leg) => {
        if (leg.type !== 'TRAIN_TRAVEL')
            return false;
        const key = `${trainBadgeClass(leg)}:${leg.transport?.mode ?? ''}`;
        if (seen.has(key))
            return false;
        seen.add(key);
        return true;
    });
    return (<span className="mode-list">{unique.map((leg) => <TransportModeBadge leg={leg} compact key={`${trainBadgeClass(leg)}:${leg.transport?.mode ?? ''}`}/>)}</span>);
}
