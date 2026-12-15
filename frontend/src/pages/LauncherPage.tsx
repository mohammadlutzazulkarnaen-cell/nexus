import { useEffect, useMemo, useState } from 'react';
import { AppWindow, Clock, ExternalLink, Play, Plus, RefreshCw, Search, Star, Trash2 } from 'lucide-react';
import Modal from '../components/Modal';
import { EmptyState, InfoNote, PageHeader, Panel, SectionHeader } from '../components/ui';
import { api, errorMessage } from '../services/api';
import { useNexusStore } from '../stores/useNexusStore';
import { initials, relativeTime } from '../utils/format';

export default function LauncherPage() {
  const apps = useNexusStore((s) => s.apps);
  const appsLoaded = useNexusStore((s) => s.appsLoaded);
  const appsLoading = useNexusStore((s) => s.appsLoading);
  const appsError = useNexusStore((s) => s.appsError);
  const favorites = useNexusStore((s) => s.favorites);
  const recent = useNexusStore((s) => s.recent);
  const shortcuts = useNexusStore((s) => s.shortcuts);
  const loadApps = useNexusStore((s) => s.loadApps);
  const loadLauncher = useNexusStore((s) => s.loadLauncher);
  const toggleFavorite = useNexusStore((s) => s.toggleFavorite);
  const pushToast = useNexusStore((s) => s.pushToast);
  const agentConnected = useNexusStore((s) => s.status.agent_connected);

  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [launching, setLaunching] = useState<string | null>(null);
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [shortcutName, setShortcutName] = useState('');
  const [shortcutTarget, setShortcutTarget] = useState('');
  const [shortcutArgs, setShortcutArgs] = useState('');
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [savingShortcut, setSavingShortcut] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void loadApps();
    void loadLauncher();
  }, [loadApps, loadLauncher]);

  const favoriteApps = useMemo(() => apps.filter((app) => favorites.includes(app.id)), [apps, favorites]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return apps;
    return apps.filter((app) => app.name.toLowerCase().includes(query) || String(app.source || '').toLowerCase().includes(query));
  }, [apps, search]);
  const visible = search.trim() || showAll ? filtered : filtered.slice(0, 60);

  const launchApp = async (app: any) => {
    setLaunching(`app-${app.id}`);
    try {
      const result = await api<any>('/launcher/launch', { method: 'POST', body: JSON.stringify({ app_id: app.id }) });
      pushToast({ kind: 'success', title: 'Application launched', message: result.message || `${app.name} was launched.` });
      await loadLauncher();
    } catch (err) {
      pushToast({ kind: 'error', title: 'Launch failed', message: errorMessage(err) });
    } finally {
      setLaunching(null);
    }
  };

  const launchRecent = async (item: any) => {
    const key = item.app_id ? `app-${item.app_id}` : item.shortcut_id ? `shortcut-${item.shortcut_id}` : item.key;
    setLaunching(key);
    try {
      const payload = item.app_id ? { app_id: item.app_id } : item.shortcut_id ? { shortcut_id: item.shortcut_id } : null;
      if (!payload) throw new Error('This recent item has no launchable reference.');
      const result = await api<any>('/launcher/launch', { method: 'POST', body: JSON.stringify(payload) });
      pushToast({ kind: 'success', title: 'Application launched', message: result.message || `${item.name} was launched.` });
      await loadLauncher();
    } catch (err) {
      pushToast({ kind: 'error', title: 'Launch failed', message: errorMessage(err) });
    } finally {
      setLaunching(null);
    }
  };

  const launchShortcut = async (shortcut: any) => {
    setLaunching(`shortcut-${shortcut.id}`);
    try {
      const result = await api<any>('/launcher/launch', { method: 'POST', body: JSON.stringify({ shortcut_id: shortcut.id }) });
      pushToast({ kind: 'success', title: 'Shortcut launched', message: result.message || `${shortcut.name} was launched.` });
      await loadLauncher();
    } catch (err) {
      pushToast({ kind: 'error', title: 'Launch failed', message: errorMessage(err) });
    } finally {
      setLaunching(null);
    }
  };

  const addShortcut = async () => {
    setShortcutError(null);
    if (!shortcutName.trim() || !shortcutTarget.trim()) {
      setShortcutError('A name and target are required.');
      return;
    }
    setSavingShortcut(true);
    try {
      await api('/launcher/shortcuts', { method: 'POST', body: JSON.stringify({ name: shortcutName.trim(), target: shortcutTarget.trim(), args: shortcutArgs.trim() }) });
      pushToast({ kind: 'success', title: 'Shortcut added', message: `${shortcutName.trim()} is now available locally.` });
      setShortcutOpen(false);
      setShortcutName('');
      setShortcutTarget('');
      setShortcutArgs('');
      await loadLauncher();
    } catch (err) {
      setShortcutError(errorMessage(err));
    } finally {
      setSavingShortcut(false);
    }
  };

  const removeShortcut = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/launcher/shortcuts/${deleteTarget.id}`, { method: 'DELETE' });
      pushToast({ kind: 'success', title: 'Shortcut removed', message: `${deleteTarget.name} was removed.` });
      setDeleteTarget(null);
      await loadLauncher();
    } catch (err) {
      pushToast({ kind: 'error', title: 'Shortcut not removed', message: errorMessage(err) });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="APPLICATION LAUNCHER // LOCAL"
        title="Application Launcher"
        description="Discover installed Start Menu applications, launch them through the Desktop Agent, pin favorites, and configure local shortcuts. No application contents are inspected."
        actions={
          <>
            <button type="button" className="btn" onClick={() => void loadApps(true)} disabled={appsLoading || !agentConnected}>
              <RefreshCw size={14} className={appsLoading ? 'animate-spin' : ''} /> Refresh apps
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setShortcutOpen(true)}>
              <Plus size={14} /> Add shortcut
            </button>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim/60" />
                <input className="field !pl-9" placeholder="Search installed applications…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <span className="chip !py-1.5">{filtered.length} applications</span>
            </div>
            {appsError ? <InfoNote tone="warn" className="mt-3">{appsError}</InfoNote> : null}
            {appsLoading && !appsLoaded ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-14 animate-shimmer rounded-xl bg-white/[0.03]" />)}</div>
            ) : visible.length ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {visible.map((app) => {
                  const favorite = favorites.includes(app.id);
                  const busy = launching === `app-${app.id}`;
                  return (
                    <div key={app.id} className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5 transition-colors hover:border-white/[0.12]">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-black/25 font-mono text-[10px] text-cyan/85">{initials(app.name)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] text-ink/85">{app.name}</div>
                        <div className="truncate font-mono text-[8.5px] uppercase tracking-[0.08em] text-dim/55">{app.source || 'Start Menu'}</div>
                      </div>
                      <button type="button" className={`btn btn-ghost !min-h-7 !min-w-7 !p-1 ${favorite ? 'text-warn' : 'text-dim/60'}`} onClick={() => void toggleFavorite(app.id)} aria-label={favorite ? `Remove ${app.name} from favorites` : `Add ${app.name} to favorites`} title={favorite ? 'Remove favorite' : 'Add favorite'}>
                        <Star size={13} fill={favorite ? 'currentColor' : 'none'} />
                      </button>
                      <button type="button" className="btn !min-h-7 !px-2 !py-1 !text-[10.5px]" onClick={() => void launchApp(app)} disabled={busy || !agentConnected}>
                        <Play size={11} /> {busy ? '…' : 'Launch'}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState icon={AppWindow} title={search ? 'No matching applications' : 'No applications discovered'} message={search ? 'Try a different search term.' : 'Start the Desktop Agent to discover Start Menu applications.'} />
            )}
            {!search.trim() && !showAll && filtered.length > 60 ? (
              <button type="button" className="btn mx-auto mt-3" onClick={() => setShowAll(true)}>Show all {filtered.length} applications</button>
            ) : null}
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Custom shortcuts" title="Local launch entries" description="Only absolute .exe / .lnk paths and http(s) URLs are accepted. Shortcuts are stored locally in SQLite." right={<button type="button" className="btn btn-ghost !min-h-8 !px-2 !py-1 !text-[11px]" onClick={() => setShortcutOpen(true)}><Plus size={12} /> Add</button>} />
            {shortcuts.length ? (
              <div className="space-y-2">
                {shortcuts.map((shortcut) => (
                  <div key={shortcut.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[12px] text-ink/85">{shortcut.name}</div>
                      <div className="truncate font-mono text-[9px] text-dim/55">{shortcut.target}{shortcut.args ? ` ${shortcut.args}` : ''}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button type="button" className="btn !min-h-7 !px-2 !py-1 !text-[10.5px]" onClick={() => void launchShortcut(shortcut)} disabled={launching === `shortcut-${shortcut.id}` || !agentConnected}>
                        <Play size={11} /> {launching === `shortcut-${shortcut.id}` ? '…' : 'Launch'}
                      </button>
                      <button type="button" className="btn btn-ghost !min-h-7 !min-w-7 !p-1 text-dim hover:text-crit" onClick={() => setDeleteTarget(shortcut)} aria-label={`Remove ${shortcut.name}`}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : <EmptyState icon={Plus} title="No custom shortcuts" message="Add a local executable, .lnk file, or web URL to launch it from NEXUS." />}
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Favorites" title="Pinned applications" description="Favorites are stored locally." />
            {favoriteApps.length ? (
              <div className="space-y-1.5">
                {favoriteApps.map((app) => (
                  <div key={app.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.025]">
                    <Star size={12} className="shrink-0 text-warn" fill="currentColor" />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ink/80">{app.name}</span>
                    <button type="button" className="btn btn-ghost !min-h-6 !min-w-6 !p-1" onClick={() => void launchApp(app)} disabled={!agentConnected} aria-label={`Launch ${app.name}`}><Play size={11} /></button>
                  </div>
                ))}
              </div>
            ) : <p className="text-[11.5px] leading-relaxed text-dim">Star an application to pin it here.</p>}
          </Panel>

          <Panel className="p-4 sm:p-5">
            <SectionHeader eyebrow="Recent" title="Recently launched" description="Last 12 local launches." />
            {recent.length ? (
              <div className="space-y-1.5">
                {recent.map((item) => (
                  <div key={item.key} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.025]">
                    <Clock size={12} className="shrink-0 text-dim/60" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] text-ink/80">{item.name}</div>
                      <div className="font-mono text-[8.5px] uppercase tracking-[0.08em] text-dim/50">{item.source} · {relativeTime(item.launched_at)}</div>
                    </div>
                    <button type="button" className="btn btn-ghost !min-h-6 !min-w-6 !p-1" onClick={() => void launchRecent(item)} disabled={!agentConnected || launching === (item.app_id ? `app-${item.app_id}` : item.shortcut_id ? `shortcut-${item.shortcut_id}` : item.key)} aria-label={`Launch ${item.name}`}><Play size={11} /></button>
                  </div>
                ))}
              </div>
            ) : <p className="text-[11.5px] leading-relaxed text-dim">Launched applications appear here.</p>}
          </Panel>

          <InfoNote>Application discovery reads Start Menu shortcuts only. NEXUS does not scan personal files or send application data anywhere.</InfoNote>
        </div>
      </div>

      <Modal
        open={shortcutOpen}
        onClose={() => { if (!savingShortcut) { setShortcutOpen(false); setShortcutError(null); } }}
        title="Add custom shortcut"
        eyebrow="Local launcher"
        size="md"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setShortcutOpen(false)} disabled={savingShortcut}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => void addShortcut()} disabled={savingShortcut}>{savingShortcut ? 'Saving…' : 'Add shortcut'}</button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block"><span className="label !text-[8.5px]">Shortcut name</span><input className="field mt-1.5" maxLength={60} value={shortcutName} onChange={(e) => setShortcutName(e.target.value)} placeholder="My application" /></label>
          <label className="block"><span className="label !text-[8.5px]">Target</span><input className="field mt-1.5" maxLength={1000} value={shortcutTarget} onChange={(e) => setShortcutTarget(e.target.value)} placeholder="C:\Path\application.exe or https://example.com" /><span className="mt-1 block text-[10px] leading-relaxed text-dim/60">Absolute .exe or .lnk path, or an http(s) URL. The backend validates the target.</span></label>
          <label className="block"><span className="label !text-[8.5px]">Arguments (optional)</span><input className="field mt-1.5" maxLength={500} value={shortcutArgs} onChange={(e) => setShortcutArgs(e.target.value)} placeholder="--flag value" /></label>
          {shortcutError ? <InfoNote tone="warn">{shortcutError}</InfoNote> : null}
          <div className="flex items-start gap-2 rounded-xl border border-cyan/10 bg-cyan/[0.03] px-3 py-2.5 text-[11px] leading-relaxed text-dim"><ExternalLink size={12} className="mt-0.5 shrink-0 text-cyan/80" /><span>Shortcuts are stored in the local NEXUS database. They are never uploaded or shared.</span></div>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        title="Remove shortcut?"
        eyebrow="Local launcher"
        tone="warn"
        size="sm"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => void removeShortcut()} disabled={deleting}>{deleting ? 'Removing…' : 'Remove shortcut'}</button>
          </>
        }
      >
        <p className="text-[12px] leading-relaxed text-dim">Remove <span className="text-ink/85">{deleteTarget?.name}</span> from your local NEXUS shortcuts? The target application is not affected.</p>
      </Modal>
    </div>
  );
}
