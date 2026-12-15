import type { HistoryPoint } from '../types';

export const num = (value: any): number | null => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export function clamp(value: number, low = 0, high = 100): number {
  return Math.max(low, Math.min(high, value));
}

export function fmtNumber(value: any, digits = 1, fallback = 'Unavailable'): string {
  const n = num(value);
  if (n === null) return fallback;
  return n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtPercent(value: any, digits = 0, fallback = 'Unavailable'): string {
  const n = num(value);
  if (n === null) return fallback;
  return `${n.toFixed(digits)}%`;
}

export function fmtBytes(value: any, digits = 1, fallback = 'Unavailable'): string {
  const n = num(value);
  if (n === null) return fallback;
  if (n === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = Math.abs(n);
  let idx = 0;
  while (size >= 1024 && idx < units.length - 1) {
    size /= 1024;
    idx += 1;
  }
  const sign = n < 0 ? '-' : '';
  return `${sign}${idx === 0 ? Math.round(size) : size.toFixed(digits)} ${units[idx]}`;
}

export function fmtStoredBytes(value: any, digits = 1): string {
  return fmtBytes(value, digits, '—');
}

export function fmtRate(value: any, fallback = 'Unavailable'): string {
  const n = num(value);
  if (n === null) return fallback;
  return `${fmtBytes(n, 1, '0 B')}/s`;
}

export function fmtLinkSpeed(bps: any, fallback = 'Not reported'): string {
  const n = num(bps);
  if (n === null || n <= 0) return fallback;
  if (n >= 1e9) return `${(n / 1e9).toFixed(n % 1e9 === 0 ? 0 : 1)} Gbps`;
  return `${(n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 1)} Mbps`;
}

export function fmtMhz(mhz: any, fallback = 'Unavailable'): string {
  const n = num(mhz);
  if (n === null) return fallback;
  return n >= 1000 ? `${(n / 1000).toFixed(2)} GHz` : `${n.toFixed(0)} MHz`;
}

export function fmtTemp(value: any, fallback = 'Unavailable'): string {
  const n = num(value);
  if (n === null) return fallback;
  return `${n.toFixed(1)} °C`;
}

export function fmtUptime(seconds: any): string {
  const n = num(seconds);
  if (n === null) return 'Unavailable';
  const total = Math.max(0, Math.floor(n));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function toDate(value: any): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fmtTime(value: any): string {
  const d = toDate(value);
  if (!d) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function fmtTimeShort(value: any): string {
  const d = toDate(value);
  if (!d) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function fmtDateTime(value: any): string {
  const d = toDate(value);
  if (!d) return 'Unavailable';
  return d.toLocaleString([], { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function relativeTime(value: any): string {
  const d = toDate(value);
  if (!d) return '—';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 5) return 'just now';
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function shortPath(path: string | null | undefined, max = 46): string {
  if (!path) return '—';
  if (path.length <= max) return path;
  return `${path.slice(0, 14)}…${path.slice(-(max - 15))}`;
}

export function initials(name: string): string {
  const cleaned = (name || '?').replace(/[^a-zA-Z0-9 ]/g, ' ').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function titleCase(value: string): string {
  return value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function buildHistoryPoint(telemetry: any): HistoryPoint {
  return {
    ts: num(telemetry?.ts) ?? Date.now() / 1000,
    cpu: num(telemetry?.cpu?.usage_percent),
    ram: num(telemetry?.memory?.percent),
    gpu: num(telemetry?.gpu?.utilization_percent),
    disk_read: num(telemetry?.disk_io?.read_bps),
    disk_write: num(telemetry?.disk_io?.write_bps),
    net_down: num(telemetry?.network?.download_bps),
    net_up: num(telemetry?.network?.upload_bps),
    cpu_temp: num(telemetry?.cpu?.temperature_c),
    gpu_temp: num(telemetry?.temperatures?.gpu_c),
    cpu_freq: num(telemetry?.cpu?.frequency_mhz),
  };
}
