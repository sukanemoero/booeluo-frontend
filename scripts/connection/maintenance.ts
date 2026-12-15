import { ROOT } from '../launch.ts';
import { openVault, recoverWriterLock, resolveVaultPaths } from './age-vault.ts';

function main(): void {
  const [action, argument, newIdentity, ...extra] = process.argv.slice(2);
  const paths = resolveVaultPaths(ROOT);
  if (!paths) throw new Error('Select both managed vault paths first.');
  if (action === 'recover-lock' && argument === undefined) {
    console.log(recoverWriterLock(paths) ? 'Removed a dead writer lock; vault and identity were not changed.' : 'No writer lock exists.');
    return;
  }
  if (!argument || extra.length || !['backup', 'restore', 'rotate'].includes(action ?? '') || (action === 'rotate' ? !newIdentity : newIdentity !== undefined)) throw new Error('Usage: vault:maintenance recover-lock | backup <new-file> | restore <backup-file> | rotate <new-directory> <new-encrypted-identity>. Stop all vault users first.');
  const opened = openVault(paths, action === 'restore' ? argument : undefined);
  try {
    if (!opened.initial) throw new Error('No existing vault or valid backup.');
    if (action === 'backup') opened.store.backup(argument);
    else if (action === 'restore') opened.store.save(opened.initial);
    else {
      const target = resolveVaultPaths(ROOT, { BOOELUO_WEB_VAULT_DIR: argument, BOOELUO_WEB_VAULT_IDENTITY_FILE: newIdentity });
      if (!target) throw new Error('Missing new vault paths.');
      const next = openVault(target);
      try {
        if (next.initial) throw new Error('Rotation destination must be fresh.');
        next.store.save(opened.initial);
      } finally { next.store.close(); }
    }
    console.log('Vault maintenance completed. Original vault and identity were not deleted. Verify the intended restored or rotated launch before relying on it.');
  } finally { opened.store.close(); }
}

try { main(); }
catch (error) {
  console.error(error instanceof Error ? error.message : 'Vault maintenance failed.');
  process.exitCode = 1;
}
