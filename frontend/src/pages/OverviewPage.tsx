import { Activity, ArrowUpRight, Cpu, HardDrive, MemoryStick, Monitor, RefreshCw, ShieldCheck, Wifi } from 'lucide-react';
import NexusCore from '../three/NexusCore';
import { ChartPanel, CHART_COLORS } from '../components/charts';
import { InfoNote, KeyValue, MetricTile, PageHeader, Panel, SectionHeader, StatusBadge, StatusDot } from '../components/ui';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtBytes, fmtMhz, fmtPercent, fmtRate, fmtTemp, fmtUptime, num, relativeTime } from '../utils/format';

export default function OverviewPage() {
  const inventory = useNexusStore((s) => s.inventory);
  const telemetry = useNexusStore((s) => s.telemetry);
  const status = useNexusStore((s) => s.status);
  const analysis = useNexusStore((s) => s.analysis);
  const history = useNexusStore((s) => s.history);
  const refreshHardware = useNexusStore((s) => s.refreshHardware);
  const wsStatus = useNexusStore((s) => s.wsStatus);

  const live = Boolean(status.agent_connected && telemetry);
  const system = inventory?.system || {};
  const cpu = inventory?.cpu || {};
  const memory = inventory?.memory || {};
  const gpu = inventory?.gpu || {};
  const drives = inventory?.storage?.drives || [];
  const battery = inventory?.battery || {};
  const primaryGpu = gpu.adapters?.[gpu.primary_index ?? 0] || gpu.adapters?.[0];
  const cpuUsage = num(telemetry?.cpu?.usage_percent);
  const ramUsage = num(telemetry?.memory?.percent);
  const gpuUsage = num(telemetry?.gpu?.utilization_percent);
  const netDown = num(telemetry?.network?.download_bps);
  const netUp = num(telemetry?.network?.upload_bps);
  const disks = telemetry?.disks || [];
  const highestDisk = disks.filter((d: any) => d.available && num(d.percent) !== null).sort((a: any, b: any) => (num(b.percent) || 0) - (num(a.percent) || 0))[0];
  const cpuTemp = num(telemetry?.temperatures?.cpu_c) ?? num(telemetry?.cpu?.temperature_c);
  const gpuTemp = num(telemetry?.temperatures?.gpu_c);
  const overall = analysis?.health?.overall;
  const insights = analysis?.insights?.items || [];
  const healthComponents = analysis?.health?.components || {};
  const storageSummary = drives.length
    ? drives.map((d: any) => `${d.letter || 'Disk'} ${fmtBytes(d.usage?.total ?? d.capacity_bytes)}`).join(' · ')
    : 'Unavailable';

  const chartData = history.map((point) => ({ ...point }));
  const lastTelemetry = status.last_telemetry_at || telemetry?.ts;

  return (
    <div>
      <PageHeader
        eyebrow="COMMAND CENTER // LIVE SYSTEM"
        title="System Overview"
        description="Real-time intelligence from this computer. Every value comes from the local Desktop Agent; unavailable sensors stay unavailable."
        actions={
          <>
            <span className="chip !py-1.5">
              <StatusDot tone={live ? 'accent' : 'warn'} pulse={live} />
              {live ? 'LIVE TELEMETRY' : status.agent_connected ? 'AWAITING SAMPLE' : 'AGENT OFFLINE'}
            </span>
            <button type="button" className="btn btn-primary" onClick={() => void refreshHardware()} disabled={!status.agent_connected}>
              <RefreshCw size={14} /> Refresh hardware
            </button>
            <a href="#/report" className="btn">
              <ShieldCheck size={14} /> Future report
            </a>
          </>
        }
      />

      <NexusCore />

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricTile
          label="CPU utilization"
          value={live ? fmtPercent(cpuUsage, 0) : 'N/A'}
          icon={Cpu}
          tone={cpuUsage !== null && cpuUsage >= 90 ? 'crit' : cpuUsage !== null && cpuUsage >= 75 ? 'warn' : 'accent'}
          progress={live && cpuUsage !== null ? cpuUsage : undefined}
          sub={live ? `${fmtMhz(telemetry?.cpu?.frequency_mhz)} · ${cpuTemp !== null ? fmtTemp(cpuTemp) : 'Temp N/A'}` : 'No live sample'}
        />
        <MetricTile
          label="Memory utilization"
          value={live ? fmtPercent(ramUsage, 0) : 'N/A'}
          icon={MemoryStick}
          tone={ramUsage !== null && ramUsage >= 90 ? 'crit' : ramUsage !== null && ramUsage >= 80 ? 'warn' : 'cyan'}
          progress={live && ramUsage !== null ? ramUsage : undefined}
          sub={live ? `${fmtBytes(telemetry?.memory?.used_bytes)} / ${fmtBytes(telemetry?.memory?.total_bytes)}` : `${fmtBytes(memory.total_bytes)} installed`}
        />
        <MetricTile
          label="GPU utilization"
          value={live ? (gpuUsage !== null ? fmtPercent(gpuUsage, 0) : 'N/A') : 'N/A'}
          icon={Monitor}
          tone={gpuUsage !== null && gpuUsage >= 90 ? 'warn' : 'default'}
          progress={live && gpuUsage !== null ? gpuUsage : undefined}
          sub={primaryGpu?.name || 'Graphics adapter unavailable'}
        />
        <MetricTile
          label="Network downlink"
          value={live ? fmtRate(netDown) : 'N/A'}
          icon={Wifi}
          tone="cyan"
          sub={live ? `Uplink ${fmtRate(netUp)}` : 'Network telemetry unavailable'}
        />
        <MetricTile
          label="Storage pressure"
          value={live && highestDisk ? fmtPercent(highestDisk.percent, 0) : 'N/A'}
          icon={HardDrive}
          tone={highestDisk && num(highestDisk.percent) !== null && (num(highestDisk.percent) || 0) >= 95 ? 'crit' : highestDisk && (num(highestDisk.percent) || 0) >= 90 ? 'warn' : 'accent'}
          progress={live && highestDisk ? num(highestDisk.percent) ?? undefined : undefined}
          sub={highestDisk ? `${highestDisk.letter || 'Disk'} · ${fmtBytes(highestDisk.free_bytes)} free` : storageSummary}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel className="p-4 sm:p-5">
          <SectionHeader
            eyebrow="Detected system"
            title={system.hostname || 'This computer'}
            description={`${system.manufacturer || ''} ${system.model || ''}`.trim() || 'Hardware identity from Windows'}
            right={<StatusBadge status={overall?.status || 'UNKNOWN'} />}
          />
          <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3">
            <KeyValue label="Operating system" value={`${system.os_name || 'Windows'} ${system.os_version || ''}`.trim() || 'Unavailable'} />
            <KeyValue label="Processor" value={cpu.model || 'Unavailable'} />
            <KeyValue label="Cores / threads" value={cpu.available ? `${cpu.cores_physical ?? '—'} / ${cpu.cores_logical ?? '—'}` : 'Unavailable'} />
            <KeyValue label="Memory" value={memory.available ? `${fmtBytes(memory.total_bytes)} ${memory.generation || ''} ${memory.frequency_mts ? `${memory.frequency_mts} MT/s` : ''}`.trim() : 'Unavailable'} />
            <KeyValue label="Graphics" value={primaryGpu?.name || 'Unavailable'} />
            <KeyValue label="Storage" value={storageSummary} />
            <KeyValue label="Battery" value={battery.available ? `${battery.health_percent !== null && battery.health_percent !== undefined ? `${Number(battery.health_percent).toFixed(1)}% health` : 'Health unavailable'}${telemetry?.battery?.percent !== null && telemetry?.battery?.percent !== undefined ? ` · ${telemetry.battery.percent}% charge` : ''}` : 'No battery detected'} />
            <KeyValue label="System uptime" value={live ? fmtUptime(telemetry?.uptime_seconds) : 'Unavailable'} />
            <KeyValue label="Last telemetry" value={lastTelemetry ? relativeTime(lastTelemetry) : 'No sample yet'} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
            <span className="chip !py-1"><StatusDot tone={status.agent_connected ? 'accent' : 'warn'} /> Agent {status.agent_connected ? 'connected' : 'offline'}</span>
            <span className="chip !py-1"><StatusDot tone={wsStatus === 'connected' ? 'cyan' : 'warn'} /> Backend {wsStatus}</span>
            <span className="chip !py-1">Host {status.agent_hostname || system.hostname || '—'}</span>
            <a href="#/hardware" className="ml-auto inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-cyan/85 hover:text-cyan">
              Inspect hardware <ArrowUpRight size={12} />
            </a>
          </div>
        </Panel>

        <Panel className="p-4 sm:p-5">
          <SectionHeader
            eyebrow="Local rule engine"
            title="System intelligence"
            description={analysis?.insights?.summary || 'Evidence-based observations from current readings.'}
            right={<a href="#/intelligence" className="btn btn-ghost !min-h-7 !px-2 !py-1 !text-[11px]">All insights <ArrowUpRight size={12} /></a>}
          />
          {insights.length ? (
            <div className="space-y-2">
              {insights.slice(0, 4).map((insight: any) => (
                <div key={insight.key} className="rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-[8.5px] uppercase tracking-[0.14em] ${insight.severity === 'critical' ? 'text-crit' : insight.severity === 'warning' ? 'text-warn' : insight.severity === 'recommendation' ? 'text-cyan' : 'text-dim'}`}>{insight.severity}</span>
                    <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-dim/50">{insight.category}</span>
                  </div>
                  <div className="mt-1 text-[12.5px] font-medium text-ink/90">{insight.title}</div>
                  <div className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-dim">{insight.message}</div>
                </div>
              ))}
            </div>
          ) : (
            <InfoNote>No intelligence findings yet. Keep NEXUS running so the local rule engine can observe real telemetry.</InfoNote>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {(['cpu', 'ram', 'gpu', 'storage', 'battery', 'cooling'] as const).map((key) => {
              const comp = healthComponents[key];
              return (
                <span key={key} className="flex items-center gap-1.5 rounded-md border border-white/[0.06] bg-black/15 px-2 py-1 font-mono text-[8.5px] uppercase tracking-[0.1em] text-dim">
                  {key}
                  <span className={`h-1 w-1 rounded-full ${comp?.status === 'CRITICAL' ? 'bg-crit' : comp?.status === 'CAUTION' || comp?.status === 'FAIR' ? 'bg-warn' : comp?.status === 'GOOD' || comp?.status === 'EXCELLENT' ? 'bg-accent' : 'bg-dim/60'}`} />
                </span>
              );
            })}
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <ChartPanel
          label="CPU history"
          title="Processor utilization"
          value={live ? fmtPercent(cpuUsage, 0) : 'N/A'}
          sub={live ? `${fmtMhz(telemetry?.cpu?.frequency_mhz)} · ${cpuTemp !== null ? fmtTemp(cpuTemp) : 'temperature unavailable'}` : 'Waiting for telemetry'}
          data={chartData}
          series={[{ key: 'cpu', label: 'CPU', color: CHART_COLORS.accent }]}
          icon={Cpu}
          height={150}
          domain={[0, 100]}
          emptyMessage="CPU history appears after the Desktop Agent sends real samples."
        />
        <ChartPanel
          label="Memory history"
          title="Memory utilization"
          value={live ? fmtPercent(ramUsage, 0) : 'N/A'}
          sub={live ? `${fmtBytes(telemetry?.memory?.available_bytes)} available` : 'Waiting for telemetry'}
          data={chartData}
          series={[{ key: 'ram', label: 'RAM', color: CHART_COLORS.cyan }]}
          icon={MemoryStick}
          height={150}
          domain={[0, 100]}
          emptyMessage="Memory history appears after the Desktop Agent sends real samples."
        />
        <ChartPanel
          label="GPU history"
          title="Graphics utilization"
          value={live ? (gpuUsage !== null ? fmtPercent(gpuUsage, 0) : 'N/A') : 'N/A'}
          sub={gpuUsage === null ? 'Utilization not exposed by the active driver' : `${fmtBytes(telemetry?.gpu?.dedicated_used_bytes)} VRAM in use`}
          data={chartData}
          series={[{ key: 'gpu', label: 'GPU', color: CHART_COLORS.violet }]}
          icon={Monitor}
          height={150}
          domain={[0, 100]}
          emptyMessage="GPU utilization is unavailable from the current telemetry source."
        />
        <ChartPanel
          label="Network history"
          title="Throughput"
          value={live ? fmtRate(netDown) : 'N/A'}
          sub={live ? `Uplink ${fmtRate(netUp)}` : 'Waiting for telemetry'}
          data={chartData}
          series={[
            { key: 'net_down', label: 'Download', color: CHART_COLORS.cyan },
            { key: 'net_up', label: 'Upload', color: CHART_COLORS.accent },
          ]}
          icon={Activity}
          height={150}
          format={(value) => fmtBytes(value, 1, '0 B') + '/s'}
          emptyMessage="Network counters appear after the Desktop Agent sends real samples."
        />
      </div>

      <div className="mt-4">
        <InfoNote>
          NEXUS never fabricates readings. When a sensor is not exposed by Windows or the hardware driver, the value is shown as unavailable. The NEXUS Core animation is driven only by live CPU, memory, GPU, storage, network, and measured temperature values.
        </InfoNote>
      </div>
    </div>
  );
}
