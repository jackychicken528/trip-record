import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { reservationFeeText } from '../../lib/railPlanner/journey-planner.js';
export function ReservationFeePair({ second, first, compact = false, unavailable = false, }) {
  useLanguage();
    if (unavailable) {
        return (<span className={`reservation-fees unavailable${compact ? ' compact' : ''}`} aria-label={t("通行證不適用的訂位費用")}>
        <span className="reservation-fee unavailable-fee"><strong>{t("通行證不適用")}</strong></span>
      </span>);
    }
    return (<span className={`reservation-fees${compact ? ' compact' : ''}`} aria-label={t("二等 {0}; 一等 {1}", { 0: reservationFeeText(second), 1: reservationFeeText(first) })}>
      <span className="reservation-fee second-class"><small>{t("二等")}</small><strong>{reservationFeeText(second)}</strong></span>
      <span className="reservation-fee first-class"><small>{t("一等")}</small><strong>{reservationFeeText(first)}</strong></span>
    </span>);
}
