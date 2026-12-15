import { Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { ComponentKey } from '../types';
import { COMPONENT_META } from '../hardware/meta';

export interface MotherboardCanvasProps {
  selected: ComponentKey | null;
  onSelect: (key: ComponentKey | null) => void;
  resetSignal: number;
  slotsUsed: number;
  hasBattery: boolean;
  hasStorage: boolean;
  hasNetwork: boolean;
  fanRpm: number | null;
  quality: 'high' | 'medium' | 'low';
  statusColors: Partial<Record<ComponentKey, string>>;
}

const CENTERS: Record<ComponentKey, [number, number, number]> = {
  cpu: [-1.6, 0.2, -0.85],
  ram: [1.35, 0.2, -0.9],
  gpu: [-1.25, 0.2, 1.35],
  storage: [3.45, 0.2, 1.25],
  battery: [-4.05, 0.2, 2.05],
  cooling: [0.0, 0.2, -2.35],
  motherboard: [0, 0.05, 0.1],
  network: [4.45, 0.15, 0.3],
};

const LABELS: { key: ComponentKey; pos: [number, number, number] }[] = [
  { key: 'cpu', pos: [-1.6, 0.6, 0.32] },
  { key: 'ram', pos: [1.35, 0.6, 0.62] },
  { key: 'gpu', pos: [-1.25, 0.6, 2.32] },
  { key: 'storage', pos: [3.45, 0.6, 2.82] },
  { key: 'battery', pos: [-4.05, 0.6, 3.42] },
  { key: 'cooling', pos: [-0.05, 0.7, -2.95] },
  { key: 'motherboard', pos: [-4.86, 0.6, -0.75] },
  { key: 'network', pos: [4.45, 0.6, 1.35] },
];

const FRAMES: Partial<Record<ComponentKey, { w: number; d: number; x: number; z: number; y: number }>> = {
  cpu: { w: 2.15, d: 2.15, x: -1.6, z: -0.85, y: 0.34 },
  ram: { w: 1.56, d: 2.9, x: 1.35, z: -0.9, y: 0.34 },
  gpu: { w: 2.48, d: 1.9, x: -1.25, z: 1.35, y: 0.28 },
  storage: { w: 1.04, d: 2.94, x: 3.45, z: 1.25, y: 0.26 },
  battery: { w: 2.28, d: 2.74, x: -4.05, z: 2.05, y: 0.44 },
  network: { w: 0.98, d: 1.34, x: 4.45, z: 0.3, y: 0.24 },
  motherboard: { w: 10.7, d: 7.5, x: 0, z: 0, y: 0.04 },
};

const TEAL_PATHS: [number, number][][] = [
  [[-0.62, -1.05], [0.15, -1.5], [0.55, -1.5], [0.95, -1.1]],
  [[-0.62, -0.75], [0.05, -1.0], [0.55, -1.0], [1.0, -0.55]],
  [[-0.62, -0.45], [0.55, -0.45], [0.95, 0.0]],
  [[-0.62, -0.15], [0.4, -0.15], [0.75, 0.2]],
  [[-1.6, 0.12], [-1.6, 0.42], [-1.28, 0.66]],
  [[-0.9, 0.12], [-0.55, 0.52], [-0.2, 0.8]],
  [[-2.45, -0.3], [-2.92, 0.2], [-2.92, 0.95], [-2.55, 1.4]],
  [[0.75, 0.45], [0.75, 1.2], [1.4, 1.85], [2.2, 1.85], [2.78, 1.4]],
  [[2.05, -1.9], [3.0, -2.1], [3.4, -1.45], [3.45, -0.45]],
  [[2.2, -0.5], [2.7, -0.2], [3.0, -0.2]],
  [[4.0, 0.95], [4.12, 1.15], [4.9, 1.15]],
  [[-0.2, 2.2], [0.1, 2.6], [0.4, 3.0]],
  [[1.0, 2.25], [1.4, 2.7], [2.2, 2.7], [2.7, 2.35]],
  [[-2.7, 1.1], [-3.1, 0.8], [-3.65, 0.8]],
  [[1.9, 2.9], [2.4, 3.1], [2.95, 2.95]],
  [[3.9, -1.6], [4.4, -1.1], [4.4, -0.5]],
  [[-4.6, -0.8], [-4.2, -0.4], [-4.2, 0.4]],
  [[-2.95, -2.9], [-2.6, -3.1], [-2.3, -3.1]],
];

const GOLD_PATHS: [number, number][][] = [
  [[-0.3, 0.05], [-0.15, 0.3], [-0.15, 0.42]],
  [[-0.65, -0.95], [-0.3, -1.3], [0.1, -1.3]],
  [[-0.2, 2.1], [0.1, 2.45], [0.6, 2.75]],
  [[0.95, 2.5], [1.2, 2.95], [2.2, 2.95], [2.45, 3.15]],
  [[2.25, -0.2], [2.5, 0.2], [2.92, 0.3]],
  [[3.88, 1.9], [4.1, 1.9], [4.1, 1.5]],
  [[-2.5, 1.75], [-2.95, 1.95], [-3.0, 2.6]],
  [[-4.85, 0.35], [-4.55, 0.65], [-4.55, 0.85]],
  [[0.2, -2.75], [0.55, -2.45], [0.55, -3.15]],
  [[1.4, 0.9], [1.8, 1.25], [2.5, 1.25]],
  [[2.1, 2.9], [2.1, 3.3], [3.0, 3.3]],
  [[-2.9, -1.2], [-2.6, -1.2], [-2.6, -0.9]],
];

function buildTraceGeometry(paths: [number, number][][]): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const path of paths) {
    for (let i = 0; i < path.length - 1; i += 1) {
      positions.push(path[i][0], 0.014, path[i][1], path[i + 1][0], 0.014, path[i + 1][1]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  return geometry;
}

const LED_FALLBACK = '#5E6A77';

function Part({
  compKey, onSelect, children, position,
}: {
  compKey: ComponentKey;
  onSelect: (key: ComponentKey) => void;
  children: ReactNode;
  position?: [number, number, number];
}) {
  return (
    <group
      position={position}
      onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect(compKey); }}
      onPointerOver={(event) => { event.stopPropagation(); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { document.body.style.cursor = 'auto'; }}
    >
      {children}
    </group>
  );
}

function StatusLed({ position, color }: { position: [number, number, number]; color: string }) {
  return (
    <mesh position={position}>
      <boxGeometry args={[0.16, 0.035, 0.055]} />
      <meshBasicMaterial color={color} transparent opacity={0.95} />
    </mesh>
  );
}

function SelectionFrame({ w, d, x, z, y }: { w: number; d: number; x: number; z: number; y: number }) {
  const material = useMemo(() => new THREE.MeshBasicMaterial({
    color: '#65FFB5', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
  }), []);
  useEffect(() => () => material.dispose(), [material]);
  const t = 0.055;
  return (
    <group position={[x, y, z]}>
      {([[0, (d + t) / 2, w + t, t], [0, -(d + t) / 2, w + t, t], [(w + t) / 2, 0, t, d + t], [-(w + t) / 2, 0, t, d + t]] as [number, number, number, number][]).map(([px, pz, sx, sz], i) => (
        <mesh key={i} position={[px, 0, pz]}>
          <boxGeometry args={[sx, 0.035, sz]} />
          <primitive object={material} attach="material" />
        </mesh>
      ))}
    </group>
  );
}

function Fan({ center, radius, selected, speed }: { center: [number, number, number]; radius: number; selected: boolean; speed: number }) {
  const bladesRef = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (bladesRef.current && speed > 0) bladesRef.current.rotation.y -= Math.min(delta, 0.05) * speed;
  });
  const bladeCount = 9;
  return (
    <group position={[center[0], 0.02, center[2]]}>
      <mesh position={[0, 0.09, 0]}>
        <cylinderGeometry args={[radius, radius, 0.18, 48]} />
        <meshStandardMaterial color="#0A1319" metalness={0.4} roughness={0.65} />
      </mesh>
      <mesh position={[0, 0.21, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[radius * 0.94, 0.06, 8, 56]} />
        <meshStandardMaterial
          color={selected ? '#2F8368' : '#273D48'}
          metalness={0.7}
          roughness={0.35}
          emissive={selected ? '#65FFB5' : '#000000'}
          emissiveIntensity={selected ? 0.4 : 0}
        />
      </mesh>
      <group ref={bladesRef} position={[0, 0.2, 0]}>
        {Array.from({ length: bladeCount }).map((_, i) => (
          <mesh key={i} rotation={[0, (i / bladeCount) * Math.PI * 2, 0]}>
            <mesh position={[radius * 0.56, 0, 0]} rotation={[0.38, 0, 0.1]}>
              <boxGeometry args={[radius * 0.62, 0.03, radius * 0.26]} />
              <meshStandardMaterial color="#2F4654" metalness={0.65} roughness={0.35} />
            </mesh>
          </mesh>
        ))}
      </group>
      <mesh position={[0, 0.23, 0]}>
        <cylinderGeometry args={[radius * 0.27, radius * 0.3, 0.14, 28]} />
        <meshStandardMaterial color="#16242C" metalness={0.75} roughness={0.3} />
      </mesh>
      {[0, Math.PI / 2, Math.PI, Math.PI * 1.5].map((angle, i) => (
        <mesh key={i} position={[Math.cos(angle) * radius * 0.55, 0.245, Math.sin(angle) * radius * 0.55]} rotation={[0, -angle, 0]}>
          <boxGeometry args={[radius * 0.95, 0.032, 0.055]} />
          <meshStandardMaterial color="#1C2C35" metalness={0.5} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

const PIPES: [number, number, number][][] = [
  [[-2.3, 0.38, -1.12], [-2.65, 0.44, -1.5], [-3.1, 0.4, -1.95], [-3.5, 0.34, -2.3]],
  [[-0.84, 0.38, -1.2], [-0.15, 0.44, -1.55], [0.85, 0.42, -2.1], [2.05, 0.44, -2.52], [2.8, 0.36, -2.38]],
  [[-2.18, 0.36, 1.02], [-2.72, 0.42, 0.25], [-3.12, 0.44, -0.78], [-3.45, 0.38, -1.68]],
  [[-1.56, 0.36, 0.06], [-1.5, 0.42, 0.46], [-1.28, 0.38, 0.68]],
];

function Heatpipes({ selected }: { selected: boolean }) {
  const geometries = useMemo(() => PIPES.map((points) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    return new THREE.TubeGeometry(curve, 44, 0.078, 8, false);
  }), []);
  useEffect(() => () => geometries.forEach((g) => g.dispose()), [geometries]);
  return (
    <group>
      {geometries.map((geometry, i) => (
        <mesh key={i} geometry={geometry}>
          <meshStandardMaterial
            color="#B5793E"
            metalness={0.9}
            roughness={0.3}
            emissive={selected ? '#65FFB5' : '#3A1E0A'}
            emissiveIntensity={selected ? 0.32 : 0.22}
          />
        </mesh>
      ))}
    </group>
  );
}

function ExplorerControls({ selected, resetSignal }: { selected: ComponentKey | null; resetSignal: number }) {
  const controlsRef = useRef<any>(null);
  const { camera, size } = useThree();
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const aspect = size.width / Math.max(1, size.height);

  useEffect(() => {
    const overviewDir = new THREE.Vector3(0, 0.68, 0.73).normalize();
    const overviewDist = Math.max(9.9, 17.9 / aspect);
    if (selected && selected !== 'motherboard') {
      const center = CENTERS[selected];
      const target = new THREE.Vector3(center[0] * 0.82, 0.1, center[2] * 0.82);
      const direction = new THREE.Vector3(0, 0.66, 0.75).normalize();
      const dist = aspect < 1.0 ? 5.5 : 4.7;
      goal.current = { target, pos: target.clone().addScaledVector(direction, dist) };
    } else {
      const target = new THREE.Vector3(0, 0, 0.15);
      goal.current = { target, pos: target.clone().addScaledVector(overviewDir, overviewDist) };
    }
  }, [selected, resetSignal, aspect]);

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
    const k = 1 - Math.exp(-dt * 3.6);
    camera.position.lerp(g.pos, k);
    controls.target.lerp(g.target, k);
    controls.update();
    if (camera.position.distanceTo(g.pos) < 0.03 && controls.target.distanceTo(g.target) < 0.02) goal.current = null;
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.6}
      zoomSpeed={0.75}
      minDistance={2.2}
      maxDistance={36}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI * 0.46}
    />
  );
}

function Board(props: MotherboardCanvasProps) {
  const { selected, onSelect, slotsUsed, hasBattery, hasStorage, hasNetwork, fanRpm, quality, statusColors } = props;
  const tealGeo = useMemo(() => buildTraceGeometry(TEAL_PATHS), []);
  const goldGeo = useMemo(() => buildTraceGeometry(GOLD_PATHS), []);
  useEffect(() => () => {
    tealGeo.dispose();
    goldGeo.dispose();
    document.body.style.cursor = 'auto';
  }, [tealGeo, goldGeo]);
  const led = (key: ComponentKey) => statusColors[key] || LED_FALLBACK;
  const ramPopulated = Math.max(0, Math.min(2, slotsUsed || 0));
  const fanSpeed = fanRpm && fanRpm > 0 ? Math.min(11, (fanRpm / 60) * 2 * Math.PI * 0.055) : 0;
  const frame = selected ? FRAMES[selected] : undefined;
  const labels = quality === 'low' ? LABELS : LABELS;

  return (
    <>
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#3A5266', '#05080B', 0.7]} />
      <directionalLight position={[4, 9, 3]} intensity={2.0} color="#DFF3FF" />
      <pointLight position={[0, 4.5, 0]} intensity={26} distance={16} decay={2} color="#65FFB5" />
      <pointLight position={[-5, 3, -3]} intensity={20} distance={18} decay={2} color="#42D9FF" />

      {/* Mainboard base (click selects motherboard) */}
      <RoundedBox
        args={[10.6, 0.22, 7.4]}
        radius={0.12}
        smoothness={3}
        position={[0, -0.11, 0]}
        onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect('motherboard'); }}
        onPointerOver={(event) => { event.stopPropagation(); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { document.body.style.cursor = 'auto'; }}
      >
        <meshStandardMaterial color="#0A1D24" metalness={0.55} roughness={0.5} />
      </RoundedBox>
      <gridHelper args={[10.2, 28, '#1C3C44', '#11252B']} position={[0, 0.002, 0]} scale={[1, 1, 0.7]} />
      <lineSegments geometry={tealGeo}>
        <lineBasicMaterial color="#1E5A5C" transparent opacity={0.55} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={goldGeo}>
        <lineBasicMaterial color="#8A6E3C" transparent opacity={0.5} depthWrite={false} />
      </lineSegments>

      {/* Mounting screws */}
      {[[-4.95, -3.2], [4.95, -3.2], [-4.95, 3.2], [4.95, 3.2]].map(([x, z], i) => (
        <group key={i} position={[x, 0.03, z]}>
          <mesh>
            <cylinderGeometry args={[0.14, 0.14, 0.05, 20]} />
            <meshStandardMaterial color="#2B3D47" metalness={0.85} roughness={0.35} />
          </mesh>
          <mesh position={[0, 0.028, 0]}>
            <cylinderGeometry args={[0.065, 0.065, 0.03, 6]} />
            <meshStandardMaterial color="#0A1216" metalness={0.6} roughness={0.5} />
          </mesh>
        </group>
      ))}

      {/* CMOS coin cell + small capacitors */}
      <group position={[0.65, 0.03, 2.92]}>
        <mesh>
          <cylinderGeometry args={[0.27, 0.27, 0.08, 28]} />
          <meshStandardMaterial color="#8E9BA6" metalness={0.9} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.043, 0]}>
          <cylinderGeometry args={[0.2, 0.2, 0.012, 28]} />
          <meshStandardMaterial color="#5B6772" metalness={0.8} roughness={0.4} />
        </mesh>
      </group>
      {[
        [-2.62, -1.55], [-2.62, -1.2], [-2.62, -0.5], [-2.62, -0.15],
        [-0.55, -1.62], [-0.3, -1.62], [0.05, 0.4], [2.18, 0.42],
        [-2.35, 0.42], [-0.15, 2.05], [2.45, 1.9], [-2.95, 1.48],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.075, z]}>
          <cylinderGeometry args={[0.06, 0.06, 0.14, 12]} />
          <meshStandardMaterial color="#2B3C46" metalness={0.75} roughness={0.35} />
        </mesh>
      ))}

      {/* CPU package */}
      <Part compKey="cpu" onSelect={(key) => onSelect(key)} position={[CENTERS.cpu[0], 0, CENTERS.cpu[2]]}>
        <RoundedBox args={[1.95, 0.1, 1.95]} radius={0.07} smoothness={2} position={[0, 0.03, 0]}>
          <meshStandardMaterial color="#0D1B23" metalness={0.5} roughness={0.5} />
        </RoundedBox>
        <RoundedBox args={[1.36, 0.12, 1.36]} radius={0.06} smoothness={2} position={[0, 0.13, 0]}>
          <meshStandardMaterial color="#2C404B" metalness={0.9} roughness={0.28} />
        </RoundedBox>
        <RoundedBox args={[0.74, 0.035, 0.74]} radius={0.03} smoothness={2} position={[0, 0.205, 0]}>
          <meshStandardMaterial color="#10201F" metalness={0.6} roughness={0.3} emissive="#65FFB5" emissiveIntensity={selected === 'cpu' ? 0.6 : 0.2} />
        </RoundedBox>
        {[[-0.84, 0.56], [-0.6, 0.68], [-0.84, -0.56], [-0.6, -0.68], [0.84, 0.56], [0.6, 0.68], [0.84, -0.56], [0.6, -0.68]].map(([x, z], i) => (
          <mesh key={i} position={[x, 0.1, z]}>
            <boxGeometry args={[0.16, 0.045, 0.08]} />
            <meshStandardMaterial color="#3B4C55" metalness={0.6} roughness={0.4} />
          </mesh>
        ))}
        <StatusLed position={[0.89, 0.105, 0.89]} color={led('cpu')} />
      </Part>

      {/* RAM slots */}
      <Part compKey="ram" onSelect={(key) => onSelect(key)}>
        {[0.95, 1.75].map((x, index) => {
          const populated = index < ramPopulated;
          if (!populated) {
            return (
              <group key={x}>
                <RoundedBox args={[0.62, 0.03, 2.66]} radius={0.02} smoothness={2} position={[x, 0.03, -0.9]}>
                  <meshStandardMaterial color="#0A1318" metalness={0.3} roughness={0.75} />
                </RoundedBox>
                <mesh position={[x, 0.075, 0.34]}>
                  <boxGeometry args={[0.56, 0.06, 0.1]} />
                  <meshBasicMaterial color="#22323A" />
                </mesh>
                <mesh position={[x, 0.075, -2.14]}>
                  <boxGeometry args={[0.56, 0.06, 0.1]} />
                  <meshBasicMaterial color="#22323A" />
                </mesh>
                <mesh position={[x - 0.33, 0.065, -0.9]}>
                  <boxGeometry args={[0.04, 0.075, 2.2]} />
                  <meshBasicMaterial color="#1A262D" />
                </mesh>
                <mesh position={[x + 0.33, 0.065, -0.9]}>
                  <boxGeometry args={[0.04, 0.075, 2.2]} />
                  <meshBasicMaterial color="#1A262D" />
                </mesh>
              </group>
            );
          }
          return (
            <group key={x}>
              <RoundedBox args={[0.58, 0.05, 2.62]} radius={0.03} smoothness={2} position={[x, 0.07, -0.9]}>
                <meshStandardMaterial color="#0C232B" metalness={0.35} roughness={0.55} />
              </RoundedBox>
              {[-0.92, -0.34, 0.24, 0.82].map((z) => (
                <RoundedBox key={z} args={[0.42, 0.055, 0.44]} radius={0.02} smoothness={2} position={[x, 0.12, -0.9 + z]}>
                  <meshStandardMaterial color="#1C262D" metalness={0.55} roughness={0.35} />
                </RoundedBox>
              ))}
              <mesh position={[x, 0.1, 0.29]}>
                <boxGeometry args={[0.5, 0.04, 0.14]} />
                <meshStandardMaterial color="#B89658" metalness={0.85} roughness={0.3} />
              </mesh>
              <mesh position={[x, 0.1, -2.13]}>
                <boxGeometry args={[0.5, 0.03, 0.08]} />
                <meshStandardMaterial color="#1A2A31" metalness={0.3} roughness={0.6} />
              </mesh>
            </group>
          );
        })}
        <StatusLed position={[2.22, 0.07, 0.6]} color={led('ram')} />
      </Part>

      {/* GPU package */}
      <Part compKey="gpu" onSelect={(key) => onSelect(key)} position={[CENTERS.gpu[0], 0, CENTERS.gpu[2]]}>
        <RoundedBox args={[2.3, 0.1, 1.72]} radius={0.07} smoothness={2} position={[0, 0.03, 0]}>
          <meshStandardMaterial color="#0E1B23" metalness={0.5} roughness={0.5} />
        </RoundedBox>
        <RoundedBox args={[1.68, 0.06, 1.2]} radius={0.04} smoothness={2} position={[0, 0.11, 0]}>
          <meshStandardMaterial color="#1B2B33" metalness={0.7} roughness={0.35} />
        </RoundedBox>
        <RoundedBox args={[0.76, 0.05, 0.58]} radius={0.03} smoothness={2} position={[0, 0.16, 0]}>
          <meshStandardMaterial color="#112423" metalness={0.7} roughness={0.25} emissive="#65FFB5" emissiveIntensity={selected === 'gpu' ? 0.5 : 0.16} />
        </RoundedBox>
        {[[-0.62, -0.4], [0.62, -0.4], [-0.62, 0.4], [0.62, 0.4]].map(([x, z], i) => (
          <RoundedBox key={i} args={[0.38, 0.05, 0.3]} radius={0.02} smoothness={2} position={[x, 0.125, z]}>
            <meshStandardMaterial color="#1B262C" metalness={0.5} roughness={0.4} />
          </RoundedBox>
        ))}
        <StatusLed position={[1.0, 0.1, 0.74]} color={led('gpu')} />
      </Part>

      {/* Storage module (M.2 style) */}
      <Part compKey="storage" onSelect={(key) => onSelect(key)} position={[CENTERS.storage[0], 0, CENTERS.storage[2]]}>
        {hasStorage ? (
          <>
            <RoundedBox args={[0.86, 0.06, 2.75]} radius={0.04} smoothness={2} position={[0, 0.08, 0]}>
              <meshStandardMaterial color="#0C232B" metalness={0.4} roughness={0.5} />
            </RoundedBox>
            <mesh position={[0, 0.115, -1.25]}>
              <boxGeometry args={[0.8, 0.05, 0.16]} />
              <meshStandardMaterial color="#B89658" metalness={0.85} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.12, -1.13]}>
              <boxGeometry args={[0.14, 0.035, 0.08]} />
              <meshBasicMaterial color="#0A1115" />
            </mesh>
            <RoundedBox args={[0.5, 0.055, 0.5]} radius={0.02} smoothness={2} position={[0, 0.14, -0.55]}>
              <meshStandardMaterial color="#1B262D" metalness={0.55} roughness={0.35} />
            </RoundedBox>
            {[0.12, 0.82].map((z) => (
              <RoundedBox key={z} args={[0.56, 0.055, 0.6]} radius={0.02} smoothness={2} position={[0, 0.14, z]}>
                <meshStandardMaterial color="#161F25" metalness={0.5} roughness={0.4} />
              </RoundedBox>
            ))}
            <mesh position={[0.4, 0.12, 0]}>
              <boxGeometry args={[0.025, 0.02, 2.25]} />
              <meshBasicMaterial color="#65FFB5" transparent opacity={0.55} />
            </mesh>
            <StatusLed position={[0.44, 0.12, 1.3]} color={led('storage')} />
          </>
        ) : (
          <>
            <RoundedBox args={[0.9, 0.03, 2.8]} radius={0.03} smoothness={2} position={[0, 0.04, 0]}>
              <meshStandardMaterial color="#0A1217" metalness={0.3} roughness={0.75} />
            </RoundedBox>
            <StatusLed position={[0.44, 0.08, 1.3]} color={led('storage')} />
          </>
        )}
      </Part>

      {/* Battery pack */}
      <Part compKey="battery" onSelect={(key) => onSelect(key)} position={[CENTERS.battery[0], 0, CENTERS.battery[2]]}>
        {hasBattery ? (
          <>
            <RoundedBox args={[2.1, 0.26, 2.55]} radius={0.12} smoothness={3} position={[0, 0.16, 0]}>
              <meshStandardMaterial color="#1C2A30" metalness={0.35} roughness={0.65} />
            </RoundedBox>
            <RoundedBox args={[1.86, 0.06, 2.3]} radius={0.06} smoothness={2} position={[0, 0.31, 0]}>
              <meshStandardMaterial color="#0E1A20" metalness={0.3} roughness={0.6} />
            </RoundedBox>
            {[-0.58, 0, 0.58].map((x) => (
              <group key={x}>
                <RoundedBox args={[0.46, 0.05, 2.06]} radius={0.04} smoothness={2} position={[x, 0.35, 0]}>
                  <meshStandardMaterial color="#17262D" metalness={0.35} roughness={0.55} />
                </RoundedBox>
                <mesh position={[x, 0.38, -1.02]}>
                  <boxGeometry args={[0.3, 0.015, 0.055]} />
                  <meshBasicMaterial color="#FFB547" transparent opacity={0.5} />
                </mesh>
              </group>
            ))}
            <mesh position={[0.62, 0.26, -1.38]}>
              <boxGeometry args={[0.46, 0.12, 0.22]} />
              <meshStandardMaterial color="#111A1F" metalness={0.4} roughness={0.5} />
            </mesh>
            <mesh position={[0.62, 0.33, -1.38]}>
              <boxGeometry args={[0.36, 0.02, 0.08]} />
              <meshStandardMaterial color="#B89658" metalness={0.85} roughness={0.3} />
            </mesh>
            <StatusLed position={[0.9, 0.33, 1.1]} color={led('battery')} />
          </>
        ) : (
          <>
            <RoundedBox args={[2.1, 0.05, 2.55]} radius={0.06} smoothness={2} position={[0, 0.045, 0]}>
              <meshStandardMaterial color="#0A1217" metalness={0.3} roughness={0.8} />
            </RoundedBox>
            <StatusLed position={[0.9, 0.1, 1.1]} color={led('battery')} />
          </>
        )}
      </Part>

      {/* Network card */}
      <Part compKey="network" onSelect={(key) => onSelect(key)} position={[CENTERS.network[0], 0, CENTERS.network[2]]}>
        {hasNetwork ? (
          <>
            <RoundedBox args={[0.8, 0.05, 1.15]} radius={0.03} smoothness={2} position={[0, 0.07, 0]}>
              <meshStandardMaterial color="#0C2129" metalness={0.4} roughness={0.5} />
            </RoundedBox>
            <RoundedBox args={[0.48, 0.05, 0.42]} radius={0.02} smoothness={2} position={[0, 0.115, 0]}>
              <meshStandardMaterial color="#1A252B" metalness={0.55} roughness={0.4} />
            </RoundedBox>
            {[-0.27, 0.27].map((x) => (
              <mesh key={x} position={[x, 0.12, -0.42]}>
                <cylinderGeometry args={[0.055, 0.055, 0.08, 14]} />
                <meshStandardMaterial color="#B89658" metalness={0.85} roughness={0.3} />
              </mesh>
            ))}
            <StatusLed position={[0.3, 0.1, 0.48]} color={led('network')} />
          </>
        ) : (
          <>
            <RoundedBox args={[0.84, 0.03, 1.2]} radius={0.03} smoothness={2} position={[0, 0.045, 0]}>
              <meshStandardMaterial color="#0A1217" metalness={0.3} roughness={0.8} />
            </RoundedBox>
            <StatusLed position={[0.3, 0.09, 0.48]} color={led('network')} />
          </>
        )}
      </Part>

      {/* Cooling: fans + heatpipes */}
      <Part compKey="cooling" onSelect={(key) => onSelect(key)}>
        <Fan center={[-3.55, 0.02, -2.35]} radius={1.0} selected={selected === 'cooling'} speed={fanSpeed} />
        <Fan center={[3.4, 0.02, -2.35]} radius={0.95} selected={selected === 'cooling'} speed={fanSpeed} />
        <Heatpipes selected={selected === 'cooling'} />
        <StatusLed position={[-0.45, 0.07, -2.95]} color={led('cooling')} />
      </Part>

      {frame ? <SelectionFrame w={frame.w} d={frame.d} x={frame.x} z={frame.z} y={frame.y} /> : null}

      {labels.map((label) => {
        const meta = COMPONENT_META[label.key];
        const active = selected === label.key;
        return (
          <Html key={label.key} position={label.pos} center zIndexRange={[12, 0]} className="explorer-label">
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); onSelect(label.key); }}
              onPointerDown={(event) => event.stopPropagation()}
              className={`flex select-none items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-[3px] font-mono text-[8.5px] uppercase tracking-[0.14em] backdrop-blur-md transition-colors ${
                active ? 'border-accent/55 bg-[#0a1512]/92 text-ink' : 'border-white/10 bg-[#070c11]/78 text-ink/65 hover:border-white/25 hover:text-ink'
              }`}
              aria-label={`Select ${meta.label}`}
              aria-pressed={active}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: led(label.key), opacity: active ? 1 : 0.8 }} />
              {meta.short}
            </button>
          </Html>
        );
      })}
    </>
  );
}

export default function MotherboardCanvas(props: MotherboardCanvasProps) {
  const quality = props.quality;
  const dpr: number | [number, number] = quality === 'low' ? 1 : quality === 'medium' ? [1, 1.4] : [1, 1.75];
  return (
    <Canvas
      dpr={dpr}
      camera={{ position: [0, 6.3, 6.9], fov: 36, near: 0.1, far: 90 }}
      gl={{ antialias: quality !== 'low', alpha: false, powerPreference: 'high-performance' }}
      performance={{ min: 0.5 }}
      onPointerMissed={() => props.onSelect(null)}
    >
      <color attach="background" args={['#06090D']} />
      <Suspense fallback={null}>
        <Board {...props} />
      </Suspense>
      <ExplorerControls selected={props.selected} resetSignal={props.resetSignal} />
    </Canvas>
  );
}
