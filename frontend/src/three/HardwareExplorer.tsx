import { Component, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, Info, RotateCcw, ShieldAlert, Wrench, X } from 'lucide-react';
import { useNexusStore } from '../stores/useNexusStore';
import { COMPONENT_META, COMPONENT_ORDER } from '../hardware/meta';
import { EvidenceList, LongevityCard } from '../modules/AnalysisCards';
import { StatusBadge } from '../components/ui';
import type { ComponentKey } from '../types';
import { num } from '../utils/format';
import MotherboardCanvas from './MotherboardScene';

export function statusColor(status?: string): string {
  switch (status) {
    case 'EXCELLENT':
    case 'GOOD':
      return '#65FFB5';
    case 'FAIR':
    case 'CAUTION':
      return '#FFB547';
    case 'CRITICAL':
      return '#FF5252';
    default:
      return '#5E6A77';
  }
}

class ExplorerErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#06090D] p-6 text-center">
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-warn">3D hardware explorer unavailable</div>
          <div className="max-w-sm text-[12.5px] leading-relaxed text-dim">WebGL could not be initialized in this browser. Use the component buttons below to inspect every detected hardware component.</div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function HardwareExplorer() {
  const inventory = useNexusStore((s) => s.inventory);
  const telemetry = useNexusStore((s) => s.telemetry);
  const status = useNexusStore((s) => s.status);
  const analysis = useNexusStore((s) => s.analysis);
  const settings = useNexusStore((s) => s.settings);
  const selected = useNexusStore((s) => s.selectedComponent);
  const setSelected = useNexusStore((s) => s.setSelectedComponent);
  const [resetSignal, setResetSignal] = useState(0);
  const cursorCleanup = useRef<(() => void) | null>(null);
  if (!cursorCleanup.current) {
    cursorCleanup.current = () => { document.body.style.cursor = 'auto'; };
  }

  const live = Boolean(status.agent_connected && telemetry);
  const quality = settings.performance_mode ? 'low' : settings.quality;
  const healthComponents = analysis?.health?.components || {};

  const statusColors = useMemo(() => {
    const colors: Partial<Record<ComponentKey, string>> = {};
    for (const key of COMPONENT_ORDER) colors[key] = statusColor(healthComponents[key]?.status);
    return colors;
  }, [healthComponents]);

  const statuses = useMemo(() => statusColors, [statusColors]);

  const memory = inventory?.memory || {};
  const slotsTotal = num(memory.slots_total);
  const slotsUsed = num(memory.slots_used) ?? (Array.isArray(memory.modules) ? memory.modules.length : 0);
  const hasBattery = Boolean(inventory?.battery?.available);
  const hasStorage = Boolean((inventory?.storage?.drives || []).length);
  const hasNetwork = Boolean((inventory?.network?.adapters || []).length);
  const fanRpm = live && telemetry?.fans?.length
    ? telemetry.fans.map((f: any) => num(f.speed_rpm)).find((v: number | null) => v !== null && v > 0) ?? null
    : null;
  const deviceName = `${inventory?.system?.manufacturer || ''} ${inventory?.system?.model || ''}`.trim() || 'Detected system';

  const toggleChip = (key: ComponentKey) => {
    if (!cursorCleanup.current) return;
    setSelected(selected === key ? null : key);
  };

  return (
    <div>
      <div className="overflow-hidden rounded-[22px] border border-white/[0.07] bg-[#070A0E] shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="label !text-[9.5px] text-accent/85">Interactive 3D Hardware Explorer</span>
            <span className="rounded-full border border-cyan/25 bg-cyan/[0.06] px-2 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.12em] text-cyan/85">Conceptual representation</span>
          </div>
          <button type="button" className="btn btn-ghost !min-h-8 !px-2.5 !py-1.5 !text-[11.5px]" onClick={() => { setSelected(null); setResetSignal((v) => v + 1); }}>
            <RotateCcw size={13} /> Reset view
          </button>
        </div>

        <div className="relative h-[52vh] min-h-[400px] max-h-[640px] w-full bg-[#06090D]">
          <ExplorerErrorBoundary>
            <MotherboardCanvas
              selected={selected}
              onSelect={setSelected}
              resetSignal={resetSignal}
              slotsUsed={slotsUsed}
              hasBattery={hasBattery}
              hasStorage={hasStorage}
              hasNetwork={hasNetwork}
              fanRpm={fanRpm}
              quality={quality}
              statusColors={statuses}
            />
          </ExplorerErrorBoundary>
          <div className="pointer-events-none absolute left-4 top-3 hidden sm:block">
            <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-accent/75">MAINBOARD // INTERACTIVE SCAN</div>
            <div className="mt-1 max-w-[260px] truncate font-mono text-[9px] uppercase tracking-[0.1em] text-dim/65">{deviceName}</div>
          </div>
          <div className="pointer-events-none absolute bottom-3 right-4 hidden font-mono text-[9px] uppercase tracking-[0.16em] text-dim/60 lg:block">
            CLICK A COMPONENT · DRAG TO ROTATE · SCROLL TO ZOOM
          </div>
          {quality === 'low' ? (
            <div className="pointer-events-none absolute right-4 top-3 rounded-md border border-white/10 bg-black/40 px-2 py-1 font-mono text-[8.5px] uppercase tracking-[0.12em] text-dim/70">LOW QUALITY 3D</div>
          ) : null}
        </div>

        <div className="border-t border-white/[0.05] p-3 sm:p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-dim/70">Jump to component</span>
            <span className="hidden font-mono text-[9px] uppercase tracking-[0.12em] text-dim/50 sm:block">{slotsTotal ? `${slotsUsed}/${slotsTotal} memory slots populated` : ''}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {COMPONENT_ORDER.map((key) => {
              const meta = COMPONENT_META[key];
              const active = selected === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleChip(key)}
                  aria-pressed={active}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] transition-colors ${
                    active ? 'border-accent/50 bg-accent/[0.08] text-ink' : 'border-white/[0.07] bg-white/[0.02] text-dim hover:border-white/20 hover:text-ink'
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: statuses[key] || '#5E6A77' }} />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <p className="mt-2.5 flex items-start gap-2 px-1 text-[10.5px] leading-relaxed text-dim/75">
        <Info size={12} className="mt-0.5 shrink-0 text-cyan/70" />
        <span>Conceptual representation of a typical laptop mainboard. Windows does not expose the physical board layout; the highlighted parts, labels, and populated slots reflect the hardware NEXUS actually detected on this computer.</span>
      </p>
    </div>
  );
}

function DetailSection({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-white/[0.06] pt-4">
      <div className="mb-2.5 flex items-center gap-2">
        {icon ? <span className="text-cyan/80">{icon}</span> : null}
        <h4 className="label !text-[9.5px]">{title}</h4>
      </div>
      {children}
    </section>
  );
}

function BulletList({ items, tone = 'dim', icon }: { items: string[]; tone?: 'accent' | 'warn' | 'cyan' | 'dim'; icon?: ReactNode }) {
  if (!items || !items.length) return <p className="text-[11.5px] text-dim/70">No entries reported.</p>;
  const dot = tone === 'warn' ? 'bg-warn/80' : tone === 'cyan' ? 'bg-cyan/70' : 'bg-accent/70';
  return (
    <ul className="space-y-2">
      {items.map((line, index) => (
        <li key={index} className="flex items-start gap-2 text-[12px] leading-relaxed text-ink/75">
          {icon ? <span className="mt-0.5 shrink-0">{icon}</span> : <span className={`mt-[7px] h-1 w-1 shrink-0 rounded-full ${dot}`} />}
          <span className="min-w-0 break-words">{line}</span>
        </li>
      ))}
    </ul>
  );
}

export function ComponentDetail() {
  const analysis = useNexusStore((s) => s.analysis);
  const selected = useNexusStore((s) => s.selectedComponent);
  const setSelected = useNexusStore((s) => s.setSelectedComponent);
  const healthComponents = analysis?.health?.components || {};

  if (!selected) {
    return (
      <div className="rounded-[22px] border border-white/[0.07] bg-white/[0.018] p-4 shadow-panel sm:p-5 xl:sticky xl:top-4">
        <div className="label !text-[9px] text-accent/85">Hardware map</div>
        <h3 className="mt-1 font-display text-[17px] font-medium text-ink">Inspect a component</h3>
        <p className="mt-1.5 text-[12px] leading-relaxed text-dim">
          Click a component on the 3D board, a label, or a row below to open its detected specifications, health evidence, longevity estimate, and recommendations.
        </p>
        <div className="mt-4 space-y-1.5">
          {COMPONENT_ORDER.map((key) => {
            const meta = COMPONENT_META[key];
            const comp = healthComponents[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelected(key)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5 text-left transition-colors hover:border-accent/25 hover:bg-accent/[0.04]"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: statusColor(comp?.status), boxShadow: `0 0 10px ${statusColor(comp?.status)}55` }} />
                  <span className="min-w-0">
                    <span className="block font-display text-[13px] font-medium text-ink/90">{meta.label}</span>
                    <span className="block truncate font-mono text-[9px] uppercase tracking-[0.12em] text-dim/65">{meta.short} · {meta.tagline}</span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="hidden font-mono text-[10px] text-dim/75 sm:inline">{typeof comp?.score === 'number' ? `${Math.round(comp.score)}/100` : '—'}</span>
                  <StatusBadge status={comp?.status || 'UNKNOWN'} />
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-4 text-[10.5px] leading-relaxed text-dim/65">Scores are shown only when measured indicators justify an assessment. UNKNOWN means the available evidence is not sufficient.</p>
      </div>
    );
  }

  const comp = analysis?.components?.[selected];
  if (!comp) {
    return (
      <div className="rounded-[22px] border border-white/[0.07] bg-white/[0.018] p-5 shadow-panel">
        <div className="label !text-[9px]">Component intelligence</div>
        <p className="mt-2 text-[12.5px] text-dim">Waiting for analysis data for this component…</p>
      </div>
    );
  }
  const meta = COMPONENT_META[selected];
  const health = comp.health || {};
  const status = health.status || 'UNKNOWN';
  const score = typeof health.score === 'number' ? Math.max(0, Math.min(100, health.score)) : null;
  const specs = comp.specs || [];
  const longevity = comp.longevity && Object.keys(comp.longevity).length ? comp.longevity : null;

  return (
    <div className="rounded-[22px] border border-white/[0.07] bg-white/[0.018] shadow-panel sm:p-5 p-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto fine-scroll">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} />
            <span className="label !text-[9px] text-accent/85">{comp.category || meta.tagline}</span>
          </div>
          <h3 className="mt-1 font-display text-[20px] font-semibold tracking-tight text-ink">{comp.name || meta.label}</h3>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StatusBadge status={status} />
          <button type="button" onClick={() => setSelected(null)} className="btn btn-ghost !min-h-8 !min-w-8 !p-1.5" aria-label="Close component detail"><X size={14} /></button>
        </div>
      </div>

      <p className="mt-3 text-[12.5px] leading-relaxed text-ink/80">{comp.summary}</p>

      <div className="mt-4 rounded-2xl border border-white/[0.06] bg-black/20 p-3.5">
        <div className="flex items-center justify-between gap-3">
          <span className="label !text-[9px]">Hardware health assessment</span>
          <span className="font-mono text-[10px] text-dim/80">{score !== null ? `Index ${Math.round(score)}/100` : 'Not scored'}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${score ?? 0}%`, background: statusColor(status) }} />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px] uppercase tracking-[0.1em] text-dim/75">
          <span>Confidence: {health.confidence || 'Not assessed'}</span>
          <span>Method: {health.method || 'Rule-based local analysis'}</span>
        </div>
        {health.evidence?.length ? (
          <div className="mt-3">
            <div className="label mb-2 !text-[8.5px] !tracking-[0.14em]">Evidence</div>
            <EvidenceList evidence={health.evidence} />
          </div>
        ) : null}
      </div>

      <DetailSection title="Detected specifications">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          {specs.map((spec: any, index: number) => (
            <div key={`${spec.label}-${index}`} className="min-w-0 border-b border-white/[0.04] pb-2">
              <dt className="label !text-[8.5px] !tracking-[0.14em]">{spec.label}</dt>
              <dd className={`mt-0.5 break-words text-[11.5px] leading-relaxed ${spec.available && spec.value !== null && spec.value !== undefined ? 'text-ink/85' : 'italic text-dim/55'}`}>
                {spec.available && spec.value !== null && spec.value !== undefined ? spec.value : 'Unavailable'}
              </dd>
            </div>
          ))}
          {!specs.length ? <p className="text-[11.5px] text-dim/70">No specifications reported.</p> : null}
        </dl>
      </DetailSection>

      {comp.performance?.length ? (
        <DetailSection title="Performance analysis">
          <BulletList items={comp.performance} tone="accent" />
        </DetailSection>
      ) : null}

      {longevity ? (
        <DetailSection title="Longevity">
          <div className="rounded-2xl border border-white/[0.06] bg-black/15 p-3.5">
            <LongevityCard item={longevity} bare />
          </div>
        </DetailSection>
      ) : null}

      {comp.limitations?.length ? (
        <DetailSection title="Limitations & data gaps" icon={<ShieldAlert size={13} />}>
          <BulletList items={comp.limitations} tone="warn" />
        </DetailSection>
      ) : null}

      {comp.recommendations?.length ? (
        <DetailSection title="Recommendations" icon={<Wrench size={13} />}>
          <ul className="space-y-2">
            {comp.recommendations.map((line: string, index: number) => (
              <li key={index} className="flex items-start gap-2 rounded-xl border border-cyan/10 bg-cyan/[0.03] px-3 py-2.5 text-[12px] leading-relaxed text-ink/80">
                <Check size={13} className="mt-0.5 shrink-0 text-cyan" />
                <span className="min-w-0 break-words">{line}</span>
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
        <a href="#/compare" className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-cyan/85 transition-colors hover:text-cyan">
          Compare upgrade options <ArrowUpRight size={12} />
        </a>
        <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-dim/50">Local analysis</span>
      </div>
    </div>
  );
}
