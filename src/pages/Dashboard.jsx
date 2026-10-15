// @ts-nocheck
import db from '@/api/localDb';
import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  Banknote,
  BarChart3,
  CalendarDays,
  Clock,
  Gauge,
  Globe,
  Hotel,
  Landmark,
  MapPin,
  Plane,
  Route,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import StatCard from '../components/dashboard/StatCard';
import VisitedCountryMap from '../components/dashboard/VisitedCountryMap';
import LoadingState from '../components/design/LoadingState';
import PageHeader from '../components/design/PageHeader';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { buildDashboardStats } from '../lib/dashboardStats';
import { formatCountryLabel } from '../lib/countryLabels';
import { DASHBOARD_TIME_METRICS, getDashboardTimeMetric } from '../lib/dashboardTimeMetrics';
import { convertTripFares } from '../lib/fareStats';
import { formatDurationWithDays, getCategoryColor, getTripTransportType } from '../lib/tripHelpers';
import { filterActiveTrips } from '../lib/trashTrips';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

const PLACE_TYPE_COLORS = {
  airport: 'text-sky-400',
  station: 'text-emerald-400',
  hotel: 'text-amber-400',
  attraction: 'text-fuchsia-400',
};

const CONTINENT_LABELS = {
  Asia: '亞洲',
  Europe: '歐洲',
  'North America': '北美洲',
  'South America': '南美洲',
  Africa: '非洲',
  Oceania: '大洋洲',
  Other: '其他',
};

function formatKm(value) {
  return `${Math.round(value || 0).toLocaleString()} km`;
}

function formatMoney(value, currency) {
  return `${currency} ${Math.round(value || 0).toLocaleString()}`;
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function chartTextColor(opacity = 0.65) {
  return `rgb(var(--app-fg) / ${opacity})`;
}

function Card({ title, icon, children, action = null, className = '' }) {
  return (
    <section className={`rounded-2xl border border-app-separator/25 bg-app-panel p-4 shadow-sm sm:p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {icon && <span className="text-app-secondary">{icon}</span>}
          <h2 className="truncate text-[17px] font-semibold tracking-[-0.01em] text-app-fg">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function RankingList({ rows, renderPrimary, renderMeta, emptyText = '暫無資料', limit = 6, onMore = null }) {
  const displayRows = rows.slice(0, limit);
  if (displayRows.length === 0) {
    return <p className="py-8 text-center text-[14px] text-app-secondary">{emptyText}</p>;
  }
  return (
    <div className="space-y-2">
      {displayRows.map((row, index) => (
        <div key={`${renderPrimary(row)}-${index}`} className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-app-fg/[0.045] px-3 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-6 text-[12px] font-semibold tabular-nums text-app-tertiary">#{index + 1}</span>
            <div className="min-w-0">
              <p className="truncate text-[14px] text-app-fg">{renderPrimary(row)}</p>
              {renderMeta && <p className="truncate text-[12px] text-app-secondary">{renderMeta(row)}</p>}
            </div>
          </div>
          {'count' in row && <span className="text-[14px] font-semibold tabular-nums text-app-fg">{row.count}</span>}
        </div>
      ))}
      {rows.length > limit && (
        <button
          type="button"
          onClick={onMore}
          className="min-h-11 w-full rounded-xl border border-app-separator/35 px-3 py-2 text-[14px] font-semibold text-app-accent transition-colors hover:bg-app-accent/10"
        >
          查看全部
        </button>
      )}
    </div>
  );
}

export default function Dashboard() {
  const [trips, setTrips] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fareStats, setFareStats] = useState(null);
  const [fareLoading, setFareLoading] = useState(false);
  const [fareError, setFareError] = useState('');
  const [timeScale, setTimeScale] = useState('month');
  const [timeMetric, setTimeMetric] = useState('count');
  const [activeList, setActiveList] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [retrySignal, setRetrySignal] = useState(0);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const today = format(new Date(), 'yyyy-MM-dd');
  const periodError = dateFrom > today || dateTo > today
    ? '請選擇今天或以前的日期。'
    : dateFrom && dateTo && dateFrom > dateTo ? '結束日期不能早於開始日期。' : '';

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const [tripRows, settingsRows] = await Promise.all([
          db.entities.Trip.list('-date'),
          db.entities.TripSettings.list('-created_date', 1),
        ]);
        const nextSettings = settingsRows[0] || null;
        setTrips(filterActiveTrips(tripRows).map(trip => {
          const type = getTripTransportType(trip, nextSettings);
          if (type.subtype?.id?.startsWith('orphan-')) return trip;
          return { ...trip, category_id: trip.category_id || type.subtype.id, main_category_id: trip.main_category_id || type.main.id };
        }));
        setSettings(nextSettings);
      } catch (error) {
        console.error('Failed to load dashboard:', error);
        setLoadError(error.message || '暫時無法載入統計資料。');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [retrySignal]);

  const stats = useMemo(
    () => buildDashboardStats(periodError ? [] : trips, { today, dateFrom, dateTo }),
    [trips, today, dateFrom, dateTo, periodError],
  );
  const baseCurrency = settings?.base_currency || 'JPY';

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    setFareLoading(true);
    setFareStats(null);
    setFareError('');
    convertTripFares(stats.trips, baseCurrency)
      .then(result => {
        if (!cancelled) setFareStats(result);
      })
      .catch(error => {
        if (!cancelled) {
          setFareStats(null);
          setFareError(error.message || '匯率資料載入失敗');
        }
      })
      .finally(() => {
        if (!cancelled) setFareLoading(false);
      });
    return () => { cancelled = true; };
  }, [stats.trips, baseCurrency, loading]);

  if (loading) return <LoadingState label="正在整理統計資料…" />;
  if (loadError) {
    return (
      <main className="app-page p-4 sm:p-6">
        <div className="mx-auto max-w-2xl">
          <PageHeader title="統計" subtitle="摘要只包含今天或以前的行程。" />
          <div className="app-surface p-6 text-center">
            <h2 className="text-[17px] font-semibold text-app-fg">無法載入統計資料</h2>
            <p className="mt-2 text-[14px] text-app-secondary">{loadError}</p>
            <Button type="button" onClick={() => setRetrySignal(value => value + 1)} className="mt-5">重新載入</Button>
          </div>
        </div>
      </main>
    );
  }

  const tooltipStyle = {
    background: 'rgb(var(--app-panel))',
    border: '1px solid rgb(var(--app-fg) / 0.12)',
    borderRadius: '8px',
    color: 'rgb(var(--app-fg))',
  };
  const axisStyle = { fill: chartTextColor(0.62), fontSize: 12 };
  const categoryData = stats.categoryData.map(row => ({
    ...row,
    color: getCategoryColor({ category: row.name, category_id: row.categoryId }, settings),
  }));
  const totalFareLabel = fareLoading
    ? '換算中…'
    : fareStats ? formatMoney(fareStats.total, fareStats.baseCurrency) : '無法換算';
  const topFareCategory = fareStats?.byCategory?.[0];
  const placeTotal = Object.values(stats.placeTotals).reduce((sum, count) => sum + count, 0);
  const timeData = timeScale === 'year' ? stats.yearlyData : stats.monthlyData;
  const timeKey = timeScale === 'year' ? 'year' : 'month';
  const selectedTimeMetric = getDashboardTimeMetric(timeMetric);
  const brushStartIndex = timeScale === 'month' ? Math.max(timeData.length - 24, 0) : 0;
  const repeatedRouteCount = stats.topRoutes.filter(route => route.count > 1).length;
  const singleRouteCount = stats.topRoutes.filter(route => route.count === 1).length;
  const averageTripsPerRoute = stats.topRoutes.length
    ? Math.round((stats.totalTrips / stats.topRoutes.length) * 10) / 10
    : 0;
  const openList = (title, rows, renderPrimary, renderMeta, valueLabel = '次數') => {
    setActiveList({ title, rows, renderPrimary, renderMeta, valueLabel });
  };
  const formatTimeMetricValue = (value) => {
    if (selectedTimeMetric.key === 'km') return formatKm(value);
    if (selectedTimeMetric.key === 'hours') return `${Math.round(value || 0).toLocaleString()} 小時`;
    return `${Math.round(value || 0).toLocaleString()} 次`;
  };
  const formatTimeMetricAxis = (value) => {
    if (selectedTimeMetric.key === 'km') return `${Math.round(value / 1000)}k`;
    return Math.round(value).toLocaleString();
  };

  return (
    <main className="app-page app-scrollbar">
      <div className="mx-auto w-full max-w-[1720px] px-4 py-6 pb-12 sm:px-6 md:py-8 lg:px-8 2xl:px-10">
        <PageHeader title="統計" subtitle="摘要只包含今天或以前、且未放入垃圾桶的行程。" />

        <section className="mb-4 rounded-2xl border border-app-separator/25 bg-app-panel p-4 sm:p-5" aria-labelledby="dashboard-period-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="dashboard-period-title" className="flex items-center gap-2 text-[17px] font-semibold text-app-fg">
              <CalendarDays className="h-4 w-4 text-app-secondary" aria-hidden="true" />
              統計期間
            </h2>
            <Button
              type="button"
              variant="ghost"
              disabled={!dateFrom && !dateTo}
              onClick={() => { setDateFrom(''); setDateTo(''); }}
            >
              全部期間
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:max-w-xl">
            <label className="min-w-0 space-y-1.5 text-[13px] text-app-secondary">
              <span>開始日期</span>
              <Input type="date" value={dateFrom} max={dateTo || today} onChange={event => setDateFrom(event.target.value)} aria-invalid={Boolean(periodError)} aria-describedby="dashboard-period-status" />
            </label>
            <label className="min-w-0 space-y-1.5 text-[13px] text-app-secondary">
              <span>結束日期</span>
              <Input type="date" value={dateTo} min={dateFrom || undefined} max={today} onChange={event => setDateTo(event.target.value)} aria-invalid={Boolean(periodError)} aria-describedby="dashboard-period-status" />
            </label>
          </div>
          <p className="mt-3 text-[12px] text-app-secondary">依行程日期統計，包含開始及結束日期；留空可不限起訖。所有圖表與排行會同步更新。</p>
          <p id="dashboard-period-status" role="status" className={`mt-1 text-[13px] ${periodError ? 'text-app-danger' : 'text-app-secondary'}`}>
            {periodError || (stats.totalTrips ? `${dateFrom || dateTo ? '所選期間' : '全部期間'}共有 ${stats.totalTrips.toLocaleString()} 筆行程。` : '此期間沒有行程。')}
          </p>
        </section>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)] gap-4 mb-4">
          <Card title="累積行走距離" icon={<TrendingUp className="w-4 h-4" />} className="min-h-[340px]">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
              <StatCard icon={<Gauge className="w-4 h-4" />} label="總距離" value={formatKm(stats.totalKm)} sub={`均 ${formatKm(stats.averageKmPerTrip)}/程`} color="text-violet-400" />
              <StatCard icon={<Plane className="w-4 h-4" />} label="飛行距離" value={formatKm(stats.flight.km)} sub={`${stats.flight.count} 段飛行`} color="text-sky-400" />
              <StatCard icon={<Clock className="w-4 h-4" />} label="交通時間" value={formatDurationWithDays(stats.totalMinutes) || '0:00:00'} sub="日:時:分" color="text-emerald-400" />
              <StatCard icon={<Route className="w-4 h-4" />} label="最常路線" value={stats.mostCommonRoute?.count || 0} sub={stats.mostCommonRoute?.route || '尚無路線紀錄'} color="text-amber-400" />
            </div>
            <div className="h-64" aria-label={`累積距離圖，總距離 ${formatKm(stats.totalKm)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={stats.cumulativeDistance.filter(point => point.timestamp)} accessibilityLayer>
                  <defs>
                    <linearGradient id="distanceFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgb(var(--app-fg) / 0.06)" vertical={false} />
                  <XAxis
                    dataKey="timestamp"
                    type="number"
                    scale="time"
                    domain={['dataMin', 'dataMax']}
                    tick={axisStyle}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatDate}
                  />
                  <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={value => `${Math.round(value / 1000)}k`} />
                  <Tooltip contentStyle={tooltipStyle} labelFormatter={formatDate} formatter={value => [formatKm(value), '累積距離']} />
                  <Area type="monotone" dataKey="cumKm" stroke="rgb(var(--app-accent))" strokeWidth={2.5} fill="url(#distanceFill)" dot={false} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-app-secondary">截至最近一筆行程，累積 {formatKm(stats.totalKm)}；平均每程 {formatKm(stats.averageKmPerTrip)}。</p>
          </Card>

          <Card title="累積花費" icon={<Banknote className="w-4 h-4" />} className="min-h-[340px]">
            <div className="mb-3 rounded-xl bg-app-success/10 p-4">
              <p className="mb-1 text-[12px] text-app-secondary">依行程日期匯率換算</p>
              <p className="text-[28px] font-bold tracking-[-0.02em] text-app-fg [overflow-wrap:anywhere]">{totalFareLabel}</p>
              <p className="mt-2 text-[12px] text-app-secondary">
                {fareStats
                  ? `納入 ${fareStats.includedCount} 筆，排除 ${fareStats.excludedCount} 筆`
                  : fareError || `以 ${baseCurrency} 為基準貨幣`}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <StatCard icon={<Banknote className="w-4 h-4" />} label="平均費用" value={fareStats ? formatMoney(fareStats.average, fareStats.baseCurrency) : '—'} sub="每筆有費用紀錄" color="text-emerald-400" />
              <StatCard icon={<BarChart3 className="w-4 h-4" />} label="花費最多類型" value={topFareCategory?.category || '—'} sub={topFareCategory ? formatMoney(topFareCategory.amount, fareStats.baseCurrency) : '尚無費用資料'} color="text-lime-400" />
            </div>
            <div className="h-36" aria-label={`最近月份花費長條圖，總計 ${totalFareLabel}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={(fareStats?.byMonth || []).slice(-8)} accessibilityLayer>
                  <XAxis dataKey="month" tick={axisStyle} axisLine={false} tickLine={false} />
                  <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={value => `${Math.round(value / 1000)}k`} />
                  <Tooltip contentStyle={tooltipStyle} formatter={value => [formatMoney(value, fareStats?.baseCurrency || baseCurrency), '花費']} />
                  <Bar dataKey="amount" fill="rgb(var(--app-success))" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-3 text-[12px] text-app-secondary">匯率來源：公開歷史匯率資料；結果會快取。</p>
          </Card>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <StatCard icon={<Plane className="w-5 h-5" />} label="完成行程" value={stats.totalTrips.toLocaleString()} sub={`${categoryData.length} 種分類`} color="text-sky-400" />
          <StatCard icon={<Globe className="w-5 h-5" />} label="到訪國家" value={stats.visitedCountries.size.toLocaleString()} sub={`覆蓋率 ${Math.round(stats.visitedCountries.size / stats.totalCountries * 100)}%`} color="text-orange-400" />
          <StatCard icon={<MapPin className="w-5 h-5" />} label="造訪地點" value={placeTotal.toLocaleString()} sub={`${stats.topPlaces.length} 個地點`} color="text-fuchsia-400" />
          <StatCard icon={<Landmark className="w-5 h-5" />} label="最長非飛行" value={stats.longestNonFlight ? formatKm(stats.longestNonFlight.km) : '—'} sub={stats.longestNonFlight?.route || '尚無資料'} color="text-cyan-400" />
        </div>

        <Card title="飛行紀錄重點" icon={<Plane className="w-4 h-4" />} className="mb-4">
          <div className="grid grid-cols-1 lg:grid-cols-[0.8fr_1.2fr] gap-4">
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={<Gauge className="w-4 h-4" />} label="飛行總距離" value={formatKm(stats.flight.km)} sub={`佔 ${stats.totalKm ? Math.round(stats.flight.km / stats.totalKm * 100) : 0}%`} color="text-sky-400" />
              <StatCard icon={<Clock className="w-4 h-4" />} label="飛行時間" value={formatDurationWithDays(stats.flight.minutes) || '0:00:00'} sub="日:時:分" color="text-cyan-400" />
              <StatCard icon={<Plane className="w-4 h-4" />} label="最長飛行" value={stats.flight.longest ? formatKm(stats.flight.longest.km) : '—'} sub={stats.flight.longest?.route || '尚無資料'} color="text-blue-400" className="col-span-2" />
            </div>
            <RankingList
              rows={stats.flight.topRoutes}
              renderPrimary={row => row.route}
              renderMeta={row => `${row.count} 次飛行`}
              emptyText="尚無飛行路線資料"
              onMore={() => openList('全部飛行路線', stats.flight.topRoutes, row => row.route, row => `${row.count} 次飛行`)}
            />
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
          <Card
            title="時間趨勢"
            icon={<BarChart3 className="w-4 h-4" />}
            className="lg:col-span-2"
            action={(
              <div className="flex flex-wrap justify-end gap-2">
                <div className="flex rounded-xl bg-app-fg/[0.07] p-1" role="group" aria-label="統計指標">
                  {DASHBOARD_TIME_METRICS.map(metric => (
                    <button
                      key={metric.key}
                      type="button"
                      onClick={() => setTimeMetric(metric.key)}
                      aria-pressed={timeMetric === metric.key}
                      className={`min-h-9 rounded-lg px-3 text-[12px] font-semibold transition-colors ${timeMetric === metric.key ? 'bg-app-surface text-app-fg shadow-sm' : 'text-app-secondary hover:text-app-fg'}`}
                    >
                      {metric.shortLabel}
                    </button>
                  ))}
                </div>
                <div className="flex rounded-xl bg-app-fg/[0.07] p-1" role="group" aria-label="統計時間範圍">
                  <button
                    type="button"
                    onClick={() => setTimeScale('month')}
                    aria-pressed={timeScale === 'month'}
                    className={`min-h-9 rounded-lg px-3 text-[12px] font-semibold transition-colors ${timeScale === 'month' ? 'bg-app-surface text-app-fg shadow-sm' : 'text-app-secondary hover:text-app-fg'}`}
                  >
                    月
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimeScale('year')}
                    aria-pressed={timeScale === 'year'}
                    className={`min-h-9 rounded-lg px-3 text-[12px] font-semibold transition-colors ${timeScale === 'year' ? 'bg-app-surface text-app-fg shadow-sm' : 'text-app-secondary hover:text-app-fg'}`}
                  >
                    年
                  </button>
                </div>
              </div>
            )}
          >
            <div className="h-56" aria-label={`${timeScale === 'month' ? '每月' : '每年'}${selectedTimeMetric.label}長條圖`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timeData} accessibilityLayer>
                  <CartesianGrid stroke="rgb(var(--app-fg) / 0.06)" vertical={false} />
                  <XAxis
                    dataKey={timeKey}
                    tick={axisStyle}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                    angle={timeScale === 'month' ? -35 : 0}
                    textAnchor={timeScale === 'month' ? 'end' : 'middle'}
                    height={timeScale === 'month' ? 48 : 30}
                    tickMargin={8}
                  />
                  <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={formatTimeMetricAxis} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={value => [formatTimeMetricValue(value), selectedTimeMetric.label]}
                  />
                  <Bar dataKey={selectedTimeMetric.dataKey} name={selectedTimeMetric.label} fill={selectedTimeMetric.color} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  {timeData.length > 1 && (
                    <Brush
                      dataKey={timeKey}
                      height={22}
                      stroke="#38bdf8"
                      travellerWidth={8}
                      fill="rgb(var(--app-panel))"
                      startIndex={brushStartIndex}
                      endIndex={timeData.length - 1}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-app-secondary">目前顯示{timeScale === 'month' ? '每月' : '每年'}{selectedTimeMetric.label}，共 {timeData.length} 個時間區段。</p>
          </Card>

          <Card title="類型分佈" icon={<Route className="w-4 h-4" />}>
            <div className="h-56" aria-label={`行程類型分佈，共 ${categoryData.length} 種類型`}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart accessibilityLayer>
                  <Pie data={categoryData} cx="50%" cy="50%" innerRadius={46} outerRadius={82} dataKey="count" nameKey="name" isAnimationActive={false}>
                    {categoryData.map(row => <Cell key={row.name} fill={row.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px] text-app-secondary" aria-label="類型圖例">
              {categoryData.map(row => <li key={row.name} className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 flex-none rounded-full" style={{ backgroundColor: row.color }} aria-hidden="true" /><span className="truncate">{row.name}</span><span className="ml-auto tabular-nums">{row.count}</span></li>)}
            </ul>
          </Card>
        </div>

        <Card title="路線摘要" icon={<Route className="w-4 h-4" />} className="mb-4">
          <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-4">
            <div className="grid grid-cols-2 gap-3">
              <StatCard icon={<Route className="w-4 h-4" />} label="重複路線" value={repeatedRouteCount.toLocaleString()} sub="搭乘 2 次或以上" color="text-sky-400" />
              <StatCard icon={<Route className="w-4 h-4" />} label="單次路線" value={singleRouteCount.toLocaleString()} sub="只搭乘 1 次" color="text-amber-400" />
              <StatCard icon={<Gauge className="w-4 h-4" />} label="平均每線" value={averageTripsPerRoute.toLocaleString()} sub="行程 / 路線" color="text-emerald-400" />
              <StatCard icon={<Plane className="w-4 h-4" />} label="飛行路線" value={stats.flight.topRoutes.length.toLocaleString()} sub={`${stats.flight.count.toLocaleString()} 段飛行`} color="text-cyan-400" />
            </div>
            <RankingList
              rows={stats.topRoutes}
              renderPrimary={row => row.route}
              renderMeta={row => `${row.count} 次`}
              emptyText="尚無路線資料"
              limit={5}
              onMore={() => openList('全部常用路線', stats.topRoutes, row => row.route, row => `${row.count} 次`)}
            />
          </div>
        </Card>

        <Card title="到訪國家地圖" icon={<Globe className="w-4 h-4" />} className="mb-4">
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)] gap-4 items-stretch">
            <div className="flex h-full min-h-[28rem] flex-col">
              <VisitedCountryMap visitedCountries={stats.visitedCountries} countryRankings={stats.countryRankings} className="md:h-auto min-h-[24rem] flex-1" />
              <p className="mt-2 text-[12px] text-app-secondary">地圖資料：Natural Earth。</p>
            </div>
            <div>
              <div className="grid grid-cols-1 gap-3 mb-3">
                <StatCard icon={<Globe className="w-4 h-4" />} label="到訪國家" value={stats.visitedCountries.size} sub={`共 ${stats.totalCountries}`} color="text-orange-400" />
              </div>
              <RankingList
                rows={stats.countryRankings}
                renderPrimary={row => formatCountryLabel(row.country)}
                renderMeta={row => `${CONTINENT_LABELS[row.continent] || row.continent}，${row.endpointCount} 次出發或到達`}
                emptyText="尚無國家資料"
                limit={5}
                onMore={() => openList(
                  '全部到訪國家',
                  stats.countryRankings,
                  row => formatCountryLabel(row.country),
                  row => `${CONTINENT_LABELS[row.continent] || row.continent}，${row.endpointCount} 次出發或到達`,
                )}
              />
              {stats.tripsWithoutCountry > 0 && (
                <p className="text-xs text-app-fg/35 mt-3">
                  有 {stats.tripsWithoutCountry} 筆行程未填出發或到達國家代碼，未納入國家地圖與排行。
                </p>
              )}
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          <Card title="常到地點" icon={<MapPin className="w-4 h-4" />} className="lg:col-span-2">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
              <StatCard icon={<Plane className="w-4 h-4" />} label="機場" value={stats.placeTotals.airport} sub="飛行端點" color="text-sky-400" />
              <StatCard icon={<Route className="w-4 h-4" />} label="車站" value={stats.placeTotals.station} sub="交通端點" color="text-emerald-400" />
              <StatCard icon={<Hotel className="w-4 h-4" />} label="住宿" value={stats.placeTotals.hotel} sub="住宿紀錄" color="text-amber-400" />
              <StatCard icon={<Landmark className="w-4 h-4" />} label="觀光" value={stats.placeTotals.attraction} sub="景點紀錄" color="text-fuchsia-400" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {stats.topPlaces.length === 0 && (
                <p className="text-sm text-app-fg/35 py-8 text-center md:col-span-2">尚無地點資料</p>
              )}
              {stats.topPlaces.slice(0, 12).map((place, index) => (
                <div key={`${place.type}-${place.country}-${place.name}`} className="flex items-center justify-between gap-3 rounded-lg bg-app-fg/5 px-3 py-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-xs font-semibold text-app-fg/35 tabular-nums">#{index + 1}</span>
                    <div className="min-w-0">
                      <p className="text-sm text-app-fg truncate">{place.name}</p>
                      <p className={`text-xs truncate ${PLACE_TYPE_COLORS[place.type] || 'text-app-fg/35'}`}>
                        {place.typeLabel}{place.country ? ` · ${formatCountryLabel(place.country)}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-app-fg/70 tabular-nums">{place.count}</span>
                </div>
              ))}
            </div>
            {stats.topPlaces.length > 12 && (
              <button
                type="button"
                onClick={() => openList(
                  '全部常到地點',
                  stats.topPlaces,
                  row => row.name,
                  row => `${row.typeLabel}${row.country ? ` · ${formatCountryLabel(row.country)}` : ''}`,
                )}
                className="mt-3 w-full rounded-lg border border-app-fg/10 px-3 py-2 text-sm text-app-fg/60 hover:bg-app-fg/5 hover:text-app-fg transition-colors"
              >
                查看全部
              </button>
            )}
          </Card>

          <Card title="各國地點統計" icon={<Globe className="w-4 h-4" />}>
            <RankingList
              rows={stats.countryPlaceStats}
              renderPrimary={row => formatCountryLabel(row.country)}
              renderMeta={row => `${row.distinctPlaces} 個地點 · 機場 ${row.airports} / 車站 ${row.stations} / 住宿 ${row.hotels} / 景點 ${row.attractions}`}
              emptyText="尚無各國地點資料"
              limit={8}
              onMore={() => openList(
                '全部各國地點統計',
                stats.countryPlaceStats,
                row => formatCountryLabel(row.country),
                row => `${row.distinctPlaces} 個地點 · 機場 ${row.airports} / 車站 ${row.stations} / 住宿 ${row.hotels} / 景點 ${row.attractions}`,
              )}
            />
          </Card>
        </div>
      </div>
      <Dialog open={Boolean(activeList)} onOpenChange={open => { if (!open) setActiveList(null); }}>
        <DialogContent className="max-w-2xl max-h-[82vh] overflow-hidden bg-app-panel border-app-fg/10 text-app-fg">
          <DialogHeader>
            <DialogTitle>{activeList?.title}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[62vh] overflow-y-auto pr-1 space-y-2">
            {(activeList?.rows || []).map((row, index) => (
              <div key={`${activeList.renderPrimary(row)}-${index}`} className="flex items-center justify-between gap-3 rounded-lg bg-app-fg/5 px-3 py-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 text-xs font-semibold text-app-fg/35 tabular-nums">#{index + 1}</span>
                  <div className="min-w-0">
                    <p className="text-sm text-app-fg truncate">{activeList.renderPrimary(row)}</p>
                    {activeList.renderMeta && <p className="text-xs text-app-fg/35 truncate">{activeList.renderMeta(row)}</p>}
                  </div>
                </div>
                {'count' in row && <span className="text-sm font-semibold text-app-fg/70 tabular-nums">{row.count}</span>}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
