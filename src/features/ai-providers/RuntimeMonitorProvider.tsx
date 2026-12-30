import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type { CoreRegistryAPI } from '../core-registry/index.ts';
import { RuntimeMonitor } from './runtime-monitor.ts';

const Context = createContext<RuntimeMonitor | null>(null);
export const useRuntimeMonitor = () => useContext(Context);

export function RuntimeMonitorProvider({ api, children }: { api: CoreRegistryAPI; children: ReactNode }) {
  const monitor = useMemo(() => api.getRuntimeStatus ? new RuntimeMonitor(api.getRuntimeStatus.bind(api)) : null, [api]);
  useEffect(() => {
    if (!monitor) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    function visibility() {
      clearInterval(timer);
      monitor?.setVisible(!document.hidden);
      if (!document.hidden) timer = setInterval(() => monitor?.tick(), 5000);
    }
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      clearInterval(timer);
      monitor.setVisible(false);
    };
  }, [monitor]);
  return <Context.Provider value={monitor}>{children}</Context.Provider>;
}
