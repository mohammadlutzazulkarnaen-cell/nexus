import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, KeyRound, Lock, RefreshCw, ShieldAlert } from 'lucide-react';
import Layout from './components/Layout';
import Toasts from './components/Toasts';
import { OfflineBanner, Skeleton } from './components/ui';
import { useHashRoute } from './hooks/useHashRoute';
import { startSocket } from './services/ws';
import { useNexusStore } from './stores/useNexusStore';
import type { PageId } from './types';
import { detectMode, type NexusMode } from './visitor/detectMode';
import VisitorPage from './visitor/VisitorPage';

const OverviewPage = lazy(() => import('./pages/OverviewPage'));
const HardwarePage = lazy(() => import('./pages/HardwarePage'));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage'));
const ComparePage = lazy(() => import('./pages/ComparePage'));
const ReportPage = lazy(() => import('./pages/ReportPage'));
const MonitorPage = lazy(() => import('./pages/MonitorPage'));
const ProcessesPage = lazy(() => import('./pages/ProcessesPage'));
const ControlPage = lazy(() => import('./pages/ControlPage'));
const LauncherPage = lazy(() => import('./pages/LauncherPage'));
const IntelligencePage = lazy(() => import('./pages/IntelligencePage'));
const LogsPage = lazy(() => import('./pages/LogsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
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
        <div className="panel flex flex-col items-center gap-3 p-8 text-center">
          <ShieldAlert size={24} className="text-warn" />
          <div className="font-display text-[17px] font-medium text-ink">This module could not be displayed</div>
          <p className="max-w-md text-[12.5px] leading-relaxed text-dim">An unexpected interface error occurred. Reload the page to reinitialize NEXUS. No system operation was performed.</p>
          <button type="button" className="btn btn-primary mt-1" onClick={() => window.location.reload()}>
            <RefreshCw size={14} /> Reload NEXUS
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function PageFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-full max-w-xl" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
      </div>
      <Skeleton className="h-[420px]" />
    </div>
  );
}

function PageContent({ page }: { page: PageId }) {
  switch (page) {
    case 'hardware': return <HardwarePage />;
    case 'analysis': return <AnalysisPage />;
    case 'compare': return <ComparePage />;
    case 'report': return <ReportPage />;
    case 'cpu': return <MonitorPage kind="cpu" />;
    case 'memory': return <MonitorPage kind="memory" />;
    case 'gpu': return <MonitorPage kind="gpu" />;
    case 'storage': return <MonitorPage kind="storage" />;
    case 'network': return <MonitorPage kind="network" />;
    case 'processes': return <ProcessesPage />;
    case 'control': return <ControlPage />;
    case 'launcher': return <LauncherPage />;
    case 'intelligence': return <IntelligencePage />;
    case 'logs': return <LogsPage />;
    case 'settings': return <SettingsPage />;
    case 'overview':
    default:
      return <OverviewPage />;
  }
}

function AccessGate() {
  const submitAccessKey = useNexusStore((s) => s.submitAccessKey);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const submit = async () => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await submitAccessKey(value);
    setBusy(false);
    if (!ok) setFailed(true);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-void px-4 py-10">
      <div className="panel w-full max-w-md p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-cyan/25 bg-cyan/[0.07] text-cyan">
          <KeyRound size={19} />
        </div>
        <div className="mt-4 font-mono text-[9.5px] uppercase tracking-[0.2em] text-cyan">Shared read-only view</div>
        <h1 className="mt-2 font-display text-[21px] font-semibold text-ink">This NEXUS is shared</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-dim">
          Enter the access key to view the hardware data. Control and settings are disabled for visitors.
        </p>
        <input
          className="field mt-4 text-center font-mono tracking-[0.12em]"
          type="password"
          autoFocus
          value={value}
          maxLength={128}
          placeholder="Access key"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
        />
        {failed ? <p className="mt-2 text-[11.5px] text-crit">That access key was not accepted.</p> : null}
        <button type="button" className="btn btn-primary mx-auto mt-3" onClick={() => void submit()} disabled={busy || !value.trim()}>
          {busy ? 'Checking…' : 'Open NEXUS'} <ArrowRight size={14} />
        </button>
        <div className="mt-4 flex items-center justify-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-dim/45">
          <Lock size={10} /> Read-only · no control access
        </div>
      </div>
    </div>
  );
}

function BootSplash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-void px-6 text-center">
      <div className="relative flex h-14 w-14 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full border border-accent/25" />
        <span className="absolute inset-2 rounded-full border border-cyan/20" />
        <span className="h-2 w-2 rounded-full bg-accent shadow-[0_0_18px_rgba(101,255,181,0.8)]" />
      </div>
      <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-accent/80">Initializing local intelligence</div>
      <div className="text-[12px] text-dim">Connecting to the NEXUS backend and Desktop Agent…</div>
      <div className="mt-1 h-px w-44 bg-gradient-to-r from-transparent via-accent/40 to-transparent" />
    </div>
  );
}

export default function App() {
  const page = useHashRoute();
  const ready = useNexusStore((s) => s.ready);
  const bootError = useNexusStore((s) => s.bootError);
  const needKey = useNexusStore((s) => s.needKey);
  const readOnly = useNexusStore((s) => s.readOnly);
  const bootstrap = useNexusStore((s) => s.bootstrap);
  const settings = useNexusStore((s) => s.settings);
  const [mode, setMode] = useState<NexusMode | null>(null);
  const [ownerView, setOwnerView] = useState(() => window.location.hash.startsWith('#/owner'));

  useEffect(() => {
    let cancelled = false;
    void detectMode().then((detected) => {
      if (!cancelled) setMode(detected);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (mode === 'local' || (mode === 'public' && ownerView)) void bootstrap();
  }, [mode, ownerView, bootstrap]);

  useEffect(() => {
    if (ready && !needKey && !bootError) startSocket();
  }, [ready, needKey, bootError]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.classList.toggle('perf-mode', settings.performance_mode);
    root.classList.toggle('motion-low', settings.animation_intensity === 'low');
  }, [settings]);

  if (mode === null) {
    return <BootSplash />;
  }

  if (!ownerView && (mode === 'public' || mode === 'selfscan')) {
    return (
      <VisitorPage
        onOwnerView={mode === 'public' ? () => { window.location.hash = '#/owner'; setOwnerView(true); } : undefined}
      />
    );
  }

  if (!ready) {
    return <BootSplash />;
  }

  if (needKey) {
    return <AccessGate />;
  }

  if (bootError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-void px-4 py-10">
        <div className="panel w-full max-w-lg p-6 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-warn/25 bg-warn/[0.07] text-warn">
            <ShieldAlert size={20} />
          </div>
          <div className="mt-4 font-mono text-[9.5px] uppercase tracking-[0.2em] text-warn">Local backend offline</div>
          <h1 className="mt-2 font-display text-[22px] font-semibold text-ink">NEXUS cannot reach its local backend</h1>
          <p className="mt-2 text-[12.5px] leading-relaxed text-dim">
            Start the NEXUS backend on this computer, then retry. The backend listens only on 127.0.0.1:8000. No cloud service is involved.
          </p>
          <div className="mt-3 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2 text-left font-mono text-[10.5px] leading-relaxed text-dim/80">
            {bootError}
          </div>
          <button type="button" className="btn btn-primary mx-auto mt-4" onClick={() => void bootstrap()}>
            <RefreshCw size={14} /> Retry connection
          </button>
          <div className="mt-4 font-mono text-[9px] uppercase tracking-[0.14em] text-dim/45">NEXUS · local-first · no external API</div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Layout page={page}>
        <OfflineBanner compact className="mb-4" />
        {readOnly ? (
          <div className="panel mb-4 flex items-center gap-2 px-3 py-2 text-[11.5px] text-dim">
            <Lock size={13} className="shrink-0 text-cyan" />
            Public read-only view: data comes from a shared computer. Control, launcher, and settings are disabled.
          </div>
        ) : null}
        <PageErrorBoundary key={page}>
          <Suspense fallback={<PageFallback />}>
            <PageContent page={page} />
          </Suspense>
        </PageErrorBoundary>
      </Layout>
      <Toasts />
    </>
  );
}
