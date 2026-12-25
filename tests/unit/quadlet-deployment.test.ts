import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { readQuadletHttpsPort, renderQuadletNetwork, renderQuadletUnit, validateQuadletOptions } from '../../scripts/quadlet.ts';
import { loadBffConfig } from '../../scripts/bff/config.ts';
import { resolveLaunch } from '../../scripts/launch.ts';
import { loadTlsMaterial, normalizeCABundle, normalizeProxyUrl, normalizeServiceUrl } from '../../packages/transport/endpoint.ts';
import { requestUpstreamJson } from '../../packages/transport/http.ts';

test('Quadlet templates enforce Rootless Podman hardening and reject host networking or engine sockets', () => {
  const unit = renderQuadletUnit({
    image: 'localhost/booeluo/frontend:four-service-mesh',
    network: 'booeluo-mesh.network',
    envFile: '/home/operator/.config/booeluo/frontend.env',
    socketDir: '/run/user/1000/booeluo-gateway',
    tlsDir: '/home/operator/.config/booeluo/tls',
    secretsDir: '/home/operator/.config/booeluo/secrets',
  });
  assert.ok(unit.includes('ReadOnly=true'));
  assert.ok(unit.includes('DropCapability=ALL'));
  assert.ok(unit.includes('NoNewPrivileges=true'));
  assert.ok(unit.includes('User=1000:1000'));
  assert.ok(unit.includes('PidsLimit=256'));
  assert.ok(unit.includes('MemoryMax=512M'));
  assert.ok(unit.includes('Network=booeluo-mesh.network'));
  assert.ok(!unit.includes('Network=host'));
  assert.ok(!unit.includes('docker.sock') && !unit.includes('podman.sock'));

  const net = renderQuadletNetwork('booeluo-frontend');
  assert.ok(net.includes('Driver=bridge'));
  assert.ok(net.includes('NetworkName=booeluo-frontend'));

  assert.throws(() => validateQuadletOptions({
    image: 'localhost/booeluo/frontend:four-service-mesh',
    network: 'host',
    envFile: '/etc/booeluo/frontend.env',
    socketDir: '/run/user/1000/gateway',
    tlsDir: '/etc/booeluo/tls',
    secretsDir: '/etc/booeluo/secrets',
  }), /host networking is prohibited/);

  assert.throws(() => validateQuadletOptions({
    image: 'localhost/booeluo/frontend:four-service-mesh',
    network: 'booeluo-frontend.network',
    envFile: '../relative.env',
    socketDir: '/run/user/1000/gateway',
    tlsDir: '/etc/booeluo/tls',
    secretsDir: '/etc/booeluo/secrets',
  }), /Invalid absolute path/);
});

test('Docker Engine and host-network deployment paths are removed from target deployment config', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  assert.equal(existsSync(path.join(root, 'compose.host.yaml')), false, 'compose.host.yaml must be removed');
  assert.throws(() => resolveLaunch({}, { BOOELUO_CONTAINER_ENGINE: 'docker' }), /Unsupported deployment setting/);
  assert.throws(() => resolveLaunch({}, { BOOELUO_PODMAN_PROVIDER: 'docker-compose' }), /Unsupported deployment setting/);
  assert.throws(() => resolveLaunch({}, { BOOELUO_GATEWAY_NETWORK_MODE: 'host' }), /Unsupported deployment setting/);
  assert.throws(() => resolveLaunch({}, { BOOELUO_GATEWAY_NETWORK_MODE: 'auto' }), /Unsupported deployment setting/);

  const launcher = readFileSync(path.join(root, 'booeluo'), 'utf8');
  assert.ok(!launcher.includes('compose.host.yaml'));
  assert.ok(!launcher.includes('docker-compose'));
  assert.ok(launcher.includes('Only Rootless Podman is supported'));
});

test('TLS/proxy endpoint helpers validate service prefixes, explicit proxies, CA bundles, and mTLS pairing', () => {
  assert.equal(normalizeServiceUrl('https://auth.booeluo.internal/realms/booeluo/', { allowPathPrefix: true }).href, 'https://auth.booeluo.internal/realms/booeluo');
  assert.throws(() => normalizeServiceUrl('http://auth.booeluo.internal/realms/booeluo', { allowPathPrefix: true }), /endpoint_https_required/);
  assert.throws(() => normalizeServiceUrl('https://auth.booeluo.internal/realms/../secret', { allowPathPrefix: true }), /invalid_service_endpoint/);

  assert.equal(normalizeProxyUrl('http://127.0.0.1:15001').origin, 'http://127.0.0.1:15001');
  assert.equal(normalizeProxyUrl('https://egress-proxy.internal:8443').origin, 'https://egress-proxy.internal:8443');
  assert.throws(() => normalizeProxyUrl('http://10.0.0.5:15001'), /endpoint_https_required/);

  assert.throws(() => normalizeCABundle('not a certificate'), /invalid_private_ca/);
  assert.throws(() => loadTlsMaterial({ certFile: '/tmp/only-cert.pem' }, '/tmp'), /incomplete_mtls_material/);
  assert.throws(() => loadTlsMaterial({ keyFile: '/tmp/only-key.pem' }, '/tmp'), /incomplete_mtls_material/);
});

test('transport enforces custom CA bundle, workload mTLS client certs, and explicit CONNECT proxy without bypass', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'booeluo-mtls-'));
  const exec = (args: string[]) => {
    const r = spawnSync('openssl', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  let tlsServer: https.Server | null = null;
  let proxyServer: http.Server | null = null;
  try {
    writeFileSync(path.join(dir, 'ca.ext'), 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n');
    writeFileSync(path.join(dir, 'srv.ext'), 'basicConstraints=CA:FALSE\nsubjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n');
    writeFileSync(path.join(dir, 'cli.ext'), 'basicConstraints=CA:FALSE\nextendedKeyUsage=clientAuth\n');
    exec(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '1', '-subj', '/CN=BooeluoTestCA', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
    exec(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'srv.key', '-out', 'srv.csr', '-subj', '/CN=127.0.0.1']);
    exec(['x509', '-req', '-in', 'srv.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'srv.pem', '-days', '1', '-extfile', 'srv.ext']);
    exec(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'cli.key', '-out', 'cli.csr', '-subj', '/CN=booeluo-frontend']);
    exec(['x509', '-req', '-in', 'cli.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'cli.pem', '-days', '1', '-extfile', 'cli.ext']);

    tlsServer = https.createServer({
      ca: readFileSync(path.join(dir, 'ca.pem')),
      cert: readFileSync(path.join(dir, 'srv.pem')),
      key: readFileSync(path.join(dir, 'srv.key')),
      requestCert: true,
      rejectUnauthorized: true,
    }, (req, res) => {
      const peer = (req.socket as import('node:tls').TLSSocket).getPeerCertificate();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ cn: peer.subject?.CN ?? null }));
    });
    const tlsPort = await new Promise<number>((resolve, reject) => {
      tlsServer!.once('error', reject);
      tlsServer!.listen(0, '127.0.0.1', () => resolve((tlsServer!.address() as AddressInfo).port));
    });

    let rejectProxy = false;
    let connectCount = 0;
    proxyServer = http.createServer((_req, res) => { res.writeHead(405); res.end(); });
    proxyServer.on('connect', (req, clientSocket, head) => {
      connectCount++;
      if (rejectProxy) { clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); clientSocket.destroy(); return; }
      const [host, portStr] = (req.url ?? '').split(':');
      const upstream = net.connect(Number(portStr), host, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
      });
      upstream.on('error', () => clientSocket.destroy());
      clientSocket.on('error', () => upstream.destroy());
      upstream.on('close', () => clientSocket.destroy());
      clientSocket.on('close', () => upstream.destroy());
    });
    const proxyPort = await new Promise<number>((resolve, reject) => {
      proxyServer!.once('error', reject);
      proxyServer!.listen(0, '127.0.0.1', () => resolve((proxyServer!.address() as AddressInfo).port));
    });

    const target = new URL(`https://127.0.0.1:${tlsPort}`);
    const otherRoot = path.join(dir, 'other-root');
    mkdirSync(otherRoot);
    // 1. Missing client cert fails mTLS handshake.
    const caOnly = loadTlsMaterial({ caFile: path.join(dir, 'ca.pem') }, otherRoot);
    await assert.rejects(() => requestUpstreamJson(target, caOnly, { path: '/core/v1/readiness' }));

    // 2. Valid CA bundle + mTLS client cert succeeds directly.
    const mtls = loadTlsMaterial({
      caFile: path.join(dir, 'ca.pem'),
      certFile: path.join(dir, 'cli.pem'),
      keyFile: path.join(dir, 'cli.key'),
    }, otherRoot);
    const directRes = await requestUpstreamJson(target, mtls, { path: '/core/v1/readiness' });
    assert.equal(directRes.status, 200);
    assert.equal((directRes.json as { cn: string }).cn, 'booeluo-frontend');

    // 3. Explicit egress CONNECT proxy routes mTLS through proxy without bypass.
    const proxied = loadTlsMaterial({
      caFile: path.join(dir, 'ca.pem'),
      certFile: path.join(dir, 'cli.pem'),
      keyFile: path.join(dir, 'cli.key'),
      proxyUrl: `http://127.0.0.1:${proxyPort}`,
    }, otherRoot);
    const proxyRes = await requestUpstreamJson(target, proxied, { path: '/core/v1/readiness' });
    assert.equal(proxyRes.status, 200);
    assert.equal((proxyRes.json as { cn: string }).cn, 'booeluo-frontend');
    assert.equal(connectCount, 1);

    // 4. Proxy rejection fails closed (no silent direct fallback).
    rejectProxy = true;
    await assert.rejects(() => requestUpstreamJson(target, proxied, { path: '/core/v1/readiness' }), /proxy_connect_rejected/);
    assert.equal(connectCount, 2);
  } finally {
    tlsServer?.closeAllConnections();
    proxyServer?.closeAllConnections();
    await Promise.all([
      tlsServer ? new Promise<void>(r => tlsServer!.close(() => r())) : Promise.resolve(),
      proxyServer ? new Promise<void>(r => proxyServer!.close(() => r())) : Promise.resolve(),
    ]);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Quadlet publishes the standalone HTTPS port on host loopback only and never publishes socket mode', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const example = readFileSync(path.join(root, 'deploy/quadlet/frontend.env.example'), 'utf8');
  const options = {
    image: 'localhost/booeluo/frontend:four-service-mesh',
    network: 'booeluo-frontend.network',
    envFile: '/home/operator/.config/booeluo/frontend.env',
    socketDir: '/run/user/1000/booeluo-gateway',
    tlsDir: '/home/operator/.config/booeluo/tls',
    secretsDir: '/home/operator/.config/booeluo/secrets',
  };
  assert.equal(readQuadletHttpsPort(example), 18446);
  const httpsUnit = renderQuadletUnit({ ...options, httpsPort: readQuadletHttpsPort(example) });
  assert.deepEqual(httpsUnit.match(/^PublishPort=.*$/gm), ['PublishPort=127.0.0.1:18446:18446']);

  const socketEnv = example.replace(/^BOOELUO_BFF_LISTEN_MODE=https$/m, 'BOOELUO_BFF_LISTEN_MODE=socket');
  assert.equal(readQuadletHttpsPort(socketEnv), null);
  const socketUnit = renderQuadletUnit({ ...options, httpsPort: readQuadletHttpsPort(socketEnv) });
  assert.equal(socketUnit.includes('PublishPort='), false);

  for (const unit of [httpsUnit, socketUnit]) {
    assert.equal(unit.includes('{{'), false);
    // Host-owned 0600 mounts are unreadable to UID 1000 without this mapping.
    assert.ok(unit.includes('UserNS=keep-id:uid=1000,gid=1000'));
    assert.ok(unit.includes('HealthCmd=["node","apps/gateway/healthcheck.ts"]'));
  }
  assert.throws(() => readQuadletHttpsPort(example.replace('LISTEN_HOST=0.0.0.0', 'LISTEN_HOST=127.0.0.1')), /BOOELUO_BFF_LISTEN_HOST=0\.0\.0\.0/);
  assert.throws(() => readQuadletHttpsPort('BOOELUO_BFF_LISTEN_MODE=http'), /must be socket or https/);
  assert.throws(() => renderQuadletUnit({ ...options, httpsPort: 443 }), /Invalid Quadlet HTTPS port/);
});

test('gateway serves standalone HTTPS on 127.0.0.1 and the private socket, and the health probe follows the listener', async () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'booeluo-listen-'));
  const cert = path.join(dir, 'server.crt');
  const key = path.join(dir, 'server.key');
  const socket = path.join(dir, 'gateway.sock');
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const port = await new Promise<number>((resolve, reject) => {
    const reserve = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const selected = (reserve.address() as AddressInfo).port;
      reserve.close(() => resolve(selected));
    });
  });
  const base = {
    PATH: process.env.PATH, HOME: dir, BOOELUO_GATEWAY_CONTAINER: '1', BOOELUO_DEPLOY_MODE: 'live',
    BOOELUO_WEB_CONFIG_FILE: './conf/frontend.json', BOOELUO_CORE_URL: 'https://127.0.0.1:1',
  };
  const modes = {
    https: {
      ...base, BOOELUO_BFF_LISTEN_MODE: 'https', BOOELUO_BFF_LISTEN_HOST: '127.0.0.1', BOOELUO_BFF_LISTEN_PORT: String(port),
      BOOELUO_BFF_TLS_CERT_FILE: cert, BOOELUO_BFF_TLS_KEY_FILE: key, BOOELUO_TLS_CA_FILE: cert,
    },
    socket: { ...base, BOOELUO_BFF_LISTEN_MODE: 'socket', BOOELUO_PUBLIC_ORIGIN: 'https://app.example.test', BOOELUO_GATEWAY_SOCKET: socket },
  };
  const probe = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath, ['apps/gateway/healthcheck.ts'], { cwd: root, env, encoding: 'utf8' }).status;
  try {
    // The container default bind (0.0.0.0) must still yield a usable loopback public origin.
    const { BOOELUO_BFF_LISTEN_HOST: _host, ...defaultHost } = modes.https;
    const config = loadBffConfig(3000, root, defaultHost);
    assert.equal(config?.httpsListener?.host, '0.0.0.0');
    assert.equal(config?.publicOrigin.origin, `https://127.0.0.1:${port}`);

    for (const [mode, env] of Object.entries(modes)) {
      assert.equal(probe(env), 1, `${mode} probe must fail while the gateway is down`);
      const child = spawn(process.execPath, ['apps/gateway/server.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
      const exited = new Promise<void>(resolve => { child.once('exit', () => resolve()); });
      try {
        await new Promise<void>((resolve, reject) => {
          let output = '';
          const collect = (chunk: Buffer) => { output += chunk.toString(); if (output.includes('Gateway ready')) resolve(); };
          child.stdout.on('data', collect);
          child.stderr.on('data', collect);
          child.once('exit', () => reject(new Error('gateway exited: ' + output)));
        });
        const response = await new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
          const onResponse = (res: http.IncomingMessage) => {
            let body = '';
            res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
            res.on('end', () => resolve({ status: res.statusCode, body }));
          };
          const request = mode === 'https'
            ? https.get({ host: '127.0.0.1', port, path: '/healthz', ca: readFileSync(cert), agent: false }, onResponse)
            : http.get({ socketPath: socket, path: '/healthz', agent: false }, onResponse);
          request.on('error', reject);
        });
        assert.equal(response.status, 200);
        assert.equal((JSON.parse(response.body) as { scope: string }).scope, mode === 'https' ? 'gateway-https-standalone' : 'gateway-http-only');
        assert.equal(probe(env), 0, `${mode} probe must pass while the gateway is up`);
      } finally {
        child.kill('SIGTERM');
        await exited;
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
