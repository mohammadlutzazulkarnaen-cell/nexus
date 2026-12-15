import { Activity, ArrowDown, ArrowUp, Cpu, Gauge, HardDrive, MemoryStick, Monitor, Thermometer, Wifi } from 'lucide-react';
import NetworkFlow from '../three/NetworkFlow';
import { ChartPanel, CHART_COLORS } from '../components/charts';
import {
  EmptyState, InfoNote, KeyValue, MetricTile, PageHeader, Panel, ProgressBar, SectionHeader, StatusBadge, StatusDot, toneForPercent,
} from '../components/ui';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtBytes, fmtLinkSpeed, fmtMhz, fmtPercent, fmtRate, fmtTemp, num } from '../utils/format';

export type MonitorKind = 'cpu' | 'memory' | 'gpu' | 'storage' | 'network';

const META: Record<MonitorKind, { eyebrow: string; title: string; description: string }> = {
  cpu: {
    eyebrow: 'PROCESSOR TELEMETRY // LIVE',
    title: 'CPU Monitor',
    description: 'Live processor utilization, per-core load, frequency, and measured temperature. Missing sensors are shown as unavailable.',
  },
  memory: {
    eyebrow: 'MEMORY TELEMETRY // LIVE',
    title: 'Memory Monitor',
    description: 'Physical memory pressure, available capacity, swap usage, module configuration, and the applications using the most memory.',
  },
  gpu: {
    eyebrow: 'GRAPHICS TELEMETRY // LIVE',
    title: 'GPU Monitor',
    description: 'Graphics utilization, dedicated and shared memory, temperature, and adapter identity from the active telemetry source.',
  },
  storage: {
    eyebrow: 'STORAGE TELEMETRY // LIVE',
    title: 'Storage Monitor',
    description: 'Drive capacity, free space, disk throughput, and available health indicators. SMART counters are shown only when Windows exposes them.',
  },
  network: {
    eyebrow: 'NETWORK TELEMETRY // LIVE',
    title: 'Network Flow',
    description: 'Real-time download and upload throughput with animated 3D data streams. NEXUS reads interface counters only and never inspects packet contents.',
  },
};

function ProcessMiniList({ rows, metric, empty }: { rows: any[]; metric: 'cpu' | 'memory'; empty: string }) {
  if (!rows?.length) return <EmptyState icon={Activity} title="No process sample" message={empty} />;
  return (
    <div className="space-y-1">
      {rows.slice(0, 8).map((proc: any) => (
        <div key={`${proc.pid}-${proc.name}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/[0.025]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-1 w-1 shrink-0 rounded-full bg-cyan/60" />
            <span className="truncate text-[12px] text-ink/85">{proc.name}</span>
            <span className="shrink-0 font-mono text-[9px] text-dim/60">PID {proc.pid}</span>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] text-ink/75">
            {metric === 'cpu' ? fmtPercent(proc.cpu_percent, 1) : fmtBytes(proc.memory_bytes)}
          </span>
        </div>
      ))}
      <a href="#/processes" className="mt-1 inline-flex px-2 font-mono text-[9.5px] uppercase tracking-[0.1em] text-cyan/80 hover:text-cyan">Open Process Manager →</a>
    </div>
  );
}

function DriveCard({ drive }: { drive: any }) {
  const usage = drive.usage || {};
  const percent = num(usage.percent);
  const smart = drive.smart || {};
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.018] p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.07] bg-black/20 font-mono text-[11px] text-accent">{drive.letter || 'D'}</span>
            <div className="min-w-0">
              <div className="truncate font-display text-[13.5px] font-medium text-ink/90">{drive.model || 'Storage device'}</div>
              <div className="font-mono text-[9px] uppercase tracking-[0.1em] text-dim/65">{drive.media_type || 'Unknown'} · {drive.bus_type || 'interface unknown'} · {drive.filesystem || 'filesystem unavailable'}</div>
            </div>
          </div>
        </div>
        <StatusBadge status={drive.health_status || 'UNKNOWN'} />
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <span className="font-display text-[19px] font-semibold text-ink">{percent !== null ? fmtPercent(percent, 0) : 'N/A'}</span>
        <span className="font-mono text-[10px] text-dim">{fmtBytes(usage.used)} used · {fmtBytes(usage.free)} free</span>
      </div>
      <ProgressBar value={percent ?? 0} tone={toneForPercent(percent, 90, 96)} className="mt-2" />
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-white/[0.05] pt-2.5">
        <KeyValue label="Capacity" value={fmtBytes(usage.total ?? drive.capacity_bytes)} />
        <KeyValue label="SMART" value={smart.available ? 'Available' : 'Not exposed'} />
        <KeyValue label="Wear" value={smart.wear_percent !== null && smart.wear_percent !== undefined ? `${smart.wear_percent}% used` : 'Unavailable'} />
        <KeyValue label="Temperature" value={fmtTemp(smart.temperature_c)} />
        <KeyValue label="Power-on hours" value={smart.power_on_hours !== null && smart.power_on_hours !== undefined ? `${Number(smart.power_on_hours).toLocaleString()} h` : 'Unavailable'} />
        <KeyValue label="Operational" value={(drive.operational_status || []).join(' / ') || 'Unavailable'} />
      </div>
    </div>
  );
}

export default function MonitorPage({ kind }: { kind: MonitorKind }) {
  const telemetry = useNexusStore((s) => s.telemetry);
  const inventory = useNexusStore((s) => s.inventory);
  const status = useNexusStore((s) => s.status);
  const history = useNexusStore((s) => s.history);
  const settings = useNexusStore((s) => s.settings);
  const analysis = useNexusStore((s) => s.analysis);
  const meta = META[kind];
  const live = Boolean(status.agent_connected && telemetry);
  const data = history.map((point) => ({ ...point }));
  const cpu = telemetry?.cpu || {};
  const memory = telemetry?.memory || {};
  const gpu = telemetry?.gpu || {};
  const network = telemetry?.network || {};
  const disks = telemetry?.disks || [];
  const inventoryDrives = inventory?.storage?.drives || [];
  const adapters = inventory?.gpu?.adapters || [];
  const primaryGpu = adapters[inventory?.gpu?.primary_index ?? 0] || adapters[0];
  const netAdapters = inventory?.network?.adapters || [];
  const cpuUsage = num(cpu.usage_percent);
  const ramUsage = num(memory.percent);
  const gpuUsage = num(gpu.utilization_percent);
  const cpuTemp = num(telemetry?.temperatures?.cpu_c) ?? num(cpu.temperature_c);
  const gpuTemp = num(telemetry?.temperatures?.gpu_c) ?? num(gpu.temperature_c);
  const perCore: number[] = Array.isArray(cpu.per_core) ? cpu.per_core : [];
  const topCpu = telemetry?.top_processes?.by_cpu || [];
  const topMemory = telemetry?.top_processes?.by_memory || [];
  const quality = settings.performance_mode ? 'low' : settings.quality;
  const intensity = settings.animation_intensity === 'low' ? 0.55 : settings.animation_intensity === 'high' ? 1.45 : 1;

  const actions = (
    <>
      <span className="chip !py-1.5"><StatusDot tone={live ? 'accent' : 'warn'} pulse={live} /> {live ? 'LIVE' : 'NO LIVE SAMPLE'}</span>
      <a href="#/hardware" className="btn">Hardware details</a>
    </>
  );

  return (
    <div>
      <PageHeader eyebrow={meta.eyebrow} title={meta.title} description={meta.description} actions={actions} />

      {kind === 'cpu' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile label="CPU utilization" value={live ? fmtPercent(cpuUsage, 1) : 'N/A'} icon={Cpu} tone={cpuUsage !== null && cpuUsage >= 90 ? 'crit' : cpuUsage !== null && cpuUsage >= 75 ? 'warn' : 'accent'} progress={live && cpuUsage !== null ? cpuUsage : undefined} sub={`${cpu.logical_cores ?? inventory?.cpu?.cores_logical ?? '—'} logical processors`} />
            <MetricTile label="Current frequency" value={live ? fmtMhz(cpu.frequency_mhz) : 'N/A'} icon={Gauge} tone="cyan" sub={cpu.max_frequency_mhz ? `Maximum ${fmtMhz(cpu.max_frequency_mhz)}` : 'Maximum clock unavailable'} />
            <MetricTile label="Temperature" value={cpuTemp !== null ? fmtTemp(cpuTemp) : 'N/A'} icon={Thermometer} tone={cpuTemp !== null && cpuTemp >= 95 ? 'crit' : cpuTemp !== null && cpuTemp >= 85 ? 'warn' : 'default'} sub={cpuTemp === null ? 'Sensor not exposed by this system' : 'Measured sensor value'} />
            <MetricTile label="Peak utilization" value={live ? fmtPercent(Math.max(...data.map((p) => num(p.cpu) ?? 0), 0), 0) : 'N/A'} icon={Activity} tone="default" sub={`${data.length} history samples in this session`} />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <ChartPanel label="CPU history" title="Utilization over time" value={live ? fmtPercent(cpuUsage, 1) : 'N/A'} data={data} series={[{ key: 'cpu', label: 'CPU', color: CHART_COLORS.accent }]} icon={Cpu} height={220} domain={[0, 100]} emptyMessage="Start the Desktop Agent to collect real CPU samples." />
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Processor identity" title={inventory?.cpu?.model || 'Processor'} description={inventory?.cpu?.manufacturer || 'Detected from Windows CIM'} />
              <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
                <KeyValue label="Architecture" value={inventory?.cpu?.architecture || 'Unavailable'} />
                <KeyValue label="Physical cores" value={inventory?.cpu?.cores_physical ?? 'Unavailable'} />
                <KeyValue label="Logical threads" value={inventory?.cpu?.cores_logical ?? 'Unavailable'} />
                <KeyValue label="Base clock" value={fmtMhz(inventory?.cpu?.base_frequency_mhz)} />
                <KeyValue label="L2 cache" value={inventory?.cpu?.l2_cache_kb ? `${Number(inventory.cpu.l2_cache_kb).toLocaleString()} KB` : 'Unavailable'} />
                <KeyValue label="L3 cache" value={inventory?.cpu?.l3_cache_kb ? `${Number(inventory.cpu.l3_cache_kb).toLocaleString()} KB` : 'Unavailable'} />
                <KeyValue label="Socket" value={inventory?.cpu?.socket || 'Unavailable'} />
                <KeyValue label="Temperature" value={cpuTemp !== null ? fmtTemp(cpuTemp) : 'Unavailable'} />
              </div>
            </Panel>
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Per-core load" title="Logical processor utilization" description="Each bar is a real per-core reading from the current telemetry sample." />
              {perCore.length ? (
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                  {perCore.map((value, index) => (
                    <div key={index}>
                      <div className="mb-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.1em] text-dim">
                        <span>Core {index}</span>
                        <span className="text-ink/70">{fmtPercent(value, 0)}</span>
                      </div>
                      <ProgressBar value={value} tone={toneForPercent(value, 80, 95)} height="h-1" />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={Cpu} title="Per-core data unavailable" message="The agent did not report individual core utilization for this sample." />
              )}
            </Panel>
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Top consumers" title="Highest CPU usage" description="Sampled from the current process snapshot." />
              <ProcessMiniList rows={topCpu} metric="cpu" empty="The agent has not reported top CPU processes yet." />
            </Panel>
          </div>
        </>
      ) : null}

      {kind === 'memory' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile label="Memory utilization" value={live ? fmtPercent(ramUsage, 1) : 'N/A'} icon={MemoryStick} tone={ramUsage !== null && ramUsage >= 90 ? 'crit' : ramUsage !== null && ramUsage >= 80 ? 'warn' : 'cyan'} progress={live && ramUsage !== null ? ramUsage : undefined} sub={`${fmtBytes(memory.used_bytes)} of ${fmtBytes(memory.total_bytes)}`} />
            <MetricTile label="Available memory" value={live ? fmtBytes(memory.available_bytes) : 'N/A'} icon={Activity} tone="accent" sub="Immediately available to applications" />
            <MetricTile label="Swap / page file" value={live ? fmtPercent(memory.swap_percent, 1) : 'N/A'} icon={HardDrive} tone={memory.swap_percent >= 50 ? 'warn' : 'default'} progress={live && num(memory.swap_percent) !== null ? memory.swap_percent : undefined} sub={`${fmtBytes(memory.swap_used_bytes)} of ${fmtBytes(memory.swap_total_bytes)}`} />
            <MetricTile label="Installed capacity" value={fmtBytes(inventory?.memory?.total_bytes)} icon={MemoryStick} tone="cyan" sub={`${inventory?.memory?.generation || 'Type unavailable'}${inventory?.memory?.frequency_mts ? ` · ${inventory.memory.frequency_mts} MT/s` : ''}`} />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <ChartPanel label="Memory history" title="Utilization over time" value={live ? fmtPercent(ramUsage, 1) : 'N/A'} data={data} series={[{ key: 'ram', label: 'RAM', color: CHART_COLORS.cyan }]} icon={MemoryStick} height={220} domain={[0, 100]} emptyMessage="Start the Desktop Agent to collect real memory samples." />
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Module configuration" title="Installed memory" description="Module details are reported only when Windows exposes them." />
              {inventory?.memory?.modules?.length ? (
                <div className="space-y-2">
                  {inventory.memory.modules.map((module: any, index: number) => (
                    <div key={index} className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-[12.5px] font-medium text-ink/90">{module.manufacturer || 'Memory module'} {module.part_number || ''}</span>
                        <span className="font-mono text-[10px] text-cyan/85">{fmtBytes(module.capacity_bytes)}</span>
                      </div>
                      <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/70">{module.memory_type || 'Type unavailable'} · {module.configured_speed_mts || module.speed_mts || 'speed unavailable'} MT/s · {module.form_factor || 'form factor unavailable'}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={MemoryStick} title="Module details unavailable" message="Only total memory capacity is exposed on this system." />
              )}
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/[0.06] pt-3">
                <KeyValue label="Slots used" value={inventory?.memory?.slots_used ?? 'Unavailable'} />
                <KeyValue label="Slots total" value={inventory?.memory?.slots_total ?? 'Unavailable'} />
                <KeyValue label="Form factor" value={inventory?.memory?.form_factor || 'Unavailable'} />
                <KeyValue label="Condition" value={<StatusBadge status={analysis?.health?.components?.ram?.status || 'UNKNOWN'} />} />
              </div>
            </Panel>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Top consumers" title="Highest memory usage" description="Sampled from the current process snapshot." />
              <ProcessMiniList rows={topMemory} metric="memory" empty="The agent has not reported top memory processes yet." />
            </Panel>
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Memory pressure" title="Observed condition" description={analysis?.health?.components?.ram?.summary || 'Waiting for memory analysis.'} />
              <div className="space-y-2">
                {(analysis?.health?.components?.ram?.evidence || []).slice(0, 4).map((entry: any, index: number) => (
                  <div key={index} className="flex items-start gap-2 text-[12px] leading-relaxed text-ink/75">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-cyan/70" />
                    <span>{typeof entry === 'string' ? entry : entry.text}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </>
      ) : null}

      {kind === 'gpu' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile label="GPU utilization" value={live ? (gpuUsage !== null ? fmtPercent(gpuUsage, 1) : 'N/A') : 'N/A'} icon={Monitor} tone={gpuUsage !== null && gpuUsage >= 90 ? 'warn' : 'default'} progress={live && gpuUsage !== null ? gpuUsage : undefined} sub={gpu.available ? `Source: ${gpu.source || 'driver'}` : 'Utilization unavailable'} />
            <MetricTile label="Dedicated VRAM" value={live ? fmtBytes(gpu.dedicated_used_bytes) : 'N/A'} icon={Gauge} tone="cyan" sub={`${fmtBytes(gpu.dedicated_total_bytes)} total`} />
            <MetricTile label="GPU temperature" value={gpuTemp !== null ? fmtTemp(gpuTemp) : 'N/A'} icon={Thermometer} tone={gpuTemp !== null && gpuTemp >= 90 ? 'crit' : gpuTemp !== null && gpuTemp >= 80 ? 'warn' : 'default'} sub={gpuTemp === null ? 'Sensor not exposed by the driver' : 'Measured sensor value'} />
            <MetricTile label="Shared memory" value={live ? fmtBytes(gpu.shared_used_bytes) : 'N/A'} icon={MemoryStick} tone="default" sub={`${fmtBytes(gpu.shared_total_bytes)} shared total`} />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <ChartPanel label="GPU history" title="Graphics utilization" value={live ? (gpuUsage !== null ? fmtPercent(gpuUsage, 1) : 'N/A') : 'N/A'} data={data} series={[{ key: 'gpu', label: 'GPU', color: CHART_COLORS.violet }]} icon={Monitor} height={220} domain={[0, 100]} emptyMessage="GPU utilization is unavailable from the current telemetry source." />
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Adapter identity" title={primaryGpu?.name || 'Graphics adapter'} description={primaryGpu?.manufacturer || 'Detected from Windows'} />
              <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
                <KeyValue label="Type" value={primaryGpu?.integrated ? 'Integrated' : primaryGpu ? 'Discrete' : 'Unavailable'} />
                <KeyValue label="Dedicated memory" value={primaryGpu?.dedicated_memory_bytes ? fmtBytes(primaryGpu.dedicated_memory_bytes) : 'Unavailable'} />
                <KeyValue label="Shared memory" value={primaryGpu?.shared_memory_bytes ? fmtBytes(primaryGpu.shared_memory_bytes) : 'Unavailable'} />
                <KeyValue label="Driver version" value={primaryGpu?.driver_version || 'Unavailable'} />
                <KeyValue label="Driver date" value={primaryGpu?.driver_date || 'Unavailable'} />
                <KeyValue label="Device status" value={primaryGpu?.status || 'Unavailable'} />
              </div>
              {adapters.length > 1 ? (
                <div className="mt-3 border-t border-white/[0.06] pt-3">
                  <div className="label mb-1.5 !text-[9px]">Additional adapters</div>
                  {adapters.filter((_: any, index: number) => index !== (inventory?.gpu?.primary_index ?? 0)).map((adapter: any) => (
                    <div key={adapter.name} className="text-[11.5px] text-dim">{adapter.name}</div>
                  ))}
                </div>
              ) : null}
              {!gpu.available ? <InfoNote className="mt-3" tone="warn">{gpu.note || 'Live GPU telemetry is unavailable from the active driver.'}</InfoNote> : null}
            </Panel>
          </div>
          <div className="mt-4">
            <InfoNote>GPU utilization and memory are reported by the active telemetry source (for example nvidia-smi). If the driver does not expose a metric, NEXUS shows it as unavailable rather than estimating it.</InfoNote>
          </div>
        </>
      ) : null}

      {kind === 'storage' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile label="Detected drives" value={disks.length || inventoryDrives.length} icon={HardDrive} tone="accent" sub="Physical and logical volumes reported by Windows" />
            <MetricTile label="Total capacity" value={fmtBytes(inventoryDrives.reduce((sum: number, drive: any) => sum + (num(drive.capacity_bytes) || 0), 0))} icon={HardDrive} tone="cyan" sub="Sum of detected volumes" />
            <MetricTile label="Read throughput" value={live ? fmtRate(telemetry?.disk_io?.read_bps) : 'N/A'} icon={ArrowDown} tone="default" sub={`${fmtBytes(telemetry?.disk_io?.total_read_bytes)} read since boot`} />
            <MetricTile label="Write throughput" value={live ? fmtRate(telemetry?.disk_io?.write_bps) : 'N/A'} icon={ArrowUp} tone="default" sub={`${fmtBytes(telemetry?.disk_io?.total_write_bytes)} written since boot`} />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <ChartPanel label="Disk I/O history" title="Read and write throughput" value={live ? fmtRate(telemetry?.disk_io?.read_bps) : 'N/A'} data={data} series={[{ key: 'disk_read', label: 'Read', color: CHART_COLORS.cyan }, { key: 'disk_write', label: 'Write', color: CHART_COLORS.accent }]} icon={HardDrive} height={220} format={(value) => `${fmtBytes(value, 1, '0 B')}/s`} emptyMessage="Disk throughput history appears after the Desktop Agent sends real samples." />
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Health indicators" title="Drive condition" description="Only indicators exposed by Windows Storage and SMART are shown." />
              <div className="space-y-2.5">
                {inventoryDrives.map((drive: any) => (
                  <div key={`${drive.letter}-${drive.model}`} className="rounded-xl border border-white/[0.05] bg-white/[0.018] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[12.5px] font-medium text-ink/90">{drive.letter || 'Disk'} · {drive.model || 'Storage'}</span>
                      <StatusBadge status={drive.health_status || 'UNKNOWN'} />
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-dim/70">
                      <span>Media: {drive.media_type || 'unknown'}</span>
                      <span>Bus: {drive.bus_type || 'unknown'}</span>
                      <span>SMART: {drive.smart?.available ? 'available' : 'not exposed'}</span>
                      <span>Wear: {drive.smart?.wear_percent != null ? `${drive.smart.wear_percent}%` : 'unavailable'}</span>
                    </div>
                  </div>
                ))}
                {!inventoryDrives.length ? <EmptyState icon={HardDrive} title="No drive inventory" message="The Desktop Agent has not reported storage devices yet." /> : null}
              </div>
            </Panel>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {inventoryDrives.map((drive: any) => <DriveCard key={`${drive.letter}-${drive.model}`} drive={drive} />)}
          </div>
          <div className="mt-4">
            <InfoNote>SMART wear, power-on hours, and temperature are often not exposed by Windows for NVMe drives. NEXUS reports the Windows Storage health status and clearly marks unavailable SMART counters.</InfoNote>
          </div>
        </>
      ) : null}

      {kind === 'network' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile label="Download" value={live ? fmtRate(network.download_bps) : 'N/A'} icon={ArrowDown} tone="cyan" sub={network.connected ? 'Active network link' : 'No active link reported'} />
            <MetricTile label="Upload" value={live ? fmtRate(network.upload_bps) : 'N/A'} icon={ArrowUp} tone="accent" sub={network.connected ? 'Active network link' : 'No active link reported'} />
            <MetricTile label="Total received" value={live ? fmtBytes(network.total_recv_bytes) : 'N/A'} icon={Wifi} tone="default" sub="Since system boot" />
            <MetricTile label="Total transmitted" value={live ? fmtBytes(network.total_sent_bytes) : 'N/A'} icon={Wifi} tone="default" sub="Since system boot" />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <Panel className="overflow-hidden p-0">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-5">
                <div>
                  <div className="label !text-[9px]">3D network flow</div>
                  <div className="mt-0.5 font-display text-[14px] font-medium text-ink/90">Live data streams</div>
                </div>
                <div className="flex items-center gap-3 font-mono text-[9px] uppercase tracking-[0.1em]">
                  <span className="flex items-center gap-1.5 text-cyan"><span className="h-1.5 w-1.5 rounded-full bg-cyan" /> inbound</span>
                  <span className="flex items-center gap-1.5 text-accent"><span className="h-1.5 w-1.5 rounded-full bg-accent" /> outbound</span>
                </div>
              </div>
              <div className="relative h-[340px] w-full bg-[#06090D]">
                <NetworkFlow downBps={num(network.download_bps) ?? 0} upBps={num(network.upload_bps) ?? 0} live={live} quality={quality} intensity={intensity} />
                <div className="pointer-events-none absolute bottom-3 left-4 right-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.12em] text-dim/65">
                  <span>{live ? (network.connected ? 'LINK ACTIVE' : 'NO ACTIVE LINK') : 'TELEMETRY UNAVAILABLE'}</span>
                  <span>{live ? 'PARTICLE DENSITY FOLLOWS REAL THROUGHPUT' : 'STANDBY'}</span>
                </div>
              </div>
            </Panel>
            <ChartPanel label="Network history" title="Throughput over time" value={live ? fmtRate(network.download_bps) : 'N/A'} sub={live ? `Uplink ${fmtRate(network.upload_bps)}` : 'Waiting for telemetry'} data={data} series={[{ key: 'net_down', label: 'Download', color: CHART_COLORS.cyan }, { key: 'net_up', label: 'Upload', color: CHART_COLORS.accent }]} icon={Wifi} height={220} format={(value) => `${fmtBytes(value, 1, '0 B')}/s`} emptyMessage="Network counters appear after the Desktop Agent sends real samples." />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Interfaces" title="Network adapters" description="Link state and counters from Windows network interfaces." />
              <div className="space-y-2">
                {(network.interfaces || []).filter((iface: any) => !String(iface.name || '').toLowerCase().includes('loopback')).map((iface: any) => (
                  <div key={iface.name} className="rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-display text-[12.5px] font-medium text-ink/90">{iface.name}</span>
                      <span className={`flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em] ${iface.is_up ? 'text-accent' : 'text-dim'}`}><span className={`h-1.5 w-1.5 rounded-full ${iface.is_up ? 'bg-accent' : 'bg-dim'}`} />{iface.is_up ? 'up' : 'down'}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] text-dim/70">
                      <span>{fmtLinkSpeed(iface.speed_mbps ? iface.speed_mbps * 1_000_000 : null)}</span>
                      <span>↓ {fmtRate(iface.rx_bps)}</span>
                      <span>↑ {fmtRate(iface.tx_bps)}</span>
                    </div>
                  </div>
                ))}
                {!(network.interfaces || []).length ? <EmptyState icon={Wifi} title="No interface telemetry" message="The agent has not reported network interfaces yet." /> : null}
              </div>
            </Panel>
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Adapter inventory" title="Detected hardware" description="Physical adapters reported by Windows." />
              <div className="space-y-2">
                {netAdapters.map((adapter: any) => (
                  <div key={adapter.name} className="rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5">
                    <div className="text-[12.5px] text-ink/85">{adapter.name}</div>
                    <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-dim/65">{adapter.adapter_type || adapter.interface || 'adapter'} · {adapter.connection_status || (adapter.is_up ? 'up' : 'down')} · {fmtLinkSpeed(adapter.speed_bps)}</div>
                    <div className="mt-0.5 font-mono text-[9.5px] text-dim/55">{adapter.ipv4 || 'No IPv4'} · {adapter.mac || 'MAC unavailable'}</div>
                  </div>
                ))}
                {!netAdapters.length ? <EmptyState icon={Wifi} title="No adapter inventory" message="Windows did not report a physical network adapter." /> : null}
              </div>
              <InfoNote className="mt-3">NEXUS reads interface byte counters only. It does not inspect packet contents or collect browsing data.</InfoNote>
            </Panel>
          </div>
        </>
      ) : null}
    </div>
  );
}
