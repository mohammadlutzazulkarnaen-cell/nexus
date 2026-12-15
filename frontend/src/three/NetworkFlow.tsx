import { Canvas } from '@react-three/fiber';
import { NetworkStreams, type ReactorMetrics } from './reactorParts';

export default function NetworkFlow({
  downBps, upBps, live, quality, intensity,
}: {
  downBps: number;
  upBps: number;
  live: boolean;
  quality: 'high' | 'medium' | 'low';
  intensity: number;
}) {
  const metrics: ReactorMetrics = {
    live,
    cpu: 0,
    ram: 0,
    gpu: 0,
    gpuAvailable: false,
    drives: [],
    downBps,
    upBps,
    maxTemp: null,
    heat: 0,
    quality,
    intensity,
  };
  const dpr: number | [number, number] = quality === 'low' ? 1 : quality === 'medium' ? [1, 1.4] : [1, 1.6];
  return (
    <Canvas
      dpr={dpr}
      camera={{ position: [0, 0.35, 8.2], fov: 44, near: 0.1, far: 40 }}
      gl={{ antialias: quality !== 'low', alpha: false, powerPreference: 'high-performance' }}
      performance={{ min: 0.5 }}
    >
      <color attach="background" args={['#06090D']} />
      <ambientLight intensity={0.5} />
      <group>
        <mesh>
          <icosahedronGeometry args={[0.9, 1]} />
          <meshBasicMaterial color="#65FFB5" wireframe transparent opacity={live ? 0.22 : 0.08} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.55, 0.008, 6, 72]} />
          <meshBasicMaterial color="#42D9FF" transparent opacity={live ? 0.3 : 0.1} />
        </mesh>
        <mesh rotation={[0.55, 0.3, 0.2]}>
          <torusGeometry args={[2.15, 0.006, 6, 72]} />
          <meshBasicMaterial color="#65FFB5" transparent opacity={live ? 0.18 : 0.06} />
        </mesh>
        <mesh rotation={[-0.4, 0.8, 0.5]}>
          <torusGeometry args={[2.7, 0.005, 6, 72]} />
          <meshBasicMaterial color="#42D9FF" transparent opacity={live ? 0.12 : 0.04} />
        </mesh>
      </group>
      <NetworkStreams metrics={metrics} />
    </Canvas>
  );
}
