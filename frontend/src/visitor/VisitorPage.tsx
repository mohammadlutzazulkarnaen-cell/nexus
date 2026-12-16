import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, BatteryCharging, Cpu, Download, HardDrive, Info, KeyRound, MemoryStick, Monitor,
  RefreshCw, ShieldCheck, Wifi, type LucideIcon,
} from 'lucide-react';
import { InfoNote, KeyValue, Panel, Skeleton } from '../components/ui';
import { scanDevice, scanToJson, type DeviceGroup, type DeviceScan } from './deviceScan';

const GROUP_ICONS: Record<DeviceGroup['key'], LucideIcon> = {
  cpu: Cpu,
  ram: MemoryStick,
  gpu: Monitor,
  display: Activity,
  storage: HardDrive,
  battery: BatteryCharging,
  network: Wifi,
  system: ShieldCheck,
};

function DeviceCard({ group }: { group: DeviceGroup }) {
  const Icon = GROUP_ICONS[group.key] || Cpu;
  return (
    <Panel className="p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
          style={{ color: group.color, borderColor: `${group.color}40`, backgroundColor: `${group.color}12` }}
        >
          <Icon size={17} strokeWidth={1.7} />
        </span>
        <div className="min-w-0">
          <div className="font-display text-[15px] font-semibold text-ink">{group.title}</div>
          <div className="mt-0.5 text-[11.5px] leading-snug text-dim">{group.tagline}</div>
        </div>
      </div>
      <div className="mt-4 grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
        {group.facts.map((fact) => (
          <div key={fact.label}>
            <KeyValue label={fact.label} value={fact.value} />
            {fact.note ? <div className="mt-1 text-[10.5px] leading-snug text-dim/60">{fact.note}</div> : null}
          </div>
        ))}
      </div>
    </Panel>
  );
}

export default function VisitorPage({ onOwnerView }: { onOwnerView?: () => void }) {
  const [scan, setScan] = useState<DeviceScan | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setScan(await scanDevice());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The device scan failed.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  const scannedAt = useMemo(
    () => (scan ? new Date(scan.scannedAt).toLocaleString() : null),
    [scan],
  );

  const download = () => {
    if (!scan) return;
    const blob = new Blob([scanToJson(scan)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `NEXUS_device_scan_${new Date(scan.scannedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-void">
      <header className="glass-bar fixed inset-x-0 top-0 z-50 h-14 border-b border-white/[0.06]">
        <div className="relative flex h-full items-center justify-between px-3 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_10px_rgba(101,255,181,0.7)]" />
            <span className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-dim/80">Device scan</span>
          </div>
          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 select-none text-center">
            <div style={{ fontSize: '14px', opacity: 0.3, fontWeight: 500, fontFamily: "'Exo 2', system-ui, sans-serif" }} className="whitespace-nowrap leading-tight text-ink">Nexus</div>
            <div style={{ fontSize: '12px', opacity: 0.3, fontWeight: 400, fontFamily: "'Exo 2', system-ui, sans-serif" }} className="whitespace-nowrap leading-tight text-ink">by Mohammad Lutza Zulkarnaen</div>
          </div>
          <div className="flex items-center gap-2">
            <span className="chip !py-1 !text-[9px] hidden sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" /> YOUR DEVICE
            </span>
            <button type="button" className="btn btn-ghost btn-icon" title="Scan again" aria-label="Scan again" onClick={() => void run()} disabled={busy}>
              <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </header>

      <main className="pt-14">
        <div className="relative min-h-[calc(100vh-3.5rem)] overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-grid opacity-60" />
          <div className="pointer-events-none absolute -top-40 left-1/3 h-[420px] w-[520px] rounded-full bg-accent/[0.035] blur-[120px]" />
          <div className="pointer-events-none absolute right-0 top-1/3 h-[360px] w-[420px] rounded-full bg-cyan/[0.025] blur-[120px]" />
          <div className="relative mx-auto w-full max-w-[1280px] px-4 pb-14 pt-6 sm:px-6 lg:px-8">
            <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div className="min-w-0">
                <div className="eyebrow mb-2">NEXUS // SELF-SCAN OF THE VISITING DEVICE</div>
                <h1 className="font-display text-[28px] font-semibold leading-tight text-ink sm:text-[34px]">This computer</h1>
                <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-dim">
                  These values are read by your browser on your own device, right now. Nothing leaves this page and no data comes
                  from another computer.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
                  <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> {busy ? 'Scanning…' : 'Scan again'}
                </button>
                <button type="button" className="btn" onClick={download} disabled={!scan}>
                  <Download size={14} /> Save JSON
                </button>
                {onOwnerView ? (
                  <button type="button" className="btn btn-ghost" onClick={onOwnerView}>
                    <KeyRound size={14} /> Shared computer
                  </button>
                ) : null}
              </div>
            </div>

            <div className="mb-4 flex items-start gap-2 rounded-xl border border-cyan/15 bg-cyan/[0.03] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-dim">
              <Info size={13} className="mt-0.5 shrink-0 text-cyan/80" />
              <span>
                A browser can read only a part of the hardware: cores, a rounded memory value, the graphics adapter string, the
                display, the battery status and the network hints. Missing values are shown as unavailable, never estimated.
              </span>
            </div>

            {busy && !scan ? (
              <div className="grid gap-4 md:grid-cols-2">
                {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-44" />)}
              </div>
            ) : error ? (
              <InfoNote tone="warn">{error}</InfoNote>
            ) : scan ? (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  {scan.groups.map((group) => <DeviceCard key={group.key} group={group} />)}
                </div>
                <Panel className="mt-4 p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={15} className="text-warn" />
                    <div className="font-display text-[15px] font-semibold text-ink">What this browser cannot see</div>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {scan.limitations.map((line) => (
                      <li key={line} className="flex items-start gap-2 text-[12px] leading-relaxed text-ink/75">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-warn/70" />
                        <span className="break-words">{line}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 border-t border-white/[0.06] pt-3 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/60">
                    Scanned {scannedAt} · source: browser APIs on this device
                  </div>
                </Panel>
              </>
            ) : null}

            <div className="mt-6 text-center font-mono text-[9px] uppercase tracking-[0.14em] text-dim/40">
              NEXUS · local-first · this page uses no external API
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
