import { useState } from 'react';
import { FileText, Info, RefreshCw, ShieldAlert } from 'lucide-react';
import { ComponentDetail, HardwareExplorer } from '../three/HardwareExplorer';
import { InfoNote, KeyValue, PageHeader, Panel, SectionHeader } from '../components/ui';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtBytes, fmtDateTime, fmtMhz, fmtTemp } from '../utils/format';

export default function HardwarePage() {
  const inventory = useNexusStore((s) => s.inventory);
  const telemetry = useNexusStore((s) => s.telemetry);
  const status = useNexusStore((s) => s.status);
  const refreshHardware = useNexusStore((s) => s.refreshHardware);
  const [refreshing, setRefreshing] = useState(false);

  const system = inventory?.system || {};
  const cpu = inventory?.cpu || {};
  const memory = inventory?.memory || {};
  const gpu = inventory?.gpu || {};
  const drives = inventory?.storage?.drives || [];
  const battery = inventory?.battery || {};
  const adapters = inventory?.network?.adapters || [];
  const primaryGpu = gpu.adapters?.[gpu.primary_index ?? 0] || gpu.adapters?.[0];
  const limitations = inventory?.limitations || [];

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshHardware();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="HARDWARE INTELLIGENCE // DETECTED INVENTORY"
        title="Hardware Intelligence"
        description="Inspect the actual components detected on this computer. Select any part on the conceptual mainboard to open its specifications, evidence-based health, longevity estimate, and recommendations."
        actions={
          <>
            <button type="button" className="btn btn-primary" onClick={() => void refresh()} disabled={!status.agent_connected || refreshing}>
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> {refreshing ? 'Detecting…' : 'Refresh detection'}
            </button>
            <a href="#/report" className="btn"><FileText size={14} /> Future report</a>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <HardwareExplorer />
        <ComponentDetail />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel className="p-4 sm:p-5">
          <SectionHeader
            eyebrow="Detection summary"
            title="Detected hardware inventory"
            description="Values below are reported by Windows CIM, PowerShell, psutil, nvidia-smi, and the battery report where available."
          />
          <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3">
            <KeyValue label="System" value={`${system.manufacturer || ''} ${system.model || ''}`.trim() || 'Unavailable'} />
            <KeyValue label="Hostname" value={system.hostname || 'Unavailable'} mono />
            <KeyValue label="Operating system" value={`${system.os_name || 'Windows'} ${system.os_version || ''}`.trim()} />
            <KeyValue label="CPU" value={cpu.model || 'Unavailable'} />
            <KeyValue label="CPU clock" value={cpu.base_frequency_mhz ? fmtMhz(cpu.base_frequency_mhz) : 'Unavailable'} />
            <KeyValue label="CPU temperature" value={fmtTemp(telemetry?.temperatures?.cpu_c ?? telemetry?.cpu?.temperature_c)} />
            <KeyValue label="Memory" value={memory.available ? `${fmtBytes(memory.total_bytes)} ${memory.generation || ''} ${memory.frequency_mts ? `${memory.frequency_mts} MT/s` : ''}`.trim() : 'Unavailable'} />
            <KeyValue label="Memory slots" value={memory.slots_total ? `${memory.slots_used ?? '—'} / ${memory.slots_total} populated` : 'Unavailable'} />
            <KeyValue label="Graphics" value={primaryGpu?.name || 'Unavailable'} />
            <KeyValue label="Storage" value={drives.length ? drives.map((d: any) => `${d.letter || 'Disk'} ${fmtBytes(d.capacity_bytes)}`).join(' · ') : 'Unavailable'} />
            <KeyValue label="Battery" value={battery.available ? `${battery.health_percent != null ? `${Number(battery.health_percent).toFixed(1)}% health` : 'Health unavailable'}` : 'No battery detected'} />
            <KeyValue label="Network" value={adapters.length ? adapters.map((a: any) => a.name).slice(0, 2).join(' · ') : 'Unavailable'} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/60">
            <span>Source: {inventory?.source || 'Windows local interfaces'}</span>
            <span>·</span>
            <span>Detected {fmtDateTime(inventory?.generated_at)}</span>
          </div>
        </Panel>

        <Panel className="p-4 sm:p-5">
          <SectionHeader eyebrow="Data quality" title="Detection limitations" description="What Windows did not expose on this machine." />
          {limitations.length ? (
            <ul className="space-y-2">
              {limitations.map((line: string, index: number) => (
                <li key={index} className="flex items-start gap-2 text-[12px] leading-relaxed text-ink/75">
                  <ShieldAlert size={13} className="mt-0.5 shrink-0 text-warn/80" />
                  <span className="break-words">{line}</span>
                </li>
              ))}
            </ul>
          ) : (
            <InfoNote>No detection limitations were reported by the agent.</InfoNote>
          )}
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-cyan/10 bg-cyan/[0.03] px-3 py-2.5 text-[11.5px] leading-relaxed text-dim">
            <Info size={13} className="mt-0.5 shrink-0 text-cyan/80" />
            <span>Missing values are never estimated. Health and longevity use only measured indicators and clearly label estimated or unavailable evidence.</span>
          </div>
        </Panel>
      </div>
    </div>
  );
}
