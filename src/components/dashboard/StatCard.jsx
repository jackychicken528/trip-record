export default function StatCard({ icon, label, value, sub, color = 'text-sky-400', className = '' }) {
  return (
    <div className={`min-w-0 rounded-xl bg-app-fg/[0.045] p-4 ${className}`}>
      <div className={`${color} mb-2`}>{icon}</div>
      <p className="mb-1 text-[12px] text-app-secondary">{label}</p>
      <p className="text-[24px] font-bold tracking-[-0.02em] text-app-fg [overflow-wrap:anywhere]">{value}</p>
      {sub && <p className="mt-1 text-[12px] leading-relaxed text-app-secondary">{sub}</p>}
    </div>
  );
}
