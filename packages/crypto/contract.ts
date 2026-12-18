/** Encryption and persistence are independent. Only ciphertext crosses the
 * storage boundary. The opened identity is supplied by the key provider. */
export interface Cipher {
  seal(plaintext: Buffer, recipient: string): Buffer;
  open(ciphertext: Buffer, identity: Buffer): Buffer;
}
