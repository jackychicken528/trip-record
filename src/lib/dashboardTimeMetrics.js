export const DASHBOARD_TIME_METRICS = [
  {
    key: 'count',
    dataKey: 'count',
    label: '行程數',
    shortLabel: '行程',
    color: '#38bdf8',
  },
  {
    key: 'km',
    dataKey: 'km',
    label: '距離',
    shortLabel: '距離',
    color: '#a78bfa',
  },
  {
    key: 'hours',
    dataKey: 'hours',
    label: '時數',
    shortLabel: '時數',
    color: '#34d399',
  },
];

export function getDashboardTimeMetric(key) {
  return DASHBOARD_TIME_METRICS.find(metric => metric.key === key) || DASHBOARD_TIME_METRICS[0];
}
