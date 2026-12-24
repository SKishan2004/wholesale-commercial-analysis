import React from 'react';
import { BarChart3 } from 'lucide-react';

export const SurfaceCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div className={`bg-white border border-[#c9d4e3] ${className}`}>
    {children}
  </div>
);

export const KpiCard: React.FC<{
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  iconTone?: 'navy' | 'blue' | 'teal' | 'green' | 'red' | 'amber';
  valueTone?: 'default' | 'green' | 'red' | 'amber';
  trailing?: React.ReactNode;
}> = ({
  title,
  value,
  subtitle,
  icon,
  iconTone = 'blue',
  valueTone = 'default',
  trailing
}) => {
  const accentBorderMap = {
    navy: 'border-t-[#071a38]',
    blue: 'border-t-[#0044b8]',
    teal: 'border-t-[#0369a1]',
    green: 'border-t-[#067647]',
    red: 'border-t-[#b42318]',
    amber: 'border-t-[#b54708]'
  };
  const iconToneMap = {
    navy: 'text-[#071a38]',
    blue: 'text-[#0044b8]',
    teal: 'text-[#0369a1]',
    green: 'text-[#067647]',
    red: 'text-[#b42318]',
    amber: 'text-[#b54708]'
  };
  const valueToneMap = {
    default: 'text-[#071a38]',
    green: 'text-[#067647]',
    red: 'text-[#b42318]',
    amber: 'text-[#b54708]'
  };

  return (
    <div
      className={`bg-white border border-[#c9d4e3] border-t-[3px] ${accentBorderMap[iconTone]} px-3.5 py-2.5 flex flex-col justify-between min-h-[82px]`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 leading-tight truncate">
          {title}
        </span>
        <span className={`shrink-0 ${iconToneMap[iconTone]}`}>{icon}</span>
      </div>
      <div className="mt-1.5">
        <div className={`text-[19px] font-bold tabular-nums leading-tight tracking-tight ${valueToneMap[valueTone]}`}>
          {value}
        </div>
        <div className="flex items-center justify-between gap-1.5 mt-0.5">
          <span className="text-[10px] font-medium text-slate-500 truncate">{subtitle}</span>
          {trailing}
        </div>
      </div>
    </div>
  );
};

export const ChartCard: React.FC<{
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, badge, children, className = '' }) => (
  <SurfaceCard className={`p-3.5 min-w-0 ${className}`}>
    <div className="flex flex-wrap items-center justify-between gap-2 mb-2 pb-1.5 border-b border-[#e6ecf4]">
      <div className="min-w-0">
        <h3 className="text-xs font-bold uppercase tracking-wide text-[#071a38] leading-tight">{title}</h3>
        {subtitle && <p className="text-[10px] text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {badge}
    </div>
    {children}
  </SurfaceCard>
);

export const EmptyChartState: React.FC<{
  title: string;
  message: string;
  height?: number;
  action?: React.ReactNode;
}> = ({ title, message, height = 210, action }) => (
  <div
    style={{ height }}
    className="flex flex-col items-center justify-center text-center px-5 bg-[#f4f7fb] border border-dashed border-[#b6c6dc]"
  >
    <BarChart3 className="w-6 h-6 text-slate-400 mb-1.5" />
    <p className="text-xs font-bold text-[#071a38]">{title}</p>
    <p className="text-[11px] text-slate-500 mt-0.5 max-w-xs">{message}</p>
    {action && <div className="mt-2.5">{action}</div>}
  </div>
);

export const StatusPill: React.FC<{
  label: string;
  tone: 'green' | 'blue' | 'amber' | 'red' | 'slate' | 'navy';
}> = ({ label, tone }) => {
  const toneMap = {
    green: 'bg-[#ecfdf3] text-[#05603a] border-[#abefc6]',
    blue: 'bg-[#eff4ff] text-[#0044b8] border-[#b2ccff]',
    amber: 'bg-[#fffaeb] text-[#93370d] border-[#fedf89]',
    red: 'bg-[#fef3f2] text-[#912018] border-[#fecdca]',
    slate: 'bg-[#f1f5f9] text-[#334155] border-[#cbd5e1]',
    navy: 'bg-[#e6edf7] text-[#071a38] border-[#9fb3ce]'
  };
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide border whitespace-nowrap ${toneMap[tone]}`}>
      {label}
    </span>
  );
};

export const ActionButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'success' | 'danger';
    size?: 'sm' | 'md';
  }
> = ({ variant = 'primary', size = 'sm', className = '', ...props }) => {
  const variants = {
    primary: 'bg-[#0044b8] hover:bg-[#003594] text-white border border-[#0044b8]',
    secondary: 'bg-white hover:bg-[#f0f4fa] text-[#071a38] border border-[#9fb3ce]',
    success: 'bg-[#067647] hover:bg-[#05603a] text-white border border-[#067647]',
    danger: 'bg-white hover:bg-[#fef3f2] text-[#b42318] border border-[#fecdca]'
  };
  const sizes = {
    sm: 'px-2.5 py-1 text-[11px]',
    md: 'px-3.5 py-1.5 text-xs'
  };
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
    />
  );
};
