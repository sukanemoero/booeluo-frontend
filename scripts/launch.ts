import { existsSync, lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseConfig, type RuntimeConfig } from '../src/app/config.ts';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const launchDefaults = {
  COMPOSE_PROJECT_NAME: 'booeluo-frontend', BOOELUO_WEB_IMAGE_TAG: '0.3.0-offline', BOOELUO_WEB_BIND_HOST: '127.0.0.1', BOOELUO_WEB_HOST_PORT: '3000', BOOELUO_WEB_DEV_PORT: '5173', BOOELUO_WEB_CONFIG_FILE: './conf/frontend.json',
} as const;
export type LaunchKey = keyof typeof launchDefaults;
export type LaunchSettings = Record<LaunchKey, string>;
export function parseEnv(source: string): Partial<LaunchSettings> {
  if (Buffer.byteLength(source) > 16384)
    throw new Error('Launch .env exceeds 16 KiB.');
  const result: Partial<LaunchSettings> = {};
  for (const [index, original] of source.split(/\r?\n/).entries()) {
    const line = original.trim();
    if (!line || line.startsWith('#'))
      continue;
    const match = /^([A-Z][A-Z0-9_]*)=([^\r\n]*)$/.exec(line);
    if (!match?.[1] || match[2] === undefined || !(match[1] in launchDefaults))
      throw new Error(`Invalid or unknown launch setting at line ${index + 1}.`);
    const key = match[1] as LaunchKey;
    if (key in result)
      throw new Error(`Duplicate launch setting at line ${index + 1}.`);
    const value = match[2].trim();
    if (!value || /[$'"`#;\u0000-\u001f]/.test(value))
      throw new Error(`Only nonempty literal values are supported at line ${index + 1}.`);
    result[key] = value;
  }
  return result;
}
export function resolveLaunch(fileValues: Partial<LaunchSettings>, shell: Record<string, string | undefined>): LaunchSettings {
  const result: LaunchSettings = { ...launchDefaults, ...fileValues };
  for (const key of Object.keys(launchDefaults) as LaunchKey[])
    if (shell[key] !== undefined)
      result[key] = shell[key];
  if (!/^booeluo-frontend(?:-[a-z0-9][a-z0-9_-]*)?$/.test(result.COMPOSE_PROJECT_NAME))
    throw new Error('COMPOSE_PROJECT_NAME must use the isolated booeluo-frontend namespace.');
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/.test(result.BOOELUO_WEB_IMAGE_TAG))
    throw new Error('Invalid frontend image tag.');
  if (result.BOOELUO_WEB_BIND_HOST !== '127.0.0.1')
    throw new Error('Only loopback binding is supported in this release.');
  for (const key of ['BOOELUO_WEB_HOST_PORT', 'BOOELUO_WEB_DEV_PORT'] as const)
    if (!/^[1-9][0-9]{3,4}$/.test(result[key]) || Number(result[key]) < 1024 || Number(result[key]) > 65535)
      throw new Error(`Invalid ${key}; use 1024..65535.`);
  if (!result.BOOELUO_WEB_CONFIG_FILE || result.BOOELUO_WEB_CONFIG_FILE.length > 1024 || /[\u0000-\u001f]/.test(result.BOOELUO_WEB_CONFIG_FILE) || !result.BOOELUO_WEB_CONFIG_FILE.endsWith('.json'))
    throw new Error('Select a valid JSON configuration file.');
  return result;
}
export function loadLaunch(root = ROOT, shell: Record<string, string | undefined> = process.env): LaunchSettings {
  const envFile = path.join(root, '.env');
  const values = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  return resolveLaunch(values, shell);
}
export function configPath(settings: LaunchSettings, root = ROOT): string { return path.resolve(root, settings.BOOELUO_WEB_CONFIG_FILE); }
export function readConfig(settings: LaunchSettings, root = ROOT): RuntimeConfig {
  const file = configPath(settings, root);
  let source: string;
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536)
      throw new Error('Invalid config file.');
    source = readFileSync(file, 'utf8');
  }
  catch {
    throw new Error('The selected configuration must be an existing regular JSON file of at most 64 KiB.');
  }
  let value: unknown;
  try {
    value = JSON.parse(source);
  }
  catch {
    throw new Error('Selected configuration is not valid JSON.');
  }
  return parseConfig(value);
}
