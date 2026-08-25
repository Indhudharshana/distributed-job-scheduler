import React from 'react';

export const StatCard: React.FC<{
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ReactNode;
  trend?: {
    value: string | number;
    isPositive: boolean;
  };
  variant?: 'default' | 'blue' | 'emerald' | 'amber' | 'rose' | 'purple';
}> = ({ title, value, subtitle, icon, trend, variant = 'default' }) => {
  const borderVariants = {
    default: 'border-[#1e293b]',
    blue: 'border-blue-500/20 bg-blue-950/10',
    emerald: 'border-emerald-500/20 bg-emerald-950/10',
    amber: 'border-amber-500/20 bg-amber-950/10',
    rose: 'border-rose-500/20 bg-rose-950/10',
    purple: 'border-purple-500/20 bg-purple-950/10',
  };

  const iconVariants = {
    default: 'bg-[#1e293b] text-gray-400',
    blue: 'bg-blue-500/10 text-blue-400 border border-blue-500/20',
    emerald: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
    amber: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
    rose: 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
    purple: 'bg-purple-500/10 text-purple-400 border border-purple-500/20',
  };

  return (
    <div
      className={`p-5 rounded-2xl bg-[#0f172a] border transition-all duration-200 hover:border-gray-700 shadow-md ${borderVariants[variant]}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">{title}</span>
        {icon && <div className={`p-2 rounded-xl ${iconVariants[variant]}`}>{icon}</div>}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-2xl font-bold tracking-tight text-gray-100 font-mono">{value}</span>
        {trend && (
          <span
            className={`text-xs font-medium ${
              trend.isPositive ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {trend.isPositive ? '↑' : '↓'} {trend.value}
          </span>
        )}
      </div>
      {subtitle && <p className="mt-1 text-xs text-gray-500">{subtitle}</p>}
    </div>
  );
};
