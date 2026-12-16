import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity, AppWindow, ArrowLeftRight, Cpu, FileText, HardDrive, LayoutDashboard, List,
  MemoryStick, Menu, Monitor, Power, RefreshCw, ScrollText, Settings, ShieldCheck, Sparkles, Wifi, X,
  type LucideIcon,
} from 'lucide-react';
import { useNexusStore } from '../stores/useNexusStore';
import { StatusDot } from './ui';
import type { PageId } from '../types';

export const PAGE_META: Record<PageId, { title: string; eyebrow: string }> = {
  overview: { title: 'System Overview', eyebrow: 'Command center' },
  hardware: { title: 'Hardware Intelligence', eyebrow: 'Detected hardware' },
  analysis: { title: 'Hardware Analysis', eyebrow: 'Evidence-based assessment' },
  compare: { title: 'Upgrade Simulator', eyebrow: 'Hardware comparison' },
  report: { title: 'My Laptop Future Report', eyebrow: 'Comprehensive report' },
  cpu: { title: 'CPU Monitor', eyebrow: 'Processor telemetry' },
  memory: { title: 'Memory Monitor', eyebrow: 'Memory telemetry' },
  gpu: { title: 'GPU Monitor', eyebrow: 'Graphics telemetry' },
  storage: { title: 'Storage Monitor', eyebrow: 'Drive telemetry' },
  network: { title: 'Network Flow', eyebrow: 'Network telemetry' },
  processes: { title: 'Process Manager', eyebrow: 'Running processes' },
  control: { title: 'Windows Control Center', eyebrow: 'Authorized operations' },
  launcher: { title: 'Application Launcher', eyebrow: 'Installed applications' },
  intelligence: { title: 'System Intelligence', eyebrow: 'Local rule engine' },
  logs: { title: 'System Logs', eyebrow: 'Local event history' },
  settings: { title: 'Settings', eyebrow: 'NEXUS configuration' },
};

const NAV_GROUPS: { label: string; items: { id: PageId; label: string; icon: LucideIcon }[] }[] = [
  {
    label: 'Intelligence',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'hardware', label: 'Hardware', icon: Cpu },
      { id: 'analysis', label: 'Analysis', icon: ShieldCheck },
      { id: 'compare', label: 'Compare', icon: ArrowLeftRight },
      { id: 'report', label: 'Future Report', icon: FileText },
    ],
  },
  {
    label: 'Monitoring',
    items: [
      { id: 'cpu', label: 'CPU', icon: Activity },
      { id: 'memory', label: 'Memory', icon: MemoryStick },
      { id: 'gpu', label: 'GPU', icon: Monitor },
      { id: 'storage', label: 'Storage', icon: HardDrive },
      { id: 'network', label: 'Network', icon: Wifi },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'processes', label: 'Processes', icon: List },
      { id: 'control', label: 'Control Center', icon: Power },
      { id: 'launcher', label: 'Launcher', icon: AppWindow },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'intelligence', label: 'Intelligence', icon: Sparkles },
      { id: 'logs', label: 'Logs', icon: ScrollText },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

function NavList({ page, onNavigate }: { page: PageId; onNavigate?: () => void }) {
  return (
    <nav className="flex-1 overflow-y-auto px-2.5 pb-4 fine-scroll">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="mt-4 first:mt-1">
          <div className="px-2.5 pb-1.5 font-mono text-[8.5px] uppercase tracking-[0.22em] text-dim/50">{group.label}</div>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              return (
                <a
                  key={item.id}
                  href={`#/${item.id}`}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={`group flex items-center gap-2.5 rounded-lg border px-2.5 py-[7px] text-[12.5px] transition-colors ${
                    active
                      ? 'border-accent/20 bg-accent/[0.07] text-ink'
                      : 'border-transparent text-dim hover:bg-white/[0.035] hover:text-ink/90'
                  }`}
                >
                  <Icon size={14} strokeWidth={1.7} className={active ? 'text-accent' : 'text-dim/80 group-hover:text-ink/80'} />
                  <span className="flex-1">{item.label}</span>
                  {active ? <span className="h-1 w-1 rounded-full bg-accent" /> : null}
                </a>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function LinkStatus({ compact = false }: { compact?: boolean }) {
  const agentConnected = useNexusStore((s) => s.status.agent_connected);
  const wsStatus = useNexusStore((s) => s.wsStatus);
  const hostname = useNexusStore((s) => s.inventory?.system?.hostname);
  return (
    <div className={`rounded-xl border border-white/[0.05] bg-white/[0.02] ${compact ? 'p-3' : 'p-3'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="label !text-[8.5px]">System link</span>
        <StatusDot tone={agentConnected ? 'accent' : 'warn'} pulse={agentConnected} />
      </div>
      <div className="mt-2 space-y-1 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/70">
        <div className="flex justify-between gap-2"><span>Agent</span><span className={agentConnected ? 'text-accent/90' : 'text-warn'}>{agentConnected ? 'online' : 'offline'}</span></div>
        <div className="flex justify-between gap-2"><span>Backend</span><span className={wsStatus === 'connected' ? 'text-cyan/90' : 'text-warn'}>{wsStatus}</span></div>
        <div className="flex justify-between gap-2"><span>Host</span><span className="max-w-[110px] truncate text-ink/60">{hostname || '—'}</span></div>
      </div>
    </div>
  );
}

export default function Layout({ page, children }: { page: PageId; children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const agentConnected = useNexusStore((s) => s.status.agent_connected);
  const wsStatus = useNexusStore((s) => s.wsStatus);
  const bootstrap = useNexusStore((s) => s.bootstrap);

  useEffect(() => { setMobileOpen(false); }, [page]);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  return (
    <div className="min-h-screen bg-void">
      <header className="glass-bar fixed inset-x-0 top-0 z-50 h-14 border-b border-white/[0.06]">
        <div className="relative flex h-full items-center justify-between px-3 sm:px-5">
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-ghost btn-icon lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu size={18} />
            </button>
            <div className="hidden items-center gap-2 lg:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_10px_rgba(101,255,181,0.7)]" />
              <span className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-dim/80">Command Deck</span>
            </div>
          </div>

          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 select-none text-center">
            <div style={{ fontSize: '14px', opacity: 0.3, fontWeight: 500, fontFamily: "'Exo 2', system-ui, sans-serif" }} className="whitespace-nowrap leading-tight text-ink">Nexus</div>
            <div style={{ fontSize: '12px', opacity: 0.3, fontWeight: 400, fontFamily: "'Exo 2', system-ui, sans-serif" }} className="whitespace-nowrap leading-tight text-ink">by Mohammad Lutza Zulkarnaen</div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-2 sm:flex">
              <span className={`chip !py-1 !text-[9px] ${agentConnected ? '!border-accent/25 !text-accent/90' : '!border-warn/30 !text-warn'}`}>
                <StatusDot tone={agentConnected ? 'accent' : 'warn'} pulse={agentConnected} />
                {agentConnected ? 'AGENT ONLINE' : 'AGENT OFFLINE'}
              </span>
              <span className="chip !py-1 !text-[9px]">
                <StatusDot tone={wsStatus === 'connected' ? 'cyan' : 'warn'} pulse={wsStatus === 'connected'} />
                {wsStatus === 'connected' ? 'LINK' : 'NO LINK'}
              </span>
            </div>
            <button type="button" className="btn btn-ghost btn-icon" title="Refresh data" aria-label="Refresh data" onClick={() => void bootstrap(true)}>
              <RefreshCw size={15} />
            </button>
          </div>
        </div>
      </header>

      <aside className="fixed bottom-0 left-0 top-14 z-40 hidden w-[232px] flex-col border-r border-white/[0.06] bg-[#080b0f]/85 backdrop-blur-xl lg:flex">
        <div className="px-4 pb-3 pt-5">
          <div className="label !text-[9px]">Navigation</div>
          <div className="mt-1 font-display text-[15px] font-medium text-ink/85">{PAGE_META[page].title}</div>
        </div>
        <NavList page={page} />
        <div className="border-t border-white/[0.06] p-3">
          <LinkStatus />
          <div className="mt-2.5 px-1 font-mono text-[8px] uppercase tracking-[0.14em] text-dim/40">NEXUS v1.0 · LOCAL ONLY</div>
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <button type="button" className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-label="Close navigation" />
          <aside className="absolute bottom-0 left-0 top-0 flex w-[282px] flex-col border-r border-white/[0.08] bg-[#080b0f]/[0.98] shadow-panel animate-fade-up">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-4">
              <div>
                <div className="font-display text-[15px] font-semibold text-ink">NEXUS</div>
                <div className="mt-0.5 font-mono text-[8.5px] uppercase tracking-[0.16em] text-dim/60">Local control center</div>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={17} /></button>
            </div>
            <NavList page={page} onNavigate={() => setMobileOpen(false)} />
            <div className="border-t border-white/[0.06] p-3">
              <LinkStatus compact />
            </div>
          </aside>
        </div>
      ) : null}

      <main className="pt-14 lg:pl-[232px]">
        <div className="relative min-h-[calc(100vh-3.5rem)] overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-grid opacity-60" />
          <div className="pointer-events-none absolute -top-40 left-1/3 h-[420px] w-[520px] rounded-full bg-accent/[0.035] blur-[120px]" />
          <div className="pointer-events-none absolute right-0 top-1/3 h-[360px] w-[420px] rounded-full bg-cyan/[0.025] blur-[120px]" />
          <div className="relative mx-auto w-full max-w-[1560px] px-4 pb-14 pt-5 sm:px-6 lg:px-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
