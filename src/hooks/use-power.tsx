import { createContext, ReactNode, useCallback, useContext } from 'react';

import { useDevice } from '@/hooks/use-chamber';

type PowerContextValue = {
  on: boolean;
  togglePower: () => void;
};

const PowerContext = createContext<PowerContextValue | null>(null);

// The FAB is the chamber's master switch: it maps onto the firmware modes
// AUTO (running) and OFF, so the phone and the hardware never disagree.
export function PowerProvider({ children }: { children: ReactNode }) {
  const { status, setMode } = useDevice();
  const on = status?.mode !== 'off';
  const togglePower = useCallback(() => setMode(on ? 'off' : 'auto'), [on, setMode]);

  return <PowerContext.Provider value={{ on, togglePower }}>{children}</PowerContext.Provider>;
}

export function usePower() {
  const ctx = useContext(PowerContext);
  if (!ctx) {
    throw new Error('usePower must be used within a PowerProvider');
  }
  return ctx;
}
