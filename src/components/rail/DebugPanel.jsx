import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import ResponsiveTaskSurface from '../design/ResponsiveTaskSurface';
import { stationCountry, stationName, timeOnly } from '../../lib/railPlanner/journey-planner.js';
import { JourneyCard } from './JourneyCard';
export function debugRequestDate(timestamp) {
    const date = timestamp.slice(0, 10);
    try {
        return new Intl.DateTimeFormat('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
        }).format(new Date(`${date}T00:00:00Z`));
    }
    catch {
        return date;
    }
}
export function debugRequestStatusLabel(status) {
    if (status === 'pending')
        return t("等待中");
    if (status === 'complete')
        return t("完成");
    if (status === 'http-error')
        return t("HTTP 錯誤");
    if (status === 'aborted')
        return t("已取消");
    return t("失敗");
}
export function debugTripDecisionLabel(decision) {
    if (decision === 'accepted')
        return t("已採用");
    if (decision === 'rejected')
        return t("未採用");
    return t("需要進一步最佳化");
}
export function DebugRequestTable({ requests, onOpen, }) {
  useLanguage();
    return (<section className="debug-panel" aria-labelledby="debug-panel-heading">
      <div className="debug-panel-header">
        <span>
          <p className="eyebrow">{t("除錯模式")}</p>
          <h3 id="debug-panel-heading">{t("Eurail API 請求")}</h3>
        </span>
        <strong>{requests.length} {requests.length === 1 ? t("筆請求") : t("筆請求")}</strong>
      </div>
      {requests.length ? (<div className="debug-table-wrap">
          <table className="debug-table">
            <thead>
              <tr><th scope="col">#</th><th scope="col">{t("出發")}</th><th scope="col">{t("途經")}</th><th scope="col">{t("到達")}</th><th scope="col">{t("搜尋時間")}</th><th scope="col">{t("模式")}</th><th scope="col">{t("原因")}</th><th scope="col">{t("狀態")}</th><th scope="col">{t("所需時間")}</th><th scope="col"><span className="sr-only">{t("詳情")}</span></th></tr>
            </thead>
            <tbody>
              {requests.map((request, index) => (<tr className="debug-request-row" key={request.id} onClick={() => onOpen(request.id)}>
                  <td>{index + 1}</td>
                  <td className="debug-station"><strong>{stationName(request.origin)}</strong><small>{stationCountry(request.origin)}</small></td>
                  <td className="debug-station debug-via">{request.via ? <><strong>{stationName(request.via)}</strong><small>{stationCountry(request.via)}</small></> : <span>—</span>}</td>
                  <td className="debug-station"><strong>{stationName(request.destination)}</strong><small>{stationCountry(request.destination)}</small></td>
                  <td className="debug-query-time"><strong>{timeOnly(request.timestamp)}</strong><small>{debugRequestDate(request.timestamp)}</small></td>
                  <td><span className="debug-mode">{request.arrival ? t("此時間前到達") : t("此時間後出發")}</span></td>
                  <td className="debug-request-reason">{request.reason}</td>
                  <td><span className={`debug-status ${request.status}`}>{debugRequestStatusLabel(request.status)}{request.statusCode ? ` ${request.statusCode}` : ''}</span></td>
                  <td>{typeof request.durationMs === 'number' ? `${request.durationMs} ms` : '—'}</td>
                  <td><button className="debug-view-button" type="button" onClick={(event) => { event.stopPropagation(); onOpen(request.id); }}>{t("檢視")} <span aria-hidden="true">→</span></button></td>
                </tr>))}
            </tbody>
          </table>
        </div>) : (<p className="debug-empty">{t("等待第一筆時刻表請求…")}</p>)}
    </section>);
}
export function DebugRequestModal({ request, closeStations, eurostarMinutes, onClose, }) {
  useLanguage();
    const trips = request.journeys ?? [];
    return (<ResponsiveTaskSurface title={t("時刻表請求詳情")} description={t("Eurail API 除錯資料")} onClose={onClose} size="wide" className="rail-planner-page" bodyClassName="p-0">
        <div className="debug-request-summary">
          <span><small>{t("出發")}</small><strong>{stationName(request.origin)}</strong><em>{stationCountry(request.origin)}</em></span>
          <span><small>{t("途經")}</small><strong>{request.via ? stationName(request.via) : t("沒有途經站")}</strong><em>{request.via ? stationCountry(request.via) : t("直接 API 查詢")}</em></span>
          <span><small>{t("到達")}</small><strong>{stationName(request.destination)}</strong><em>{stationCountry(request.destination)}</em></span>
          <span><small>{request.arrival ? t("此時間前到達") : t("此時間後出發")}</small><strong>{timeOnly(request.timestamp)}</strong><em>{debugRequestDate(request.timestamp)}</em></span>
        </div>

        <div className="debug-request-purpose"><small>{t("請求原因")}</small><p>{request.reason}</p></div>

        <div className="debug-request-result-bar">
          <span className={`debug-status ${request.status}`}>{debugRequestStatusLabel(request.status)}{request.statusCode ? ` ${request.statusCode}` : ''}</span>
          <span>{trips.length} {trips.length === 1 ? 'trip' : 'trips'} returned</span>
          <span>{typeof request.durationMs === 'number' ? `${request.durationMs} ms` : t("請求進行中")}</span>
        </div>

        <div className="debug-request-modal-body" aria-busy={request.status === 'pending'}>
          {request.status === 'pending' ? (<div className="journey-skeletons" aria-label={t("正在載入 API 路線")}><div className="journey-skeleton"><span /><span /><span /><span /></div></div>) : trips.length ? (<div className="debug-trip-list">
              {trips.map((journey, index) => {
                const assessment = request.tripAssessments?.[index] ?? {
                    decision: 'needs-optimization',
                    reasons: ['等待路線搜尋評估此結果。'],
                    finalTripNumbers: [],
                };
                return (<section className="debug-trip-record" key={journey.id || `${journey.departure}-${journey.arrival}-${index}`}>
                    <div className="debug-trip-assessment">
                      <span className={`debug-trip-decision ${assessment.decision}`}>{debugTripDecisionLabel(assessment.decision)}</span>
                      <span className="debug-trip-assessment-copy">
                        <strong>{t("API 路線")} {index + 1}{assessment.finalTripNumbers.length ? ` → Final ${assessment.finalTripNumbers.map((number) => `#${number}`).join(', ')}` : ''}</strong>
                        <ul>{assessment.reasons.map((reason, reasonIndex) => <li key={`${reason}-${reasonIndex}`}>{reason}</li>)}</ul>
                      </span>
                    </div>
                    <JourneyCard journey={journey} index={index} closeStations={closeStations} eurostarMinutes={eurostarMinutes} searchDate={request.timestamp.slice(0, 10)} idPrefix={`debug-request-${request.id}-journey`} expandedByDefault/>
                  </section>);
            })}
            </div>) : (<div className="debug-request-empty">
              <strong>{t("沒有返回路線")}</strong>
              <p>{request.errorMessage || t("API 已完成查詢，但沒有符合條件的路線。")}</p>
            </div>)}
        </div>
    </ResponsiveTaskSurface>);
}
