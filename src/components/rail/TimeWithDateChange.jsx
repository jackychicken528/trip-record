import { dateOffsetFromSearchDate, timeOnly } from '../../lib/railPlanner/journey-planner.js';
export function TimeWithDateChange({ value, searchDate, showNegativeDateChange = false, }) {
    const dateOffset = dateOffsetFromSearchDate(value, searchDate);
    const showDateChange = dateOffset > 0 || (showNegativeDateChange && dateOffset < 0);
    const offsetLabel = dateOffset > 0 ? `+${dateOffset}` : String(dateOffset);
    const offsetDirection = dateOffset > 0 ? 'after' : 'before';
    const absoluteOffset = Math.abs(dateOffset);
    return (<>
      {timeOnly(value)}
      {showDateChange && (<small className="date-change" aria-label={`${absoluteOffset} day${absoluteOffset === 1 ? '' : 's'} ${offsetDirection} the search date`}>
          ({offsetLabel})
        </small>)}
    </>);
}
