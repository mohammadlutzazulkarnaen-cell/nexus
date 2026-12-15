import { useId, type ReactNode } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { LucideIcon } from 'lucide-react';
import { Panel } from './ui';
import { fmtTime, fmtTimeShort, num } from '../utils/format';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

const ACCENT = '#65FFB5';
const CYAN = '#42D9FF';
const WARN = '#FFB547';
const VIOLET = '#A78BFA';
export const CHART_COLORS = { accent: ACCENT, cyan: CYAN, warn: WARN, violet: VIOLET, crit: '#FF5252', dim: '#8B98A9' };

function ChartTooltip({ active, payload, label, series, format }: any) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-xl border border-white/10 bg-[#0b0f14]/95 px-3 py-2 shadow-panel backdrop-blur">
      <div className="label !text-[9px] mb-1.5">{fmtTime(label)}</div>
      <div className="space-y-1">
        {series.map((s: ChartSeries) => {
          const entry = payload.find((p: any) => p.dataKey === s.key);
          if (!entry || entry.value === null || entry.value === undefined) return null;
          const value = Number(entry.value);
          return (
            <div key={s.key} className="flex items-center justify-between gap-5 text-[11.5px]">
              <span className="flex items-center gap-1.5 text-dim"><span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />{s.label}</span>
              <span className="font-mono text-ink">{format ? format(value) : `${value.toFixed(1)}%`}</span>
            </div>
          );
        })}
        {payload.every((p: any) => p.value === null || p.value === undefined) ? <div className="text-[11px] text-dim">Unavailable in this sample</div> : null}
      </div>
    </div>
  );
}

export function ActivityChart({
  data, series, height = 180, format, domain, unit = '%', ariaLabel,
}: {
  data: any[];
  series: ChartSeries[];
  height?: number;
  format?: (value: number) => string;
  domain?: [any, any];
  unit?: string;
  ariaLabel?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const tickFormat = (value: any) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return '';
    if (format) return format(n);
    return `${n}${unit}`;
  };
  return (
    <div style={{ height }} aria-label={ariaLabel} role="img">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 4, left: -10, bottom: 0 }}>
          <defs>
            {series.map((s, index) => (
              <linearGradient key={s.key} id={`grad-${uid}-${index}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.26} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="2 7" vertical={false} stroke="rgba(255,255,255,0.055)" />
          <XAxis
            dataKey="ts" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v) => fmtTimeShort(v)}
            tick={{ fill: '#778393', fontSize: 9.5 }} axisLine={false} tickLine={false} minTickGap={42}
          />
          <YAxis
            tickFormatter={tickFormat} tick={{ fill: '#778393', fontSize: 9.5 }} axisLine={false} tickLine={false}
            width={52} domain={domain ?? ['auto', 'auto']} tickCount={4}
          />
          <Tooltip
            content={<ChartTooltip series={series} format={format} />}
            cursor={{ stroke: 'rgba(255,255,255,0.14)', strokeWidth: 1, strokeDasharray: '3 3' }}
            isAnimationActive={false}
          />
          {series.map((s, index) => (
            <Area
              key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={1.8}
              fill={`url(#grad-${uid}-${index})`} connectNulls={false} dot={false}
              activeDot={{ r: 3, strokeWidth: 0, fill: s.color }} isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ChartPanel({
  label, title, value, unit, sub, data, series, height = 160, format, domain, icon: Icon, footer, emptyMessage, className = '',
}: {
  label: string;
  title?: string;
  value?: ReactNode;
  unit?: string;
  sub?: ReactNode;
  data: any[];
  series: ChartSeries[];
  height?: number;
  format?: (value: number) => string;
  domain?: [any, any];
  icon?: LucideIcon;
  footer?: ReactNode;
  emptyMessage?: string;
  className?: string;
}) {
  const hasAny = data.length > 0 && data.some((row) => series.some((s) => num(row[s.key]) !== null));
  return (
    <Panel className={`p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {Icon ? <Icon size={14} className="text-dim" strokeWidth={1.7} /> : null}
            <div className="label">{label}</div>
          </div>
          {title ? <div className="mt-1 font-display text-[14px] font-medium text-ink/90">{title}</div> : null}
        </div>
        <div className="text-right">
          {value !== undefined ? (
            <div className="flex items-baseline justify-end gap-1">
              <span className="font-display text-[20px] font-semibold leading-none text-ink tabular">{value}</span>
              {unit ? <span className="font-mono text-[10px] text-dim">{unit}</span> : null}
            </div>
          ) : null}
          {sub ? <div className="mt-1 text-[10.5px] text-dim">{sub}</div> : null}
        </div>
      </div>
      {hasAny ? (
        <ActivityChart data={data} series={series} height={height} format={format} domain={domain} unit={unit} ariaLabel={label} />
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.07] bg-white/[0.012] text-center" style={{ height }}>
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-dim/80">No data available</div>
          <div className="mt-1 max-w-[250px] text-[11.5px] leading-relaxed text-dim/70">{emptyMessage || 'Waiting for real telemetry samples. Unavailable metrics are never simulated.'}</div>
        </div>
      )}
      {footer ? <div className="mt-3 border-t border-white/[0.05] pt-2.5 text-[11px] leading-relaxed text-dim">{footer}</div> : null}
    </Panel>
  );
}

export function LegendDots({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5 text-[11px] text-dim">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}
