import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useMemo, useRef, useState } from 'react';
import ResponsiveTaskSurface from '../design/ResponsiveTaskSurface';
import {
  BEUROPE_PASS_URL, EUROSTAR_DESTINATIONS, EUROSTAR_LONDON, buildPassAvailabilityRows,
  eurostarLeg, fetchEurostarTimetable, fetchPassAvailability,
} from '../../lib/eurostarPassAvailability.js';
import { TRANSITOUS_SOURCES_URL } from '../../lib/railPlanner/transitous.js';

function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const STATUS_LABELS = {
  available: '有通行證座位',
  'sold-out': '已售完',
  unavailable: '沒有通行證座位',
  'not-yet': '尚未開售',
  pending: '查詢中…',
};

function emptyColumns() {
  return Object.fromEntries(EUROSTAR_DESTINATIONS.map(destination => [destination.code, {
    timetable: null, availability: null, timetableDone: false, availabilityDone: false, error: '',
  }]));
}

function AvailabilityCell({ cell }) {
  if (!cell) return <td className="eurostar-pass-cell is-empty" aria-label={t("不經此站")}>—</td>;
  const status = cell.status === 'available' && cell.lowSeats ? 'low' : cell.status;
  return (
    <td className={`eurostar-pass-cell is-${status}`}>
      <span className="eurostar-pass-time">
        {cell.departure} → {cell.arrival}{cell.arrivalNextDay ? <sup>+1</sup> : null}
      </span>
      <span className="eurostar-pass-status">
        {status === 'low' ? t("座位緊張") : t(STATUS_LABELS[cell.status] || STATUS_LABELS.pending)}
        {cell.priceLabel ? <strong>{cell.priceLabel}</strong> : null}
      </span>
    </td>
  );
}

export default function EurostarPassModal({ onClose }) {
  useLanguage();
  const [direction, setDirection] = useState('from-london');
  const [date, setDate] = useState(() => localDate(1));
  const [travelClass, setTravelClass] = useState(2);
  const [columns, setColumns] = useState(emptyColumns);
  const [searched, setSearched] = useState(null);
  const [formError, setFormError] = useState('');
  const controllerRef = useRef(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const busy = Boolean(searched) && Object.values(columns).some(column => !column.timetableDone || !column.availabilityDone);

  function updateColumn(code, patch) {
    setColumns(previous => ({ ...previous, [code]: { ...previous[code], ...patch } }));
  }

  function search(event) {
    event?.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError(t("請選擇日期。"));
      return;
    }
    setFormError('');
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    setColumns(emptyColumns());
    setSearched({ direction, date, travelClass });
    for (const destination of EUROSTAR_DESTINATIONS) {
      const { from, to } = eurostarLeg(direction, destination);
      const keep = patch => { if (!signal.aborted) updateColumn(destination.code, patch); };
      fetchEurostarTimetable({ from, to, date, signal })
        .then(timetable => keep({ timetable, timetableDone: true }))
        // Without a timetable the column still lists the trains B-Europe offers.
        .catch(() => keep({ timetableDone: true }));
      fetchPassAvailability({ from, to, date, travelClass, signal })
        .then(availability => keep({ availability, availabilityDone: true }))
        .catch(error => keep({ availabilityDone: true, error: error?.message || 'B-Europe 暫時無法提供班次，請稍後再試。' }));
    }
  }

  const rows = useMemo(() => buildPassAvailabilityRows(EUROSTAR_DESTINATIONS.map(destination => ({
    code: destination.code,
    timetable: columns[destination.code].timetable,
    availability: columns[destination.code].availability,
  })), searched?.direction || direction), [columns, searched, direction]);

  const errors = EUROSTAR_DESTINATIONS
    .filter(destination => columns[destination.code].error)
    .map(destination => ({ destination, message: columns[destination.code].error }));
  const directionLabel = searched?.direction === 'to-london' ? t("前往倫敦") : t("由倫敦出發");

  return (
    <ResponsiveTaskSurface title={t("Eurostar 通行證座位")} size="xl" busy={busy}
      description={t("一次查詢倫敦聖潘克拉斯往返巴黎、布魯塞爾及阿姆斯特丹全日的 Interrail 通行證座位。")}
      onClose={onClose} className="rail-planner-page eurostar-pass" bodyClassName="p-4 sm:p-5">
      <form className="eurostar-pass-form" onSubmit={search}>
        <fieldset>
          <legend>{t("方向")}</legend>
          <div className="eurostar-pass-segments">
            <label><input type="radio" name="eurostar-direction" value="from-london" checked={direction === 'from-london'} onChange={() => setDirection('from-london')} />{t("由 {0} 出發", { 0: EUROSTAR_LONDON.name })}</label>
            <label><input type="radio" name="eurostar-direction" value="to-london" checked={direction === 'to-london'} onChange={() => setDirection('to-london')} />{t("前往 {0}", { 0: EUROSTAR_LONDON.name })}</label>
          </div>
        </fieldset>
        <fieldset>
          <legend>{t("車廂等級")}</legend>
          <div className="eurostar-pass-segments">
            <label><input type="radio" name="eurostar-class" value="2" checked={travelClass === 2} onChange={() => setTravelClass(2)} />{t("二等")}</label>
            <label><input type="radio" name="eurostar-class" value="1" checked={travelClass === 1} onChange={() => setTravelClass(1)} />{t("頭等")}</label>
          </div>
        </fieldset>
        <label className="eurostar-pass-date">{t("日期")}
          <input type="date" value={date} min={localDate(0)} onChange={event => setDate(event.target.value)} required />
        </label>
        <button type="submit" className="search-button" disabled={busy}>{busy ? t("查詢中…") : t("查詢座位")}</button>
      </form>
      {formError && <p className="error-note" role="alert">{formError}</p>}

      {searched && <section className="eurostar-pass-results" aria-live="polite">
        <h3>{directionLabel} · {searched.date} · {searched.travelClass === 1 ? t("頭等") : t("二等")}</h3>
        {errors.map(({ destination, message }) => <p className="error-note" role="alert" key={destination.code}>
          {destination.name}：{t(message)}
        </p>)}
        <div className="eurostar-pass-table-wrap">
          <table className="eurostar-pass-table">
            <thead>
              <tr>
                <th scope="col">{t("列車")}</th>
                {EUROSTAR_DESTINATIONS.map(destination => {
                  const column = columns[destination.code];
                  const loading = !column.timetableDone || !column.availabilityDone;
                  return <th scope="col" key={destination.code}>
                    <span>{t(destination.city)}</span>
                    <small>{destination.name}{loading ? ` · ${t("查詢中…")}` : ''}</small>
                  </th>;
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => <tr key={row.train}>
                <th scope="row">{row.train}</th>
                {EUROSTAR_DESTINATIONS.map(destination => <AvailabilityCell key={destination.code} cell={row.cells[destination.code]} />)}
              </tr>)}
              {!rows.length && <tr><td colSpan={EUROSTAR_DESTINATIONS.length + 1} className="eurostar-pass-empty">
                {busy ? t("查詢中…") : t("這天沒有找到 Eurostar 班次。")}
              </td></tr>}
            </tbody>
          </table>
        </div>
        <p className="eurostar-pass-note">
          {t("座位及通行證訂位費來自 B-Europe；未列出通行證票價的班次顯示為沒有通行證座位。時刻表來自 Transitous。")}{' '}
          <a href={BEUROPE_PASS_URL} target="_blank" rel="noreferrer">{t("在 B-Europe 訂位")}</a>
          {' · '}
          <a href={TRANSITOUS_SOURCES_URL} target="_blank" rel="noreferrer">{t("Transitous 資料來源")}</a>
        </p>
      </section>}
    </ResponsiveTaskSurface>
  );
}
