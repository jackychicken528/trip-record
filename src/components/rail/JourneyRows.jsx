import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import ResponsiveTaskSurface from '../design/ResponsiveTaskSurface';
import { useId, useState } from 'react';
import { closeTransferEstimate, durationInMinutes, formatDuration, isEurostar, isReservationActionable, isOutsidePassNetwork, journeyKey, legReservationFee, reservationSiteUrlForLeg, shiftWallClock, stationName, statusClass, statusLabel, stopTime, trainBadgeClass, trainLegs, trainName, trainTypeLabel, } from '../../lib/railPlanner/journey-planner.js';
import { FACILITY_LABELS } from '../../lib/railPlanner/constants.js';
import { ReservationFeePair } from './ReservationFees';
import { TimeWithDateChange } from './TimeWithDateChange';
function SeatClassAvailability({ label, available, }) {
  useLanguage();
    const state = available === true ? 'available' : available === false ? 'sold-out' : 'unknown';
    const stateLabel = available === true ? t("有位") : available === false ? t("售罄") : t("未能確認");
    const icon = available === true ? '✓' : available === false ? '×' : '?';
    return (<div className={`seat-class-card ${state}`} aria-label={`${t(label)}: ${stateLabel}`}>
      <span className="seat-class-label">{t(label)}</span>
      <strong className="seat-class-state"><i aria-hidden="true">{icon}</i>{stateLabel}</strong>
    </div>);
}
export function TrainLegRow({ leg, searchDate, onAdjust, onEditTime, onCheckSeatAvailability, adjusting, activeAdjustment, }) {
  useLanguage();
    const [checkingAvailability, setCheckingAvailability] = useState(false);
    const timeInputId = useId();
    const [timeEditor, setTimeEditor] = useState(null);
    const [timeDraft, setTimeDraft] = useState('');
    const stops = leg.stops?.stops ?? [];
    const facilities = (leg.facilities ?? []).map((code) => FACILITY_LABELS[code]).filter(Boolean);
    const reservationStatus = leg.legReservationStatus ?? 'NO_RESERVATION';
    const outsidePassNetwork = isOutsidePassNetwork(reservationStatus);
    const pass = leg._pass;
    const separateTicket = pass?.status === 'separate-ticket';
    const passCheck = leg._source !== 'transitous' || separateTicket
        ? ''
        : leg._eurailCheck === 'matched'
            ? t("已與 Eurail 時刻表核對訂位及通行證資料。")
            : leg._eurailCheck === 'unlisted' && pass?.status === 'covered'
                ? t("Eurail 時刻表列出同一路段的其他班次，但沒有此班次，通行證可能不適用。")
            : leg._eurailCheck
                ? t("Eurail 時刻表找不到此班次，訂位及通行證資料按營運商及國家推斷。")
                : t("正在向 Eurail 時刻表核對訂位及通行證資料…");
    const secondReservationFee = legReservationFee(leg, 'SECOND_CLASS');
    const firstReservationFee = legReservationFee(leg, 'FIRST_CLASS');
    const warnings = leg.bookingInformation?.warningLabels ?? [];
    const availability = leg.reservationAvailability;
    const availabilityTitle = availability?.status === 'AVAILABLE'
        ? t("兩種艙等均有位")
        : availability?.status === 'PARTIAL'
            ? t("一種艙等有位")
            : availability?.status === 'SOLD_OUT'
                ? t("兩種艙等均售罄")
                : availability?.status === 'UNKNOWN'
                    ? t("未能確認座位")
                    : '';
    const availabilityDetail = availability?.status === 'AVAILABLE'
        ? t("Eurail 回報 1 位旅客的一等及二等通行證座位均有位。")
        : availability?.status === 'PARTIAL'
            ? t("Eurail 回報 1 位旅客僅有一種艙等的通行證座位。")
            : availability?.status === 'SOLD_OUT'
                ? t("沒有可用訂位座位，兩種艙等均視為售罄。")
                : availability?.status === 'UNKNOWN'
                    ? t("訂位系統未能確認座位，仍顯示時刻表的參考訂位費。")
                    : '';
    const availabilityActionLabel = checkingAvailability
        ? t("查詢座位中…")
        : availability?.status === 'UNKNOWN'
            ? t("重試即時查詢")
            : availability
                ? t("更新座位狀況")
                : t("查詢即時座位");
    async function checkAvailability() {
        if (!onCheckSeatAvailability || checkingAvailability)
            return;
        setCheckingAvailability(true);
        try {
            await onCheckSeatAvailability();
        }
        finally {
            setCheckingAvailability(false);
        }
    }
    function openTimeEditor(endpoint) {
        setTimeDraft((endpoint === 'departure' ? leg.start.dateTimeInISO : leg.end.dateTimeInISO).slice(0, 16));
        setTimeEditor(endpoint);
    }
    async function submitTimeEdit(event) {
        event.preventDefault();
        if (!timeEditor || !onEditTime || adjusting)
            return;
        if (await onEditTime(timeEditor, timeDraft))
            setTimeEditor(null);
    }
    return (<details className="train-leg">
      <summary className="leg-summary-grid">
        <span className={`train-badge ${trainBadgeClass(leg)}`}>{trainTypeLabel(leg)}</span>
        <span className="train-name"><strong>{trainName(leg)}</strong><small>{leg.transport?.operatorName ?? leg.transport?.type ?? t("列車服務")}{leg._manualTime ? t(" · 時間已手動修改") : ''}</small></span>
        <span className="mobile-leg-route"><strong><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong> {stationName(leg.start.station)} <i aria-hidden="true">→</i> <strong><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong> {stationName(leg.end.station)}</span>
        <span className="leg-station">{stationName(leg.start.station)}</span>
        <strong className="leg-time"><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong>
        <span className="leg-arrow" aria-hidden="true"><i /></span>
        <span className="leg-station">{stationName(leg.end.station)}</span>
        <strong className="leg-time"><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong>
        <span className="leg-duration">{formatDuration(leg.duration)}</span>
        <span className={`reservation-status ${separateTicket ? 'separate-ticket' : statusClass(reservationStatus)}`}>{separateTicket ? t("需另購車票") : statusLabel(reservationStatus)}</span>
        <span className="row-chevron" aria-hidden="true">⌄</span>
      </summary>
      <div className="leg-detail-grid">
        {(onAdjust || onEditTime) && (<div className="train-adjust-bar">
            <span><strong>{t("調整此列車")}</strong><small>{t("修改時間或選擇替代班次，受影響的連接將重新搜尋。")}</small></span>
            <div className="train-adjust-actions">
              {onEditTime && <button type="button" disabled={adjusting} onClick={() => openTimeEditor('departure')} aria-label={t("修改出發時間 ：{0}", { 0: trainName(leg) })}>{t("修改出發時間")}</button>}
              {onEditTime && <button type="button" disabled={adjusting} onClick={() => openTimeEditor('arrival')} aria-label={t("修改到達時間 ：{0}", { 0: trainName(leg) })}>{t("修改到達時間")}</button>}
              {onAdjust && <button type="button" disabled={adjusting} onClick={onAdjust} aria-label={t("為 {0} 選擇替代列車", { 0: trainName(leg) })}>
                {activeAdjustment ? t("更新中…") : t("較早／較晚列車")} <span aria-hidden="true">→</span>
              </button>}
            </div>
          </div>)}
        {timeEditor && onEditTime && (<form className="train-time-editor" onSubmit={submitTimeEdit}>
            <label htmlFor={timeInputId}>
              <strong>{timeEditor === 'departure' ? t("出發") : t("到達")} {t("日期與時間")}</strong>
              <small>{t("車站當地時間；實際班次請向營運商確認。")}</small>
            </label>
            <input id={timeInputId} type="datetime-local" step="60" required value={timeDraft} onChange={(event) => setTimeDraft(event.target.value)} disabled={adjusting}/>
            <div className="train-time-editor-actions">
              <button type="button" onClick={() => setTimeEditor(null)} disabled={adjusting}>{t("取消")}</button>
              <button type="submit" disabled={adjusting}>{adjusting ? t("更新中…") : t("更新時間")}</button>
            </div>
          </form>)}
        <section className="detail-section stops-section">
          <h4>{t("停靠站")}</h4>
          <ol className="stop-list">
            <li><span /><strong>{stationName(leg.start.station)}</strong><time><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></time></li>
            {stops.map((stop, index) => (<li key={`${stop.stationId ?? stop.station}-${index}`}><span /><strong>{stationName(stop.station)}</strong><time>{stopTime(stop)}</time></li>))}
            <li><span /><strong>{stationName(leg.end.station)}</strong><time><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></time></li>
          </ol>
        </section>
        <section className="detail-section">
          <h4>{t("車內設施")}</h4>
          {facilities.length ? <div className="facility-list">{facilities.map((facility) => <span key={facility}>{facility}</span>)}</div> : <p>{t("此列車未提供資料。")}</p>}
        </section>
        <section className="detail-section reservation-detail">
          <h4>{t("訂位費用")}</h4>
          <p className="reservation-status-line">
            <strong>{separateTicket ? t("需另購車票") : outsidePassNetwork ? t("通行證不適用") : statusLabel(reservationStatus)}</strong>
            {reservationStatus !== 'NO_RESERVATION' && (<ReservationFeePair second={secondReservationFee} first={firstReservationFee} compact unavailable={outsidePassNetwork}/>)}
          </p>
          {onCheckSeatAvailability && (<button className="seat-availability-action" type="button" disabled={checkingAvailability} onClick={checkAvailability}>{availabilityActionLabel}</button>)}
          {availability && (<div className={`seat-availability ${availability.status.toLowerCase().replace('_', '-')}`} aria-live="polite">
              <div className="seat-availability-head">
                <span aria-hidden="true">{availability.status === 'AVAILABLE' ? '✓' : availability.status === 'PARTIAL' ? '!' : availability.status === 'SOLD_OUT' ? '×' : '?'}</span>
                <div><strong>{availabilityTitle}</strong><small>{availabilityDetail}</small></div>
              </div>
              <div className="seat-class-grid">
                <SeatClassAvailability label={t("二等")} available={availability.secondClass}/>
                <SeatClassAvailability label={t("一等")} available={availability.firstClass}/>
              </div>
            </div>)}
          {outsidePassNetwork && <small className="warning-copy">{t("此服務不適用 Eurail Pass，請另行購票。")}</small>}
          {pass?.reason && <small className={separateTicket ? '' : 'warning-copy'}>{t(pass.reason, { 0: pass.country ?? '' })}</small>}
          {passCheck && <small className={leg._eurailCheck === 'unlisted' && pass?.status === 'covered' ? 'warning-copy' : 'pass-check-note'}>{passCheck}</small>}
          {leg.bookingInformation?.advanceBookingDuration && <small>{t("最早可提前")} {leg.bookingInformation.advanceBookingDuration} {t("天訂位。")}</small>}
          {warnings.slice(0, 1).map((warning, index) => <small className="warning-copy" key={`${warning.label}-${index}`}>{warning.title ?? warning.description}</small>)}
          {isReservationActionable(leg) && (<a className="reservation-action" href={reservationSiteUrlForLeg(leg)} target="_blank" rel="noopener noreferrer">
              {t("預訂座位")} <span aria-hidden="true">↗</span>
            </a>)}
        </section>
      </div>
    </details>);
}
export function TrainChoiceRow({ journey = null, train, label, current = false, eurostarMinutes, searchDate, onSelect = null, }) {
  useLanguage();
    const checkInTimestamp = isEurostar(train)
        ? shiftWallClock(train.start.dateTimeInISO, -eurostarMinutes)
        : null;
    const content = (<>
      <span className={`train-choice-kind ${current ? 'current' : ''}`}>{t(label)}</span>
      <span className="train-choice-service"><strong>{trainName(train)}</strong><small>{formatDuration(train.duration)}{checkInTimestamp ? <> {t("· 報到截止")} <TimeWithDateChange value={checkInTimestamp} searchDate={searchDate} showNegativeDateChange/></> : null}</small></span>
      <span className="train-choice-time departure"><small>{t("出發")}</small><strong><TimeWithDateChange value={train.start.dateTimeInISO} searchDate={searchDate} showNegativeDateChange/></strong></span>
      <span className="train-choice-arrow" aria-hidden="true">→</span>
      <span className="train-choice-time arrival"><small>{t("到達")}</small><strong><TimeWithDateChange value={train.end.dateTimeInISO} searchDate={searchDate} showNegativeDateChange/></strong></span>
      {!current && <span className="train-choice-select">{t("選擇")}</span>}
    </>);
    if (current || !journey || !onSelect)
        return <div className="train-choice-row is-current">{content}</div>;
    return <button className="train-choice-row" type="button" onClick={() => onSelect(journey)}>{content}</button>;
}
export function TrainPickerModal({ picker, eurostarMinutes, searchDate, onClose, onSelect, }) {
  useLanguage();
    return (<ResponsiveTaskSurface title={t("較早／較晚列車")} description={t("每個方向最多 5 班直達列車")} onClose={onClose} size="wide" className="rail-planner-page" bodyClassName="p-0">
        <p className="train-picker-route">{stationName(picker.originalTrain.start.station)} <span aria-hidden="true">→</span> {stationName(picker.originalTrain.end.station)}</p>

        {picker.error && <div className="train-picker-error"><span aria-hidden="true">!</span>{picker.error}</div>}

        <div className="train-choice-list" aria-busy={picker.loading}>
          <div className="train-choice-group-label"><span>{t("較早")}</span><small>{t("最多 5 班")}</small></div>
          {picker.loading ? Array.from({ length: 5 }, (_, index) => <div className="train-choice-skeleton" key={`earlier-${index}`}/>) : (picker.earlier.length
            ? [...picker.earlier].reverse().map((journey) => {
                const train = trainLegs(journey)[0];
                return <TrainChoiceRow key={train.id || journeyKey(journey)} journey={journey} train={train} label={t("較早")} eurostarMinutes={eurostarMinutes} searchDate={searchDate} onSelect={(choice) => onSelect(choice, 'earlier')}/>;
            })
            : <p className="train-choice-empty">{t("找不到較早的直達列車。")}</p>)}

          <TrainChoiceRow train={picker.originalTrain} label={t("目前")} current eurostarMinutes={eurostarMinutes} searchDate={searchDate}/>

          <div className="train-choice-group-label"><span>{t("較晚")}</span><small>{t("最多 5 班")}</small></div>
          {picker.loading ? Array.from({ length: 5 }, (_, index) => <div className="train-choice-skeleton" key={`later-${index}`}/>) : (picker.later.length
            ? picker.later.map((journey) => {
                const train = trainLegs(journey)[0];
                return <TrainChoiceRow key={train.id || journeyKey(journey)} journey={journey} train={train} label={t("較晚")} eurostarMinutes={eurostarMinutes} searchDate={searchDate} onSelect={(choice) => onSelect(choice, 'later')}/>;
            })
            : <p className="train-choice-empty">{t("找不到較晚的直達列車。")}</p>)}
        </div>
        <footer className="train-picker-foot">{t("選擇班次後將重建受時間影響的連接，儲存前可預覽完整路線。")}</footer>
    </ResponsiveTaskSurface>);
}
export function StationChangeRow({ leg, closeStations, searchDate, }) {
  useLanguage();
    // Transitous walks are routed footpaths, not Eurail transfer allowances.
    const routedWalk = leg._source === 'transitous';
    const close = routedWalk ? null : closeTransferEstimate(leg, closeStations);
    const isPublic = leg.type.includes('PUBLIC_TRANSPORT') && !close;
    const actualMinutes = durationInMinutes(leg.duration);
    const label = routedWalk || close ? t("車站之間步行") : isPublic ? t("站內轉乘") : t("轉換車站");
    const detail = routedWalk
        ? `${t("步行 {0} 分鐘", { 0: actualMinutes })}${typeof leg.distanceMeters === 'number' ? ` · ${(leg.distanceMeters / 1000).toFixed(1)} km` : ''}`
        : close
        ? `${close.minutes} min walk estimate · ${actualMinutes} min allowed · ${close.distance.toFixed(1)} km`
        : isPublic
            ? `${formatDuration(leg.duration)} by local public transport${leg._transferRetimed ? t(" · 估算時間") : ''}`
            : `${formatDuration(leg.duration)} transfer`;
    const badge = routedWalk || close ? 'WALK' : isPublic ? 'LOCAL' : 'XFER';
    return (<div className={`leg-summary-grid station-change-row ${isPublic ? 'public-transfer' : ''}`}>
      <span className={`train-badge transfer-badge ${routedWalk || close ? 'walk-badge' : ''}`}>{badge}</span>
      <span className="train-name"><strong>{t(label)}</strong><small>{detail}</small></span>
      <span className="mobile-leg-route"><strong><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong> {stationName(leg.start.station)} <i aria-hidden="true">→</i> <strong><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong> {stationName(leg.end.station)}</span>
      <span className="leg-station">{stationName(leg.start.station)}</span>
      <strong className="leg-time"><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong>
      <span className="leg-arrow" aria-hidden="true"><i /></span>
      <span className="leg-station">{stationName(leg.end.station)}</span>
      <strong className="leg-time"><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong>
      <span className="leg-duration">{close ? `${close.minutes}m walk` : formatDuration(leg.duration)}</span>
      <span className={`transfer-kind ${isPublic ? 'public' : routedWalk || close ? 'walk' : ''}`}>{isPublic ? t("市內公共交通") : routedWalk || close ? 'Walk' : 'Transfer'}</span>
      <span className="row-spacer" aria-hidden="true"/>
    </div>);
}
export function CheckInRow({ leg, searchDate }) {
  useLanguage();
    return (<div className="leg-summary-grid station-change-row checkin-row">
      <span className="train-badge checkin-badge">CHECK</span>
      <span className="train-name"><strong>{t("Eurostar 報到")}</strong><small>{t("登車前的邊境及行李檢查")}</small></span>
      <span className="mobile-leg-route"><strong><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong> {t("開始報到")} <i aria-hidden="true">→</i> <strong><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong> {t("列車出發")}</span>
      <span className="leg-station">{t("報到截止")}</span>
      <strong className="leg-time"><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong>
      <span className="leg-arrow" aria-hidden="true"><i /></span>
      <span className="leg-station">{t("列車出發")}</span>
      <strong className="leg-time"><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong>
      <span className="leg-duration">{formatDuration(leg.duration)}</span>
      <span className="transfer-kind checkin">Check-in</span>
      <span className="row-spacer" aria-hidden="true"/>
    </div>);
}
export function SelfTransferRow({ leg, searchDate }) {
  useLanguage();
    const plan = leg._selfTransfer ?? {};
    const detail = plan.departureTime
        ? t("自行前往，{0} 起接續列車", { 0: plan.departureTime })
        : t("自行前往，預留 {0} 分鐘", { 0: plan.minutes ?? 0 });
    return (<div className="leg-summary-grid station-change-row self-transfer-row">
      <span className="train-badge self-transfer-badge">OWN</span>
      <span className="train-name"><strong>{t("自行安排交通")}</strong><small>{detail}</small></span>
      <span className="mobile-leg-route"><strong><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong> {stationName(leg.start.station)} <i aria-hidden="true">→</i> <strong><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong> {stationName(leg.end.station)}</span>
      <span className="leg-station">{stationName(leg.start.station)}</span>
      <strong className="leg-time"><TimeWithDateChange value={leg.start.dateTimeInISO} searchDate={searchDate}/></strong>
      <span className="leg-arrow" aria-hidden="true"><i /></span>
      <span className="leg-station">{stationName(leg.end.station)}</span>
      <strong className="leg-time"><TimeWithDateChange value={leg.end.dateTimeInISO} searchDate={searchDate}/></strong>
      <span className="leg-duration">{formatDuration(leg.duration)}</span>
      <span className="transfer-kind self-transfer">{t("自行安排")}</span>
      <span className="row-spacer" aria-hidden="true"/>
    </div>);
}
