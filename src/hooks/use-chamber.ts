import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import {
  ChamberMode,
  ChamberSnapshot,
  getSnapshot,
  send,
  subscribe,
} from '@/lib/chamber-socket';

/** Live connection snapshot straight from the socket store. */
export function useChamberSocket(): ChamberSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Connection state + the last status frame + the commands the dashboard sends.
 * Every setter is a no-op when the socket is down (send() reports it).
 */
export function useDevice() {
  const snapshot = useChamberSocket();

  const setMode = useCallback((mode: ChamberMode) => {
    send(`mode:${mode}`);
  }, []);

  const openDoor = useCallback(() => {
    send('door:open');
  }, []);

  const closeDoor = useCallback(() => {
    send('door:close');
  }, []);

  const toggleDoor = useCallback(() => {
    send(snapshot.status?.door === 'open' ? 'door:close' : 'door:open');
  }, [snapshot.status?.door]);

  // Clears the firmware's over/under/fault latches so the alert card dismisses.
  const acknowledge = useCallback(() => {
    send('ack');
  }, []);

  return { ...snapshot, setMode, openDoor, closeDoor, toggleDoor, acknowledge };
}

const SETTLE_MS = 250;

/**
 * The dial needs instant feedback while dragging but the firmware should only
 * see the settled value, so a change is applied optimistically and the command
 * is sent once the user stops moving. The device stays the source of truth:
 * once it reports the requested setpoint, the optimistic value is dropped.
 */
export function useSetpoint() {
  const { status } = useChamberSocket();
  const [pending, setPending] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const change = useCallback((temp: number) => {
    setPending(temp);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      send(`set:${temp}`);
    }, SETTLE_MS);
  }, []);

  useEffect(() => {
    if (pending !== null && !timer.current && status && Math.abs(status.set - pending) < 0.05) {
      setPending(null);
    }
  }, [pending, status]);

  return { temp: pending ?? status?.set ?? 24, change };
}

export type PresetCard = {
  id: string;
  emoji: string;
  name: string;
  note: string;
  temp: number;
  humidity: number;
};

const PRESET_LIST: PresetCard[] = [
  { id: 'salad', emoji: '🥗', name: 'Salad', note: 'Active batch setpoint', temp: 10, humidity: 92 },
  { id: 'potato', emoji: '🥔', name: 'Potato', note: 'Active batch setpoint', temp: 13, humidity: 88 },
  { id: 'carrot', emoji: '🥕', name: 'Carrot', note: 'High-humidity cold storage', temp: 18, humidity: 64 },
  { id: 'tomato', emoji: '🍅', name: 'Tomato', note: 'Ripening hold', temp: 12, humidity: 90 },
  { id: 'banana', emoji: '🍌', name: 'Banana', note: 'Controlled ripening', temp: 14, humidity: 90 },
  { id: 'cucumber', emoji: '🥒', name: 'Cucumber', note: 'High-humidity cold storage', temp: 11, humidity: 95 },
  { id: 'avocado', emoji: '🥑', name: 'Avocado', note: 'Active batch setpoint', temp: 12, humidity: 85 },
  { id: 'mango', emoji: '🥭', name: 'Mango', note: 'Active batch setpoint', temp: 13, humidity: 88 },
];

/**
 * Product presets. Selecting one moves the chamber setpoint, and the active
 * card is derived from what the chamber actually reports rather than from the
 * last tap, so the UI cannot drift out of sync with the hardware.
 *
 * `change` is the setpoint setter from useSetpoint; passing it in (instead of
 * calling useSetpoint here) keeps a single optimistic value on the screen.
 */
export function usePresetCards(change: (temp: number) => void) {
  const { status } = useChamberSocket();

  const activeId = useMemo(
    () => (status ? (PRESET_LIST.find((p) => Math.abs(p.temp - status.set) < 0.05)?.id ?? null) : null),
    [status],
  );

  const select = useCallback(
    (id: string) => {
      const preset = PRESET_LIST.find((p) => p.id === id);
      if (preset) change(preset.temp);
    },
    [change],
  );

  return { presets: PRESET_LIST, activeId, select };
}
