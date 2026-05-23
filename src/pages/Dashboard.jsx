import db from '@/api/localDb';
import { useState, useEffect } from 'react';

import { Link } from 'react-router-dom';
import { ArrowLeft, Globe, Plane, Clock, Map } from 'lucide-react';
import { getCategoryColor, formatDuration } from '../lib/tripHelpers';
import { detectTripCountries, getAirportCount } from '../lib/locationLookup';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend, AreaChart, Area
} from 'recharts';

const CONTINENTS = {
  'Asia': ['JP','CN','KR','TW','HK','MO','SG','TH','VN','MY','ID','PH','IN','PK','BD','LK','NP','MM','KH','LA','BN','MN','KZ','UZ','TJ','TM','KG','AZ','GE','AM','AF','IR','IQ','SA','AE','QA','KW','BH','OM','YE','JO','LB','SY','IL','PS','CY','TR'],
  'Europe': ['GB','FR','DE','IT','ES','PT','NL','BE','CH','AT','SE','NO','DK','FI','IS','IE','PL','CZ','SK','HU','RO','BG','HR','SI','RS','BA','ME','MK','AL','GR','LU','LV','LT','EE','BY','UA','MD','MT','LI','MC','AD','SM','VA'],
  'North America': ['US','CA','MX','GT','BZ','HN','SV','NI','CR','PA','CU','JM','HT','DO','PR','TT','BB','LC','VC','GD','AG','DM','KN','BS'],
  'South America': ['BR','AR','CL','CO','PE','VE','EC','BO','PY','UY','GY','SR','GF'],
  'Africa': ['ZA','NG','KE','ET','EG','MA','TN','DZ','LY','GH','TZ','UG','ZM','ZW','MZ','AO','CM','SN','CI','ML','BF','NE','TD','SO','SD','SS','ER','DJ','RW','BI','MW','NA','BW','LS','SZ','GA','CG','CD','CF','GN','SL','LR','TG','BJ','GM','GW','CV','ST','KM','MG','MU','SC','RE'],
  'Oceania': ['AU','NZ','FJ','PG','SB','VU','WS','TO','KI','FM','PW','MH','NR','TV'],
};

function getContinent(countryCode) {
  for (const [cont, codes] of Object.entries(CONTINENTS)) {
    if (codes.includes(countryCode)) return cont;
  }
  return 'Other';
}

export default function Dashboard() {
  const [trips, setTrips] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      const [t, s] = await Promise.all([
        db.entities.Trip.list('-date', 1000),
        db.entities.TripSettings.list('-created_date', 1),
      ]);
      setTrips(t);
      if (s.length > 0) setSettings(s[0]);
      setLoading(false);
    };
    load();
  }, []);

  if (loading) {
    return (
      <div className="fixed inset-0 bg-app-bg flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-app-fg/20 border-t-blue-500 rounded-full animate-spin" />
      </div>
    );
  }

  const totalTrips = trips.length;
  const totalKm = trips.reduce((sum, t) => sum + (t.distance_km || 0), 0);
  const totalMinutes = trips.reduce((sum, t) => sum + (t.duration_minutes || 0), 0);

  // Category breakdown
  const categories = {};
  trips.forEach(t => {
    if (!categories[t.category]) categories[t.category] = { count: 0, km: 0, minutes: 0 };
    categories[t.category].count++;
    categories[t.category].km += t.distance_km || 0;
    categories[t.category].minutes += t.duration_minutes || 0;
  });
  const categoryData = Object.entries(categories).map(([name, data]) => ({
    name, count: data.count, km: Math.round(data.km),
    hours: Math.round(data.minutes / 60),
    color: getCategoryColor(name, settings),
  })).sort((a, b) => b.count - a.count);

  // Monthly data
  const months = {};
  trips.forEach(t => {
    const m = t.date?.slice(0, 7);
    if (!m) return;
    if (!months[m]) months[m] = { month: m, count: 0, km: 0, minutes: 0 };
    months[m].count++;
    months[m].km += t.distance_km || 0;
    months[m].minutes += t.duration_minutes || 0;
  });
  const monthlyData = Object.values(months)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(m => ({ ...m, km: Math.round(m.km), hours: Math.round(m.minutes / 60) }))
    .slice(-18);

  // Cumulative km over time
  let cumKm = 0;
  const sortedTrips = [...trips].sort((a, b) => new Date(a.date) - new Date(b.date));
  const cumulativeData = sortedTrips
    .filter(t => t.distance_km)
    .map(t => { cumKm += t.distance_km; return { date: t.date, cumKm: Math.round(cumKm) }; });

  // Yearly data
  const years = {};
  trips.forEach(t => {
    const y = t.date?.slice(0, 4);
    if (!y) return;
    if (!years[y]) years[y] = { year: y, count: 0, km: 0, hours: 0 };
    years[y].count++;
    years[y].km += t.distance_km || 0;
    years[y].hours += (t.duration_minutes || 0) / 60;
  });
  const yearlyData = Object.values(years).sort((a, b) => a.year.localeCompare(b.year))
    .map(y => ({ ...y, km: Math.round(y.km), hours: Math.round(y.hours) }));

  // Country stats use local airport/country lookup only.
  let visitedCountries = new Set();
  let continentMap = {};
  const unknownStations = new Set();
  trips.forEach(t => {
    const detected = detectTripCountries(t);
    detected.countries.forEach(countryCode => {
      visitedCountries.add(countryCode);
      const cont = getContinent(countryCode);
      if (!continentMap[cont]) continentMap[cont] = new Set();
      continentMap[cont].add(countryCode);
    });
    detected.unknownStations.forEach(station => unknownStations.add(station));
  });
  const totalCountries = Object.values(CONTINENTS).flat().length;
  const continentData = Object.entries(CONTINENTS).map(([cont, codes]) => ({
    continent: cont,
    visited: continentMap[cont]?.size || 0,
    total: codes.length,
  })).filter(c => c.visited > 0);

  const tooltipStyle = { background: 'rgb(var(--app-panel))', border: '1px solid rgba(var(--app-fg)/0.1)', borderRadius: '8px', color: 'rgb(var(--app-fg))' };
  const axisStyle = { fill: 'rgba(var(--app-fg)/0.4)', fontSize: 10 };

  const statCard = (icon, label, value, sub, color = 'text-blue-500') => (
    <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4">
      <div className={`${color} mb-2`}>{icon}</div>
      <p className="text-xs text-app-fg/40 mb-1">{label}</p>
      <p className="text-2xl font-bold text-app-fg">{value}</p>
      {sub && <p className="text-xs text-app-fg/30 mt-1">{sub}</p>}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-app-bg overflow-y-auto">
      <div className="max-w-5xl mx-auto px-4 py-6">
        <div className="flex items-center gap-3 mb-6">
          <Link to="/" className="text-app-fg/40 hover:text-app-fg transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-xl font-bold text-app-fg">統計儀表板</h1>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          {statCard(<Plane className="w-5 h-5" />, '總行程數', totalTrips, `${categoryData.length} 種類型`, 'text-blue-500')}
          {statCard(<Map className="w-5 h-5" />, '總里程', `${Math.round(totalKm).toLocaleString()} km`, `平均 ${totalTrips > 0 ? Math.round(totalKm / totalTrips) : 0} km/次`, 'text-purple-500')}
          {statCard(<Clock className="w-5 h-5" />, '總乘車時間', formatDuration(totalMinutes), `平均 ${formatDuration(totalTrips > 0 ? Math.round(totalMinutes / totalTrips) : 0)}/次`, 'text-green-500')}
          {statCard(<Globe className="w-5 h-5" />, '已到訪國家', `${visitedCountries.size}`, `離線機場資料 ${getAirportCount()} 筆`, 'text-orange-500')}
        </div>

        {/* Category + Duration */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4">
            <h2 className="text-sm font-medium text-app-fg/70 mb-4">按類型分佈（次數）</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categoryData} cx="50%" cy="50%" innerRadius={45} outerRadius={80} dataKey="count" nameKey="name">
                    {categoryData.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend formatter={(v) => <span style={{ color: 'rgb(var(--app-fg))', fontSize: 11 }}>{v}</span>} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4">
            <h2 className="text-sm font-medium text-app-fg/70 mb-4">各類型里程 (km)</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryData} layout="vertical">
                  <XAxis type="number" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false} width={50} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v.toLocaleString()} km`, '里程']} />
                  <Bar dataKey="km" radius={[0, 4, 4, 0]}>
                    {categoryData.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Monthly trips + hours */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4">
            <h2 className="text-sm font-medium text-app-fg/70 mb-4">每月行程次數</h2>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData}>
                  <XAxis dataKey="month" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 9 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: 'rgba(148,163,184,0.7)' }} />
                  <Bar dataKey="count" name="行程數" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4">
            <h2 className="text-sm font-medium text-app-fg/70 mb-4">每月乘車時數 (hr)</h2>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData}>
                  <XAxis dataKey="month" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 9 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: 'rgba(148,163,184,0.7)' }} formatter={(v) => [`${v} hr`, '時數']} />
                  <Bar dataKey="hours" name="時數" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Cumulative km */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-6">
          <h2 className="text-sm font-medium text-app-fg/70 mb-4">累積里程（歷史趨勢）</h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={cumulativeData}>
                <defs>
                  <linearGradient id="kmGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="date" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 9 }} axisLine={false} tickLine={false}
                  tickFormatter={v => v?.slice(0, 7)} interval={Math.floor(cumulativeData.length / 6)} />
                <YAxis tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false}
                  tickFormatter={v => `${(v / 1000).toFixed(0)}k`} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v.toLocaleString()} km`, '累積里程']} />
                <Area type="monotone" dataKey="cumKm" stroke="#8b5cf6" fill="url(#kmGrad)" strokeWidth={2} dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Yearly overview */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-6">
          <h2 className="text-sm font-medium text-app-fg/70 mb-4">年度概覽</h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={yearlyData}>
                <XAxis dataKey="year" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="left" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="right" orientation="right" tick={{ fill: 'rgba(148,163,184,0.7)', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: 'rgba(148,163,184,0.7)' }} />
                <Legend formatter={(v) => <span style={{ color: 'rgb(148,163,184)', fontSize: 11 }}>{v}</span>} />
                <Bar yAxisId="left" dataKey="count" name="行程數" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="right" dataKey="km" name="里程(km)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Country / Continent section */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium text-app-fg/70">到訪國家（大洲分析）</h2>
          </div>

          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
              <div className="bg-app-fg/5 rounded-xl p-3 text-center">
                <p className="text-2xl font-bold text-orange-400">{visitedCountries.size}</p>
                <p className="text-xs text-app-fg/40 mt-1">已到訪國家</p>
              </div>
              <div className="bg-app-fg/5 rounded-xl p-3 text-center">
                <p className="text-2xl font-bold text-app-fg">{totalCountries}</p>
                <p className="text-xs text-app-fg/40 mt-1">全球國家總數</p>
              </div>
              <div className="bg-app-fg/5 rounded-xl p-3 text-center">
                <p className="text-2xl font-bold text-green-400">{Math.round(visitedCountries.size / totalCountries * 100)}%</p>
                <p className="text-xs text-app-fg/40 mt-1">覆蓋率</p>
              </div>
              <div className="bg-app-fg/5 rounded-xl p-3 text-center">
                <p className="text-2xl font-bold text-blue-400">{Object.keys(continentMap).length}</p>
                <p className="text-xs text-app-fg/40 mt-1">大洲數</p>
              </div>
            </div>

            <div className="space-y-3">
              {Object.entries(CONTINENTS).map(([cont, codes]) => {
                const visited = continentMap[cont]?.size || 0;
                if (visited === 0) return null;
                const pct = Math.round(visited / codes.length * 100);
                const colors = { Asia: '#3b82f6', Europe: '#10b981', 'North America': '#f59e0b', 'South America': '#22c55e', Africa: '#f97316', Oceania: '#a855f7', Other: '#6b7280' };
                const color = colors[cont] || '#6b7280';
                return (
                  <div key={cont} className="flex items-center gap-3">
                    <span className="text-xs text-app-fg/60 w-28 flex-shrink-0">{cont}</span>
                    <div className="flex-1 bg-app-fg/5 rounded-full h-2">
                      <div className="h-2 rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
                    </div>
                    <span className="text-xs text-app-fg/50 w-16 text-right flex-shrink-0">{visited}/{codes.length} 國</span>
                  </div>
                );
              })}
            </div>

            {unknownStations.size > 0 && (
              <p className="text-xs text-app-fg/30 mt-4">
                未能以離線資料辨識 {unknownStations.size} 個站點：
                {[...unknownStations].slice(0, 6).join('、')}
                {unknownStations.size > 6 ? '…' : ''}
              </p>
            )}
          </>
        </div>
      </div>
    </div>
  );
}
