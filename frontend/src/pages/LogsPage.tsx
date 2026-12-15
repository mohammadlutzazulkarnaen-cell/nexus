import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, RefreshCw, ScrollText, Search } from 'lucide-react';
import { EmptyState, MetricTile, PageHeader, Panel } from '../components/ui';
import { api, errorMessage } from '../services/api';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtDateTime } from '../utils/format';

const SEVERITY_STYLE: Record<string, string> = {
  critical: 'text-crit border-crit/25 bg-crit/[0.06]',
  error: 'text-crit border-crit/25 bg-crit/[0.06]',
  warning: 'text-warn border-warn/25 bg-warn/[0.06]',
  success: 'text-accent border-accent/25 bg-accent/[0.06]',
  info: 'text-cyan border-cyan/20 bg-cyan/[0.04]',
  debug: 'text-dim border-white/10 bg-white/[0.03]',
};

export default function LogsPage() {
  const logs = useNexusStore((s) => s.logs);
  const pushToast = useNexusStore((s) => s.pushToast);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [expanded, setExpanded] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const result = await api<any>('/logs?limit=500');
      useNexusStore.getState().applyMessage({ type: 'logs', data: result.logs || [] });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Logs unavailable', message: errorMessage(err) });
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const categories = useMemo(() => Array.from(new Set(logs.map((log) => log.category).filter(Boolean))).sort(), [logs]);
  const severities = useMemo(() => Array.from(new Set(logs.map((log) => log.severity).filter(Boolean))).sort(), [logs]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (category !== 'all' && log.category !== category) return false;
      if (severity !== 'all' && log.severity !== severity) return false;
      if (!query) return true;
      return String(log.message || '').toLowerCase().includes(query)
        || String(log.category || '').toLowerCase().includes(query)
        || String(log.severity || '').toLowerCase().includes(query);
    });
  }, [logs, search, category, severity]);

  const warnings = logs.filter((log) => log.severity === 'warning').length;
  const errors = logs.filter((log) => log.severity === 'error' || log.severity === 'critical').length;

  return (
    <div>
      <PageHeader
        eyebrow="SYSTEM LOGS // LOCAL PERSISTENCE"
        title="System Logs"
        description="Local event history for agent connections, hardware detection, monitoring, control operations, process termination, application launches, and configuration changes."
        actions={<button type="button" className="btn btn-primary" onClick={() => void refresh()} disabled={refreshing}><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> Refresh logs</button>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricTile label="Log entries" value={logs.length} icon={ScrollText} tone="accent" sub="Loaded from local SQLite" />
        <MetricTile label="Warnings" value={warnings} icon={ScrollText} tone={warnings ? 'warn' : 'default'} sub="Conditions worth watching" />
        <MetricTile label="Errors" value={errors} icon={ScrollText} tone={errors ? 'crit' : 'default'} sub="Failed operations or faults" />
        <MetricTile label="Categories" value={categories.length} icon={ScrollText} tone="cyan" sub="Event sources" />
      </div>

      <Panel className="mt-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim/60" />
            <input className="field !pl-9" placeholder="Search log messages…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="field !w-auto !py-2 !text-[12px]" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter category">
            <option value="all">All categories</option>
            {categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select className="field !w-auto !py-2 !text-[12px]" value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Filter severity">
            <option value="all">All severities</option>
            {severities.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <span className="chip !py-1.5">{filtered.length} shown</span>
        </div>

        {filtered.length ? (
          <div className="max-h-[620px] overflow-auto">
            {filtered.map((log) => {
              const open = expanded === log.id;
              return (
                <div key={log.id} className="border-b border-white/[0.035] last:border-0">
                  <button type="button" className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02] sm:px-5" onClick={() => setExpanded(open ? null : log.id)}>
                    <span className="mt-0.5 hidden w-[132px] shrink-0 font-mono text-[9.5px] text-dim/60 sm:block">{fmtDateTime(log.ts || log.iso)}</span>
                    <span className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] ${SEVERITY_STYLE[log.severity] || SEVERITY_STYLE.info}`}>{log.severity}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] leading-relaxed text-ink/85">{log.message}</span>
                      <span className="mt-0.5 block font-mono text-[8.5px] uppercase tracking-[0.1em] text-dim/45 sm:hidden">{fmtDateTime(log.ts || log.iso)}</span>
                    </span>
                    <span className="hidden shrink-0 font-mono text-[8.5px] uppercase tracking-[0.1em] text-dim/50 sm:block">{log.category}</span>
                    <ChevronDown size={13} className={`mt-0.5 shrink-0 text-dim/50 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open ? (
                    <div className="border-t border-white/[0.04] bg-black/15 px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[9px] uppercase tracking-[0.08em] text-dim/55">
                        <span>ID {log.id}</span>
                        <span>Category {log.category}</span>
                        <span>Severity {log.severity}</span>
                        <span>{fmtDateTime(log.ts || log.iso)}</span>
                      </div>
                      {log.details && Object.keys(log.details).length ? (
                        <pre className="mt-2 max-h-56 overflow-auto rounded-lg border border-white/[0.05] bg-black/25 p-3 font-mono text-[10px] leading-relaxed text-dim/80">{JSON.stringify(log.details, null, 2)}</pre>
                      ) : <p className="mt-2 text-[11px] text-dim/55">No additional details recorded.</p>}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4"><EmptyState icon={ScrollText} title={logs.length ? 'No matching logs' : 'No logs yet'} message={logs.length ? 'Adjust the search or filters.' : 'NEXUS records local events as the backend and agent operate.'} /></div>
        )}
      </Panel>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/45">
        <span>Logs are stored locally in SQLite and never transmitted externally.</span>
        <span>Newest first · live updates via WebSocket</span>
      </div>
    </div>
  );
}
