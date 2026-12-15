import { useState } from 'react';
import { Activity, ArrowUpRight, FileText, RefreshCw, ShieldCheck, Sparkles, Thermometer, Timer } from 'lucide-react';
import {
  BottleneckCard, ConceptNote, HealthComponentCard, InsightCard, LongevityCard, ReadinessCard,
} from '../modules/AnalysisCards';
import { EmptyState, InfoNote, PageHeader, Panel, ProgressBar, SectionHeader, StatusBadge } from '../components/ui';
import { COMPONENT_ORDER } from '../hardware/meta';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtNumber } from '../utils/format';

type Tab = 'health' | 'longevity' | 'bottlenecks' | 'readiness' | 'insights';

const TABS: { id: Tab; label: string }[] = [
  { id: 'health', label: 'Health' },
  { id: 'longevity', label: 'Longevity' },
  { id: 'bottlenecks', label: 'Bottlenecks' },
  { id: 'readiness', label: 'Future readiness' },
  { id: 'insights', label: 'Insights' },
];

export default function AnalysisPage() {
  const analysis = useNexusStore((s) => s.analysis);
  const status = useNexusStore((s) => s.status);
  const refreshHardware = useNexusStore((s) => s.refreshHardware);
  const [tab, setTab] = useState<Tab>('health');

  const health = analysis?.health;
  const longevity = analysis?.longevity;
  const bottlenecks = analysis?.bottlenecks;
  const readiness = analysis?.readiness;
  const insights = analysis?.insights;
  const insightRules = Array.isArray(insights?.rules) ? insights.rules : insights?.rules ? [insights.rules] : [];
  const overall = health?.overall;

  const counts = {
    health: health?.components ? Object.keys(health.components).length : 0,
    longevity: longevity?.items ? Object.keys(longevity.items).length : 0,
    bottlenecks: bottlenecks?.findings?.length || 0,
    readiness: readiness?.workloads?.length || 0,
    insights: insights?.items?.length || 0,
  };

  return (
    <div>
      <PageHeader
        eyebrow="HARDWARE ANALYSIS // EVIDENCE-BASED"
        title="Hardware Analysis"
        description="Health, useful performance lifespan, bottlenecks, and future workload readiness. Every assessment shows its evidence, confidence, and limitations."
        actions={
          <>
            <StatusBadge status={overall?.status || 'UNKNOWN'} />
            <button type="button" className="btn" onClick={() => void refreshHardware()} disabled={!status.agent_connected}>
              <RefreshCw size={14} /> Refresh analysis
            </button>
            <a href="#/report" className="btn btn-primary"><FileText size={14} /> Future report</a>
          </>
        }
      />

      <div className="no-scrollbar mb-4 flex gap-1.5 overflow-x-auto rounded-xl border border-white/[0.06] bg-white/[0.018] p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[12px] transition-colors ${tab === item.id ? 'bg-accent/[0.09] text-ink' : 'text-dim hover:bg-white/[0.03] hover:text-ink/85'}`}
          >
            {item.label}
            <span className={`rounded-full px-1.5 py-0.5 font-mono text-[8.5px] ${tab === item.id ? 'bg-accent/15 text-accent' : 'bg-white/[0.04] text-dim/60'}`}>{counts[item.id]}</span>
          </button>
        ))}
      </div>

      {!analysis ? (
        <EmptyState icon={ShieldCheck} title="Analysis not available yet" message="Start the Desktop Agent and keep NEXUS running for a few seconds. Health and longevity are computed only from real detected indicators." />
      ) : null}

      {analysis && tab === 'health' ? (
        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="label !text-[9px] text-accent/85">Overall hardware condition</div>
                <div className="mt-1 flex flex-wrap items-end gap-3">
                  <span className="font-display text-[42px] font-semibold leading-none text-ink">{overall?.score !== null && overall?.score !== undefined ? fmtNumber(overall.score, 0) : '—'}</span>
                  <span className="mb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-dim">/ 100 condition index</span>
                  <StatusBadge status={overall?.status || 'UNKNOWN'} className="mb-1" />
                </div>
                <p className="mt-3 max-w-3xl text-[12.5px] leading-relaxed text-ink/80">{overall?.summary || 'Waiting for enough measured indicators.'}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-dim/70">
                  <span>Confidence: {overall?.confidence || 'Not assessed'}</span>
                  <span>Measured: {overall?.measured_components ?? '—'} / {overall?.total_components ?? '—'} components</span>
                  {overall?.limiting_component ? <span>Limiting: {overall.limiting_component}</span> : null}
                </div>
              </div>
              <div className="w-full max-w-[280px] shrink-0">
                <ProgressBar value={overall?.score ?? 0} tone={overall?.status === 'CRITICAL' ? 'crit' : overall?.status === 'FAIR' || overall?.status === 'CAUTION' ? 'warn' : 'accent'} height="h-2" />
                <div className="mt-2 text-[10.5px] leading-relaxed text-dim/70">{overall?.method}</div>
              </div>
            </div>
          </Panel>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {COMPONENT_ORDER.map((key) => <HealthComponentCard key={key} component={health?.components?.[key]} />)}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <ConceptNote icon={Activity} title="Measured indicators only">
              NEXUS does not lower a health score because a component is old or busy. Normal CPU utilization is a load metric, not evidence of damage. Components without usable indicators remain UNKNOWN.
            </ConceptNote>
            <ConceptNote icon={Thermometer} title="Sensors can be missing">
              Windows does not expose every sensor. When temperature, SMART wear, or fan speed is unavailable, NEXUS shows UNKNOWN or INSUFFICIENT DATA instead of inventing a value.
            </ConceptNote>
          </div>
        </div>
      ) : null}

      {analysis && tab === 'longevity' ? (
        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Hardware longevity estimation" title="Useful performance lifespan" description={longevity?.disclaimer || 'Estimates describe suitability for stated workloads, not a failure date.'} />
            <div className="grid gap-3 md:grid-cols-3">
              {longevity?.concepts && typeof longevity.concepts === 'object' ? Object.entries(longevity.concepts).map(([key, value]) => (
                <div key={key} className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3.5">
                  <div className="label !text-[8.5px] text-cyan/80">{key.replace(/_/g, ' ')}</div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-dim">{String(value)}</p>
                </div>
              )) : null}
            </div>
          </Panel>
          <div className="grid gap-4 md:grid-cols-2">
            {(longevity?.order || COMPONENT_ORDER).map((key: string) => <LongevityCard key={key} item={longevity?.items?.[key]} />)}
          </div>
          <InfoNote tone="warn">{longevity?.disclaimer || 'These are qualified estimates, not guarantees. Workload changes, firmware behavior, and physical conditions can change useful lifespan.'}</InfoNote>
        </div>
      ) : null}

      {analysis && tab === 'bottlenecks' ? (
        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader
              eyebrow="Bottleneck detector"
              title="Observed limitations"
              description={bottlenecks?.summary || 'The detector requires enough samples before reporting a limitation.'}
              right={<StatusBadge status={bottlenecks?.detected_count ? 'DETECTED' : bottlenecks?.insufficient_count ? 'INSUFFICIENT DATA' : 'NOT DETECTED'} />}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3.5"><div className="label !text-[8.5px]">Detected</div><div className="mt-1 font-display text-[22px] font-semibold text-warn">{bottlenecks?.detected_count ?? 0}</div></div>
              <div className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3.5"><div className="label !text-[8.5px]">Insufficient data</div><div className="mt-1 font-display text-[22px] font-semibold text-dim">{bottlenecks?.insufficient_count ?? 0}</div></div>
              <div className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3.5"><div className="label !text-[8.5px]">Observation window</div><div className="mt-1 font-display text-[22px] font-semibold text-ink">{bottlenecks?.observation_window_samples ?? 0}<span className="ml-1 font-mono text-[10px] font-normal text-dim">samples</span></div></div>
            </div>
            {bottlenecks?.thresholds ? (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-white/[0.06] pt-3">
                {Object.entries(bottlenecks.thresholds).map(([key, value]) => (
                  <span key={key} className="chip !py-1 !text-[9px]">{key.replace(/_/g, ' ')}: {String(value)}</span>
                ))}
              </div>
            ) : null}
          </Panel>
          <div className="grid gap-4 md:grid-cols-2">
            {(bottlenecks?.findings || []).map((finding: any) => <BottleneckCard key={finding.key} finding={finding} />)}
          </div>
          <InfoNote>High utilization alone is not classified as a bottleneck. NEXUS requires sustained evidence across its observation window and distinguishes a detected limitation from insufficient data.</InfoNote>
        </div>
      ) : null}

      {analysis && tab === 'readiness' ? (
        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader
              eyebrow="Hardware future readiness"
              title="Workload suitability"
              description={readiness?.summary || 'Rule-based readiness from detected hardware specifications.'}
              right={<span className="chip !py-1">Profile: {readiness?.profile || 'balanced'}</span>}
            />
            <div className="flex flex-wrap gap-2">
              {Object.entries(readiness?.counts || {}).map(([key, value]) => (
                <span key={key} className="chip !py-1 !text-[9px]">{key}: {String(value)}</span>
              ))}
            </div>
            {readiness?.note ? <p className="mt-3 text-[11.5px] leading-relaxed text-dim">{readiness.note}</p> : null}
          </Panel>
          <div className="grid gap-4 md:grid-cols-2">
            {(readiness?.workloads || []).map((workload: any) => <ReadinessCard key={workload.id} workload={workload} />)}
          </div>
          <InfoNote>{readiness?.disclaimer || 'Readiness ratings are rule-based capability guidance, not universal benchmark rankings.'}</InfoNote>
        </div>
      ) : null}

      {analysis && tab === 'insights' ? (
        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader
              eyebrow="System intelligence"
              title="Local findings and recommendations"
              description={insights?.summary || 'Rule-based observations from actual computer conditions.'}
              right={<a href="#/intelligence" className="btn btn-ghost !min-h-8 !px-2 !py-1 !text-[11px]">Open intelligence <ArrowUpRight size={12} /></a>}
            />
            <div className="flex flex-wrap gap-2">
              {Object.entries(insights?.counts || {}).map(([key, value]) => (
                <span key={key} className="chip !py-1 !text-[9px]">{key}: {String(value)}</span>
              ))}
            </div>
          </Panel>
          <div className="space-y-3">
            {(insights?.items || []).map((insight: any) => <InsightCard key={insight.key} insight={insight} />)}
            {!(insights?.items || []).length ? <EmptyState icon={Sparkles} title="No findings yet" message="Keep NEXUS running so the local rule engine can observe real conditions." /> : null}
          </div>
          {insightRules.length ? (
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Rule set" title="Active local rules" description="Every recommendation is traceable to these deterministic rules." />
              <div className="grid gap-2 sm:grid-cols-2">
                {insightRules.map((rule: any, index: number) => (
                  <div key={index} className="rounded-lg border border-white/[0.05] bg-white/[0.018] px-3 py-2 text-[11.5px] leading-relaxed text-dim">
                    {typeof rule === 'string' ? rule : rule.title || rule.description || JSON.stringify(rule)}
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 flex items-center gap-2 text-[10px] text-dim/50">
        <Timer size={12} /> Analysis is recomputed from live telemetry and local rules. No cloud AI or benchmark database is used.
      </div>
    </div>
  );
}
