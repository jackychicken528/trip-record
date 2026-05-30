export default function StatCard({ icon, label, value, sub, color = 'text-sky-400', className = '' }) {
  return (
    <div className={`min-w-0 bg-app-panel border border-app-fg/10 rounded-lg p-4 ${className}`}>
      <div className={`${color} mb-2`}>{icon}</div>
      <p className="text-xs text-app-fg/45 mb-1 truncate whitespace-nowrap">{label}</p>
      <p className="text-2xl font-bold text-app-fg tracking-normal truncate whitespace-nowrap">{value}</p>
      {sub && <p className="text-xs text-app-fg/35 mt-1 truncate whitespace-nowrap">{sub}</p>}
    </div>
  );
}
