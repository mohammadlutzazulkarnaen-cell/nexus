import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Download, FileText, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import { api, downloadReportPdf, errorMessage } from '../services/api';
import { BottleneckCard, EvidenceList, LongevityCard, ReadinessCard } from '../modules/AnalysisCards';
import { EmptyState, InfoNote, KeyValue, PageHeader, Panel, ProgressBar, SectionHeader, StatusBadge } from '../components/ui';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtBytes, fmtDateTime, fmtPercent, fmtTemp, num } from '../utils/format';

const SUMMARY_LABELS: Record<string, string> = {
  overall_hardware_condition: 'Overall hardware condition',
  productivity_readiness: 'Productivity readiness',
  programming_readiness: 'Programming readiness',
  multitasking_readiness: 'Multitasking readiness',
  storage_condition: 'Storage condition',
  battery_condition: 'Battery condition',
  upgrade_recommendation: 'Upgrade recommendation',
};

export default function ReportPage() {
  const pushToast = useNexusStore((s) => s.pushToast);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'generate' | 'pdf' | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<any>('/report');
      setReport(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const generate = async () => {
    setBusy('generate');
    try {
      const data = await api<any>('/report/generate', { method: 'POST', body: '{}' });
      setReport(data.report);
      pushToast({ kind: 'success', title: 'Report generated', message: 'A new local report snapshot was stored.' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Report generation failed', message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const exportPdf = async () => {
    setBusy('pdf');
    try {
      const { blob, filename } = await downloadReportPdf();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      pushToast({ kind: 'success', title: 'PDF exported', message: filename });
    } catch (err) {
      pushToast({ kind: 'error', title: 'PDF export failed', message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div>
        <PageHeader eyebrow="COMPREHENSIVE REPORT" title="My Laptop Future Report" description="Preparing the local report from detected hardware and current analysis…" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-shimmer rounded-2xl bg-white/[0.03]" />)}</div>
        <div className="mt-4 h-[420px] animate-shimmer rounded-2xl bg-white/[0.03]" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div>
        <PageHeader eyebrow="COMPREHENSIVE REPORT" title="My Laptop Future Report" description="A complete local assessment of this computer." />
        <EmptyState icon={FileText} title="Report unavailable" message={error || 'No hardware data is available for a report yet.'} action={<button type="button" className="btn btn-primary" onClick={() => void load()}><RefreshCw size={14} /> Retry</button>} />
      </div>
    );
  }

  const device = report.device || {};
  const health = report.health || {};
  const overall = health.overall || {};
  const performance = report.performance || {};
  const dataQuality = report.data_quality || {};
  const summaryCards = report.summary_cards || {};
  const recommendations = report.recommendations || [];
  const upgradeRecommendations = report.upgrade_recommendations || [];
  const bottlenecks = report.bottlenecks || {};
  const longevity = report.longevity || {};
  const readiness = report.readiness || {};

  return (
    <div>
      <PageHeader
        eyebrow="COMPREHENSIVE REPORT // LOCAL ANALYSIS"
        title="My Laptop Future Report"
        description="A complete evidence-based assessment of this computer: hardware, condition, performance, bottlenecks, longevity, readiness, and upgrade guidance."
        actions={
          <>
            <button type="button" className="btn" onClick={() => void generate()} disabled={busy !== null}>
              <RefreshCw size={14} className={busy === 'generate' ? 'animate-spin' : ''} /> {busy === 'generate' ? 'Generating…' : 'Generate report'}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void exportPdf()} disabled={busy !== null}>
              <Download size={14} /> {busy === 'pdf' ? 'Exporting…' : 'Export PDF'}
            </button>
          </>
        }
      />

      <Panel className="overflow-hidden p-0">
        <div className="relative border-b border-white/[0.06] bg-[linear-gradient(120deg,rgba(101,255,181,0.055),rgba(66,217,255,0.025)_45%,transparent)] px-5 py-6 sm:px-7 sm:py-7">
          <div className="pointer-events-none absolute right-6 top-5 hidden font-mono text-[9px] uppercase tracking-[0.2em] text-dim/35 sm:block">NEXUS // LOCAL REPORT</div>
          <div className="font-mono text-[9.5px] uppercase tracking-[0.24em] text-accent/85">{report.title}</div>
          <h2 className="mt-2 max-w-3xl font-display text-[26px] font-semibold leading-tight text-ink sm:text-[32px]">{report.subtitle || 'Hardware condition, longevity, and future readiness'}</h2>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[9.5px] uppercase tracking-[0.1em] text-dim/70">
            <span>Generated {report.generated_at_display || fmtDateTime(report.generated_at)}</span>
            <span>Prepared for {report.prepared_for || 'This computer'}</span>
            <span>{device.device_type || 'Computer'} · {device.hostname || 'Host unavailable'}</span>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <StatusBadge status={overall.status || report.overall_condition || 'UNKNOWN'} />
            <span className="chip !py-1">Upgrade: {report.upgrade_label || 'No recommendation'}</span>
            <span className="chip !py-1">Confidence: {dataQuality.overall_confidence || 'Qualified'}</span>
          </div>
        </div>
        <div className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2 sm:p-7 lg:grid-cols-4">
          <KeyValue label="Device" value={`${device.manufacturer || ''} ${device.model || ''}`.trim() || 'Unavailable'} />
          <KeyValue label="Operating system" value={device.os || 'Unavailable'} />
          <KeyValue label="Processor" value={device.cpu || 'Unavailable'} />
          <KeyValue label="Memory" value={device.memory || 'Unavailable'} />
          <KeyValue label="Graphics" value={device.gpu || 'Unavailable'} />
          <KeyValue label="Storage" value={device.storage || 'Unavailable'} />
          <KeyValue label="BIOS" value={device.bios || 'Unavailable'} />
          <KeyValue label="Architecture" value={device.architecture || 'Unavailable'} />
        </div>
      </Panel>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries(summaryCards).map(([key, value]: [string, any]) => {
          const status = typeof value === 'string' ? value : value?.status;
          const score = typeof value === 'object' ? value?.score : null;
          const isUpgrade = key === 'upgrade_recommendation';
          return (
            <div key={key} className="rounded-2xl border border-white/[0.06] bg-white/[0.018] p-4">
              <div className="label !text-[8.5px]">{SUMMARY_LABELS[key] || key.replace(/_/g, ' ')}</div>
              {isUpgrade ? (
                <div className="mt-2 font-display text-[13px] font-medium leading-snug text-accent/90">{status || 'No recommendation'}</div>
              ) : (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={status || 'UNKNOWN'} />
                  {score !== null && score !== undefined ? <span className="font-mono text-[10px] text-dim">{Math.round(score)}/100</span> : null}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Panel className="mt-4 p-4 sm:p-5">
        <SectionHeader eyebrow="Conclusion" title="What this means for your computer" description="A natural-language summary generated locally from the detected evidence." />
        <p className="max-w-4xl text-[13px] leading-relaxed text-ink/80">{report.conclusion}</p>
      </Panel>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel className="p-4 sm:p-5">
          <SectionHeader eyebrow="Hardware inventory" title="Detected components" description="Specifications reported by Windows and local hardware interfaces." />
          <div className="grid gap-3 md:grid-cols-2">
            {(report.inventory || []).map((item: any) => (
              <div key={item.component} className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3.5">
                <div className="font-display text-[13px] font-medium text-ink/90">{item.title}</div>
                <div className="mt-2 space-y-1.5">
                  {(item.specs || []).slice(0, 8).map((spec: any, index: number) => (
                    <div key={index} className="flex items-start justify-between gap-3 text-[11px] leading-relaxed">
                      <span className="shrink-0 text-dim/70">{spec.label}</span>
                      <span className="min-w-0 break-words text-right text-ink/80">{spec.value ?? 'Unavailable'}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Health assessment" title="Component condition" description={overall.summary} right={<StatusBadge status={overall.status || 'UNKNOWN'} />} />
            <div className="flex items-end gap-3">
              <span className="font-display text-[34px] font-semibold leading-none text-ink">{overall.score !== null && overall.score !== undefined ? Math.round(overall.score) : '—'}</span>
              <span className="mb-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-dim">/ 100 · confidence {overall.confidence || 'not assessed'}</span>
            </div>
            <ProgressBar value={overall.score ?? 0} tone={overall.status === 'CRITICAL' ? 'crit' : overall.status === 'FAIR' || overall.status === 'CAUTION' ? 'warn' : 'accent'} className="mt-2" />
            <div className="mt-3 space-y-2">
              {(health.components || []).map((component: any) => (
                <div key={component.key} className="rounded-xl border border-white/[0.05] bg-black/15 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-ink/85">{component.name}</span>
                    <StatusBadge status={component.status} />
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-dim">{component.summary}</p>
                </div>
              ))}
            </div>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Performance snapshot" title="Observed at generation" description={performance.note} />
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <KeyValue label="CPU utilization" value={fmtPercent(performance.cpu_usage_percent, 1)} />
              <KeyValue label="Memory utilization" value={fmtPercent(performance.memory_percent, 1)} />
              <KeyValue label="GPU utilization" value={fmtPercent(performance.gpu_utilization_percent, 1)} />
              <KeyValue label="CPU temperature" value={fmtTemp(performance.cpu_temperature_c)} />
              <KeyValue label="GPU temperature" value={fmtTemp(performance.gpu_temperature_c)} />
              <KeyValue label="Battery charge" value={fmtPercent(performance.battery_percent, 0)} />
              <KeyValue label="History samples" value={performance.history_samples ?? 'Unavailable'} />
              <KeyValue label="Top CPU process" value={performance.top_cpu_processes?.[0] || 'Unavailable'} />
            </div>
            {performance.disks?.length ? (
              <div className="mt-3 border-t border-white/[0.06] pt-3">
                <div className="label mb-1.5 !text-[8.5px]">Drive utilization</div>
                {performance.disks.map((disk: any) => (
                  <div key={disk.letter} className="mt-1.5 flex items-center justify-between gap-3 text-[11px]">
                    <span className="text-dim">{disk.letter}</span>
                    <span className="font-mono text-ink/75">{fmtPercent(disk.percent, 1)} · {fmtBytes(disk.free_bytes)} free</span>
                  </div>
                ))}
              </div>
            ) : null}
          </Panel>
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel className="p-4 sm:p-5">
          <SectionHeader eyebrow="Bottleneck findings" title="Observed limitations" description={bottlenecks.summary} right={<StatusBadge status={bottlenecks.detected_count ? 'DETECTED' : bottlenecks.insufficient_count ? 'INSUFFICIENT DATA' : 'NOT DETECTED'} />} />
          <div className="space-y-3">
            {(bottlenecks.findings || []).map((finding: any) => <BottleneckCard key={finding.key} finding={finding} />)}
          </div>
        </Panel>
        <Panel className="p-4 sm:p-5">
          <SectionHeader eyebrow="Future readiness" title="Workload suitability" description={readiness.summary} right={<span className="chip !py-1">Profile: {readiness.profile || 'balanced'}</span>} />
          <div className="grid gap-2 sm:grid-cols-2">
            {(readiness.workloads || []).map((workload: any) => (
              <div key={workload.id} className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3">
                <div className="flex items-center justify-between gap-2"><span className="text-[12px] text-ink/85">{workload.name}</span><StatusBadge status={workload.rating} /></div>
                <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-dim">{workload.summary}</p>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="mt-4">
        <SectionHeader eyebrow="Hardware longevity estimation" title="Useful performance lifespan" description={longevity.disclaimer} />
        <div className="grid gap-4 md:grid-cols-2">
          {(longevity.order || []).map((key: string) => <LongevityCard key={key} item={longevity.items?.[key]} />)}
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel className="p-4 sm:p-5">
          <SectionHeader eyebrow="Recommendations" title="What to improve" description="Prioritized actions based on the detected evidence." />
          <div className="space-y-3">
            {recommendations.map((item: any, index: number) => (
              <div key={index} className={`rounded-xl border p-3.5 ${item.priority === 'critical' ? 'border-crit/25 bg-crit/[0.035]' : item.priority === 'warning' ? 'border-warn/20 bg-warn/[0.03]' : 'border-white/[0.06] bg-white/[0.018]'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {item.priority === 'critical' ? <ShieldAlert size={14} className="text-crit" /> : item.priority === 'warning' ? <AlertTriangle size={14} className="text-warn" /> : <Sparkles size={14} className="text-cyan" />}
                    <span className="font-display text-[13px] font-medium text-ink/90">{item.title}</span>
                  </div>
                  <span className="chip !py-0.5 !text-[8.5px]">{item.priority} · {item.category}</span>
                </div>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-dim">{item.detail}</p>
                {item.evidence?.length ? <div className="mt-2"><EvidenceList evidence={item.evidence.map((text: string) => ({ type: 'measured', text }))} limit={3} /></div> : null}
                <div className="mt-2 rounded-lg border border-white/[0.05] bg-black/15 px-3 py-2 text-[11.5px] leading-relaxed text-ink/80"><span className="label !text-[8.5px]">Action: </span>{item.recommendation}</div>
              </div>
            ))}
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Upgrade guidance" title="Suggested improvements" />
            {upgradeRecommendations.length ? (
              <ul className="space-y-2">{upgradeRecommendations.map((line: string, index: number) => <li key={index} className="flex items-start gap-2 text-[12px] leading-relaxed text-ink/80"><Check size={13} className="mt-0.5 shrink-0 text-accent" /><span>{line}</span></li>)}</ul>
            ) : <InfoNote>No upgrade is recommended from the current evidence.</InfoNote>}
          </Panel>
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Data quality" title="Confidence and limitations" description={dataQuality.disclaimer} />
            <div className="space-y-2">
              {['measured', 'estimated', 'unavailable'].map((kind) => (
                <div key={kind}>
                  <div className="label mb-1 !text-[8.5px]">{kind} evidence</div>
                  <ul className="space-y-1">
                    {(dataQuality[kind] || []).slice(0, 5).map((line: string, index: number) => (
                      <li key={index} className="flex items-start gap-2 text-[11px] leading-relaxed text-dim"><span className={`mt-[6px] h-1 w-1 shrink-0 rounded-full ${kind === 'measured' ? 'bg-accent/70' : kind === 'estimated' ? 'bg-warn/70' : 'bg-dim/60'}`} /><span>{line}</span></li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-3 border-t border-white/[0.06] pt-3 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/55">
              Engine: {typeof report.engine === 'string' ? report.engine : report.engine?.name || 'NEXUS local rule engine'} · No cloud AI
            </div>
          </Panel>
        </div>
      </div>

      <div className="mt-4">
        <InfoNote>This report is generated locally from actual hardware readings and rule-based analysis. It is not a guarantee of future performance, hardware failure dates, or benchmark results. PDF export contains the same evidence and limitations.</InfoNote>
      </div>
    </div>
  );
}
