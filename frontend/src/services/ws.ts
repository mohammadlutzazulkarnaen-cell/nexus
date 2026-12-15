import { useNexusStore } from '../stores/useNexusStore';

let socket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let attempts = 0;
let started = false;
let openedOnce = false;

function scheduleReconnect() {
  if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
  const delay = Math.min(1000 * Math.pow(1.55, attempts), 6000);
  attempts += 1;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect() {
  const store = useNexusStore.getState();
  store.setWsStatus('connecting');
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${protocol}://${window.location.host}/ws`;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    store.setWsStatus('disconnected');
    scheduleReconnect();
    return;
  }
  socket = ws;
  ws.onopen = () => {
    attempts = 0;
    useNexusStore.getState().setWsStatus('connected');
    if (openedOnce) {
      // Fresh data after a reconnect: telemetry may have advanced while disconnected.
      void useNexusStore.getState().bootstrap(true);
    }
    openedOnce = true;
  };
  ws.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      useNexusStore.getState().applyMessage(message);
    } catch {
      // Ignore malformed messages.
    }
  };
  ws.onerror = () => {
    try { ws.close(); } catch { /* ignore */ }
  };
  ws.onclose = () => {
    if (socket === ws) socket = null;
    useNexusStore.getState().setWsStatus('disconnected');
    scheduleReconnect();
  };
}

export function startSocket() {
  if (started) return;
  started = true;
  connect();
}

export function stopSocket() {
  started = false;
  openedOnce = false;
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket) {
    try { socket.close(); } catch { /* ignore */ }
    socket = null;
  }
}
