import { create } from 'zustand';
import { ApiError, api, errorMessage, setAccessKey } from '../services/api';
import type {
  AlertItem, AppItem, BackendStatus, ComponentKey, HistoryPoint, LogEntry, RecentItem, Settings, Shortcut, Toast, ToastKind,
} from '../types';
import { buildHistoryPoint } from '../utils/format';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'nexus',
  quality: 'high',
  animation_intensity: 'medium',
  refresh_rate_ms: 1000,
  notifications: true,
  notifications_critical_only: false,
  auto_connect: true,
  performance_mode: false,
  workload_profile: 'balanced',
  report_owner: '',
  history_retention_points: 3600,
};

interface NexusState {
  ready: boolean;
  bootError: string | null;
  needKey: boolean;
  publicMode: boolean;
  readOnly: boolean;
  submitAccessKey: (key: string) => Promise<boolean>;
  wsStatus: 'connecting' | 'connected' | 'disconnected';
  status: BackendStatus;
  settings: Settings;
  options: any | null;
  inventory: any | null;
  telemetry: any | null;
  analysis: any | null;
  history: HistoryPoint[];
  logs: LogEntry[];
  alerts: AlertItem[];
  shortcuts: Shortcut[];
  favorites: string[];
  recent: RecentItem[];
  apps: AppItem[];
  appsLoaded: boolean;
  appsLoading: boolean;
  appsError: string | null;
  selectedComponent: ComponentKey | null;
  toasts: Toast[];
  bootstrap: (silent?: boolean) => Promise<void>;
  applyMessage: (message: any) => void;
  setWsStatus: (status: 'connecting' | 'connected' | 'disconnected') => void;
  pushToast: (toast: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
  setSelectedComponent: (key: ComponentKey | null) => void;
  updateSettings: (patch: Partial<Settings>) => Promise<boolean>;
  refreshHardware: () => Promise<void>;
  reconnectAgent: () => Promise<void>;
  loadApps: (force?: boolean) => Promise<void>;
  loadLauncher: () => Promise<void>;
  toggleFavorite: (appId: string) => Promise<void>;
  refreshAlerts: () => Promise<void>;
}

let toastSeq = 1;
let booted = false;
const toastTimers = new Map<number, number>();

function browserNotify(kind: ToastKind, title: string, message: string, settings: Settings) {
  if (!settings.notifications) return;
  if (settings.notifications_critical_only && kind !== 'critical') return;
  if (kind !== 'critical' && kind !== 'warning') return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(`NEXUS — ${title}`, { body: message, tag: `nexus-${title}`, icon: '/favicon.svg' });
  } catch {
    // Browser notifications are optional; the in-app toast still appears.
  }
}

export const useNexusStore = create<NexusState>((set, get) => ({
  ready: false,
  bootError: null,
  needKey: false,
  publicMode: false,
  readOnly: false,
  wsStatus: 'connecting',
  status: { agent_connected: false, agent_url: 'ws://127.0.0.1:8765/ws' },
  settings: { ...DEFAULT_SETTINGS },
  options: null,
  inventory: null,
  telemetry: null,
  analysis: null,
  history: [],
  logs: [],
  alerts: [],
  shortcuts: [],
  favorites: [],
  recent: [],
  apps: [],
  appsLoaded: false,
  appsLoading: false,
  appsError: null,
  selectedComponent: null,
  toasts: [],

  bootstrap: async (silent = false) => {
    try {
      const info = await api<{ public: boolean; read_only: boolean }>('/public-info');
      set({ publicMode: !!info?.public, readOnly: !!info?.read_only });
    } catch {
      // Older backend without the public info endpoint: stay in local mode.
    }
    try {
      const data = await api<any>('/bootstrap');
      booted = true;
      set((state) => {
        const status = { ...state.status, ...(data.status || {}) };
        return {
          ready: true,
          needKey: false,
          bootError: null,
          settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
          options: data.options || null,
          status,
          inventory: data.inventory ?? null,
          telemetry: data.telemetry ?? null,
          analysis: data.analysis ?? null,
          history: Array.isArray(data.history) ? (data.history as HistoryPoint[]) : [],
          logs: Array.isArray(data.logs) ? (data.logs as LogEntry[]) : [],
          alerts: Array.isArray(data.alerts) ? (data.alerts as AlertItem[]) : [],
          shortcuts: Array.isArray(data.shortcuts) ? (data.shortcuts as Shortcut[]) : [],
          favorites: Array.isArray(data.launcher?.launcher_favorites) ? data.launcher.launcher_favorites : [],
          recent: Array.isArray(data.launcher?.launcher_recent) ? data.launcher.launcher_recent : [],
        };
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        set({ ready: true, needKey: true, bootError: null });
        return;
      }
      const message = errorMessage(error);
      if (silent) {
        get().pushToast({ kind: 'error', title: 'Backend unavailable', message: 'NEXUS could not refresh data from the local backend.' });
      } else {
        set({ ready: true, bootError: message });
      }
    }
  },

  submitAccessKey: async (key) => {
    setAccessKey(key.trim());
    await get().bootstrap();
    const state = get();
    if (state.ready && !state.needKey && !state.bootError) return true;
    return false;
  },

  applyMessage: (message: any) => {
    if (!message || typeof message !== 'object') return;
    const { type, data } = message;
    if (type === 'telemetry' && data) {
      set((state) => {
        const point = buildHistoryPoint(data);
        const last = state.history[state.history.length - 1];
        let history: HistoryPoint[];
        if (last && point.ts <= last.ts) {
          history = [...state.history.slice(0, -1), point];
        } else {
          history = [...state.history, point];
        }
        if (history.length > 240) history = history.slice(-240);
        return { telemetry: data, history };
      });
    } else if (type === 'analysis' && data) {
      set({ analysis: data });
    } else if (type === 'hardware' && data) {
      set({ inventory: data });
    } else if (type === 'status' && data) {
      const previous = get().status;
      set((state) => ({ status: { ...state.status, ...data } }));
      if (data.agent_connected && !previous.agent_connected && booted) {
        void get().bootstrap(true);
      }
    } else if (type === 'settings' && data) {
      set({ settings: { ...DEFAULT_SETTINGS, ...data } });
    } else if (type === 'log' && data) {
      set((state) => {
        if (state.logs.some((l) => l.id === data.id)) return state;
        return { logs: [data as LogEntry, ...state.logs].slice(0, 300) };
      });
    } else if (type === 'logs' && Array.isArray(data)) {
      set({ logs: data as LogEntry[] });
    } else if (type === 'alerts' && Array.isArray(data)) {
      set({ alerts: data as AlertItem[] });
    } else if (type === 'toast' && data) {
      const kind = (data.kind || 'info') as ToastKind;
      get().pushToast({ kind, title: data.title || 'NEXUS', message: data.message });
      browserNotify(kind, data.title || 'NEXUS', data.message || '', get().settings);
    } else if (type === 'data_cleared') {
      set({ history: data?.scope === 'history' || data?.scope === 'all' ? [] : get().history });
      void get().bootstrap(true);
    }
  },

  setWsStatus: (status) => set({ wsStatus: status }),

  pushToast: (toast) => {
    const id = toastSeq++;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { ...toast, id }] }));
    const timer = window.setTimeout(() => get().dismissToast(id), toast.kind === 'critical' ? 9000 : 6500);
    toastTimers.set(id, timer);
  },

  dismissToast: (id) => {
    const timer = toastTimers.get(id);
    if (timer) window.clearTimeout(timer);
    toastTimers.delete(id);
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  setSelectedComponent: (key) => set({ selectedComponent: key }),

  updateSettings: async (patch) => {
    try {
      const result = await api<{ ok: boolean; settings: Settings }>('/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      set({ settings: { ...DEFAULT_SETTINGS, ...result.settings } });
      return true;
    } catch (error) {
      get().pushToast({ kind: 'error', title: 'Settings not saved', message: errorMessage(error) });
      return false;
    }
  },

  refreshHardware: async () => {
    try {
      const result = await api<any>('/hardware/refresh', { method: 'POST', body: '{}' });
      if (result.inventory) set({ inventory: result.inventory });
      if (result.analysis) set({ analysis: result.analysis });
      get().pushToast({ kind: 'success', title: 'Hardware detection refreshed', message: 'Hardware inventory and analysis were updated from this computer.' });
    } catch (error) {
      get().pushToast({ kind: 'error', title: 'Hardware refresh failed', message: errorMessage(error) });
    }
  },

  reconnectAgent: async () => {
    try {
      const result = await api<{ message: string }>('/agent/reconnect', { method: 'POST', body: '{}' });
      get().pushToast({ kind: 'info', title: 'Reconnect requested', message: result.message });
      window.setTimeout(() => { void get().bootstrap(true); }, 2500);
    } catch (error) {
      get().pushToast({ kind: 'error', title: 'Reconnect failed', message: errorMessage(error) });
    }
  },

  loadApps: async (force = false) => {
    const state = get();
    if (state.appsLoading) return;
    if (state.appsLoaded && !force) return;
    set({ appsLoading: true, appsError: null });
    try {
      const result = await api<{ apps: AppItem[] }>('/apps');
      set({ apps: Array.isArray(result.apps) ? result.apps : [], appsLoaded: true, appsLoading: false, appsError: null });
    } catch (error) {
      set({ appsLoading: false, appsError: errorMessage(error) });
    }
  },

  loadLauncher: async () => {
    try {
      const result = await api<{ shortcuts: Shortcut[]; favorites: string[]; recent: RecentItem[] }>('/launcher');
      set({
        shortcuts: Array.isArray(result.shortcuts) ? result.shortcuts : [],
        favorites: Array.isArray(result.favorites) ? result.favorites : [],
        recent: Array.isArray(result.recent) ? result.recent : [],
      });
    } catch (error) {
      get().pushToast({ kind: 'error', title: 'Launcher data unavailable', message: errorMessage(error) });
    }
  },

  toggleFavorite: async (appId) => {
    const state = get();
    const exists = state.favorites.includes(appId);
    if (!exists && state.favorites.length >= 80) {
      get().pushToast({ kind: 'warning', title: 'Favorites limit reached', message: 'Remove a favorite before adding another.' });
      return;
    }
    const next = exists ? state.favorites.filter((id) => id !== appId) : [...state.favorites, appId];
    set({ favorites: next });
    try {
      await api('/launcher/favorites', { method: 'PUT', body: JSON.stringify({ favorites: next }) });
    } catch (error) {
      set({ favorites: state.favorites });
      get().pushToast({ kind: 'error', title: 'Favorite not saved', message: errorMessage(error) });
    }
  },

  refreshAlerts: async () => {
    try {
      const result = await api<{ alerts: AlertItem[] }>('/alerts?include_resolved=true&limit=150');
      set({ alerts: Array.isArray(result.alerts) ? result.alerts : [] });
    } catch {
      // Keep the previous alerts; live WS updates may still arrive.
    }
  },
}));
