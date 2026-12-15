import type { HTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { useNexusStore } from '../stores/useNexusStore';
import { clamp } from '../utils/format';

export function Panel({ className = '', children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`panel ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function PageHeader({
  eyebrow, title, description, actions,
}: { eyebrow: string; title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <div className="eyebrow mb-2">{eyebrow}</div>
        <h1 className="font-display text-[28px] font-semibold leading-tight text-ink sm:text-[34px]">{title}</h1>
        {description ? <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-dim">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  EXCELLENT: 'text-accent border-accent/25 bg-accent/10',
  READY: 'text-accent border-accent/25 bg-accent/10',
  GOOD: 'text-cyan border-cyan/25 bg-cyan/10',
  'NOT DETECTED': 'text-cyan border-cyan/25 bg-cyan/10',
  FAIR: 'text-warn border-warn/25 bg-warn/10',
  MODERATE: 'text-warn border-warn/25 bg-warn/10',
  DETECTED: 'text-warn border-warn/25 bg-warn/10',
  WARNING: 'text-warn border-warn/25 bg-warn/10',
  RECOMMENDATION: 'text-cyan border-cyan/25 bg-cyan/10',
  CAUTION: 'text-[#FF8A47] border-[#FF8A47]/30 bg-[#FF8A47]/10',
  CRITICAL: 'text-crit border-crit/30 bg-crit/10',
  LIMITED: 'text-crit border-crit/30 bg-crit/10',
  ERROR: 'text-crit border-crit/30 bg-crit/10',
  UNKNOWN: 'text-dim border-white/10 bg-white/[0.03]',
  'INSUFFICIENT DATA': 'text-dim border-white/10 bg-white/[0.03]',
  INSUFFICIENT_DATA: 'text-dim border-white/10 bg-white/[0.03]',
  INFO: 'text-dim border-white/10 bg-white/[0.03]',
  SUCCESS: 'text-accent border-accent/25 bg-accent/10',
};

const DOT_COLORS: Record<string, string> = {
  EXCELLENT: 'bg-accent', READY: 'bg-accent', GOOD: 'bg-cyan', 'NOT DETECTED': 'bg-cyan',
  FAIR: 'bg-warn', MODERATE: 'bg-warn', DETECTED: 'bg-warn', WARNING: 'bg-warn', RECOMMENDATION: 'bg-cyan',
  CAUTION: 'bg-[#FF8A47]', CRITICAL: 'bg-crit', LIMITED: 'bg-crit', ERROR: 'bg-crit',
  UNKNOWN: 'bg-dim', 'INSUFFICIENT DATA': 'bg-dim', INSUFFICIENT_DATA: 'bg-dim', INFO: 'bg-dim', SUCCESS: 'bg-accent',
};

export function StatusBadge({ status, className = '', dot = true }: { status?: string | null; className?: string; dot?: boolean }) {
  const raw = String(status || 'UNKNOWN');
  const key = raw.toUpperCase();
  const label = key.replace(/_/g, ' ');
  const style = STATUS_STYLES[key] || STATUS_STYLES.UNKNOWN;
  const dotColor = DOT_COLORS[key] || 'bg-dim';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.12em] ${style} ${className}`}>
      {dot ? <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} /> : null}
      {label}
    </span>
  );
}

export function StatusDot({ tone = 'dim', pulse = false, className = '' }: { tone?: 'accent' | 'cyan' | 'warn' | 'crit' | 'dim'; pulse?: boolean; className?: string }) {
  const colors = { accent: 'bg-accent', cyan: 'bg-cyan', warn: 'bg-warn', crit: 'bg-crit', dim: 'bg-dim' };
  return (
    <span className={`relative inline-flex h-2 w-2 ${className}`}>
      {pulse ? <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-50 ${colors[tone]}`} /> : null}
      <span className={`relative inline-flex h-2 w-2 rounded-full ${colors[tone]}`} />
    </span>
  );
}

export function ProgressBar({ value, tone = 'accent', className = '', height = 'h-1.5' }: { value: any; tone?: 'accent' | 'cyan' | 'warn' | 'crit' | 'dim'; className?: string; height?: string }) {
  const n = Number(value);
  const pct = Number.isFinite(n) ? clamp(n, 0, 100) : 0;
  const colors = { accent: 'bg-accent', cyan: 'bg-cyan', warn: 'bg-warn', crit: 'bg-crit', dim: 'bg-dim' };
  return (
    <div className={`w-full overflow-hidden rounded-full bg-white/[0.06] ${height} ${className}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${colors[tone]} transition-[width] duration-500 ease-out`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function toneForPercent(value: any, warnAt = 80, critAt = 92): 'accent' | 'warn' | 'crit' {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'accent';
  if (n >= critAt) return 'crit';
  if (n >= warnAt) return 'warn';
  return 'accent';
}

export function MetricTile({
  label, value, unit, sub, icon: Icon, tone = 'default', className = '', progress,
}: {
  label: string; value: ReactNode; unit?: string; sub?: ReactNode; icon?: LucideIcon;
  tone?: 'default' | 'accent' | 'cyan' | 'warn' | 'crit'; className?: string; progress?: number | null;
}) {
  const valueTone = { default: 'text-ink', accent: 'text-accent', cyan: 'text-cyan', warn: 'text-warn', crit: 'text-crit' }[tone];
  const iconTone = { default: 'text-dim', accent: 'text-accent', cyan: 'text-cyan', warn: 'text-warn', crit: 'text-crit' }[tone];
  const barTone = tone === 'default' ? 'accent' : tone;
  return (
    <div className={`rounded-2xl border border-white/[0.06] bg-white/[0.018] p-4 ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="label">{label}</div>
        {Icon ? <Icon size={15} className={iconTone} strokeWidth={1.7} /> : null}
      </div>
      <div className="mt-2.5 flex items-baseline gap-1.5">
        <span className={`font-display text-[24px] font-semibold leading-none tabular ${valueTone}`}>{value}</span>
        {unit ? <span className="font-mono text-[11px] text-dim">{unit}</span> : null}
      </div>
      {typeof progress === 'number' ? <ProgressBar value={progress} tone={barTone} className="mt-3" /> : null}
      {sub ? <div className="mt-2 text-[11.5px] leading-snug text-dim">{sub}</div> : null}
    </div>
  );
}

export function SectionHeader({ eyebrow, title, description, right, className = '' }: { eyebrow?: string; title: string; description?: string; right?: ReactNode; className?: string }) {
  return (
    <div className={`mb-4 flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div>
        {eyebrow ? <div className="eyebrow mb-1.5">{eyebrow}</div> : null}
        <h2 className="font-display text-[19px] font-semibold text-ink sm:text-[21px]">{title}</h2>
        {description ? <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-dim">{description}</p> : null}
      </div>
      {right ? <div className="flex flex-wrap items-center gap-2">{right}</div> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, message, action, className = '' }: { icon?: LucideIcon; title: string; message?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/[0.08] bg-white/[0.012] px-5 py-9 text-center ${className}`}>
      {Icon ? <Icon size={22} className="mb-1 text-dim" strokeWidth={1.5} /> : null}
      <div className="font-display text-[15px] font-medium text-ink/85">{title}</div>
      {message ? <div className="max-w-md text-[12.5px] leading-relaxed text-dim">{message}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function UnavailableValue({ text = 'Unavailable' }: { text?: string }) {
  return <span className="font-sans text-[13px] font-normal italic text-dim/80">{text}</span>;
}

export function InfoNote({ children, tone = 'default', className = '' }: { children: ReactNode; tone?: 'default' | 'warn'; className?: string }) {
  const style = tone === 'warn' ? 'border-warn/20 bg-warn/[0.055] text-[#E8C68B]' : 'border-white/[0.06] bg-white/[0.02] text-dim';
  return <div className={`rounded-xl border px-3.5 py-2.5 text-[11.5px] leading-relaxed ${style} ${className}`}>{children}</div>;
}

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div className={`animate-shimmer rounded-xl bg-[linear-gradient(90deg,rgba(255,255,255,0.03)_25%,rgba(255,255,255,0.07)_50%,rgba(255,255,255,0.03)_75%)] bg-[length:200%_100%] ${className}`} />
  );
}

export function OfflineBanner({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const connected = useNexusStore((s) => s.status.agent_connected);
  const reconnectAgent = useNexusStore((s) => s.reconnectAgent);
  if (connected) return null;
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/25 bg-warn/[0.06] ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'} ${className}`}>
      <div className="flex items-start gap-3">
        <WifiOff size={17} className="mt-0.5 shrink-0 text-warn" />
        <div>
          <div className="font-display text-[13px] font-medium text-ink">Desktop Agent offline — live data unavailable</div>
          {!compact ? (
            <div className="mt-0.5 text-[12px] leading-relaxed text-dim">
              Start the NEXUS Desktop Agent on this computer. NEXUS never simulates hardware readings, so live values stay unavailable until the agent reconnects.
            </div>
          ) : null}
        </div>
      </div>
      <button className="btn btn-warn !py-1.5 !text-[11.5px]" onClick={() => void reconnectAgent()}>
        <RefreshCw size={13} /> Retry connection
      </button>
    </div>
  );
}

export function WarningLine({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-[12px] leading-relaxed text-warn/90">
      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

export function Divider({ className = '' }: { className?: string }) {
  return <div className={`h-px w-full bg-white/[0.06] ${className}`} />;
}

export function KeyValue({ label, value, mono = false, className = '' }: { label: string; value: ReactNode; mono?: boolean; className?: string }) {
  return (
    <div className={className}>
      <div className="label !text-[9.5px] !tracking-[0.16em]">{label}</div>
      <div className={`mt-1 break-words text-[13px] text-ink/90 ${mono ? 'font-mono text-[12px]' : ''}`}>{value}</div>
    </div>
  );
}
