/**
 * LAN link to the ESP32 storage chamber (Sensor/main.cpp).
 *
 * The firmware exposes one WebSocket endpoint, ws://<host>:81/ws. It pushes a
 * JSON status frame on connect, whenever something changes, and every
 * STATUS_MS, and accepts short text commands:
 *
 *   mode:auto|cool|heat|off    set:13.0    door:open|close    ack
 *
 * This is a tiny external store, read from React with useSyncExternalStore, so
 * a single socket is shared by every hook and survives re-renders.
 */

export type ChamberMode = 'auto' | 'cool' | 'heat' | 'off';
export type ChamberPeltier = 'cool' | 'heat' | 'off';

/** Shape of the JSON frame pushed by the firmware. */
export type ChamberStatus = {
  T: number | null;
  RH: number | null;
  set: number;
  peltier: ChamberPeltier;
  fans: boolean;
  door: 'open' | 'closed';
  mode: ChamberMode;
  doing: string;
  fault?: boolean;
  over?: boolean;
  under?: boolean;
  ip?: string;
};

export type ChamberSnapshot = {
  connected: boolean;
  status: ChamberStatus | null;
  message: string;
  host: string;
};

/** mDNS name the firmware announces; the IP also works if mDNS is blocked. */
export const DEFAULT_HOST = 'group89.local';
const PORT = 81;
const MAX_RETRY_MS = 15000;

let snapshot: ChamberSnapshot = {
  connected: false,
  status: null,
  message: 'Not connected',
  host: DEFAULT_HOST,
};

const listeners = new Set<() => void>();
let socket: WebSocket | null = null;
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let stopped = true;

export function getSnapshot(): ChamberSnapshot {
  return snapshot;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function update(patch: Partial<ChamberSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

/** Start (or restart) the link to the chamber. */
export function connect(host: string = snapshot.host) {
  stopped = false;
  retry = 0;
  clearRetry();
  detach();
  update({ host, connected: false, message: 'Connecting…' });
  open(host);
}

export function disconnect() {
  stopped = true;
  clearRetry();
  detach();
  update({ connected: false, message: 'Not connected' });
}

function detach() {
  if (!socket) return;
  socket.onopen = null;
  socket.onmessage = null;
  socket.onerror = null;
  socket.onclose = null;
  socket.close();
  socket = null;
}

function clearRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function open(host: string) {
  const next = new WebSocket(`ws://${host}:${PORT}/ws`);
  socket = next;

  next.onopen = () => {
    if (socket !== next) return;
    retry = 0;
    update({ connected: true, message: 'Connected' });
  };

  next.onmessage = (event) => {
    if (socket !== next) return;
    try {
      update({ status: JSON.parse(String(event.data)) as ChamberStatus });
    } catch {
      update({ message: 'Unreadable status frame' });
    }
  };

  // React Native fires onerror and then onclose, so the retry lives in onclose.
  next.onerror = () => {};

  next.onclose = () => {
    if (socket !== next) return;
    socket = null;
    update({ connected: false, message: 'Reconnecting…' });
    scheduleRetry(host);
  };
}

function scheduleRetry(host: string) {
  if (stopped || retryTimer) return;
  const delay = Math.min(1000 * 2 ** retry, MAX_RETRY_MS);
  retry += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    open(host);
  }, delay);
}

/** Send one command. Returns false when the socket is not open. */
export function send(command: string): boolean {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(command);
    return true;
  }
  update({ message: 'Not connected — the change was not sent' });
  return false;
}
