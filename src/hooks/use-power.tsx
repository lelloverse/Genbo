import { createContext, ReactNode, useCallback, useContext, useState } from 'react';

type PowerContextValue = {
  on: boolean;
  togglePower: () => void;
};

const PowerContext = createContext<PowerContextValue | null>(null);

export function PowerProvider({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(true);
  const togglePower = useCallback(() => setOn((v) => !v), []);

  return <PowerContext.Provider value={{ on, togglePower }}>{children}</PowerContext.Provider>;
}

export function usePower() {
  const ctx = useContext(PowerContext);
  if (!ctx) {
    throw new Error('usePower must be used within a PowerProvider');
  }
  return ctx;
}
