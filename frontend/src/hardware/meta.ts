import type { ComponentKey } from '../types';

export const COMPONENT_ORDER: ComponentKey[] = ['cpu', 'ram', 'gpu', 'storage', 'battery', 'cooling', 'motherboard', 'network'];

export const COMPONENT_META: Record<ComponentKey, { label: string; short: string; color: string; tagline: string }> = {
  cpu: { label: 'Processor', short: 'CPU', color: '#65FFB5', tagline: 'Compute engine' },
  ram: { label: 'Memory', short: 'RAM', color: '#42D9FF', tagline: 'Working memory' },
  gpu: { label: 'Graphics', short: 'GPU', color: '#A78BFA', tagline: 'Visual compute' },
  storage: { label: 'Storage', short: 'SSD', color: '#65FFB5', tagline: 'Data persistence' },
  battery: { label: 'Battery', short: 'BAT', color: '#FFB547', tagline: 'Energy cell' },
  cooling: { label: 'Cooling System', short: 'THERMAL', color: '#42D9FF', tagline: 'Thermal control' },
  motherboard: { label: 'Motherboard', short: 'BOARD', color: '#8B98A9', tagline: 'System platform' },
  network: { label: 'Network Adapter', short: 'NET', color: '#42D9FF', tagline: 'Connectivity' },
};
