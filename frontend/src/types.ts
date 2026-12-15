export type ComponentKey = 'cpu' | 'ram' | 'gpu' | 'storage' | 'battery' | 'motherboard' | 'cooling' | 'network';

export type ToastKind = 'success' | 'error' | 'info' | 'warning' | 'critical';

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

export interface Settings {
  theme: 'nexus' | 'midnight' | 'contrast';
  quality: 'high' | 'medium' | 'low';
  animation_intensity: 'low' | 'medium' | 'high';
  refresh_rate_ms: 500 | 1000 | 2000 | 5000;
  notifications: boolean;
  notifications_critical_only: boolean;
  auto_connect: boolean;
  performance_mode: boolean;
  workload_profile: 'relaxed' | 'balanced' | 'strict';
  report_owner: string;
  history_retention_points: number;
}

export interface BackendStatus {
  agent_connected: boolean;
  agent_url: string;
  agent_hostname?: string | null;
  agent_version?: string | null;
  connected_at?: number | null;
  last_seen?: number | null;
  last_telemetry_at?: number | null;
  last_error?: string | null;
  backend_version?: string;
  frontend_clients?: number;
}

export interface HistoryPoint {
  ts: number;
  cpu: number | null;
  ram: number | null;
  gpu: number | null;
  disk_read: number | null;
  disk_write: number | null;
  net_down: number | null;
  net_up: number | null;
  cpu_temp: number | null;
  gpu_temp: number | null;
  cpu_freq: number | null;
}

export interface LogEntry {
  id: number;
  ts: number;
  iso: string;
  category: string;
  severity: string;
  message: string;
  details?: any;
}

export interface AlertItem {
  id: number;
  key: string;
  severity: string;
  category?: string;
  title: string;
  message: string;
  evidence: string[];
  recommendation?: string;
  first_seen: number;
  last_seen: number;
  resolved_at?: number | null;
  active: boolean;
}

export interface Shortcut {
  id: number;
  name: string;
  target: string;
  args: string;
  created_at: number;
}

export interface AppItem {
  id: string;
  name: string;
  target?: string;
  source?: string;
  favorite?: boolean;
}

export interface RecentItem {
  key: string;
  name: string;
  source: string;
  launched_at: number;
  app_id?: string;
  shortcut_id?: number;
}

export type PageId =
  | 'overview' | 'hardware' | 'analysis' | 'compare' | 'report'
  | 'cpu' | 'memory' | 'gpu' | 'storage' | 'network'
  | 'processes' | 'control' | 'launcher' | 'intelligence' | 'logs' | 'settings';
