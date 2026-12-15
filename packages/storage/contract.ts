/** The persistence boundary owns an exclusive local session and atomic CAS.
 * No SQL, credentials, or plaintext enters this contract. A remote adapter
 * will need an asynchronous service boundary and equivalent session fencing.
 */
export type EncryptedRecord = Readonly<{ revision: number; ciphertext: Buffer }>;
export interface EncryptedStore {
  read(): EncryptedRecord | null;
  compareAndSwap(expected: EncryptedRecord | null, next: EncryptedRecord): void;
  close(): void;
}
export const MAX_CIPHERTEXT = 131072;
