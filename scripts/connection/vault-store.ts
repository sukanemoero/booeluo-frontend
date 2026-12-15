import type { VaultData } from './model.ts';
/** Connection Manager port, independent of SQL and encryption implementation. */
export interface VaultStore {
  save(data: VaultData): void;
  backup(destination: string): void;
  close(): void;
}
