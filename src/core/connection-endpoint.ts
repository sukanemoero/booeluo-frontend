/** Display validation only. The server owns authorization and DNS policy. */
export function validEndpoint(value: string): boolean {
  if (value.length > 512 || !/^https?:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/i.test(value)) return false;
  try {
    const u = new URL(value);
    return u.origin === value && (u.protocol === 'https:' || u.hostname === '127.0.0.1' || value === 'http://booeluo-api:8080');
  } catch { return false; }
}
