import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowDown, ArrowUp, List, RefreshCw, Search, ShieldAlert, Trash2, X } from 'lucide-react';
import Modal from '../components/Modal';
import { EmptyState, InfoNote, MetricTile, PageHeader, Panel, StatusDot } from '../components/ui';
import { api, errorMessage } from '../services/api';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtBytes, fmtDateTime, fmtPercent, relativeTime } from '../utils/format';

type SortKey = 'cpu' | 'memory' | 'name' | 'pid';

export default function ProcessesPage() {
  const pushToast = useNexusStore((s) => s.pushToast);
  const agentConnected = useNexusStore((s) => s.status.agent_connected);
  const [processes, setProcesses] = useState<any[]>([]);
  const [sampledAt, setSampledAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('cpu');
  const [sortDesc, setSortDesc] = useState(true);
  const [detail, setDetail] = useState<any | null>(null);
  const [terminateTarget, setTerminateTarget] = useState<any | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [terminating, setTerminating] = useState(false);
  const busy = useRef(false);

  const load = async (silent = false) => {
    if (busy.current) return;
    busy.current = true;
    if (!silent) setLoading(true);
    try {
      const data = await api<any>('/processes');
      setProcesses(Array.isArray(data.processes) ? data.processes : []);
      setSampledAt(data.sampled_at || null);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = processes.filter((proc) => {
      if (!query) return true;
      return String(proc.name || '').toLowerCase().includes(query)
        || String(proc.pid).includes(query)
        || String(proc.exe || '').toLowerCase().includes(query)
        || String(proc.username || '').toLowerCase().includes(query);
    });
    const sorted = [...rows].sort((a, b) => {
      if (sortKey === 'name') return String(a.name || '').localeCompare(String(b.name || ''));
      if (sortKey === 'pid') return Number(a.pid) - Number(b.pid);
      if (sortKey === 'memory') return Number(a.memory_bytes || 0) - Number(b.memory_bytes || 0);
      return Number(a.cpu_percent || 0) - Number(b.cpu_percent || 0);
    });
    return sortDesc ? sorted.reverse() : sorted;
  }, [processes, search, sortKey, sortDesc]);

  const topCpu = useMemo(() => [...processes].sort((a, b) => Number(b.cpu_percent || 0) - Number(a.cpu_percent || 0))[0], [processes]);
  const topMemory = useMemo(() => [...processes].sort((a, b) => Number(b.memory_bytes || 0) - Number(a.memory_bytes || 0))[0], [processes]);
  const protectedCount = processes.filter((proc) => proc.protected).length;

  const openTerminate = (proc: any) => {
    setDetail(null);
    setTerminateTarget(proc);
    setAcknowledged(false);
  };

  const confirmTerminate = async () => {
    if (!terminateTarget || !acknowledged) return;
    setTerminating(true);
    try {
      const result = await api<any>('/processes/terminate', {
        method: 'POST',
        body: JSON.stringify({ pid: terminateTarget.pid, confirm: true, expected_name: terminateTarget.name }),
      });
      pushToast({ kind: 'success', title: 'Process terminated', message: result.message || `${terminateTarget.name} was terminated.` });
      setTerminateTarget(null);
      setAcknowledged(false);
      await load(true);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Termination rejected', message: errorMessage(err) });
    } finally {
      setTerminating(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="PROCESS MANAGER // LIVE SNAPSHOT"
        title="Process Manager"
        description="Inspect running processes, sort by resource use, and terminate non-critical processes with explicit confirmation. Critical Windows processes are protected by the Desktop Agent."
        actions={
          <>
            <span className="chip !py-1.5"><StatusDot tone={agentConnected ? 'accent' : 'warn'} pulse={agentConnected} /> {agentConnected ? 'AGENT ONLINE' : 'AGENT OFFLINE'}</span>
            <button type="button" className="btn btn-primary" onClick={() => void load()} disabled={loading || !agentConnected}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricTile label="Running processes" value={processes.length || '—'} icon={List} tone="accent" sub={sampledAt ? `Sampled ${relativeTime(sampledAt)}` : 'Waiting for snapshot'} />
        <MetricTile label="Highest CPU" value={topCpu ? fmtPercent(topCpu.cpu_percent, 1) : 'N/A'} icon={Activity} tone="cyan" sub={topCpu?.name || 'No sample'} />
        <MetricTile label="Highest memory" value={topMemory ? fmtBytes(topMemory.memory_bytes) : 'N/A'} icon={Activity} tone="default" sub={topMemory?.name || 'No sample'} />
        <MetricTile label="Protected processes" value={protectedCount} icon={ShieldAlert} tone={protectedCount ? 'warn' : 'default'} sub="Termination blocked by policy" />
      </div>

      <Panel className="mt-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim/60" />
            <input className="field !pl-9" placeholder="Search name, PID, path, or user…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="field !w-auto !py-2 !text-[12px]" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label="Sort processes">
              <option value="cpu">Sort by CPU</option>
              <option value="memory">Sort by memory</option>
              <option value="name">Sort by name</option>
              <option value="pid">Sort by PID</option>
            </select>
            <button type="button" className="btn btn-icon" onClick={() => setSortDesc((value) => !value)} title={sortDesc ? 'Descending' : 'Ascending'} aria-label="Toggle sort direction">
              {sortDesc ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
            </button>
            <span className="chip !py-1.5">{filtered.length} shown</span>
          </div>
        </div>

        {error ? <div className="p-4"><InfoNote tone="warn">{error}</InfoNote></div> : null}

        {loading && !processes.length ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-10 animate-shimmer rounded-lg bg-white/[0.03]" />)}</div>
        ) : filtered.length ? (
          <div className="max-h-[600px] overflow-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-[#0b0f14]/95 backdrop-blur">
                <tr className="border-b border-white/[0.06]">
                  <th className="px-4 py-2.5 font-mono text-[8.5px] font-normal uppercase tracking-[0.14em] text-dim/65">Process</th>
                  <th className="px-3 py-2.5 font-mono text-[8.5px] font-normal uppercase tracking-[0.14em] text-dim/65">PID</th>
                  <th className="px-3 py-2.5 text-right font-mono text-[8.5px] font-normal uppercase tracking-[0.14em] text-dim/65">CPU</th>
                  <th className="px-3 py-2.5 text-right font-mono text-[8.5px] font-normal uppercase tracking-[0.14em] text-dim/65">Memory</th>
                  <th className="px-3 py-2.5 font-mono text-[8.5px] font-normal uppercase tracking-[0.14em] text-dim/65">Status</th>
                  <th className="px-3 py-2.5 text-right font-mono text-[8.5px] font-normal uppercase tracking-[0.14em] text-dim/65">Threads</th>
                  <th className="px-4 py-2.5 text-right font-mono text-[8.5px] font-normal uppercase tracking-[0.14em] text-dim/65">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((proc) => (
                  <tr key={`${proc.pid}-${proc.name}`} className="table-row-hover cursor-pointer border-b border-white/[0.035] last:border-0" onClick={() => setDetail(proc)}>
                    <td className="max-w-[320px] px-4 py-2">
                      <div className="flex items-center gap-2">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${proc.protected ? 'bg-warn/70' : 'bg-cyan/60'}`} />
                        <div className="min-w-0">
                          <div className="truncate text-[12px] text-ink/85">{proc.name}</div>
                          <div className="truncate font-mono text-[8.5px] text-dim/50">{proc.exe || proc.username || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-[10px] text-dim">{proc.pid}</td>
                    <td className="px-3 py-2 text-right font-mono text-[10.5px] text-ink/80">{fmtPercent(proc.cpu_percent, 1)}</td>
                    <td className="px-3 py-2 text-right font-mono text-[10.5px] text-ink/80">{fmtBytes(proc.memory_bytes)}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-dim">
                        <span className={`h-1 w-1 rounded-full ${proc.status === 'running' ? 'bg-accent' : 'bg-dim'}`} />{proc.status || 'unknown'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[10px] text-dim">{proc.threads ?? '—'}</td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        className="btn btn-ghost !min-h-7 !px-2 !py-1 !text-[10.5px]"
                        onClick={(event) => { event.stopPropagation(); setDetail(proc); }}
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4"><EmptyState icon={List} title={search ? 'No matching processes' : 'No process snapshot'} message={search ? 'Try a different search term.' : 'Start the Desktop Agent to collect the running process list.'} /></div>
        )}
      </Panel>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <InfoNote className="flex-1">Process snapshots refresh every 4 seconds while this page is visible. Protected system processes cannot be terminated from NEXUS.</InfoNote>
      </div>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.name || 'Process details'} eyebrow="Process details" size="md">
        {detail ? (
          <div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <div><div className="label !text-[8.5px]">PID</div><div className="mt-1 font-mono text-[12px] text-ink/85">{detail.pid}</div></div>
              <div><div className="label !text-[8.5px]">Parent PID</div><div className="mt-1 font-mono text-[12px] text-ink/85">{detail.ppid ?? '—'}</div></div>
              <div><div className="label !text-[8.5px]">CPU</div><div className="mt-1 font-mono text-[12px] text-ink/85">{fmtPercent(detail.cpu_percent, 1)}</div></div>
              <div><div className="label !text-[8.5px]">Memory</div><div className="mt-1 font-mono text-[12px] text-ink/85">{fmtBytes(detail.memory_bytes)} ({fmtPercent(detail.memory_percent, 1)})</div></div>
              <div><div className="label !text-[8.5px]">Threads</div><div className="mt-1 font-mono text-[12px] text-ink/85">{detail.threads ?? '—'}</div></div>
              <div><div className="label !text-[8.5px]">Status</div><div className="mt-1 font-mono text-[12px] text-ink/85">{detail.status || 'unknown'}</div></div>
              <div className="col-span-2"><div className="label !text-[8.5px]">User</div><div className="mt-1 break-words font-mono text-[11px] text-ink/80">{detail.username || 'Unavailable'}</div></div>
              <div className="col-span-2"><div className="label !text-[8.5px]">Executable</div><div className="mt-1 break-all font-mono text-[10.5px] leading-relaxed text-dim">{detail.exe || 'Unavailable'}</div></div>
              <div className="col-span-2"><div className="label !text-[8.5px]">Started</div><div className="mt-1 font-mono text-[11px] text-ink/80">{fmtDateTime(detail.create_time)}</div></div>
            </div>
            {detail.protected ? (
              <div className="mt-4 rounded-xl border border-warn/25 bg-warn/[0.05] px-3.5 py-3">
                <div className="flex items-center gap-2 text-[12px] font-medium text-warn"><ShieldAlert size={14} /> Protected process</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-dim">{detail.protection_reason || 'NEXUS protects critical Windows processes from termination.'}</p>
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.06] pt-3">
              <button type="button" className="btn" onClick={() => setDetail(null)}>Close</button>
              <button type="button" className="btn btn-danger" disabled={detail.protected} onClick={() => openTerminate(detail)}>
                <Trash2 size={13} /> Terminate process
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(terminateTarget)}
        onClose={() => { if (!terminating) { setTerminateTarget(null); setAcknowledged(false); } }}
        title="Terminate process?"
        eyebrow="Explicit confirmation required"
        tone="danger"
        size="sm"
        footer={
          <>
            <button type="button" className="btn" onClick={() => { setTerminateTarget(null); setAcknowledged(false); }} disabled={terminating}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => void confirmTerminate()} disabled={!acknowledged || terminating}>
              <Trash2 size={13} /> {terminating ? 'Terminating…' : 'Terminate process'}
            </button>
          </>
        }
      >
        {terminateTarget ? (
          <div>
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-crit/25 bg-crit/[0.06] text-crit"><AlertTriangle size={17} /></div>
              <div>
                <div className="font-display text-[14px] font-medium text-ink">{terminateTarget.name}</div>
                <div className="mt-0.5 font-mono text-[10px] text-dim">PID {terminateTarget.pid} · {fmtBytes(terminateTarget.memory_bytes)}</div>
              </div>
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-dim">Terminating a process can cause unsaved work to be lost. The Desktop Agent will re-check that the process name matches before acting.</p>
            <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink/80">
              <input type="checkbox" className="mt-0.5 accent-[#FF5252]" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
              I understand this may interrupt the application or lose unsaved data.
            </label>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
