// @ts-nocheck
import db from '@/api/localDb';
import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Clock3,
  Compass,
  Globe2,
  MapPin,
  Route,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import CountryFlag from '../components/dashboard/CountryFlag';
import VisitedCountryMap from '../components/dashboard/VisitedCountryMap';
import CategoryIcon from '../components/CategoryIcon';
import LoadingState from '../components/design/LoadingState';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  buildDashboardStats,
  buildTransportHighlights,
} from '../lib/dashboardStats';
import { getCountryName } from '../lib/countryLabels';
import {
  DASHBOARD_TIME_METRICS,
  getDashboardTimeMetric,
} from '../lib/dashboardTimeMetrics';
import { convertTripFares } from '../lib/fareStats';
import { getTransportTypes, getTripTransportType } from '../lib/tripHelpers';
import './Dashboard.css';

const CONTINENT_LABELS = {
  Asia: '亞洲',
  Europe: '歐洲',
  'North America': '北美洲',
  'South America': '南美洲',
  Africa: '非洲',
  Oceania: '大洋洲',
};
const TYPE_COLORS = [
  '#238eaa',
  '#3c78dd',
  '#8173da',
  '#d99639',
  '#4b9d81',
  '#cc7090',
  '#8a939f',
  '#a89778',
  '#899bca',
];
const number = (value) => Math.round(value || 0).toLocaleString('zh-Hant');
const km = (value) => `${number(value)} km`;
const money = (value, currency) =>
  `${currency} ${Number(value || 0).toLocaleString('zh-Hant', { maximumFractionDigits: 2 })}`;
const duration = (value) => {
  const minutes = Math.round(value || 0);
  return `${Math.floor(minutes / 60).toLocaleString('zh-Hant')} 小時 ${minutes % 60} 分`;
};
const dateLabel = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : `${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};
const compact = (value) =>
  Math.abs(value) >= 1000
    ? `${Number((value / 1000).toFixed(1))}k`
    : number(value);
const tooltipStyle = {
  background: 'rgb(var(--app-elevated))',
  border: '1px solid rgb(var(--app-separator) / .4)',
  borderRadius: 12,
  color: 'rgb(var(--app-fg))',
  fontSize: 13,
};
const axisStyle = { fill: 'rgb(var(--app-secondary))', fontSize: 11 };

function Section({
  title,
  eyebrow,
  icon: Icon,
  children,
  className = '',
  action,
}) {
  return (
    <section className={`passport-section ${className}`}>
      <header className="passport-section-heading">
        <div>
          <p className="passport-eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
        {action ||
          (Icon && (
            <span className="passport-section-icon">
              <Icon size={20} aria-hidden="true" />
            </span>
          ))}
      </header>
      {children}
    </section>
  );
}

function Segments({ label, value, onChange, options }) {
  return (
    <div className="passport-segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Empty({ children = '此期間尚無資料' }) {
  return <p className="passport-empty">{children}</p>;
}

function Metric({ label, value, detail }) {
  return (
    <div className="passport-metric">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {detail && <p>{detail}</p>}
    </div>
  );
}

function Ranking({
  rows,
  label,
  valueKey = 'count',
  formatValue = number,
  renderIcon,
  renderMeta,
  initialLimit = 5,
}) {
  const [expanded, setExpanded] = useState(false);
  const max = Math.max(...rows.map((row) => row[valueKey]), 1);
  if (!rows.length) return <Empty />;
  return (
    <div className="passport-ranking">
      <ol aria-label={label}>
        {(expanded ? rows : rows.slice(0, initialLimit)).map((row, index) => (
          <li
            key={`${row.country || row.mainCategoryId || row.route || row.name}-${index}`}
          >
            {renderIcon && (
              <span className="passport-ranking-icon">{renderIcon(row)}</span>
            )}
            <div className="passport-ranking-body">
              <div className="passport-ranking-line">
                <span>{row.label || row.name || row.route}</span>
                <strong>{formatValue(row[valueKey])}</strong>
              </div>
              {renderMeta && (
                <p className="passport-ranking-meta">{renderMeta(row)}</p>
              )}
              <div className="passport-rank-track" aria-hidden="true">
                <span
                  style={{
                    width: `${Math.max(1, (row[valueKey] / max) * 100)}%`,
                    background: row.color,
                  }}
                />
              </div>
            </div>
          </li>
        ))}
      </ol>
      {rows.length > initialLimit && (
        <button
          className="passport-more"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? '收起' : `查看全部 ${rows.length} 項`}
          <ChevronDown
            size={15}
            className={expanded ? 'rotate-180' : ''}
            aria-hidden="true"
          />
        </button>
      )}
    </div>
  );
}

function TransportTypeSelect({ label, value, onChange, types }) {
  return (
    <div className="passport-type-filter">
      <span>統計類型</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          aria-label={label}
          className="passport-type-select h-11 md:h-11 text-[13px] md:text-[13px]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部交通類型</SelectItem>
          {types.map((type) => (
            <SelectItem key={type.id} value={type.id}>
              {type.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function TripRecord({ label, trip, time = false }) {
  return (
    <div className="passport-flight-record">
      <p className="passport-note">{label}</p>
      {trip ? (
        <div className="flex items-center gap-3">
          <span className="passport-record-icon">
            <CategoryIcon icon={trip.icon} className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold break-words">
              {trip.route || trip.serviceName}
            </p>
            <p className="passport-note">
              {trip.mainCategoryName} · {trip.serviceName} ·{' '}
              {String(trip.date).slice(0, 10)}
            </p>
          </div>
          <strong className="text-right text-[17px] tabular-nums">
            {time ? duration(trip.minutes) : km(trip.km)}
          </strong>
        </div>
      ) : (
        <p className="passport-note mt-2">尚無紀錄</p>
      )}
    </div>
  );
}

export default function Dashboard() {
  const [trips, setTrips] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retrySignal, setRetrySignal] = useState(0);
  const [fareStats, setFareStats] = useState(null);
  const [fareLoading, setFareLoading] = useState(true);
  const [fareError, setFareError] = useState('');
  const [fareRetry, setFareRetry] = useState(0);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [customPeriod, setCustomPeriod] = useState(false);
  const [timeScale, setTimeScale] = useState('month');
  const [timeMetric, setTimeMetric] = useState('count');
  const [routeMetric, setRouteMetric] = useState('count');
  const [placeType, setPlaceType] = useState('all');
  const [timeType, setTimeType] = useState('all');
  const [distanceType, setDistanceType] = useState('all');
  const today = format(new Date(), 'yyyy-MM-dd');
  const periodError =
    dateFrom > today || dateTo > today
      ? '請選擇今天或以前的日期。'
      : dateFrom && dateTo && dateFrom > dateTo
        ? '結束日期不能早於開始日期。'
        : '';

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const [rows, preferences] = await Promise.all([
          db.entities.Trip.list('-date'),
          db.entities.TripSettings.list('-created_date', 1),
        ]);
        if (!cancelled) {
          setTrips(rows);
          setSettings(preferences[0] || null);
        }
      } catch (error) {
        if (!cancelled) setLoadError(error.message || '資料載入失敗');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [retrySignal]);

  const stats = useMemo(
    () =>
      buildDashboardStats(periodError ? [] : trips, {
        today,
        dateFrom,
        dateTo,
        settings,
      }),
    [trips, today, dateFrom, dateTo, periodError, settings],
  );
  const baseCurrency = settings?.base_currency || 'JPY';
  const timeHighlights = useMemo(
    () =>
      buildTransportHighlights(stats.trips, {
        mainCategoryId: timeType,
        settings,
      }),
    [stats.trips, timeType, settings],
  );
  const distanceHighlights = useMemo(
    () =>
      buildTransportHighlights(stats.trips, {
        mainCategoryId: distanceType,
        settings,
      }),
    [stats.trips, distanceType, settings],
  );
  const transportTypes = useMemo(() => {
    const types = getTransportTypes(settings).filter(
      (type) => !['main-hotel', 'main-attraction'].includes(type.id),
    );
    for (const row of stats.categoryData) {
      if (
        !['main-hotel', 'main-attraction'].includes(row.mainCategoryId) &&
        !types.some((type) => type.id === row.mainCategoryId)
      ) {
        types.push({ id: row.mainCategoryId, name: row.name });
      }
    }
    return types;
  }, [settings, stats.categoryData]);
  const years = useMemo(
    () =>
      [
        ...new Set(
          trips
            .filter((trip) => !trip.trashed_at && String(trip.date) <= today)
            .map((trip) => String(trip.date).slice(0, 4))
            .filter((year) => /^\d{4}$/.test(year)),
        ),
      ]
        .sort()
        .reverse(),
    [trips, today],
  );

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    setFareLoading(true);
    setFareStats(null);
    setFareError('');
    convertTripFares(stats.trips, baseCurrency, {
      getCategory: (trip) =>
        trip._dashboardMain?.name ||
        getTripTransportType(trip, settings).main.name,
    })
      .then((result) => {
        if (!cancelled) setFareStats(result);
      })
      .catch(() => {
        if (!cancelled) setFareError('暫時無法換算花費，請稍後再試。');
      })
      .finally(() => {
        if (!cancelled) setFareLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stats.trips, baseCurrency, loading, fareRetry, settings]);

  if (loading) return <LoadingState label="正在整理你的旅行護照…" />;
  if (loadError)
    return (
      <div className="app-page p-6">
        <div className="app-surface mx-auto max-w-xl p-8 text-center">
          <h1 className="text-2xl font-bold">無法載入統計資料</h1>
          <p className="my-4 text-app-secondary">{loadError}</p>
          <Button onClick={() => setRetrySignal((value) => value + 1)}>
            重新載入
          </Button>
        </div>
      </div>
    );

  const selectedYear =
    !customPeriod && dateFrom && dateTo ? dateFrom.slice(0, 4) : '';
  const periodLabel =
    dateFrom || dateTo
      ? `${dateFrom || '最早紀錄'} — ${dateTo || today}`
      : '全部旅程';
  const categories = stats.categoryData.map((row, index) => ({
    ...row,
    color: TYPE_COLORS[index % TYPE_COLORS.length],
  }));
  const timeData =
    timeScale === 'year'
      ? stats.yearlyData
      : timeScale === 'weekday'
        ? stats.weekdayData
        : stats.monthlyData;
  const timeKey =
    timeScale === 'year' ? 'year' : timeScale === 'weekday' ? 'day' : 'month';
  const metric = getDashboardTimeMetric(timeMetric);
  const formatMetric = (value) =>
    timeMetric === 'km'
      ? km(value)
      : timeMetric === 'hours'
        ? `${Number(Number(value).toFixed(1)).toLocaleString()} 小時`
        : `${number(value)} 筆`;
  const hasFareTotal =
    fareStats &&
    (fareStats.includedCount > 0 || !fareStats.conversionFailedCount);
  const countries = stats.countryRankings.map((row) => ({
    ...row,
    label: getCountryName(row.country),
  }));
  const places = stats.topPlaces.filter(
    (row) => placeType === 'all' || row.type === placeType,
  );
  const cumulativeData = stats.cumulativeDistance.filter(
    (row) => row.timestamp !== null,
  );
  const chooseYear = (year) => {
    setCustomPeriod(false);
    setDateFrom(year ? `${year}-01-01` : '');
    setDateTo(
      year ? (year === today.slice(0, 4) ? today : `${year}-12-31`) : '',
    );
  };

  return (
    <div className="app-page app-scrollbar passport-page">
      <div className="passport-container">
        <header className="passport-header">
          <div>
            <p className="passport-eyebrow">TRIP RECORD · 你的旅行足跡</p>
            <h1>
              旅行護照
              <span className="passport-title-dot" />
            </h1>
            <p className="passport-note">每一段旅程，都值得被記住。</p>
          </div>
          <div className="passport-header-badge">
            <Compass size={17} aria-hidden="true" />
            <span>探索世界的每一步</span>
          </div>
        </header>

        <nav className="passport-periods" aria-label="統計期間">
          <div className="passport-year-tabs">
            <button
              type="button"
              aria-pressed={!dateFrom && !dateTo && !customPeriod}
              onClick={() => chooseYear('')}
            >
              全部期間
            </button>
            {years.map((year) => (
              <button
                key={year}
                type="button"
                aria-pressed={selectedYear === year}
                onClick={() => chooseYear(year)}
              >
                {year}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="passport-custom-period"
            aria-expanded={customPeriod}
            aria-controls="passport-custom-dates"
            onClick={() => setCustomPeriod((value) => !value)}
          >
            <CalendarDays size={16} aria-hidden="true" />
            自訂期間
          </button>
        </nav>
        {customPeriod && (
          <div id="passport-custom-dates" className="passport-date-fields">
            <label>
              開始日期
              <Input
                type="date"
                value={dateFrom}
                max={dateTo || today}
                onChange={(event) => setDateFrom(event.target.value)}
                aria-invalid={Boolean(periodError)}
                aria-describedby="passport-period-status"
              />
            </label>
            <span className="hidden sm:block" aria-hidden="true">
              —
            </span>
            <label>
              結束日期
              <Input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                max={today}
                onChange={(event) => setDateTo(event.target.value)}
                aria-invalid={Boolean(periodError)}
                aria-describedby="passport-period-status"
              />
            </label>
            <Button variant="ghost" onClick={() => chooseYear('')}>
              重設期間
            </Button>
          </div>
        )}
        <p
          id="passport-period-status"
          className={`passport-period-status ${periodError ? 'text-app-danger' : ''}`}
          role="status"
        >
          {periodError ||
            `${periodLabel} · ${number(stats.totalTrips)} 筆行程 · 統計至 ${today}`}
        </p>

        <section className="passport-cover" aria-label="旅行護照摘要">
          <div className="passport-map-panel">
            <div className="passport-map-heading">
              <span>
                <Globe2 size={15} aria-hidden="true" />
                世界足跡
              </span>
              <span>{stats.visitedCountries.size} 個國家與地區</span>
            </div>
            <VisitedCountryMap
              visitedCountries={stats.visitedCountries}
              countryRankings={stats.countryRankings}
              passport
              className="passport-world-map"
            />
            <div className="passport-flag-strip" aria-label="到訪國家與地區">
              {countries.slice(0, 14).map((row) => (
                <CountryFlag key={row.country} country={row.country} />
              ))}
              {countries.length > 14 && (
                <span className="passport-extra-flags">
                  +{countries.length - 14}
                </span>
              )}
              {!countries.length && <p>下一個目的地，從這裡開始。</p>}
            </div>
            <p className="passport-map-attribution">
              地圖資料 © Natural Earth
            </p>
          </div>
          <div className="passport-cover-summary">
            <div className="passport-cover-label">
              <span>我的旅行護照</span>
              <Compass size={23} aria-hidden="true" />
            </div>
            <p className="passport-cover-distance">
              {number(stats.totalKm)}
              <span>km</span>
            </p>
            <p className="passport-cover-caption">累積旅行距離</p>
            <dl className="passport-cover-metrics">
              <Metric label="行程紀錄" value={number(stats.totalTrips)} />
              <Metric
                label="旅行時間"
                value={`${Number((stats.transportMinutes / 60).toFixed(1)).toLocaleString()} 小時`}
              />
              <Metric label="到訪地點" value={number(stats.topPlaces.length)} />
              <Metric
                label="探索洲別"
                value={number(stats.continentStats.length)}
              />
            </dl>
            <div className="passport-cover-footer">
              <span>
                {dateFrom || 'ALL TIME'} / {dateTo || today}
              </span>
              <span>
                繼續探索 <ArrowUpRight size={13} aria-hidden="true" />
              </span>
            </div>
          </div>
        </section>

        {!stats.totalTrips && (
          <div className="passport-no-trips">
            <Compass size={24} aria-hidden="true" />
            <div>
              <strong>這一頁，等你寫下新的足跡</strong>
              <p>此期間沒有行程。試試其他年份，或回到行程頁新增紀錄。</p>
            </div>
          </div>
        )}

        <div className="passport-grid">
          <Section
            title="累積旅行距離"
            eyebrow="走過的每一公里"
            icon={Route}
            className="passport-wide"
          >
            <div className="passport-big-number">
              {number(stats.totalKm)}
              <span>km</span>
            </div>
            <p className="passport-note">
              平均每程 {km(stats.averageKmPerTrip)} ·{' '}
              {number(stats.totalKm * 0.621371)} 英里
            </p>
            <div
              className="passport-chart passport-distance-chart"
              role="img"
              aria-label={`依日期累積旅行距離，總計 ${km(stats.totalKm)}`}
            >
              {cumulativeData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={cumulativeData}
                    margin={{ top: 20, right: 12, left: 0, bottom: 0 }}
                    accessibilityLayer
                  >
                    <defs>
                      <linearGradient
                        id="passport-distance-fill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#37b5bd"
                          stopOpacity={0.28}
                        />
                        <stop
                          offset="100%"
                          stopColor="#37b5bd"
                          stopOpacity={0.01}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke="rgb(var(--app-separator) / .3)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="timestamp"
                      type="number"
                      scale="time"
                      domain={['dataMin', 'dataMax']}
                      tick={axisStyle}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={dateLabel}
                      minTickGap={38}
                    />
                    <YAxis
                      width={49}
                      tick={axisStyle}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={compact}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelFormatter={(value) =>
                        new Date(value).toISOString().slice(0, 10)
                      }
                      formatter={(value) => [km(value), '累積距離']}
                    />
                    <Area
                      type="stepAfter"
                      dataKey="cumKm"
                      stroke="var(--passport-chart-color)"
                      strokeWidth={2.5}
                      fill="url(#passport-distance-fill)"
                      dot={cumulativeData.length === 1 ? { r: 5 } : false}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <Empty>填入行程距離後，就能看見累積的足跡。</Empty>
              )}
            </div>
            <div className="passport-distance-milestones">
              {[
                { icon: '🌏', label: '環繞地球', value: stats.totalKm / 40075 },
                {
                  icon: '🌙',
                  label: '前往月球',
                  value: stats.totalKm / 384400,
                },
              ].map((item) => (
                <div key={item.label}>
                  <span className="passport-milestone-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span>
                    <strong>
                      {Number(item.value.toFixed(2)).toLocaleString()}
                      <small> 次</small>
                    </strong>
                    <span>{item.label}</span>
                  </span>
                  <div className="passport-milestone-track" aria-hidden="true">
                    <span
                      style={{ width: `${Math.min(100, item.value * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="旅行總花費" eyebrow="每一段旅程的投入" icon={Wallet}>
            <p className="passport-currency-label">基準貨幣 · {baseCurrency}</p>
            <p className="passport-money" aria-live="polite">
              {fareLoading
                ? '換算中…'
                : hasFareTotal
                  ? Number(fareStats.total).toLocaleString('zh-Hant', {
                      maximumFractionDigits: 2,
                    })
                  : '暫時無法換算'}
              {hasFareTotal && !fareLoading && <span>{baseCurrency}</span>}
            </p>
            <p className="passport-note">
              {fareLoading
                ? '正在依行程日期換算匯率'
                : fareStats
                  ? `已納入 ${fareStats.includedCount} 筆費用紀錄`
                  : fareError}
            </p>
            {(fareError || fareStats?.conversionFailedCount > 0) && (
              <p className="passport-fare-warning" role="status">
                {fareStats?.conversionFailedCount
                  ? `${fareStats.conversionFailedCount} 筆匯率暫時無法取得，未計入總額。`
                  : fareError}
                <button
                  onClick={() => setFareRetry((value) => value + 1)}
                  type="button"
                  disabled={fareLoading}
                >
                  重新換算
                </button>
              </p>
            )}
            <dl className="passport-small-metrics">
              <Metric
                label="平均每筆花費"
                value={
                  hasFareTotal ? money(fareStats.average, baseCurrency) : '—'
                }
              />
              <Metric
                label="花費最多的主類別"
                value={fareStats?.byCategory[0]?.category || '—'}
                detail={
                  fareStats?.byCategory[0]
                    ? money(fareStats.byCategory[0].amount, baseCurrency)
                    : undefined
                }
              />
            </dl>
            <div
              className="passport-chart passport-spending-chart"
              role="img"
              aria-label={`每月花費，以 ${baseCurrency} 顯示`}
            >
              {fareStats?.byMonth.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={fareStats.byMonth.slice(-8)}
                    margin={{ left: -12, top: 12, right: 0 }}
                    accessibilityLayer
                  >
                    <CartesianGrid
                      stroke="rgb(var(--app-separator) / .3)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="month"
                      tick={axisStyle}
                      tickFormatter={(value) =>
                        value.slice(2).replace('-', '/')
                      }
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={axisStyle}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={compact}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      cursor={{ fill: 'rgb(var(--app-fg) / .04)' }}
                      formatter={(value) => [
                        money(value, baseCurrency),
                        '花費',
                      ]}
                    />
                    <Bar
                      dataKey="amount"
                      fill="var(--passport-chart-color)"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={28}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty>
                  {fareLoading ? '正在整理花費…' : '此期間沒有可換算的費用紀錄'}
                </Empty>
              )}
            </div>
            <p className="passport-footnote">
              依行程日期的歷史匯率換算。
              {fareStats?.excludedCount > 0
                ? `${fareStats.excludedCount} 筆缺少金額、幣別或匯率，未計入。`
                : '匯率來源：Frankfurter。'}
            </p>
          </Section>

          <Section
            title="旅行頻率"
            eyebrow="你的旅行節奏"
            icon={CalendarDays}
            className="passport-wide"
          >
            <div className="passport-stat-line">
              <div className="passport-big-number">
                {number(stats.totalTrips)}
                <span>筆行程</span>
              </div>
              <p className="passport-note">
                每個有行程的月份
                <br />
                <strong className="text-app-fg">
                  平均 {stats.tripsPerActiveMonth} 筆
                </strong>
              </p>
            </div>
            <div className="passport-chart-controls">
              <Segments
                label="統計時間分組"
                value={timeScale}
                onChange={setTimeScale}
                options={[
                  { value: 'year', label: '每年' },
                  { value: 'month', label: '每月' },
                  { value: 'weekday', label: '星期' },
                ]}
              />
              <Segments
                label="統計指標"
                value={timeMetric}
                onChange={setTimeMetric}
                options={DASHBOARD_TIME_METRICS.map((row) => ({
                  value: row.key,
                  label: row.shortLabel,
                }))}
              />
            </div>
            <div
              className="passport-chart passport-activity-chart"
              role="img"
              aria-label={`${timeScale === 'year' ? '每年' : timeScale === 'month' ? '每月' : '每星期'}${metric.label}`}
            >
              {stats.totalTrips ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    key={`${timeScale}-${timeMetric}-${periodLabel}`}
                    data={timeData}
                    margin={{ top: 18, right: 5, left: -12 }}
                    accessibilityLayer
                  >
                    <CartesianGrid
                      stroke="rgb(var(--app-separator) / .3)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey={timeKey}
                      tick={axisStyle}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={25}
                      tickFormatter={(value) =>
                        timeScale === 'month'
                          ? value.slice(2).replace('-', '/')
                          : value
                      }
                    />
                    <YAxis
                      tick={axisStyle}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={compact}
                      allowDecimals={timeMetric !== 'count'}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      cursor={{ fill: 'rgb(var(--app-fg) / .04)' }}
                      formatter={(value) => [formatMetric(value), metric.label]}
                    />
                    <Bar
                      dataKey={metric.dataKey}
                      fill="var(--passport-chart-color)"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                    {timeScale !== 'weekday' && timeData.length > 18 && (
                      <Brush
                        dataKey={timeKey}
                        startIndex={Math.max(timeData.length - 18, 0)}
                        height={20}
                        stroke="#5685a4"
                        fill="rgb(var(--app-panel))"
                        travellerWidth={8}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </div>
          </Section>

          <Section title="行程類型" eyebrow="你喜歡怎樣出發" icon={Compass}>
            <div className="passport-big-number">
              {categories.length}
              <span>個主類別</span>
            </div>
            <p className="passport-note mb-5">按主類別合併計算旗下所有子類別</p>
            <div className="passport-category-strip" aria-hidden="true">
              {categories.map((row) => (
                <span
                  key={row.mainCategoryId}
                  style={{ flex: row.count, background: row.color }}
                />
              ))}
            </div>
            <Ranking
              rows={categories}
              label="行程主類別排行"
              initialLimit={6}
              formatValue={(value) => `${number(value)} 筆`}
              renderIcon={(row) => (
                <span
                  className="passport-category-icon"
                  style={{
                    color: row.color,
                    backgroundColor: `${row.color}18`,
                  }}
                >
                  <CategoryIcon icon={row.icon} className="h-5 w-5" />
                </span>
              )}
              renderMeta={(row) =>
                `${Math.round((row.count / stats.totalTrips) * 100)}% · ${km(row.km)}`
              }
            />
          </Section>

          <Section title="旅行時間" eyebrow="把時間留給旅途" icon={Clock3}>
            <TransportTypeSelect
              label="時間統計主類別"
              value={timeType}
              onChange={setTimeType}
              types={transportTypes}
            />
            <div className="passport-big-number">
              {number(Math.floor(Math.round(timeHighlights.minutes) / 60))}
              <span>小時</span>
              <span className="passport-time-minutes">
                {Math.round(timeHighlights.minutes) % 60}
                <small> 分</small>
              </span>
            </div>
            <p className="passport-note">
              {timeType === 'all'
                ? '全部交通類型'
                : transportTypes.find((type) => type.id === timeType)
                    ?.name}{' '}
              · 納入 {timeHighlights.timedCount} 筆有時間的紀錄
            </p>
            <dl className="passport-small-metrics">
              <Metric
                label="相當於天數"
                value={`${Number((timeHighlights.minutes / 1440).toFixed(1))} 天`}
              />
              <Metric
                label="相當於週數"
                value={`${Number((timeHighlights.minutes / 10080).toFixed(1))} 週`}
              />
              <Metric
                label="交通行程"
                value={`${number(timeHighlights.count)} 筆`}
              />
              <Metric
                label="平均行程時間"
                value={
                  timeHighlights.timedCount
                    ? duration(timeHighlights.averageMinutes)
                    : '—'
                }
                detail="依有時間的紀錄計算"
              />
            </dl>
            <TripRecord
              label="最短行程時間"
              trip={timeHighlights.shortestTime}
              time
            />
            <TripRecord
              label="最長行程時間"
              trip={timeHighlights.longestTime}
              time
            />
          </Section>

          <Section
            title="旅行距離"
            eyebrow="每一段旅程的遠近"
            icon={Route}
            className="passport-wide"
          >
            <TransportTypeSelect
              label="距離統計主類別"
              value={distanceType}
              onChange={setDistanceType}
              types={transportTypes}
            />
            <div className="passport-stat-line">
              <div className="passport-big-number">
                {number(distanceHighlights.count)}
                <span>段行程</span>
              </div>
              <div className="passport-flight-breakdown">
                <span>
                  <strong>{distanceHighlights.domestic}</strong> 境內
                </span>
                <span>
                  <strong>{distanceHighlights.international}</strong> 跨境
                </span>
                <span>
                  <strong>{distanceHighlights.sixHoursOrMore}</strong> 6
                  小時以上
                </span>
              </div>
            </div>
            <p className="passport-note">
              {distanceType === 'all'
                ? '全部交通類型'
                : transportTypes.find((type) => type.id === distanceType)
                    ?.name}{' '}
              · 納入 {distanceHighlights.distanceCount} 筆有距離的紀錄
            </p>
            {distanceHighlights.unknownCountry > 0 && (
              <p className="passport-footnote">
                {distanceHighlights.unknownCountry}{' '}
                段未填完整國家代碼，未分類為境內或跨境。
              </p>
            )}
            <dl className="passport-small-metrics">
              <Metric
                label="累積行程距離"
                value={km(distanceHighlights.km)}
                detail={`佔全部距離 ${stats.totalKm ? Math.round((distanceHighlights.km / stats.totalKm) * 100) : 0}%`}
              />
              <Metric
                label="平均行程距離"
                value={
                  distanceHighlights.distanceCount
                    ? km(distanceHighlights.averageKm)
                    : '—'
                }
                detail="依有距離的紀錄計算"
              />
              <Metric
                label={distanceType === 'main-air' ? '到訪機場' : '到訪地點'}
                value={`${distanceHighlights.placeCount} 個`}
              />
              <Metric
                label="交通路線"
                value={`${distanceHighlights.routeCount} 條`}
              />
            </dl>
            <TripRecord
              label="最短行程距離"
              trip={distanceHighlights.shortestDistance}
            />
            <TripRecord
              label="最長行程距離"
              trip={distanceHighlights.longestDistance}
            />
          </Section>

          <Section
            title="常用路線"
            eyebrow="有些旅程，值得一再出發"
            icon={Route}
            className="passport-wide"
            action={
              <Segments
                label="路線排行指標"
                value={routeMetric}
                onChange={setRouteMetric}
                options={[
                  { value: 'count', label: '次數' },
                  { value: 'km', label: '距離' },
                ]}
              />
            }
          >
            <div className="passport-big-number">
              {stats.topRoutes.length}
              <span>條路線</span>
            </div>
            <p className="passport-note mb-5">
              {stats.topRoutes.filter((row) => row.count > 1).length} 條曾再訪 ·
              依出發與抵達方向分別統計
            </p>
            <Ranking
              key={routeMetric}
              rows={
                routeMetric === 'count'
                  ? stats.topRoutes
                  : stats.topRouteDistances
              }
              label="常用路線排行"
              valueKey={routeMetric}
              formatValue={(value) =>
                routeMetric === 'count' ? `${number(value)} 次` : km(value)
              }
              initialLimit={7}
            />
          </Section>

          <Section
            title="到訪國家與地區"
            eyebrow="世界，慢慢收集"
            icon={Globe2}
          >
            <div className="passport-big-number">
              {stats.visitedCountries.size}
              <span>個國家與地區</span>
            </div>
            <p className="passport-note mb-4">每筆行程在同一國家只計算一次</p>
            <Ranking
              rows={countries}
              label="到訪國家與地區排行"
              valueKey="trips"
              formatValue={(value) => `${number(value)} 筆`}
              renderIcon={(row) => (
                <CountryFlag country={row.country} decorative />
              )}
              initialLimit={5}
            />
            <div className="passport-continents">
              {stats.continentStats.map((row) => (
                <div key={row.continent}>
                  <p>{CONTINENT_LABELS[row.continent]}</p>
                  <strong>
                    {row.visited}
                    <span> / {row.total}</span>
                  </strong>
                  <div aria-hidden="true">
                    <span
                      style={{ width: `${(row.visited / row.total) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            {stats.tripsWithoutCountry > 0 && (
              <p className="passport-footnote mt-4">
                {stats.tripsWithoutCountry} 筆行程未填國家代碼，未納入國家統計。
              </p>
            )}
          </Section>

          <Section
            title="常到地點"
            eyebrow="你與世界的交會點"
            icon={MapPin}
            className="passport-full"
          >
            <div className="passport-place-heading">
              <div className="passport-big-number">
                {stats.topPlaces.length}
                <span>個地點</span>
              </div>
              <Segments
                label="地點類型"
                value={placeType}
                onChange={setPlaceType}
                options={[
                  { value: 'all', label: '全部' },
                  { value: 'airport', label: '機場' },
                  { value: 'station', label: '車站' },
                  { value: 'hotel', label: '住宿' },
                  { value: 'attraction', label: '景點' },
                ]}
              />
            </div>
            <Ranking
              key={placeType}
              rows={places}
              label="常到地點排行"
              initialLimit={6}
              formatValue={(value) => `${number(value)} 次`}
              renderIcon={(row) => (
                <CountryFlag country={row.country} decorative />
              )}
              renderMeta={(row) =>
                `${row.typeLabel} · ${getCountryName(row.country)}`
              }
            />
            <p className="passport-footnote mt-4">
              機場與車站按出發或抵達次數統計；住宿與景點每筆行程計算一次。
            </p>
          </Section>
        </div>
        <footer className="passport-page-footer">
          <Compass size={18} aria-hidden="true" />
          <p>把足跡留在地圖上，把回憶帶在身邊。</p>
          <span>只納入今天或以前、且未放入垃圾桶的行程。</span>
        </footer>
      </div>
    </div>
  );
}
