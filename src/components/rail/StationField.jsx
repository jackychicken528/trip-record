import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useState } from 'react';
import { API_BASE } from '../../lib/railPlanner/constants.js';
import { stationCountry, stationName } from '../../lib/railPlanner/journey-planner.js';
export function StationField({ label, selected, onSelect, inputId, placeholder = t("搜尋車站"), initialQuery = '', }) {
  useLanguage();
    const [query, setQuery] = useState(selected ? stationName(selected.station) : initialQuery);
    const [options, setOptions] = useState([]);
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [searchError, setSearchError] = useState('');
    const displayedQuery = selected ? stationName(selected.station) : query;
    useEffect(() => {
        const trimmed = displayedQuery.trim();
        setOptions([]);
        setActiveIndex(-1);
        setSearchError('');
        setOpen(false);
        setLoading(false);
        if (selected || trimmed.length < 2)
            return;
        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            setLoading(true);
            try {
                const params = new URLSearchParams({ input: trimmed, results: '10' });
                const response = await fetch(`${API_BASE}/locations?${params.toString()}`, { signal: controller.signal });
                if (!response.ok)
                    throw new Error(t("車站搜尋失敗，請稍後重試"));
                const payload = (await response.json());
                if (!Array.isArray(payload)) throw new Error(t("無效的車站資料"));
                if (controller.signal.aborted) return;
                const stations = payload.filter((station) => station.trainStation !== false).slice(0, 8);
                setOptions(stations);
                setActiveIndex(stations.length ? 0 : -1);
                setOpen(true);
            }
            catch (error) {
                if (!controller.signal.aborted && error.name !== 'AbortError') {
                    setOptions([]); setSearchError(t("車站搜尋失敗，請修改關鍵字或稍後重試。")); setOpen(true);
                }
            }
            finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }, 260);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [displayedQuery, selected]);
    const choose = (station) => {
        onSelect(station);
        setQuery(stationName(station.station));
        setOpen(false);
    };
    const handleKeyDown = (event) => {
        if (!open || !options.length)
            return;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIndex((index) => (index + 1) % options.length);
        }
        else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((index) => (index - 1 + options.length) % options.length);
        }
        else if (event.key === 'Enter' && activeIndex >= 0) {
            event.preventDefault();
            choose(options[activeIndex]);
        }
        else if (event.key === 'Escape') {
            setOpen(false);
        }
    };
    return (<label className="field station-field" htmlFor={inputId}>
      <span>{t(label)}</span>
      <span className="station-input-wrap">
        <input aria-label={t(label)} aria-describedby={`${inputId}-help`} id={inputId} value={displayedQuery} placeholder={placeholder} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${inputId}-options` : undefined} aria-activedescendant={open && activeIndex >= 0 ? `${inputId}-option-${activeIndex}` : undefined} onChange={(event) => {
            const nextQuery = event.target.value;
            setQuery(nextQuery);
            onSelect(null);
            if (nextQuery.trim().length < 2) {
                setOptions([]);
                setOpen(false);
                setActiveIndex(-1);
            }
        }} onFocus={() => options.length && setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 140)} onKeyDown={handleKeyDown}/>
        {loading && <span className="input-loader" aria-label={t("正在搜尋車站")}/>}
      </span>
      <small id={`${inputId}-help`}>{selected ? stationCountry(selected.station) || t("鐵路車站") : t("請選取車站搜尋結果")}</small>
      {open && (<ul className="station-options" id={`${inputId}-options`} role="listbox">
          {options.length ? options.map((station, index) => (<li key={`${station.id}-${index}`} id={`${inputId}-option-${index}`} role="option" aria-selected={activeIndex === index} className={activeIndex === index ? 'active' : ''} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(station)}>
              <span className="station-dot" aria-hidden="true"/>
              <span><strong>{stationName(station.station)}</strong><small>{stationCountry(station.station)}</small></span>
              <span className="station-code">{station.id}</span>
            </li>)) : <li className="no-options">{searchError || t("找不到鐵路車站")}</li>}
        </ul>)}
    </label>);
}
