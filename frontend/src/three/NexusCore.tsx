import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { ArrowRight, Maximize2, Minimize2, RefreshCw, RotateCcw, WifiOff, X } from 'lucide-react';
import { useNexusStore } from '../stores/useNexusStore';
import { StatusBadge, StatusDot } from '../components/ui';
import { COMPONENT_META } from '../hardware/meta';
import type { ComponentKey } from '../types';
import { clamp, fmtPercent, fmtTemp, num } from '../utils/format';
import {
  EnergyCore, GyroRings, MemoryTicks, NetworkStreams, ParticleDust, ParticleShell, StorageArcs,
  type ReactorMetrics,
} from './reactorParts';

const HOTSPOTS: { key: ComponentKey; pos: [number, number, number] }[] = [
  { key: 'cpu', pos: [-3.1, 1.45, 0.45] },
  { key: 'ram', pos: [3.1, 1.35, 0.25] },
  { key: 'gpu', pos: [2.9, -1.25, 0.45] },
  { key: 'storage', pos: [-3.0, -1.35, 0.45] },
  { key: 'cooling', pos: [0, -2.55, 0.5] },
];

function SceneControls({ resetSignal }: { resetSignal: number }) {
  const controlsRef = useRef<any>(null);
  const { camera, size } = useThree();
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const aspect = size.width / Math.max(1, size.height);
  const baseDist = aspect >= 1.45 ? 8.8 : aspect >= 1.0 ? 9.5 : 12.6;

  useEffect(() => {
    goal.current = {
      pos: new THREE.Vector3(0, aspect < 0.9 ? 0.85 : 0.55, baseDist),
      target: new THREE.Vector3(0, -0.05, 0),
    };
  }, [resetSignal, baseDist, aspect]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const cancel = () => { goal.current = null; };
    controls.addEventListener('start', cancel);
    return () => controls.removeEventListener('start', cancel);
  }, []);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    const g = goal.current;
    if (!controls || !g) return;
    const dt = Math.min(delta, 0.05);
    const k = 1 - Math.exp(-dt * 3.4);
    camera.position.lerp(g.pos, k);
    controls.target.lerp(g.target, k);
    controls.update();
    if (camera.position.distanceTo(g.pos) < 0.035 && controls.target.distanceTo(g.target) < 0.02) {
      goal.current = null;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.55}
      zoomSpeed={0.7}
      minDistance={4.6}
      maxDistance={16}
      minPolarAngle={Math.PI * 0.2}
      maxPolarAngle={Math.PI * 0.8}
    />
  );
}

function ReactorScene({ metrics }: { metrics: ReactorMetrics }) {
  return (
    <>
      <ParticleDust metrics={metrics} />
      <ParticleShell metrics={metrics} />
      <EnergyCore metrics={metrics} />
      <GyroRings metrics={metrics} />
      <MemoryTicks metrics={metrics} />
      <StorageArcs metrics={metrics} />
      <NetworkStreams metrics={metrics} />
    </>
  );
}

function Hotspot({
  item, value, live, selected, healthStatus, onSelect,
}: {
  item: { key: ComponentKey; pos: [number, number, number] };
  value: string;
  live: boolean;
  selected: boolean;
  healthStatus?: string;
  onSelect: (key: ComponentKey) => void;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);
  const meta = COMPONENT_META[item.key];
  const color = selected ? '#65FFB5' : live ? '#A7E9D6' : '#596673';

  useFrame((state) => {
    if (!ringRef.current) return;
    const pulse = selected ? 1 + 0.16 * Math.sin(state.clock.elapsedTime * 3.2) : hovered ? 1.28 : 1;
    ringRef.current.scale.setScalar(pulse);
  });
  useEffect(() => () => { document.body.style.cursor = 'auto'; }, []);

  return (
    <group position={item.pos}>
      <mesh
        onClick={(event) => { event.stopPropagation(); onSelect(item.key); }}
        onPointerOver={(event) => { event.stopPropagation(); setHovered(true); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { setHovered(false); document.body.style.cursor = 'auto'; }}
      >
        <sphereGeometry args={[selected || hovered ? 0.088 : 0.064, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={live ? 0.95 : 0.45} />
      </mesh>
      <mesh ref={ringRef}>
        <ringGeometry args={[0.12, 0.155, 32]} />
        <meshBasicMaterial color={color} transparent opacity={selected ? 0.9 : hovered ? 0.62 : 0.34} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <Html position={[0, -0.32, 0]} center zIndexRange={[15, 0]} className="hotspot-label">
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); onSelect(item.key); }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className={`group flex select-none flex-col items-center gap-0.5 rounded-xl border px-2.5 py-1.5 backdrop-blur-md transition-colors ${
            selected ? 'border-accent/50 bg-[#0a1411]/90' : hovered ? 'border-white/25 bg-[#0c1117]/90' : 'border-white/10 bg-[#0a0e13]/75'
          }`}
          aria-label={`Select ${meta.label}`}
        >
          <span className="flex items-center gap-1.5 whitespace-nowrap font-mono text-[8.5px] uppercase tracking-[0.16em] text-dim">
            <span className="h-1 w-1 rounded-full" style={{ background: meta.color, opacity: selected ? 1 : 0.7 }} />
            {meta.short}
            {healthStatus ? <span className={`h-1 w-1 rounded-full ${healthStatus === 'CRITICAL' ? 'bg-crit' : healthStatus === 'CAUTION' || healthStatus === 'FAIR' ? 'bg-warn' : healthStatus === 'GOOD' || healthStatus === 'EXCELLENT' ? 'bg-accent' : 'bg-dim/60'}`} /> : null}
          </span>
          <span className="whitespace-nowrap font-display text-[11.5px] font-medium leading-none text-ink/90">{value}</span>
        </button>
      </Html>
    </group>
  );
}

function hotspotValue(key: ComponentKey, live: boolean, telemetry: any): string {
  if (!live) return 'N/A';
  if (key === 'cpu') return fmtPercent(telemetry?.cpu?.usage_percent, 0, 'N/A');
  if (key === 'ram') return fmtPercent(telemetry?.memory?.percent, 0, 'N/A');
  if (key === 'gpu') {
    const util = num(telemetry?.gpu?.utilization_percent);
    return util === null ? 'N/A' : fmtPercent(util, 0);
  }
  if (key === 'storage') {
    const disks = (telemetry?.disks || []).filter((d: any) => d.available && num(d.percent) !== null);
    if (!disks.length) return 'N/A';
    const highest = [...disks].sort((a: any, b: any) => (num(b.percent) || 0) - (num(a.percent) || 0))[0];
    return `${highest.letter || 'Disk'} ${fmtPercent(highest.percent, 0)}`;
  }
  if (key === 'cooling') {
    const temps = [num(telemetry?.temperatures?.cpu_c), num(telemetry?.temperatures?.gpu_c)].filter((v): v is number => v !== null);
    return temps.length ? fmtTemp(Math.max(...temps)) : 'N/A';
  }
  return 'N/A';
}

function SelectedNodeCard({
  componentKey, analysis, onClose, overlay,
}: {
  componentKey: ComponentKey;
  analysis: any;
  onClose: () => void;
  overlay: boolean;
}) {
  const comp = analysis?.components?.[componentKey];
  if (!comp) return null;
  const specs = (comp.specs || []).filter((s: any) => s.available).slice(0, 4);
  return (
    <div className={`${overlay ? 'pointer-events-auto absolute right-4 top-16 z-30 hidden w-[300px] lg:block' : 'block'} rounded-2xl border border-accent/20 bg-[#0a0f14]/90 p-4 shadow-panel backdrop-blur-xl animate-fade-up`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="label !text-[9px] text-accent/85">Selected node</span>
        <button type="button" onClick={onClose} className="btn btn-ghost !min-h-6 !min-w-6 !p-1" aria-label="Close selected node"><X size={13} /></button>
      </div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="label !text-[9px]">{comp.category}</div>
          <h3 className="mt-0.5 font-display text-[17px] font-semibold text-ink">{comp.name}</h3>
        </div>
        <StatusBadge status={comp.health?.status} />
      </div>
      <p className="mt-2 line-clamp-3 text-[11.5px] leading-relaxed text-ink/70">{comp.summary}</p>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-white/[0.06] pt-3">
        {specs.map((spec: any) => (
          <div key={spec.label} className="min-w-0">
            <div className="label !text-[8.5px] !tracking-[0.14em]">{spec.label}</div>
            <div className="mt-0.5 truncate text-[11.5px] text-ink/85" title={spec.value}>{spec.value}</div>
          </div>
        ))}
      </div>
      <a href="#/hardware" className="btn btn-primary mt-3.5 w-full !py-2 !text-[12px]">
        Open in Hardware Explorer <ArrowRight size={13} />
      </a>
    </div>
  );
}

class SceneErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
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
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#06080B] p-6 text-center">
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-warn">3D rendering unavailable</div>
          <div className="max-w-sm text-[12.5px] leading-relaxed text-dim">WebGL could not be initialized in this browser. Enable hardware acceleration or use a WebGL-capable browser. All other NEXUS modules remain available.</div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function NexusCore() {
  const telemetry = useNexusStore((s) => s.telemetry);
  const status = useNexusStore((s) => s.status);
  const settings = useNexusStore((s) => s.settings);
  const analysis = useNexusStore((s) => s.analysis);
  const selected = useNexusStore((s) => s.selectedComponent);
  const setSelected = useNexusStore((s) => s.setSelectedComponent);
  const reconnectAgent = useNexusStore((s) => s.reconnectAgent);
  const wsStatus = useNexusStore((s) => s.wsStatus);
  const bootError = useNexusStore((s) => s.bootError);
  const containerRef = useRef<HTMLDivElement>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await containerRef.current?.requestFullscreen();
    } catch {
      // Fullscreen may be blocked by the browser.
    }
  };

  const live = Boolean(status.agent_connected && telemetry);
  const quality: ReactorMetrics['quality'] = settings.performance_mode ? 'low' : settings.quality;
  const intensity = settings.animation_intensity === 'low' ? 0.55 : settings.animation_intensity === 'high' ? 1.45 : 1;

  const metrics: ReactorMetrics = useMemo(() => {
    const cpu = live ? clamp(num(telemetry?.cpu?.usage_percent) ?? 0, 0, 100) : 0;
    const ram = live ? clamp(num(telemetry?.memory?.percent) ?? 0, 0, 100) : 0;
    const gpuValue = live ? num(telemetry?.gpu?.utilization_percent) : null;
    const drives = live
      ? (telemetry?.disks || []).filter((d: any) => d.available && num(d.percent) !== null).map((d: any) => ({ percent: num(d.percent) ?? 0, letter: d.letter }))
      : [];
    const temps = [num(telemetry?.temperatures?.cpu_c), num(telemetry?.temperatures?.gpu_c)].filter((v): v is number => v !== null);
    const maxTemp = live && temps.length ? Math.max(...temps) : null;
    return {
      live, cpu, ram,
      gpu: gpuValue !== null ? clamp(gpuValue, 0, 100) : 0,
      gpuAvailable: gpuValue !== null,
      drives,
      downBps: live ? num(telemetry?.network?.download_bps) ?? 0 : 0,
      upBps: live ? num(telemetry?.network?.upload_bps) ?? 0 : 0,
      maxTemp,
      heat: maxTemp !== null ? clamp((maxTemp - 80) / 15, 0, 1) : 0,
      quality, intensity,
    };
  }, [live, telemetry, quality, intensity]);

  const healthComponents = analysis?.health?.components || {};
  const maxTemp = metrics.maxTemp;

  const offlineTitle = live
    ? ''
    : wsStatus !== 'connected'
      ? (bootError ? 'BACKEND OFFLINE' : 'CONNECTING TO LOCAL BACKEND')
      : status.agent_connected ? 'AWAITING TELEMETRY' : 'NEXUS CORE STANDBY';
  const offlineMessage = live
    ? ''
    : wsStatus !== 'connected'
      ? (bootError
        ? 'NEXUS could not reach the local backend at 127.0.0.1:8000. Start the backend, then refresh this page.'
        : 'Waiting for the local NEXUS backend WebSocket. The reactor will start when real telemetry arrives.')
      : status.agent_connected
        ? 'The Desktop Agent is connected. Waiting for the first real telemetry sample from this computer.'
        : 'The Desktop Agent is offline. Start the agent to stream live telemetry. Unavailable readings are never simulated.';

  const dpr: number | [number, number] = quality === 'low' ? 1 : quality === 'medium' ? [1, 1.4] : [1, 1.75];

  return (
    <div className="space-y-3">
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden border border-white/[0.07] bg-[#06080B] shadow-panel ${isFullscreen ? 'h-screen w-screen rounded-none' : 'h-[66vh] min-h-[500px] max-h-[760px] rounded-[22px]'}`}
      >
        <div className="absolute inset-0">
          <SceneErrorBoundary>
            <Canvas
              dpr={dpr}
              camera={{ position: [0, 0.55, 8.8], fov: 42, near: 0.1, far: 90 }}
              gl={{ antialias: quality !== 'low', alpha: false, powerPreference: 'high-performance' }}
              performance={{ min: 0.5 }}
              onPointerMissed={() => setSelected(null)}
            >
              <color attach="background" args={['#06080B']} />
              <fog attach="fog" args={['#06080B', 10, 27]} />
              <ambientLight intensity={0.45} />
              <hemisphereLight args={['#31465A', '#05070A', 0.6]} />
              <pointLight position={[3.4, 2.2, 5]} intensity={live ? 46 : 18} color="#42D9FF" distance={22} decay={2} />
              <pointLight position={[-3.2, -1.5, 4]} intensity={live ? 32 : 13} color="#65FFB5" distance={22} decay={2} />
              <Suspense fallback={null}>
                <ReactorScene metrics={metrics} />
                {HOTSPOTS.map((item) => (
                  <Hotspot
                    key={item.key}
                    item={item}
                    value={hotspotValue(item.key, live, telemetry)}
                    live={live}
                    selected={selected === item.key}
                    healthStatus={healthComponents[item.key]?.status}
                    onSelect={(key) => setSelected(selected === key ? null : key)}
                  />
                ))}
              </Suspense>
              <SceneControls resetSignal={resetSignal} />
            </Canvas>
          </SceneErrorBoundary>
        </div>

        {/* HUD: top-left status */}
        <div className="pointer-events-none absolute left-4 top-4 z-20 max-w-[60%] sm:left-5 sm:top-5">
          <div className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-accent/90">NEXUS CORE // LIVE SYSTEM REACTOR</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="chip !bg-black/35">
              <StatusDot tone={live ? 'accent' : 'dim'} pulse={live} />
              {live ? 'TELEMETRY STREAM ACTIVE' : status.agent_connected ? 'AWAITING TELEMETRY' : 'STANDBY / AGENT OFFLINE'}
            </span>
            {live && maxTemp !== null ? (
              <span className={`chip !bg-black/35 ${maxTemp >= 90 ? '!border-crit/40 !text-crit' : maxTemp >= 80 ? '!border-warn/40 !text-warn' : ''}`}>
                THERMAL {fmtTemp(maxTemp)}
              </span>
            ) : null}
          </div>
        </div>

        {/* HUD: controls */}
        <div className="absolute right-4 top-4 z-30 flex items-center gap-2 sm:right-5 sm:top-5">
          <button type="button" className="btn btn-icon glass-bar !min-h-9 !min-w-9 !bg-black/40" title="Reset view" aria-label="Reset view" onClick={() => setResetSignal((value) => value + 1)}>
            <RotateCcw size={15} />
          </button>
          <button type="button" className="btn btn-icon glass-bar !min-h-9 !min-w-9 !bg-black/40" title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => void toggleFullscreen()}>
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>

        {/* HUD: bottom legend + hint */}
        <div className="pointer-events-none absolute bottom-4 left-4 z-20 hidden max-w-[64%] flex-wrap gap-2 md:flex sm:bottom-5 sm:left-5">
          <span className="chip !bg-black/35"><span className="h-1.5 w-1.5 rounded-full bg-accent" /> CORE ← CPU LOAD</span>
          <span className="chip !bg-black/35"><span className="h-1.5 w-1.5 rounded-full bg-cyan" /> TICKS ← RAM USE</span>
          <span className="chip !bg-black/35"><span className="h-1.5 w-1.5 rounded-full bg-accent/80" /> RINGS ← CPU · RAM · GPU</span>
          <span className="chip !bg-black/35"><span className="h-1.5 w-1.5 rounded-full bg-cyan" /> STREAMS ← NETWORK</span>
          <span className="chip !bg-black/35"><span className="h-1.5 w-1.5 rounded-full bg-warn" /> ARCS ← STORAGE</span>
        </div>
        <div className="pointer-events-none absolute bottom-5 right-5 z-20 hidden font-mono text-[9px] uppercase tracking-[0.18em] text-dim/65 lg:block">
          DRAG TO ORBIT · SCROLL TO ZOOM · CLICK A NODE
        </div>

        {/* Selected node overlay (desktop) */}
        {selected ? <SelectedNodeCard componentKey={selected} analysis={analysis} onClose={() => setSelected(null)} overlay /> : null}

        {/* Standby overlay */}
        {!live ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4">
            <div className="pointer-events-auto w-full max-w-[400px] rounded-2xl border border-white/[0.08] bg-[#080b0f]/88 px-5 py-5 text-center shadow-panel backdrop-blur-xl">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-dim">
                {wsStatus !== 'connected' ? <WifiOff size={17} /> : <StatusDot tone="dim" className="scale-150" />}
              </div>
              <div className="font-display text-[17px] font-semibold tracking-wide text-ink/90">{offlineTitle}</div>
              <p className="mt-2 text-[12.5px] leading-relaxed text-dim">{offlineMessage}</p>
              {wsStatus === 'connected' && !status.agent_connected ? (
                <button type="button" className="btn btn-warn mx-auto mt-4 !py-2" onClick={() => void reconnectAgent()}>
                  <RefreshCw size={13} /> Reconnect Desktop Agent
                </button>
              ) : null}
              <div className="mt-4 border-t border-white/[0.06] pt-3 font-mono text-[9.5px] uppercase tracking-[0.14em] text-dim/60">
                Standby mode · no synthetic telemetry · reactor stays still without data
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {selected ? <div className="lg:hidden"><SelectedNodeCard componentKey={selected} analysis={analysis} onClose={() => setSelected(null)} overlay={false} /></div> : null}
    </div>
  );
}
