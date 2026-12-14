import { createContext,useContext,type ReactNode } from 'react';
import type { RecoveryAPI } from './live.ts';

const Context=createContext<{api:RecoveryAPI|null;enabled:boolean}>({api:null,enabled:false});
export function RecoveryProvider({api,enabled=true,children}:{api:RecoveryAPI|null;enabled?:boolean;children:ReactNode}) {
  return <Context.Provider value={{api,enabled}}>{children}</Context.Provider>;
}
export function useRecovery(){return useContext(Context);}
