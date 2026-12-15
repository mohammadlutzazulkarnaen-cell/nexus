import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';

export interface DriveMetric {
  percent: number;
  letter?: string;
}

export interface ReactorMetrics {
  live: boolean;
  cpu: number;
  ram: number;
  gpu: number;
  gpuAvailable: boolean;
  drives: DriveMetric[];
  downBps: number;
  upBps: number;
  maxTemp: number | null;
  heat: number;
  quality: 'high' | 'medium' | 'low';
  intensity: number;
}

const ACCENT = '#65FFB5';
const CYAN = '#42D9FF';
const WARN = '#FFB547';
const CRIT = '#FF5252';

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function qualityCount(quality: ReactorMetrics['quality'], high: number, medium: number, low: number): number {
  return quality === 'high' ? high : quality === 'medium' ? medium : low;
}

/* ------------------------------------------------------------------ */
/* Atmosphere: deterministic seeded dust                               */
/* ------------------------------------------------------------------ */
export function ParticleDust({ metrics }: { metrics: ReactorMetrics }) {
  const pointsRef = useRef<THREE.Points>(null);
  const count = Math.round(qualityCount(metrics.quality, 620, 320, 130) * (metrics.intensity < 0.8 ? 0.6 : 1));
  const geometry = useMemo(() => {
    const rng = mulberry32(20260113);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const radius = 4.2 + rng() * 9.5;
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      positions[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
      positions[i * 3 + 1] = Math.cos(phi) * radius * 0.72;
      positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius - 2.0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, [count]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, delta) => {
    if (!pointsRef.current) return;
    const dt = Math.min(delta, 0.05);
    pointsRef.current.rotation.y += dt * 0.012;
    pointsRef.current.rotation.x += dt * 0.003;
  });

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
      <pointsMaterial color="#6BA9BD" size={0.022} sizeAttenuation transparent opacity={0.42} depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

/* ------------------------------------------------------------------ */
/* Interconnected particle shell (Fibonacci sphere + nearest lines)    */
/* ------------------------------------------------------------------ */
export function ParticleShell({ metrics }: { metrics: ReactorMetrics }) {
  const groupRef = useRef<THREE.Group>(null);
  const count = qualityCount(metrics.quality, 170, 104, 56);
  const { pointsGeo, linesGeo } = useMemo(() => {
    const rng = mulberry32(88421);
    const golden = Math.PI * (3 - Math.sqrt(5));
    const pts: THREE.Vector3[] = [];
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const y = 1 - (i / (count - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      const r = 2.95 + rng() * 0.5;
      const v = new THREE.Vector3(Math.cos(theta) * radiusAtY * r, y * r * 0.86, Math.sin(theta) * radiusAtY * r);
      pts.push(v);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const segments: number[] = [];
    for (let i = 0; i < count; i += 1) {
      let linked = 0;
      for (let j = i + 1; j < count && linked < 2; j += 1) {
        const dist = pts[i].distanceTo(pts[j]);
        if (dist < 0.62) {
          segments.push(pts[i].x, pts[i].y, pts[i].z, pts[j].x, pts[j].y, pts[j].z);
          linked += 1;
        }
      }
    }
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segments), 3));
    return { pointsGeo: pGeo, linesGeo: lGeo };
  }, [count]);
  useEffect(() => () => {
    pointsGeo.dispose();
    linesGeo.dispose();
  }, [pointsGeo, linesGeo]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const dt = Math.min(delta, 0.05);
    const speed = metrics.live ? (0.025 + (metrics.cpu / 100) * 0.06) * metrics.intensity : 0;
    groupRef.current.rotation.y += dt * speed;
    groupRef.current.rotation.x += dt * speed * 0.35;
  });

  return (
    <group ref={groupRef} rotation={[0.35, 0.2, 0.15]}>
      <points geometry={pointsGeo} frustumCulled={false}>
        <pointsMaterial color={ACCENT} size={0.038} sizeAttenuation transparent opacity={metrics.live ? 0.72 : 0.22} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <lineSegments geometry={linesGeo} frustumCulled={false}>
        <lineBasicMaterial color={CYAN} transparent opacity={metrics.live ? 0.15 + (metrics.cpu / 100) * 0.1 : 0.05} depthWrite={false} blending={THREE.AdditiveBlending} />
      </lineSegments>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Energy core                                                         */
/* ------------------------------------------------------------------ */
const CORE_VERTEX = `
uniform float uTime;
uniform float uPower;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec3 vLocal;
void main() {
  vLocal = position;
  float ripple = sin(position.y * 9.0 + uTime * 2.4 + position.x * 4.0) * (0.012 + 0.045 * uPower);
  vec3 displaced = position + normal * ripple;
  vec4 mv = modelViewMatrix * vec4(displaced, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const CORE_FRAGMENT = `
uniform float uTime;
uniform float uPower;
uniform float uHeat;
uniform float uOnline;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec3 vLocal;
void main() {
  vec3 cool = vec3(0.396, 1.0, 0.71);
  vec3 hot = vec3(1.0, 0.71, 0.28);
  vec3 col = mix(cool, hot, clamp(uHeat, 0.0, 1.0));
  float fres = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 2.0);
  float bands = smoothstep(0.55, 1.0, sin(vLocal.y * 15.0 - uTime * 2.6) * 0.5 + 0.5);
  float energy = 0.10 + 0.34 * uPower + 0.62 * fres + bands * 0.26 * (0.25 + uPower);
  float alpha = (0.32 + 0.6 * uPower + 0.25 * fres) * uOnline;
  gl_FragColor = vec4(col * energy, alpha);
}`;

export function EnergyCore({ metrics }: { metrics: ReactorMetrics }) {
  const groupRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const innerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const wireMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uPower: { value: 0 }, uHeat: { value: 0 }, uOnline: { value: 0 },
  }), []);
  const colors = useMemo(() => ({
    accent: new THREE.Color(ACCENT), cyan: new THREE.Color(CYAN), warn: new THREE.Color(WARN), crit: new THREE.Color(CRIT), tmp: new THREE.Color(ACCENT),
  }), []);
  const smooth = useRef({ power: 0, heat: 0, online: 0, colorMix: 0 });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const m = metrics;
    const s = smooth.current;
    const k = 1 - Math.exp(-dt * 3.0);
    s.power = THREE.MathUtils.lerp(s.power, m.live ? m.cpu / 100 : 0, k);
    s.heat = THREE.MathUtils.lerp(s.heat, m.live ? m.heat : 0, k);
    s.online = THREE.MathUtils.lerp(s.online, m.live ? 1 : 0, k);
    const t = state.clock.elapsedTime * (0.35 + m.intensity * 0.55) * (m.live ? 1 : 0);
    uniforms.uTime.value = t;
    uniforms.uPower.value = s.power;
    uniforms.uHeat.value = s.heat;
    uniforms.uOnline.value = s.online;

    const extreme = m.maxTemp !== null && m.maxTemp >= 95;
    s.colorMix = THREE.MathUtils.lerp(s.colorMix, m.live ? THREE.MathUtils.clamp(s.heat * 1.35, 0, 1) : 0, k);
    colors.tmp.copy(colors.accent).lerp(extreme ? colors.crit : colors.warn, s.colorMix);

    if (innerMatRef.current) {
      innerMatRef.current.emissive.copy(colors.tmp);
      innerMatRef.current.emissiveIntensity = 0.3 + s.power * 1.7;
    }
    if (wireMatRef.current) {
      wireMatRef.current.color.copy(metrics.live ? colors.tmp : colors.cyan);
      wireMatRef.current.opacity = s.online > 0.02 ? 0.14 + s.online * (0.16 + s.power * 0.24) : 0.13;
    }
    if (haloMatRef.current) {
      haloMatRef.current.color.copy(colors.tmp);
      haloMatRef.current.opacity = 0.015 + s.online * (0.04 + s.power * 0.08);
    }
    if (haloRef.current) {
      const hs = 3.1 + s.power * 0.85 + (m.live ? Math.sin(t * 1.7) * 0.07 * (0.35 + s.power) : 0);
      haloRef.current.scale.set(hs, hs, 1);
      haloRef.current.rotation.z = t * 0.04;
    }
    if (groupRef.current) {
      const pulse = m.live ? Math.sin(t * (1.7 + s.power * 2.2)) * (0.012 + s.power * 0.032) : 0;
      groupRef.current.scale.setScalar(1 + pulse);
      groupRef.current.rotation.y = t * 0.12;
    }
  });

  return (
    <group>
      <mesh ref={haloRef} position={[0, 0, -0.35]} scale={[3.2, 3.2, 1]}>
        <circleGeometry args={[1, 64]} />
        <meshBasicMaterial ref={haloMatRef} color={ACCENT} transparent opacity={0.03} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <group ref={groupRef}>
        <mesh>
          <sphereGeometry args={[0.43, 40, 40]} />
          <meshStandardMaterial ref={innerMatRef} color="#070D12" metalness={0.75} roughness={0.28} emissive={ACCENT} emissiveIntensity={0.45} />
        </mesh>
        <mesh scale={1.02}>
          <sphereGeometry args={[0.66, 64, 64]} />
          <shaderMaterial
            uniforms={uniforms}
            vertexShader={CORE_VERTEX}
            fragmentShader={CORE_FRAGMENT}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <mesh ref={(node) => { if (node) wireMatRef.current = (node.material as THREE.MeshBasicMaterial); }}>
          <icosahedronGeometry args={[0.95, 1]} />
          <meshBasicMaterial color={ACCENT} wireframe transparent opacity={0.2} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Gyroscope rings driven by CPU / RAM / GPU                           */
/* ------------------------------------------------------------------ */
interface RingConfig {
  radius: number; tube: number; color: string; metric: 'cpu' | 'ram' | 'gpu'; arcs: [number, number][]; tilt: [number, number, number]; speed: number;
}

const RINGS: RingConfig[] = [
  { radius: 1.26, tube: 0.02, color: ACCENT, metric: 'cpu', arcs: [[0.15, Math.PI * 1.18], [Math.PI * 1.52, Math.PI * 0.52]], tilt: [0.45, 0.25, 0.0], speed: 0.6 },
  { radius: 1.64, tube: 0.011, color: CYAN, metric: 'ram', arcs: [[0.4, Math.PI * 0.9], [Math.PI * 1.55, Math.PI * 0.8]], tilt: [-0.55, 0.55, 0.35], speed: 0.42 },
  { radius: 2.0, tube: 0.017, color: ACCENT, metric: 'gpu', arcs: [[0.2, Math.PI * 1.34], [Math.PI * 1.7, Math.PI * 0.46]], tilt: [1.15, -0.25, 0.2], speed: 0.74 },
];

function GyroRing({ config, metrics, index }: { config: RingConfig; metrics: ReactorMetrics; index: number }) {
  const spinRef = useRef<THREE.Group>(null);
  const baseColor = useMemo(() => new THREE.Color(config.color), [config.color]);
  const warmColor = useMemo(() => new THREE.Color(WARN), []);
  const critColor = useMemo(() => new THREE.Color(CRIT), []);
  const targetColor = useMemo(() => new THREE.Color(config.color), [config.color]);
  const material = useMemo(() => new THREE.MeshBasicMaterial({
    color: config.color, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [config.color]);
  useEffect(() => () => material.dispose(), [material]);
  const tubularSegments = qualityCount(metrics.quality, 96, 72, 48);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const m = metrics;
    let metricFraction: number | null = null;
    if (m.live) {
      if (config.metric === 'cpu') metricFraction = THREE.MathUtils.clamp(m.cpu / 100, 0, 1);
      else if (config.metric === 'ram') metricFraction = THREE.MathUtils.clamp(m.ram / 100, 0, 1);
      else if (config.metric === 'gpu') metricFraction = m.gpuAvailable ? THREE.MathUtils.clamp(m.gpu / 100, 0, 1) : null;
    }
    const active = metricFraction !== null;
    const heatMix = m.live ? THREE.MathUtils.clamp(m.heat * 1.3, 0, 1) : 0;
    targetColor.copy(baseColor).lerp(m.maxTemp !== null && m.maxTemp >= 95 ? critColor : warmColor, heatMix);
    material.color.lerp(targetColor, 1 - Math.exp(-dt * 3));
    const targetOpacity = active ? 0.16 + (metricFraction || 0) * 0.66 : 0.065;
    material.opacity = THREE.MathUtils.lerp(material.opacity, targetOpacity, 1 - Math.exp(-dt * 4));
    if (spinRef.current) {
      if (active && m.live) {
        const speed = config.speed * (0.18 + (metricFraction || 0) * 1.05) * m.intensity;
        spinRef.current.rotation.z += dt * speed;
      }
    }
  });

  return (
    <group rotation={config.tilt}>
      <group ref={spinRef} rotation={[0, 0, index * 0.4]}>
        {config.arcs.map((arc, arcIndex) => (
          <mesh key={arcIndex} rotation={[0, 0, arc[0]]}>
            <torusGeometry args={[config.radius, config.tube, 6, tubularSegments, arc[1]]} />
            <primitive object={material} attach="material" />
          </mesh>
        ))}
        {config.arcs.map((arc, arcIndex) => {
          const endAngle = arc[0] + arc[1];
          return (
            <mesh key={`tip-${arcIndex}`} position={[Math.cos(endAngle) * config.radius, Math.sin(endAngle) * config.radius, 0]}>
              <sphereGeometry args={[config.tube * 1.9, 10, 10]} />
              <primitive object={material} attach="material" />
            </mesh>
          );
        })}
        <mesh rotation={[0, 0, config.arcs[1][0] + config.arcs[1][1]]}>
          <sphereGeometry args={[config.tube * 2.1, 10, 10]} />
          <meshBasicMaterial color={config.color} transparent opacity={metrics.live ? 0.8 : 0.25} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
    </group>
  );
}

export function GyroRings({ metrics }: { metrics: ReactorMetrics }) {
  return (
    <group>
      {RINGS.map((ring, index) => <GyroRing key={ring.metric} config={ring} metrics={metrics} index={index} />)}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* RAM capacity ticks                                                  */
/* ------------------------------------------------------------------ */
export function MemoryTicks({ metrics }: { metrics: ReactorMetrics }) {
  const groupRef = useRef<THREE.Group>(null);
  const count = metrics.quality === 'low' ? 30 : 42;
  const ticks = useMemo(() => Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    return { angle, x: Math.cos(angle) * 2.46, y: Math.sin(angle) * 2.46 };
  }), [count]);
  const lit = metrics.live ? Math.round(count * THREE.MathUtils.clamp(metrics.ram / 100, 0, 1)) : 0;
  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const dt = Math.min(delta, 0.05);
    if (metrics.live) {
      groupRef.current.rotation.z += dt * (0.025 + (metrics.ram / 100) * 0.09) * metrics.intensity;
    }
  });
  const litColor = metrics.maxTemp !== null && metrics.maxTemp >= 95 ? CRIT : metrics.heat > 0.25 ? WARN : ACCENT;
  return (
    <group ref={groupRef}>
      {ticks.map((tick, i) => {
        const on = i < lit;
        return (
          <mesh key={i} position={[tick.x, tick.y, 0]} rotation={[0, 0, tick.angle]}>
            <boxGeometry args={[on ? 0.13 : 0.075, 0.024, 0.024]} />
            <meshBasicMaterial color={on ? litColor : '#5E6A77'} transparent opacity={on ? 0.9 : 0.3} depthWrite={false} blending={on ? THREE.AdditiveBlending : THREE.NormalBlending} />
          </mesh>
        );
      })}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Storage arcs                                                        */
/* ------------------------------------------------------------------ */
export function StorageArcs({ metrics }: { metrics: ReactorMetrics }) {
  const drives = (metrics.drives || []).slice(0, 3);
  if (!drives.length) return null;
  const gap = 0.17;
  const span = drives.length > 1 ? Math.min(0.58, (2.25 - gap * (drives.length - 1)) / drives.length) : 0.85;
  const total = span * drives.length + gap * (drives.length - 1);
  const start = -Math.PI / 2 - total / 2;
  const radius = 2.84;
  return (
    <group>
      {drives.map((drive, i) => {
        const base = start + i * (span + gap);
        const pct = THREE.MathUtils.clamp(Number(drive.percent) || 0, 0, 100);
        const usedArc = Math.max(0.035, span * (pct / 100));
        const color = !metrics.live ? '#3C4852' : pct >= 95 ? CRIT : pct >= 90 ? WARN : i % 2 === 0 ? ACCENT : CYAN;
        const mid = base + span / 2;
        return (
          <group key={i}>
            <mesh rotation={[0, 0, base]}>
              <torusGeometry args={[radius, 0.009, 6, 40, span]} />
              <meshBasicMaterial color="#6B7884" transparent opacity={metrics.live ? 0.2 : 0.08} depthWrite={false} />
            </mesh>
            <mesh rotation={[0, 0, base]}>
              <torusGeometry args={[radius, 0.019, 6, 40, usedArc]} />
              <meshBasicMaterial color={color} transparent opacity={metrics.live ? 0.92 : 0.15} depthWrite={false} blending={THREE.AdditiveBlending} />
            </mesh>
            <mesh position={[Math.cos(mid) * radius * 1.09, Math.sin(mid) * radius * 1.09, 0]}>
              <sphereGeometry args={[0.032, 10, 10]} />
              <meshBasicMaterial color={color} transparent opacity={metrics.live ? 0.9 : 0.2} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Network data streams (real throughput -> active particles + speed)  */
/* ------------------------------------------------------------------ */
interface Trajectory {
  from: THREE.Vector3;
  control: THREE.Vector3;
  to: THREE.Vector3;
  phase: number;
  speedVar: number;
}

function DataStreamPoints({
  metrics, bps, color, inbound, maxCount, seed,
}: {
  metrics: ReactorMetrics; bps: number; color: string; inbound: boolean; maxCount: number; seed: number;
}) {
  const trajectories = useMemo<Trajectory[]>(() => {
    const rng = mulberry32(seed);
    const list: Trajectory[] = [];
    for (let i = 0; i < maxCount; i += 1) {
      const theta = rng() * Math.PI * 2;
      const y = (rng() - 0.5) * 1.9;
      const dir = new THREE.Vector3(Math.cos(theta), y * 0.48, Math.sin(theta) * 0.62).normalize();
      const outerRadius = 3.55 + rng() * 1.25;
      const innerRadius = 0.82 + rng() * 0.3;
      const outer = dir.clone().multiplyScalar(outerRadius);
      outer.y *= 0.9;
      const inner = dir.clone().multiplyScalar(innerRadius);
      const perp = new THREE.Vector3(-dir.z, 0.35 + rng() * 0.5, dir.x * 0.6).normalize();
      const control = dir.clone().multiplyScalar(outerRadius * 0.52).addScaledVector(perp, (rng() - 0.5) * 1.6);
      list.push({
        from: inbound ? outer : inner,
        control,
        to: inbound ? inner : outer,
        phase: rng(),
        speedVar: rng(),
      });
    }
    return list;
  }, [maxCount, seed, inbound]);

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxCount * 3), 3));
    geo.setDrawRange(0, 0);
    return geo;
  }, [maxCount]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state) => {
    if (!metrics.live || bps <= 0) {
      geometry.setDrawRange(0, 0);
      return;
    }
    const score = THREE.MathUtils.clamp(Math.log10(1 + bps / 1024) / 4, 0, 1);
    const active = Math.min(maxCount, Math.max(1, Math.round(maxCount * score)));
    const speed = (0.11 + score * 0.9) * (0.45 + 0.55 * metrics.intensity);
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < active; i += 1) {
      const tr = trajectories[i];
      const u = (tr.phase + t * speed * (0.72 + tr.speedVar * 0.55)) % 1;
      const omt = 1 - u;
      const x = omt * omt * tr.from.x + 2 * omt * u * tr.control.x + u * u * tr.to.x;
      const y = omt * omt * tr.from.y + 2 * omt * u * tr.control.y + u * u * tr.to.y;
      const z = omt * omt * tr.from.z + 2 * omt * u * tr.control.z + u * u * tr.to.z;
      attr.setXYZ(i, x, y, z);
    }
    attr.needsUpdate = true;
    geometry.setDrawRange(0, active);
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial color={color} size={metrics.quality === 'low' ? 0.075 : 0.055} sizeAttenuation transparent opacity={0.95} depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

export function NetworkStreams({ metrics }: { metrics: ReactorMetrics }) {
  const maxCount = qualityCount(metrics.quality, 92, 54, 26);
  return (
    <group>
      <DataStreamPoints metrics={metrics} bps={metrics.downBps} color={CYAN} inbound maxCount={maxCount} seed={4242} />
      <DataStreamPoints metrics={metrics} bps={metrics.upBps} color={ACCENT} inbound={false} maxCount={maxCount} seed={9771} />
    </group>
  );
}
