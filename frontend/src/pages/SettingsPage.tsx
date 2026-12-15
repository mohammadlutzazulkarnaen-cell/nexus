import { useEffect, useState, type ReactNode } from 'react';
import { Bell, Database, MonitorCog, RefreshCw, RotateCcw, Save, Settings as SettingsIcon, ShieldCheck, Trash2, Wifi } from 'lucide-react';
import Modal from '../components/Modal';
import { InfoNote, KeyValue, PageHeader, Panel, SectionHeader, StatusDot } from '../components/ui';
import { api, errorMessage } from '../services/api';
import { useNexusStore } from '../stores/useNexusStore';
import type { Settings } from '../types';
import { fmtBytes, fmtDateTime } from '../utils/format';

function Toggle({ checked, onChange, disabled = false, label }: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${checked ? 'border-accent/40 bg-accent/25' : 'border-white/10 bg-white/[0.05]'} disabled:opacity-40`}
    >
      <span className={`h-3.5 w-3.5 rounded-full transition-transform ${checked ? 'translate-x-[18px] bg-accent' : 'translate-x-[3px] bg-dim'}`} />
    </button>
  );
}

function SettingRow({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.045] py-3 last:border-0">
      <div className="min-w-0">
        <div className="text-[12.5px] text-ink/85">{label}</div>
        {description ? <div className="mt-0.5 max-w-xl text-[10.5px] leading-relaxed text-dim/65">{description}</div> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

type ConfirmAction = { type: 'clear'; scope: string } | { type: 'reset' } | null;

export default function SettingsPage() {
  const settings = useNexusStore((s) => s.settings);
  const options = useNexusStore((s) => s.options);
  const status = useNexusStore((s) => s.status);
  const updateSettings = useNexusStore((s) => s.updateSettings);
  const refreshHardware = useNexusStore((s) => s.refreshHardware);
  const reconnectAgent = useNexusStore((s) => s.reconnectAgent);
  const bootstrap = useNexusStore((s) => s.bootstrap);
  const pushToast = useNexusStore((s) => s.pushToast);

  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [owner, setOwner] = useState(settings.report_owner || '');
  const [savingOwner, setSavingOwner] = useState(false);
  const [permission, setPermission] = useState<string>(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const [dataStats, setDataStats] = useState<any>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [confirmAck, setConfirmAck] = useState(false);
  const [clearing, setClearing] = useState(false);

  const choices = options?.setting_choices || {};
  const themes: string[] = choices.theme || ['nexus', 'midnight', 'contrast'];
  const qualities: string[] = choices.quality || ['high', 'medium', 'low'];
  const intensities: string[] = choices.animation_intensity || ['low', 'medium', 'high'];
  const refreshRates: number[] = choices.refresh_rate_ms || [500, 1000, 2000, 5000];
  const profiles: string[] = choices.workload_profile || ['relaxed', 'balanced', 'strict'];
  const retentions: number[] = choices.history_retention_points || [600, 1800, 3600, 7200, 14400];

  useEffect(() => { setOwner(settings.report_owner || ''); }, [settings.report_owner]);

  const loadStats = async () => {
    setStatsLoading(true);
    try { setDataStats(await api<any>('/data/stats')); } catch { /* stats are optional */ } finally { setStatsLoading(false); }
  };
  useEffect(() => { void loadStats(); }, []);

  const save = async (patch: Partial<Settings>) => {
    setSaving(true);
    const ok = await updateSettings(patch);
    setSaving(false);
    if (ok) setSavedAt(Date.now());
    return ok;
  };

  const saveOwner = async () => {
    setSavingOwner(true);
    const ok = await updateSettings({ report_owner: owner.trim().slice(0, 60) });
    setSavingOwner(false);
    if (ok) pushToast({ kind: 'success', title: 'Report owner saved', message: 'The name will appear on generated reports.' });
  };

  const requestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      pushToast({ kind: 'warning', title: 'Notifications unavailable', message: 'This browser does not support desktop notifications.' });
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') {
        await save({ notifications: true });
        pushToast({ kind: 'success', title: 'Notifications enabled', message: 'NEXUS may show critical and warning alerts in this browser.' });
      } else {
        pushToast({ kind: 'warning', title: 'Notifications not granted', message: 'Browser permission was not granted. In-app toasts still work.' });
      }
    } catch (err) {
      pushToast({ kind: 'error', title: 'Permission request failed', message: errorMessage(err) });
    }
  };

  const performConfirm = async () => {
    if (!confirmAction) return;
    setClearing(true);
    try {
      if (confirmAction.type === 'reset') {
        await api('/settings/reset', { method: 'POST', body: '{}' });
        await bootstrap(true);
        pushToast({ kind: 'success', title: 'Settings reset', message: 'NEXUS settings were restored to their defaults.' });
      } else {
        await api('/data/clear', { method: 'POST', body: JSON.stringify({ scope: confirmAction.scope, confirm: true }) });
        await bootstrap(true);
        await loadStats();
        pushToast({ kind: 'success', title: 'Local data cleared', message: `Cleared: ${confirmAction.scope}.` });
      }
      setConfirmAction(null);
      setConfirmAck(false);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Operation failed', message: errorMessage(err) });
    } finally {
      setClearing(false);
    }
  };

  const clearScopes = [
    { scope: 'history', label: 'Monitoring history', description: 'Remove stored telemetry history points.' },
    { scope: 'logs', label: 'System logs', description: 'Remove local event history.' },
    { scope: 'reports', label: 'Stored reports', description: 'Remove saved report snapshots.' },
    { scope: 'alerts', label: 'Alert history', description: 'Remove active and resolved alerts.' },
    { scope: 'all', label: 'All local data', description: 'Remove history, logs, reports, and alerts. Settings and shortcuts are kept.' },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="NEXUS CONFIGURATION // LOCAL"
        title="Settings"
        description="Control appearance, 3D quality, monitoring cadence, notifications, report preferences, and local data. All settings are stored locally."
        actions={
          <>
            {saving ? <span className="chip !py-1.5"><RefreshCw size={11} className="animate-spin" /> Saving…</span> : savedAt ? <span className="chip !border-accent/25 !py-1.5 !text-accent/85"><Save size={11} /> Saved locally</span> : null}
            <button type="button" className="btn" onClick={() => { setConfirmAction({ type: 'reset' }); setConfirmAck(false); }}><RotateCcw size={14} /> Reset settings</button>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Appearance & performance" title="Interface and 3D" description="Reduce visual cost on modest hardware without losing functionality." />
            <SettingRow label="Theme" description="Accent palette used across the interface.">
              <select className="field !w-auto !py-2 !text-[12px]" value={settings.theme} onChange={(e) => void save({ theme: e.target.value as Settings['theme'] })}>
                {themes.map((theme) => <option key={theme} value={theme}>{theme}</option>)}
              </select>
            </SettingRow>
            <SettingRow label="3D quality" description="Lower quality reduces particle counts and render resolution.">
              <select className="field !w-auto !py-2 !text-[12px]" value={settings.quality} onChange={(e) => void save({ quality: e.target.value as Settings['quality'] })}>
                {qualities.map((quality) => <option key={quality} value={quality}>{quality}</option>)}
              </select>
            </SettingRow>
            <SettingRow label="Animation intensity" description="Controls reactor motion and data-stream speed.">
              <select className="field !w-auto !py-2 !text-[12px]" value={settings.animation_intensity} onChange={(e) => void save({ animation_intensity: e.target.value as Settings['animation_intensity'] })}>
                {intensities.map((intensity) => <option key={intensity} value={intensity}>{intensity}</option>)}
              </select>
            </SettingRow>
            <SettingRow label="Performance mode" description="Forces low 3D quality and disables expensive backdrop blur.">
              <Toggle checked={settings.performance_mode} onChange={(value) => void save({ performance_mode: value })} label="Performance mode" />
            </SettingRow>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Monitoring" title="Telemetry cadence" description="The Desktop Agent sends real samples at this interval." />
            <SettingRow label="Refresh rate" description="Faster updates use more CPU. 1000 ms is a balanced default.">
              <select className="field !w-auto !py-2 !text-[12px]" value={settings.refresh_rate_ms} onChange={(e) => void save({ refresh_rate_ms: Number(e.target.value) as Settings['refresh_rate_ms'] })}>
                {refreshRates.map((rate) => <option key={rate} value={rate}>{rate} ms</option>)}
              </select>
            </SettingRow>
            <SettingRow label="History retention" description="Maximum history points kept in the local database.">
              <select className="field !w-auto !py-2 !text-[12px]" value={settings.history_retention_points} onChange={(e) => void save({ history_retention_points: Number(e.target.value) as Settings['history_retention_points'] })}>
                {retentions.map((points) => <option key={points} value={points}>{points.toLocaleString()} points</option>)}
              </select>
            </SettingRow>
            <SettingRow label="Workload profile" description="Changes the thresholds used by readiness analysis.">
              <select className="field !w-auto !py-2 !text-[12px]" value={settings.workload_profile} onChange={(e) => void save({ workload_profile: e.target.value as Settings['workload_profile'] })}>
                {profiles.map((profile) => <option key={profile} value={profile}>{profile}</option>)}
              </select>
            </SettingRow>
            <SettingRow label="Automatic agent connection" description="Allow the backend to reconnect to the Desktop Agent automatically.">
              <Toggle checked={settings.auto_connect} onChange={(value) => void save({ auto_connect: value })} label="Automatic agent connection" />
            </SettingRow>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Notifications" title="Alerts and browser notifications" description="In-app toasts always work. Browser notifications require explicit permission." />
            <SettingRow label="Enable notifications" description="Show local alerts as in-app toasts and, when permitted, browser notifications.">
              <Toggle checked={settings.notifications} onChange={(value) => void save({ notifications: value })} label="Enable notifications" />
            </SettingRow>
            <SettingRow label="Critical alerts only" description="Suppress warning and informational browser notifications.">
              <Toggle checked={settings.notifications_critical_only} onChange={(value) => void save({ notifications_critical_only: value })} disabled={!settings.notifications} label="Critical alerts only" />
            </SettingRow>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5">
              <div className="flex items-center gap-2 text-[11.5px] text-dim"><Bell size={13} /> Browser permission: <span className="font-mono uppercase tracking-[0.08em] text-ink/70">{permission}</span></div>
              <button type="button" className="btn !min-h-7 !px-2 !py-1 !text-[10.5px]" onClick={() => void requestNotifications()} disabled={permission === 'granted' || permission === 'unsupported'}>Request permission</button>
            </div>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Desktop Agent" title="Local connection" description="The agent performs hardware detection and authorized Windows operations." right={<StatusDot tone={status.agent_connected ? 'accent' : 'warn'} pulse={status.agent_connected} />} />
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <KeyValue label="Status" value={status.agent_connected ? 'Connected' : 'Offline'} />
              <KeyValue label="Host" value={status.agent_hostname || '—'} />
              <KeyValue label="Version" value={status.agent_version || '—'} />
              <KeyValue label="Last seen" value={status.last_seen ? fmtDateTime(status.last_seen) : '—'} />
              <KeyValue label="Endpoint" value={status.agent_url || 'ws://127.0.0.1:8765/ws'} mono />
              <KeyValue label="Backend link" value={status.backend_version || 'Local'} />
            </div>
            {status.last_error ? <InfoNote tone="warn" className="mt-3">{status.last_error}</InfoNote> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => void reconnectAgent()}><Wifi size={13} /> Reconnect agent</button>
              <button type="button" className="btn" onClick={() => void refreshHardware()} disabled={!status.agent_connected}><RefreshCw size={13} /> Refresh hardware</button>
            </div>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Report preferences" title="Report owner" description="This name appears on My Laptop Future Report and its PDF export." />
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-[200px] flex-1"><span className="label !text-[8.5px]">Prepared for</span><input className="field mt-1.5" maxLength={60} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Your name" /></label>
              <button type="button" className="btn btn-primary" onClick={() => void saveOwner()} disabled={savingOwner}>{savingOwner ? 'Saving…' : 'Save owner'}</button>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-dim/60">Stored locally. Maximum 60 characters. Leave empty to use the detected computer name.</p>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Local data" title="Storage management" description="NEXUS stores history, logs, alerts, reports, settings, and shortcuts in local SQLite." right={<button type="button" className="btn btn-ghost !min-h-7 !px-2 !py-1 !text-[10.5px]" onClick={() => void loadStats()} disabled={statsLoading}><RefreshCw size={11} className={statsLoading ? 'animate-spin' : ''} /> Refresh</button>} />
            {dataStats ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                {Object.entries(dataStats.counts || {}).map(([key, value]) => (
                  <KeyValue key={key} label={key.replace(/_/g, ' ')} value={String(value)} />
                ))}
                <KeyValue label="DB size" value={fmtBytes(dataStats.db_size_bytes)} />
                <KeyValue label="DB path" value={dataStats.db_path || 'Unavailable'} />
              </div>
            ) : <p className="text-[11.5px] text-dim/65">Local data statistics are unavailable.</p>}
            <div className="mt-4 space-y-2 border-t border-white/[0.06] pt-3">
              {clearScopes.map((item) => (
                <div key={item.scope} className="flex flex-wrap items-center justify-between gap-2">
                  <div><div className="text-[12px] text-ink/80">{item.label}</div><div className="text-[10px] text-dim/55">{item.description}</div></div>
                  <button type="button" className="btn btn-ghost !min-h-7 !px-2 !py-1 !text-[10.5px] text-dim hover:text-crit" onClick={() => { setConfirmAction({ type: 'clear', scope: item.scope }); setConfirmAck(false); }}>
                    <Trash2 size={12} /> Clear
                  </button>
                </div>
              ))}
            </div>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Security & privacy" title="Local-first guarantees" />
            <ul className="space-y-2 text-[11.5px] leading-relaxed text-dim">
              <li className="flex items-start gap-2"><ShieldCheck size={13} className="mt-0.5 shrink-0 text-accent/80" /><span>Backend and agent bind to localhost only.</span></li>
              <li className="flex items-start gap-2"><ShieldCheck size={13} className="mt-0.5 shrink-0 text-accent/80" /><span>System operations use a fixed allowlist with explicit confirmation for disruptive actions.</span></li>
              <li className="flex items-start gap-2"><ShieldCheck size={13} className="mt-0.5 shrink-0 text-accent/80" /><span>No personal files, packet contents, or private system information leave this computer.</span></li>
              <li className="flex items-start gap-2"><ShieldCheck size={13} className="mt-0.5 shrink-0 text-accent/80" /><span>No paid API, cloud database, or external AI service is used.</span></li>
            </ul>
            <div className="mt-3 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/45"><MonitorCog size={11} /> NEXUS v1.0 · local control center</div>
          </Panel>
        </div>
      </div>

      <Modal
        open={Boolean(confirmAction)}
        onClose={() => { if (!clearing) { setConfirmAction(null); setConfirmAck(false); } }}
        title={confirmAction?.type === 'reset' ? 'Reset all settings?' : 'Clear local data?'}
        eyebrow={confirmAction?.type === 'reset' ? 'Configuration' : 'Local data management'}
        tone={confirmAction?.type === 'reset' ? 'warn' : 'danger'}
        size="sm"
        footer={
          <>
            <button type="button" className="btn" onClick={() => { setConfirmAction(null); setConfirmAck(false); }} disabled={clearing}>Cancel</button>
            <button type="button" className={confirmAction?.type === 'reset' ? 'btn btn-warn' : 'btn btn-danger'} onClick={() => void performConfirm()} disabled={!confirmAck || clearing}>
              {clearing ? 'Working…' : confirmAction?.type === 'reset' ? 'Reset settings' : 'Clear data'}
            </button>
          </>
        }
      >
        <div>
          <div className="flex items-start gap-3">
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${confirmAction?.type === 'reset' ? 'border-warn/25 bg-warn/[0.06] text-warn' : 'border-crit/25 bg-crit/[0.06] text-crit'}`}>
              {confirmAction?.type === 'reset' ? <SettingsIcon size={17} /> : <Database size={17} />}
            </div>
            <div>
              <div className="font-display text-[14px] font-medium text-ink">
                {confirmAction?.type === 'reset' ? 'Restore default settings' : `Clear ${confirmAction?.type === 'clear' ? confirmAction.scope : ''} data`}
              </div>
              <p className="mt-1 text-[12px] leading-relaxed text-dim">
                {confirmAction?.type === 'reset'
                  ? 'Theme, quality, monitoring cadence, notification preferences, and report owner will return to defaults. Local history and logs are not removed.'
                  : 'This permanently removes the selected local data from the NEXUS SQLite database. It cannot be undone. Hardware and settings are not affected.'}
              </p>
            </div>
          </div>
          <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink/80">
            <input type="checkbox" className="mt-0.5 accent-[#FF5252]" checked={confirmAck} onChange={(e) => setConfirmAck(e.target.checked)} />
            I understand this action and want to continue.
          </label>
        </div>
      </Modal>
    </div>
  );
}
