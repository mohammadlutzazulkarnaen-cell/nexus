import { useState } from 'react';
import { Activity, AlertTriangle, FolderOpen, Lock, Moon, Power, RotateCw, Settings, ShieldCheck, ShieldAlert } from 'lucide-react';
import Modal from '../components/Modal';
import { InfoNote, PageHeader, Panel, SectionHeader, StatusDot } from '../components/ui';
import { api, errorMessage } from '../services/api';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtTime } from '../utils/format';

const ACTIONS = [
  { id: 'lock', label: 'Lock Windows', description: 'Lock the current Windows session immediately.', icon: Lock, disruptive: true, danger: false },
  { id: 'sleep', label: 'Sleep', description: 'Put the computer into sleep mode.', icon: Moon, disruptive: true, danger: false },
  { id: 'restart', label: 'Restart Windows', description: 'Restart the computer. Unsaved work may be lost.', icon: RotateCw, disruptive: true, danger: true },
  { id: 'shutdown', label: 'Shut down Windows', description: 'Shut down the computer. Unsaved work may be lost.', icon: Power, disruptive: true, danger: true },
  { id: 'open_explorer', label: 'Open File Explorer', description: 'Open a File Explorer window.', icon: FolderOpen, disruptive: false, danger: false },
  { id: 'open_settings', label: 'Open Windows Settings', description: 'Open the Windows Settings application.', icon: Settings, disruptive: false, danger: false },
  { id: 'open_task_manager', label: 'Open Task Manager', description: 'Open Windows Task Manager.', icon: Activity, disruptive: false, danger: false },
];

export default function ControlPage() {
  const status = useNexusStore((s) => s.status);
  const options = useNexusStore((s) => s.options);
  const pushToast = useNexusStore((s) => s.pushToast);
  const [pending, setPending] = useState<any | null>(null);
  const [executing, setExecuting] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{ action: string; message: string; at: number; ok: boolean } | null>(null);

  const allowed = new Set<string>(options?.actions || ACTIONS.map((action) => action.id));
  const disruptive = new Set<string>(options?.disruptive_actions || ACTIONS.filter((action) => action.disruptive).map((action) => action.id));

  const execute = async (action: any, confirmed: boolean) => {
    setExecuting(action.id);
    try {
      const result = await api<any>('/control', { method: 'POST', body: JSON.stringify({ action: action.id, confirm: confirmed }) });
      setLastResult({ action: action.label, message: result.message || 'Operation requested.', at: Date.now(), ok: true });
      pushToast({ kind: 'success', title: action.label, message: result.message || 'The operation was requested.' });
      setPending(null);
    } catch (err) {
      const message = errorMessage(err);
      setLastResult({ action: action.label, message, at: Date.now(), ok: false });
      pushToast({ kind: 'error', title: `${action.label} failed`, message });
    } finally {
      setExecuting(null);
    }
  };

  const activate = (action: any) => {
    if (!status.agent_connected) {
      pushToast({ kind: 'warning', title: 'Desktop Agent offline', message: 'Start the Desktop Agent before using Windows control operations.' });
      return;
    }
    if (disruptive.has(action.id)) setPending(action);
    else void execute(action, false);
  };

  return (
    <div>
      <PageHeader
        eyebrow="WINDOWS CONTROL CENTER // AUTHORIZED OPERATIONS"
        title="Windows Control Center"
        description="Execute a small allowlist of Windows operations through the local Desktop Agent. Disruptive actions require explicit confirmation. There is no unrestricted shell access."
        actions={<span className="chip !py-1.5"><StatusDot tone={status.agent_connected ? 'accent' : 'warn'} pulse={status.agent_connected} /> {status.agent_connected ? 'AGENT ONLINE' : 'AGENT OFFLINE'}</span>}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div>
          <div className="grid gap-3 sm:grid-cols-2">
            {ACTIONS.filter((action) => allowed.has(action.id)).map((action) => {
              const Icon = action.icon;
              const isDisruptive = disruptive.has(action.id);
              const busy = executing === action.id;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => activate(action)}
                  disabled={busy}
                  className={`group flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors ${
                    action.danger ? 'border-crit/15 bg-crit/[0.025] hover:border-crit/35 hover:bg-crit/[0.05]' : isDisruptive ? 'border-warn/15 bg-warn/[0.02] hover:border-warn/30 hover:bg-warn/[0.045]' : 'border-white/[0.06] bg-white/[0.018] hover:border-cyan/25 hover:bg-cyan/[0.03]'
                  }`}
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${action.danger ? 'border-crit/25 bg-crit/[0.06] text-crit' : isDisruptive ? 'border-warn/25 bg-warn/[0.06] text-warn' : 'border-cyan/20 bg-cyan/[0.05] text-cyan'}`}>
                    <Icon size={17} />
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-[13.5px] font-medium text-ink/90">{action.label}</span>
                      {isDisruptive ? <span className="rounded-full border border-warn/25 bg-warn/[0.06] px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em] text-warn">confirm</span> : null}
                    </span>
                    <span className="mt-1 block text-[11.5px] leading-relaxed text-dim">{action.description}</span>
                    <span className="mt-2 block font-mono text-[8.5px] uppercase tracking-[0.12em] text-dim/50">{busy ? 'executing…' : isDisruptive ? 'requires confirmation' : 'allowlisted operation'}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {lastResult ? (
            <Panel className="mt-4 p-4">
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${lastResult.ok ? 'border-accent/25 bg-accent/[0.06] text-accent' : 'border-crit/25 bg-crit/[0.06] text-crit'}`}>
                  {lastResult.ok ? <ShieldCheck size={15} /> : <AlertTriangle size={15} />}
                </span>
                <div>
                  <div className="font-display text-[13px] font-medium text-ink/90">{lastResult.action} · {lastResult.ok ? 'requested' : 'failed'}</div>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-dim">{lastResult.message}</p>
                  <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/50">{fmtTime(lastResult.at)}</div>
                </div>
              </div>
            </Panel>
          ) : null}
        </div>

        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Security model" title="Restricted by design" description="NEXUS can only request the operations below. The frontend never sends raw shell commands." />
            <ul className="space-y-2.5">
              {[
                'Localhost-only backend and Desktop Agent connections.',
                'Fixed operation allowlist validated on the backend and agent.',
                'Explicit confirmation for lock, sleep, restart, and shutdown.',
                'No arbitrary command or shell execution from the interface.',
                'Critical Windows processes are protected from termination.',
                'Every control operation is recorded in the local system log.',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink/75"><ShieldCheck size={13} className="mt-0.5 shrink-0 text-accent/80" /><span>{line}</span></li>
              ))}
            </ul>
          </Panel>
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Connection" title="Desktop Agent" description="Control operations require the local agent to be connected." />
            <div className="space-y-2 font-mono text-[10px] uppercase tracking-[0.1em] text-dim/75">
              <div className="flex justify-between gap-2"><span>Agent</span><span className={status.agent_connected ? 'text-accent' : 'text-warn'}>{status.agent_connected ? 'connected' : 'offline'}</span></div>
              <div className="flex justify-between gap-2"><span>Host</span><span className="truncate text-ink/60">{status.agent_hostname || '—'}</span></div>
              <div className="flex justify-between gap-2"><span>Endpoint</span><span className="truncate text-ink/60">{status.agent_url || 'ws://127.0.0.1:8765/ws'}</span></div>
              <div className="flex justify-between gap-2"><span>Last seen</span><span className="text-ink/60">{status.last_seen ? fmtTime(status.last_seen) : '—'}</span></div>
            </div>
            {!status.agent_connected ? <InfoNote tone="warn" className="mt-3">The Desktop Agent is offline. Start it on this computer before using control operations.</InfoNote> : null}
          </Panel>
          <InfoNote>Disruptive operations are never executed automatically. NEXUS does not expose remote control, arbitrary scripts, or unrestricted shell access.</InfoNote>
        </div>
      </div>

      <Modal
        open={Boolean(pending)}
        onClose={() => { if (!executing) setPending(null); }}
        title={pending ? `Confirm: ${pending.label}` : 'Confirm operation'}
        eyebrow="Disruptive operation"
        tone="danger"
        size="sm"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setPending(null)} disabled={Boolean(executing)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => pending && void execute(pending, true)} disabled={Boolean(executing)}>
              {executing ? 'Executing…' : `Confirm ${pending?.label || 'operation'}`}
            </button>
          </>
        }
      >
        {pending ? (
          <div>
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-crit/25 bg-crit/[0.06] text-crit"><ShieldAlert size={17} /></div>
              <div>
                <div className="font-display text-[14px] font-medium text-ink">{pending.label}</div>
                <p className="mt-1 text-[12px] leading-relaxed text-dim">{pending.description}</p>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-warn/20 bg-warn/[0.04] px-3 py-2.5 text-[11.5px] leading-relaxed text-warn/90">
              This operation affects the whole computer. Save your work before continuing. NEXUS will log the confirmed action locally.
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
