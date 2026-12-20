import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const files = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
test('Web uses configured IPv4 binding while the Gateway publishes no TCP port', () => {
  const compose = files('compose.yaml');
  const caddy = files('deploy/web/Caddyfile');
  const launcher = files('booeluo');
  assert.ok(compose.includes('${BOOELUO_WEB_BIND_HOST:-127.0.0.1}:${BOOELUO_WEB_HOST_PORT:-3000}:8080'));
  assert.equal((compose.match(/^\s+ports:/gm) ?? []).length, 1);
  assert.ok(compose.includes('BOOELUO_WEB_PUBLIC_HOST: "${BOOELUO_WEB_PUBLIC_HOST:-127.0.0.1}"'));
  assert.ok(caddy.includes('{$BOOELUO_WEB_PUBLIC_HOST:127.0.0.1}'));
  assert.ok(launcher.includes('valid_ipv4 "$BOOELUO_WEB_BIND_HOST"'));
  assert.ok(launcher.includes('valid_public_host "$BOOELUO_WEB_PUBLIC_HOST"'));
});
