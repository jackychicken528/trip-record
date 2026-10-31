import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useState } from 'react';
import { eurostarBufferIssue, canCheckSeatAvailability, formatDuration, isOutsidePassNetwork, journeyChangeCount, journeyReservationFees, stationName, statusLabel, } from '../../lib/railPlanner/journey-planner.js';
import { ReservationFeePair } from './ReservationFees';
import { TimeWithDateChange } from './TimeWithDateChange';
import { CheckInRow, SelfTransferRow, StationChangeRow, TrainLegRow } from './JourneyRows';
async function copyText(text) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        }
        catch {
            // Fall through for browsers that expose the API but block it outside a secure context.
        }
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
        copied = document.execCommand('copy');
    }
    finally {
        textarea.remove();
    }
    if (!copied)
        throw new Error(t("瀏覽器未能複製路線。"));
}
export function JourneyOverview({ journeys, searchDate, }) {
  useLanguage();
    function openJourney(index) {
        const card = document.getElementById(`journey-card-${index}`);
        if (!(card instanceof HTMLDetailsElement))
            return;
        card.open = true;
        window.requestAnimationFrame(() => card.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
    return (<nav className="journey-overview" aria-label={t("路線選項")}>
      {journeys.map((journey, index) => {
            const changes = journeyChangeCount(journey);
            const reservationFees = journeyReservationFees(journey);
            return (<button className="journey-overview-card" type="button" key={journey.id} aria-controls={`journey-card-${index}`} onClick={() => openJourney(index)}>
            <span className="journey-overview-number">{String(index + 1).padStart(2, '0')}</span>
            <span className="journey-overview-times"><strong><TimeWithDateChange value={journey.departure} searchDate={searchDate}/></strong><i aria-hidden="true">→</i><strong><TimeWithDateChange value={journey.arrival} searchDate={searchDate}/></strong></span>
            <span className="journey-overview-meta"><span>{formatDuration(journey.duration)}</span><span>{changes} {changes === 1 ? t("次轉乘") : t("次轉乘")}</span></span>
            <span className="journey-overview-fee">
              <small>{t("訂位費用")}</small>
              <ReservationFeePair second={reservationFees.second} first={reservationFees.first} compact unavailable={isOutsidePassNetwork(journey.journeyReservationStatus)}/>
            </span>
          </button>);
        })}
    </nav>);
}
export function JourneyCard({ journey, index, closeStations, eurostarMinutes, searchDate, onAdjustTrain = null, onEditTrainTime = null, onCheckSeatAvailability = null, adjusting = false, activeTrainAdjustment = null, focused = false, idPrefix = 'journey-card', expandedByDefault = false, saveAction = null, }) {
  useLanguage();
    const [copyStatus, setCopyStatus] = useState('idle');
    const first = journey.legs[0]?.start;
    const last = journey.legs.at(-1)?.end;
    const changes = journeyChangeCount(journey);
    const reservationFees = journeyReservationFees(journey);
    const issue = eurostarBufferIssue(journey, eurostarMinutes, closeStations);
    const checkedAvailability = journey.legs
        .filter((leg) => leg.type === 'TRAIN_TRAVEL')
        .map((leg) => leg.reservationAvailability?.status)
        .filter((status) => status !== undefined);
    const availabilitySummary = checkedAvailability.includes('SOLD_OUT')
        ? t("即時：兩種艙等均售罄")
        : checkedAvailability.includes('PARTIAL')
            ? t("即時：一種艙等有位")
            : checkedAvailability.includes('UNKNOWN')
                ? t("未能確認座位")
                : checkedAvailability.length
                    ? t("即時：兩種艙等均有位")
                    : '';
    const itineraryLegs = journey.legs
        .map((leg, legIndex) => ({ leg, legIndex }))
        .filter(({ leg }) => leg.type !== 'PLATFORM_CHANGE');
    async function copyForTripRecord() {
        setCopyStatus('copying');
        try {
            await copyText(`${JSON.stringify(journey, null, 2)}\n`);
            setCopyStatus('copied');
        }
        catch {
            setCopyStatus('failed');
        }
    }
    const copyLabel = copyStatus === 'copying'
        ? t("複製中…")
        : copyStatus === 'copied'
            ? t("已複製")
            : copyStatus === 'failed'
                ? t("重試複製")
                : t("複製路線資料");
    const copyDescription = copyStatus === 'copied'
        ? t("已複製路線及車站座標，可貼到文字匯入。")
        : copyStatus === 'failed'
            ? t("瀏覽器未允許複製，請重試或確認網站權限。")
            : t("複製包含列車詳情、訂位費用及車站座標的 JSON。");
    const openByDefault = focused || expandedByDefault || (expandedByDefault === undefined && index === 0);
    return (<details className={`journey-card ${focused ? 'focused-journey' : ''}`} id={`${idPrefix}-${index}`} open={openByDefault ? true : undefined}>
      <summary className="journey-summary">
        <span className="journey-number">{String(index + 1).padStart(2, '0')}</span>
        <span className="time-block"><strong><TimeWithDateChange value={journey.departure} searchDate={searchDate}/></strong><span>{stationName(first?.station ?? '')}</span></span>
        <span className="journey-line"><span>{formatDuration(journey.duration)}</span><i /><small>{changes} {changes === 1 ? t("次轉乘") : t("次轉乘")}</small></span>
        <span className="time-block align-right"><strong><TimeWithDateChange value={journey.arrival} searchDate={searchDate}/></strong><span>{stationName(last?.station ?? '')}</span></span>
        <span className="reservation-total">
          <span>{t("訂位費用")}</span>
          <ReservationFeePair second={reservationFees.second} first={reservationFees.first} compact unavailable={isOutsidePassNetwork(journey.journeyReservationStatus)}/>
          <small>{statusLabel(journey.journeyReservationStatus)}{availabilitySummary ? ` · ${availabilitySummary}` : ''}</small>
        </span>
        <span className="expand-button" aria-hidden="true">⌄</span>
      </summary>
      <div className="journey-detail">
        {issue > 0 && <div className="journey-warning"><strong>{t("Eurostar 轉乘緩衝不足")} {issue} {t("分鐘。")}</strong> {t("請選擇更早的接駁列車。")}</div>}
        <div className="itinerary-head" aria-hidden="true">
          <span>{t("類型")}</span><span>{t("列車")}</span><span>{t("出發")}</span><span>{t("時間")}</span><span /><span>{t("到達")}</span><span>{t("時間")}</span><span>{t("所需時間")}</span><span>{t("訂位")}</span><span />
        </div>
        <div className="itinerary-list">
          {itineraryLegs.map(({ leg, legIndex }) => (leg.type === 'CHKI'
            ? <CheckInRow leg={leg} searchDate={searchDate} key={leg.id || legIndex}/>
            : leg.type === 'SELF_TRANSFER'
              ? <SelfTransferRow leg={leg} searchDate={searchDate} key={leg.id || legIndex}/>
            : leg.type === 'TRAIN_TRAVEL'
                ? (<TrainLegRow leg={leg} searchDate={searchDate} key={leg.id || legIndex} onAdjust={onAdjustTrain ? () => onAdjustTrain(legIndex) : undefined} onEditTime={onEditTrainTime ? (endpoint, value) => onEditTrainTime(legIndex, endpoint, value) : undefined} onCheckSeatAvailability={onCheckSeatAvailability && canCheckSeatAvailability(leg)
                        ? () => onCheckSeatAvailability(legIndex)
                        : undefined} adjusting={adjusting} activeAdjustment={activeTrainAdjustment?.legIndex === legIndex ? activeTrainAdjustment.direction : null}/>)
                : <StationChangeRow leg={leg} closeStations={closeStations} searchDate={searchDate} key={leg.id || legIndex}/>))}
        </div>
        <div className="journey-card-actions">
          <span>
            <strong>{saveAction ? t("儲存或匯出此路線") : t("匯出此路線")}</strong>
            <small aria-live="polite">{copyDescription}</small>
          </span>
          <div className="journey-card-action-buttons">
            <button className="copy-action" type="button" onClick={copyForTripRecord} disabled={copyStatus === 'copying'}>{copyLabel}</button>
            {saveAction && <button type="button" onClick={saveAction.onClick} disabled={saveAction.disabled}>{t(saveAction.label)}</button>}
          </div>
        </div>
      </div>
    </details>);
}
