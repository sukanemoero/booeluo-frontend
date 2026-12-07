/** The sole browser fetch in this release: a fixed public same-origin configuration. */
export async function loadRuntimeConfig<T>(parse: (value: unknown) => T, fetcher: typeof fetch = fetch): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetcher('/runtime-config.json', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal });
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json') || !response.body)
      throw new Error('Public runtime configuration is unavailable.');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (; ;) {
        const result = await reader.read();
        if (result.done)
          break;
        size += result.value.byteLength;
        if (size > 65536)
          throw new Error('Public runtime configuration exceeds the size limit.');
        chunks.push(result.value);
      }
    }
    catch (error) {
      await reader.cancel();
      throw error;
    }
    finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown);
  }
  finally {
    clearTimeout(timer);
  }
}
