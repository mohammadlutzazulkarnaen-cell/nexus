import { AlertTriangle, Check, ChevronDown, Clock, Info, MinusCircle, ShieldAlert, Sparkles, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Panel, ProgressBar, StatusBadge } from '../components/ui';
import { fmtNumber } from '../utils/format';

type EvidenceEntry = { type?: string; text?: string } | string;

export function EvidenceList({ evidence, className = '', limit }: { evidence?: EvidenceEntry[]; className?: string; limit?: number }) {
  if (!evidence || !evidence.length) return null;
  const items = limit ? evidence.slice(0, limit) : evidence;
  return (
    <ul className={`space-y-1.5 ${className}`}>
      {items.map((entry, index) => {
        const type = typeof entry === 'string' ? 'measured' : (entry.type || 'reference');
        const text = typeof entry === 'string' ? entry : entry.text || '';
        const tag = type === 'measured' ? 'MEASURED' : type === 'estimated' ? 'ESTIMATED' : type === 'unavailable' ? 'UNAVAILABLE' : 'NOTE';
        const tagStyle = type === 'measured' ? 'text-accent/85 border-accent/20' : type === 'estimated' ? 'text-warn/90 border-warn/20' : type === 'unavailable' ? 'text-dim/80 border-white/10' : 'text-cyan/80 border-cyan/15';
        return (
          <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-dim">
            <span className={`mt-[1px] shrink-0 rounded border px-1.5 py-[1px] font-mono text-[8.5px] tracking-[0.1em] ${tagStyle}`}>{tag}</span>
            <span className="min-w-0 break-words text-ink/75">{text}</span>
          </li>
        );
      })}
      {limit && evidence.length > limit ? (
        <li className="pl-1 font-mono text-[10px] text-dim/70">+ {evidence.length - limit} more evidence item(s)</li>
      ) : null}
    </ul>
  );
}

export function HealthComponentCard({ component }: { component: any }) {
  if (!component) return null;
  return (
    <Panel className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-display text-[15px] font-medium text-ink">{component.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] text-dim">
            <span className="font-mono uppercase tracking-[0.1em]">Confidence: {component.confidence || 'Not assessed'}</span>
            {component.score !== null && component.score !== undefined ? (
              <span className="font-mono text-dim/80">· Index {fmtNumber(component.score, 0)}/100</span>
            ) : null}
          </div>
        </div>
        <StatusBadge status={component.status} />
      </div>
      <p className="mt-3 text-[12.5px] leading-relaxed text-ink/80">{component.summary}</p>
      <div className="mt-3 rounded-xl border border-white/[0.05] bg-black/15 p-3">
        <div className="label mb-2 !text-[9px]">Evidence</div>
        <EvidenceList evidence={component.evidence} />
      </div>
      <div className="mt-2.5 text-[10.5px] leading-relaxed text-dim/80">
        <span className="font-mono uppercase tracking-[0.1em] text-dim/70">Method: </span>{component.method}
      </div>
    </Panel>
  );
}

export function LongevityCard({ item, bare = false }: { item: any; bare?: boolean }) {
  if (!item) return null;
  const estimated = item.status === 'ESTIMATED' && Array.isArray(item.range_years);
  const body = (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="label !text-[9.5px]">Hardware Longevity Estimation</div>
          <div className="mt-1 font-display text-[15px] font-medium text-ink">{item.title}</div>
        </div>
        {estimated ? (
          <div className="text-right">
            <div className="font-display text-[21px] font-semibold leading-none text-accent">{item.range_label}</div>
            <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-dim">Confidence: {item.confidence}</div>
          </div>
        ) : (
          <div className="text-right">
            <div className="font-display text-[16px] font-semibold leading-none text-dim">INSUFFICIENT DATA</div>
            <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-dim/70">No estimate shown</div>
          </div>
        )}
      </div>
      <p className="mt-3 text-[12.5px] leading-relaxed text-ink/80">{item.explanation}</p>
      {item.evidence?.length ? (
        <ul className="mt-3 space-y-1.5">
          {item.evidence.slice(0, 5).map((line: string, index: number) => (
            <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-dim">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-cyan/70" />
              <span className="break-words text-ink/70">{line}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {estimated ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-white/[0.05] bg-black/15 p-3">
            <div className="label mb-1.5 !text-[9px]">Workload assumptions</div>
            <ul className="space-y-1">
              {(item.assumptions || []).map((line: string, index: number) => (
                <li key={index} className="text-[11px] leading-relaxed text-dim">{line}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-white/[0.05] bg-black/15 p-3">
            <div className="label mb-1.5 !text-[9px]">Limitations</div>
            <ul className="space-y-1">
              {(item.limitations || []).slice(0, 3).map((line: string, index: number) => (
                <li key={index} className="text-[11px] leading-relaxed text-dim">{line}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : (item.assumptions?.length ? (
        <div className="mt-3 rounded-xl border border-white/[0.05] bg-black/15 p-3">
          <div className="label mb-1.5 !text-[9px]">What would be needed</div>
          <ul className="space-y-1">
            {(item.assumptions || []).map((line: string, index: number) => (
              <li key={index} className="text-[11px] leading-relaxed text-dim">{line}</li>
            ))}
          </ul>
        </div>
      ) : null)}
    </div>
  );
  if (bare) return body;
  return <Panel className="p-4 sm:p-5">{body}</Panel>;
}

export function BottleneckCard({ finding }: { finding: any }) {
  if (!finding) return null;
  const detected = finding.status === 'detected';
  const insufficient = finding.status === 'insufficient_data';
  return (
    <Panel className={`p-4 sm:p-5 ${detected ? '!border-warn/25' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="label !text-[9px]">{finding.component} check</div>
          <div className="mt-1 font-display text-[15px] font-medium text-ink">{finding.title}</div>
        </div>
        <StatusBadge status={finding.status === 'detected' ? 'DETECTED' : insufficient ? 'INSUFFICIENT DATA' : 'NOT DETECTED'} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-dim">
        <span className="font-mono uppercase tracking-[0.1em]">Confidence: {finding.confidence}</span>
        {detected ? <span className="rounded-full border border-warn/25 bg-warn/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-warn">{finding.severity}</span> : null}
      </div>
      <p className="mt-3 text-[12.5px] leading-relaxed text-ink/80">{finding.explanation}</p>
      <ul className="mt-3 space-y-1.5">
        {(finding.evidence || []).map((line: string, index: number) => (
          <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-dim">
            <span className={`mt-[7px] h-1 w-1 shrink-0 rounded-full ${detected ? 'bg-warn/80' : 'bg-cyan/60'}`} />
            <span className="break-words text-ink/70">{line}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 rounded-xl border border-white/[0.05] bg-black/15 px-3.5 py-3">
        <div className="label mb-1 !text-[9px]">Recommendation</div>
        <p className="text-[12px] leading-relaxed text-ink/80">{finding.recommendation}</p>
      </div>
    </Panel>
  );
}

function criterionTone(meets: string): 'accent' | 'cyan' | 'crit' | 'dim' {
  if (meets === 'recommended') return 'accent';
  if (meets === 'minimum') return 'cyan';
  if (meets === 'below') return 'crit';
  return 'dim';
}

function meetsLabel(meets: string): string {
  if (meets === 'recommended') return 'Meets recommended';
  if (meets === 'minimum') return 'Meets minimum';
  if (meets === 'below') return 'Below minimum';
  return 'Not evaluated';
}

export function ReadinessCard({ workload, compact = false }: { workload: any; compact?: boolean }) {
  if (!workload) return null;
  const criteria = workload.criteria || [];
  return (
    <Panel className="flex h-full flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="label !text-[9px]">{workload.id?.replace(/_/g, ' ')}</div>
          <h3 className="mt-1 font-display text-[16px] font-medium text-ink">{workload.name}</h3>
          {!compact ? <p className="mt-1 text-[11.5px] leading-relaxed text-dim">{workload.description}</p> : null}
        </div>
        <StatusBadge status={workload.rating} />
      </div>
      <p className="mt-3 text-[12.5px] leading-relaxed text-ink/80">{workload.summary}</p>

      {criteria.length ? (
        <div className="mt-4 space-y-2.5">
          {criteria.map((c: any) => {
            const isNumeric = typeof c.minimum === 'number';
            return (
              <div key={c.key}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11.5px] text-ink/80">{c.label}</div>
                    <div className="mt-0.5 font-mono text-[9.5px] leading-relaxed text-dim">
                      {c.actual} · {isNumeric ? `min ${c.minimum}${c.unit ? ' ' + c.unit : ''} / rec ${c.recommended}${c.unit ? ' ' + c.unit : ''}` : `minimum: ${c.minimum} / recommended: ${c.recommended}`}
                    </div>
                  </div>
                  <span className={`shrink-0 font-mono text-[9px] uppercase tracking-[0.08em] ${c.meets === 'recommended' ? 'text-accent' : c.meets === 'minimum' ? 'text-cyan' : c.meets === 'below' ? 'text-crit' : 'text-dim'}`}>
                    {meetsLabel(c.meets)}
                  </span>
                </div>
                <ProgressBar value={(c.credit ?? 0) * 100} tone={criterionTone(c.meets)} height="h-1" className="mt-1.5" />
              </div>
            );
          })}
        </div>
      ) : null}

      {workload.limitations?.length ? (
        <div className="mt-4">
          <div className="label mb-1.5 !text-[9px]">Limitations</div>
          <ul className="space-y-1.5">
            {workload.limitations.slice(0, compact ? 2 : 4).map((line: string, index: number) => (
              <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink/70">
                <MinusCircle size={12} className="mt-0.5 shrink-0 text-warn/80" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {workload.improvements?.length ? (
        <div className="mt-3 rounded-xl border border-cyan/10 bg-cyan/[0.035] px-3.5 py-3">
          <div className="label mb-1.5 !text-[9px] text-cyan/80">Recommended improvements</div>
          <ul className="space-y-1.5">
            {workload.improvements.slice(0, compact ? 2 : 3).map((line: string, index: number) => (
              <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink/75">
                <Check size={12} className="mt-0.5 shrink-0 text-cyan" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {workload.supporting?.length ? (
        <div className="mt-3">
          <div className="label mb-1.5 !text-[9px]">Supporting findings</div>
          <ul className="space-y-1">
            {workload.supporting.slice(0, compact ? 2 : 4).map((line: string, index: number) => (
              <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-dim">
                <Check size={12} className="mt-0.5 shrink-0 text-accent/80" />
                <span className="text-ink/65">{line}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-auto pt-4 text-[10px] leading-relaxed text-dim/60">
        Rule-based requirements profile: <span className="font-mono uppercase tracking-[0.08em] text-dim/80">{workload.profile || 'balanced'}</span>. Not a universal benchmark ranking.
      </div>
    </Panel>
  );
}

const SEVERITY_STYLE: Record<string, { border: string; icon: typeof Info; color: string; label: string }> = {
  critical: { border: '!border-crit/30', icon: ShieldAlert, color: 'text-crit', label: 'Critical' },
  warning: { border: '!border-warn/25', icon: AlertTriangle, color: 'text-warn', label: 'Warning' },
  recommendation: { border: '!border-cyan/20', icon: Sparkles, color: 'text-cyan', label: 'Recommendation' },
  info: { border: '', icon: Info, color: 'text-dim', label: 'Information' },
};

export function InsightCard({ insight }: { insight: any }) {
  if (!insight) return null;
  const style = SEVERITY_STYLE[insight.severity] || SEVERITY_STYLE.info;
  const Icon = style.icon;
  return (
    <div className={`rounded-2xl border border-white/[0.06] bg-white/[0.018] p-4 sm:p-5 ${style.border}`}>
      <div className="flex items-start gap-3">
        <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-black/20 ${style.color}`}>
          <Icon size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`font-mono text-[9.5px] uppercase tracking-[0.14em] ${style.color}`}>{style.label}</span>
            {insight.category ? <span className="chip !py-0.5 !text-[9px]">{insight.category}</span> : null}
          </div>
          <h3 className="mt-1 font-display text-[15px] font-medium text-ink">{insight.title}</h3>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink/80">{insight.message}</p>
          {insight.evidence?.length ? (
            <ul className="mt-3 space-y-1.5">
              {insight.evidence.map((line: string, index: number) => (
                <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-dim">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-white/25" />
                  <span className="break-words text-ink/65">{line}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {insight.recommendation ? (
            <div className="mt-3 rounded-xl border border-white/[0.05] bg-black/15 px-3.5 py-2.5">
              <span className="label !text-[9px]">What to do</span>
              <p className="mt-1 text-[12px] leading-relaxed text-ink/80">{insight.recommendation}</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ConceptNote({ icon: Icon = Clock, title, children }: { icon?: typeof Info; title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.018] px-3.5 py-3">
      <Icon size={14} className="mt-0.5 shrink-0 text-cyan" />
      <div>
        <div className="font-display text-[12.5px] font-medium text-ink/90">{title}</div>
        <div className="mt-0.5 text-[11.5px] leading-relaxed text-dim">{children}</div>
      </div>
    </div>
  );
}

export function FindingIcon({ ok }: { ok: boolean }) {
  return ok ? <Check size={13} className="text-accent" /> : <X size={13} className="text-crit" />;
}

export { ChevronDown };
