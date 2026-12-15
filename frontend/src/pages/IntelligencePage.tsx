import { useEffect, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, RefreshCw, ScrollText, ShieldAlert, Sparkles } from 'lucide-react';
import { InsightCard } from '../modules/AnalysisCards';
import { EmptyState, InfoNote, MetricTile, PageHeader, Panel, SectionHeader, StatusBadge } from '../components/ui';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtDateTime, relativeTime } from '../utils/format';

const SEVERITY_STYLE: Record<string, string> = {
  critical: 'border-crit/25 bg-crit/[0.035]',
  warning: 'border-warn/20 bg-warn/[0.03]',
  recommendation: 'border-cyan/15 bg-cyan/[0.025]',
  info: 'border-white/[0.06] bg-white/[0.018]',
};

export default function IntelligencePage() {
  const analysis = useNexusStore((s) => s.analysis);
  const alerts = useNexusStore((s) => s.alerts);
  const refreshAlerts = useNexusStore((s) => s.refreshAlerts);
  const status = useNexusStore((s) => s.status);
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => { void refreshAlerts(); }, [refreshAlerts]);

  const insights = analysis?.insights;
  const insightRules = Array.isArray(insights?.rules) ? insights.rules : insights?.rules ? [insights.rules] : [];
  const counts = insights?.counts || {};
  const activeAlerts = alerts.filter((alert) => alert.active);
  const resolvedAlerts = alerts.filter((alert) => !alert.active);
  const shownAlerts = tab === 'active' ? activeAlerts : alerts;

  const refresh = async () => {
    setRefreshing(true);
    try { await refreshAlerts(); } finally { setRefreshing(false); }
  };

  return (
    <div>
      <PageHeader
        eyebrow="SYSTEM INTELLIGENCE // LOCAL RULE ENGINE"
        title="System Intelligence"
        description="Deterministic local analysis of actual computer conditions. Every alert and recommendation explains the evidence behind it. No cloud AI is used."
        actions={
          <>
            <span className="chip !py-1.5"><Sparkles size={12} /> Rule-based</span>
            <button type="button" className="btn" onClick={() => void refresh()} disabled={refreshing}><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> Refresh alerts</button>
            <a href="#/logs" className="btn"><ScrollText size={14} /> Logs</a>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricTile label="Critical findings" value={counts.critical ?? 0} icon={ShieldAlert} tone={counts.critical ? 'crit' : 'default'} sub="Requires attention" />
        <MetricTile label="Warnings" value={counts.warning ?? 0} icon={AlertTriangle} tone={counts.warning ? 'warn' : 'default'} sub="Observed conditions to watch" />
        <MetricTile label="Recommendations" value={counts.recommendation ?? 0} icon={Sparkles} tone="cyan" sub="Evidence-based improvements" />
        <MetricTile label="Active alerts" value={activeAlerts.length} icon={Bell} tone={activeAlerts.some((a) => a.severity === 'critical') ? 'crit' : activeAlerts.length ? 'warn' : 'accent'} sub={`${resolvedAlerts.length} resolved in history`} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Current findings" title="System insights" description={insights?.summary || 'Waiting for enough telemetry to evaluate local rules.'} />
            {insights?.items?.length ? (
              <div className="space-y-3">{insights.items.map((insight: any) => <InsightCard key={insight.key} insight={insight} />)}</div>
            ) : (
              <EmptyState icon={Sparkles} title="No findings yet" message="Keep NEXUS running so the local rule engine can observe real conditions. Findings appear only when evidence thresholds are met." />
            )}
          </Panel>

          {insightRules.length ? (
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Rule set" title="Active local rules" description="Every finding is traceable to a deterministic rule." />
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

        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader
              eyebrow="Alert history"
              title="Local alerts"
              description="Alerts are persisted in SQLite and resolve when the condition clears."
              right={
                <div className="flex rounded-lg border border-white/[0.06] bg-black/20 p-0.5">
                  <button type="button" className={`rounded-md px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] ${tab === 'active' ? 'bg-accent/[0.1] text-accent' : 'text-dim'}`} onClick={() => setTab('active')}>Active {activeAlerts.length}</button>
                  <button type="button" className={`rounded-md px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] ${tab === 'history' ? 'bg-accent/[0.1] text-accent' : 'text-dim'}`} onClick={() => setTab('history')}>All {alerts.length}</button>
                </div>
              }
            />
            {shownAlerts.length ? (
              <div className="space-y-2">
                {shownAlerts.map((alert) => (
                  <div key={alert.id} className={`rounded-xl border p-3 ${SEVERITY_STYLE[alert.severity] || SEVERITY_STYLE.info}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {alert.active ? <Bell size={13} className={alert.severity === 'critical' ? 'text-crit' : alert.severity === 'warning' ? 'text-warn' : 'text-cyan'} /> : <CheckCircle2 size={13} className="text-dim/60" />}
                        <span className="font-display text-[12.5px] font-medium text-ink/90">{alert.title}</span>
                      </div>
                      <StatusBadge status={alert.active ? alert.severity.toUpperCase() : 'RESOLVED'} />
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-dim">{alert.message}</p>
                    {alert.evidence?.length ? (
                      <ul className="mt-2 space-y-1">
                        {alert.evidence.slice(0, 3).map((line, index) => <li key={index} className="flex items-start gap-2 text-[10.5px] leading-relaxed text-dim/80"><span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-white/25" /><span>{line}</span></li>)}
                      </ul>
                    ) : null}
                    {alert.recommendation ? <p className="mt-2 rounded-lg border border-white/[0.05] bg-black/15 px-2.5 py-2 text-[10.5px] leading-relaxed text-ink/75">{alert.recommendation}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[8.5px] uppercase tracking-[0.08em] text-dim/50">
                      <span>First seen {fmtDateTime(alert.first_seen)}</span>
                      <span>Last seen {relativeTime(alert.last_seen)}</span>
                      {alert.resolved_at ? <span>Resolved {fmtDateTime(alert.resolved_at)}</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={Bell} title={tab === 'active' ? 'No active alerts' : 'No alert history'} message={tab === 'active' ? 'No current condition has crossed an alert threshold.' : 'Alerts will appear here when the rule engine detects a condition.'} />
            )}
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Engine" title="How intelligence works" description="NEXUS uses deterministic local rules, not a generative model." />
            <ul className="space-y-2 text-[11.5px] leading-relaxed text-dim">
              <li>• Readings come from the Desktop Agent and are evaluated against fixed thresholds.</li>
              <li>• High utilization alone is not treated as damage or a fault.</li>
              <li>• Alerts require evidence and resolve when the condition clears.</li>
              <li>• No personal files, packet contents, or browsing data are collected.</li>
            </ul>
            <div className="mt-3 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/50"><CheckCircle2 size={11} /> Agent {status.agent_connected ? 'connected' : 'offline'} · local processing only</div>
          </Panel>
          <InfoNote>Recommendations are guidance, not guarantees. Hardware behavior depends on workload, environment, firmware, and physical condition.</InfoNote>
        </div>
      </div>
    </div>
  );
}
