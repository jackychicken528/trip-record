// @ts-nocheck
import db from '@/api/localDb';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Banknote,
  BarChart3,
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { buildDashboardStats } from '../lib/dashboardStats';
import { DASHBOARD_TIME_METRICS, getDashboardTimeMetric } from '../lib/dashboardTimeMetrics';
import { convertTripFares } from '../lib/fareStats';
import { formatDurationWithDays, getCategoryColor } from '../lib/tripHelpers';
import { filterActiveTrips } from '../lib/trashTrips';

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
    <section className={`bg-app-panel border border-app-fg/10 rounded-lg p-4 ${className}`}>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 min-w-0">
          {icon && <span className="text-app-fg/45">{icon}</span>}
          <h2 className="text-sm font-semibold text-app-fg/75 truncate">{title}</h2>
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
    return <p className="text-sm text-app-fg/35 py-8 text-center">{emptyText}</p>;
  }
  return (
    <div className="space-y-2">
      {displayRows.map((row, index) => (
        <div key={`${renderPrimary(row)}-${index}`} className="flex items-center justify-between gap-3 rounded-lg bg-app-fg/5 px-3 py-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-6 text-xs font-semibold text-app-fg/35 tabular-nums">#{index + 1}</span>
            <div className="min-w-0">
              <p className="text-sm text-app-fg truncate">{renderPrimary(row)}</p>
              {renderMeta && <p className="text-xs text-app-fg/35 truncate">{renderMeta(row)}</p>}
            </div>
          </div>
          {'count' in row && <span className="text-sm font-semibold text-app-fg/70 tabular-nums">{row.count}</span>}
        </div>
      ))}
      {rows.length > limit && (
        <button
          type="button"
          onClick={onMore}
          className="w-full rounded-lg border border-app-fg/10 px-3 py-2 text-sm text-app-fg/60 hover:bg-app-fg/5 hover:text-app-fg transition-colors"
        >
          查看全部
        </button>
      )}
    </div>
  );
}

function LoadingScreen() {
  return (
    <div className="fixed inset-0 bg-app-bg flex items-center justify-center">
      <div className="w-8 h-8 border-4 border-app-fg/20 border-t-sky-500 rounded-full animate-spin" />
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

  useEffect(() => {
    const load = async () => {
      const [tripRows, settingsRows] = await Promise.all([
        db.entities.Trip.list('-date'),
        db.entities.TripSettings.list('-created_date', 1),
      ]);
      setTrips(filterActiveTrips(tripRows));
      setSettings(settingsRows[0] || null);
      setLoading(false);
    };
    load();
  }, []);

  const stats = useMemo(() => buildDashboardStats(trips), [trips]);
  const baseCurrency = settings?.base_currency || 'JPY';

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    setFareLoading(true);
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

  if (loading) return <LoadingScreen />;

  const tooltipStyle = {
    background: 'rgb(var(--app-panel))',
    border: '1px solid rgb(var(--app-fg) / 0.12)',
    borderRadius: '8px',
    color: 'rgb(var(--app-fg))',
  };
  const axisStyle = { fill: chartTextColor(0.5), fontSize: 10 };
  const categoryData = stats.categoryData.map(row => ({
    ...row,
    color: getCategoryColor(row.name, settings),
  }));
  const totalFareLabel = fareLoading
    ? '換算中...'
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
    <div className="fixed inset-0 bg-app-bg overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 py-5 md:py-6">
        <div className="flex items-center gap-3 mb-5">
          <Link to="/" className="text-app-fg/40 hover:text-app-fg transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-app-fg">統計儀表板</h1>
            <p className="text-xs text-app-fg/35 mt-0.5">只統計今天或以前的行程</p>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)] gap-4 mb-4">
          <Card title="累積行走距離" icon={<TrendingUp className="w-4 h-4" />} className="min-h-[340px]">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
              <StatCard icon={<Gauge className="w-4 h-4" />} label="總距離" value={formatKm(stats.totalKm)} sub={`均 ${formatKm(stats.averageKmPerTrip)}/程`} color="text-violet-400" />
              <StatCard icon={<Plane className="w-4 h-4" />} label="飛行距離" value={formatKm(stats.flight.km)} sub={`${stats.flight.count} 段飛行`} color="text-sky-400" />
              <StatCard icon={<Clock className="w-4 h-4" />} label="交通時間" value={formatDurationWithDays(stats.totalMinutes) || '0:00:00'} sub="日:時:分" color="text-emerald-400" />
              <StatCard icon={<Route className="w-4 h-4" />} label="最常路線" value={stats.mostCommonRoute?.count || 0} sub={stats.mostCommonRoute?.route || '尚無路線紀錄'} color="text-amber-400" />
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={stats.cumulativeDistance.filter(point => point.timestamp)}>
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
                  <Area type="monotone" dataKey="cumKm" stroke="#38bdf8" strokeWidth={2.5} fill="url(#distanceFill)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card title="累積花費" icon={<Banknote className="w-4 h-4" />} className="min-h-[340px]">
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-400/20 p-4 mb-3">
              <p className="text-xs text-emerald-200/70 mb-1 truncate whitespace-nowrap">依行程日期匯率換算</p>
              <p className="text-3xl font-bold text-emerald-300 tracking-normal truncate whitespace-nowrap">{totalFareLabel}</p>
              <p className="text-xs text-emerald-100/45 mt-2 truncate whitespace-nowrap">
                {fareStats
                  ? `納入 ${fareStats.includedCount} 筆，排除 ${fareStats.excludedCount} 筆`
                  : fareError || `以 ${baseCurrency} 為基準貨幣`}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <StatCard icon={<Banknote className="w-4 h-4" />} label="平均費用" value={fareStats ? formatMoney(fareStats.average, fareStats.baseCurrency) : '—'} sub="每筆有費用紀錄" color="text-emerald-400" />
              <StatCard icon={<BarChart3 className="w-4 h-4" />} label="花費最多類型" value={topFareCategory?.category || '—'} sub={topFareCategory ? formatMoney(topFareCategory.amount, fareStats.baseCurrency) : '尚無費用資料'} color="text-lime-400" />
            </div>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={(fareStats?.byMonth || []).slice(-8)}>
                  <XAxis dataKey="month" tick={axisStyle} axisLine={false} tickLine={false} />
                  <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={value => `${Math.round(value / 1000)}k`} />
                  <Tooltip contentStyle={tooltipStyle} formatter={value => [formatMoney(value, fareStats?.baseCurrency || baseCurrency), '花費']} />
                  <Bar dataKey="amount" fill="#34d399" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-app-fg/30 mt-3 truncate whitespace-nowrap">匯率來源：公開歷史匯率資料；結果會快取。</p>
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
                <div className="flex rounded-lg border border-app-fg/10 bg-app-fg/5 p-0.5">
                  {DASHBOARD_TIME_METRICS.map(metric => (
                    <button
                      key={metric.key}
                      type="button"
                      onClick={() => setTimeMetric(metric.key)}
                      className={`px-3 py-1 text-xs rounded-md transition-colors ${timeMetric === metric.key ? 'text-white' : 'text-app-fg/50 hover:text-app-fg'}`}
                      style={timeMetric === metric.key ? { backgroundColor: metric.color } : undefined}
                    >
                      {metric.shortLabel}
                    </button>
                  ))}
                </div>
                <div className="flex rounded-lg border border-app-fg/10 bg-app-fg/5 p-0.5">
                  <button
                    type="button"
                    onClick={() => setTimeScale('month')}
                    className={`px-3 py-1 text-xs rounded-md transition-colors ${timeScale === 'month' ? 'bg-sky-500 text-white' : 'text-app-fg/50 hover:text-app-fg'}`}
                  >
                    月
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimeScale('year')}
                    className={`px-3 py-1 text-xs rounded-md transition-colors ${timeScale === 'year' ? 'bg-sky-500 text-white' : 'text-app-fg/50 hover:text-app-fg'}`}
                  >
                    年
                  </button>
                </div>
              </div>
            )}
          >
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timeData}>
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
                  <Bar dataKey={selectedTimeMetric.dataKey} name={selectedTimeMetric.label} fill={selectedTimeMetric.color} radius={[4, 4, 0, 0]} />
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
          </Card>

          <Card title="類型分佈" icon={<Route className="w-4 h-4" />}>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categoryData} cx="50%" cy="50%" innerRadius={46} outerRadius={82} dataKey="count" nameKey="name">
                    {categoryData.map(row => <Cell key={row.name} fill={row.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
            </div>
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
              <p className="text-[11px] text-app-fg/30 mt-2 truncate whitespace-nowrap">地圖資料：Natural Earth。</p>
            </div>
            <div>
              <div className="grid grid-cols-1 gap-3 mb-3">
                <StatCard icon={<Globe className="w-4 h-4" />} label="到訪國家" value={stats.visitedCountries.size} sub={`共 ${stats.totalCountries}`} color="text-orange-400" />
              </div>
              <RankingList
                rows={stats.countryRankings}
                renderPrimary={row => row.country}
                renderMeta={row => `${CONTINENT_LABELS[row.continent] || row.continent}，${row.endpointCount} 次出發或到達`}
                emptyText="尚無國家資料"
                limit={5}
                onMore={() => openList(
                  '全部到訪國家',
                  stats.countryRankings,
                  row => row.country,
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
                        {place.typeLabel}{place.country ? ` · ${place.country}` : ''}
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
                  row => `${row.typeLabel}${row.country ? ` · ${row.country}` : ''}`,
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
              renderPrimary={row => row.country}
              renderMeta={row => `${row.distinctPlaces} 個地點 · 機場 ${row.airports} / 車站 ${row.stations} / 住宿 ${row.hotels} / 景點 ${row.attractions}`}
              emptyText="尚無各國地點資料"
              limit={8}
              onMore={() => openList(
                '全部各國地點統計',
                stats.countryPlaceStats,
                row => row.country,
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
    </div>
  );
}
