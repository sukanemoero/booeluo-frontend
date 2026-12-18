import { ROOT } from '../launch.ts';
import { exportRecoveryIdentity, initializeKeyring, openVault, recoverWriterLock, resolveVaultPaths } from './age-vault.ts';

function usage(): never {
  throw new Error('Usage: vault:maintenance init-keyring | migrate-sqlite | recover-lock (legacy only) | copy-to-repo | export-identity <new-encrypted-file> | backup <new-file> | restore <backup-file> | rotate <new-directory> <new-encrypted-identity> | rotate-keyring <initialized-new-directory> | rotate-secret-file <new-directory> <new-secret-file>. Stop all vault users first.');
}
function main(): void {
  const [action, argument, newIdentity, ...extra] = process.argv.slice(2);
  const paths = resolveVaultPaths(ROOT, process.env, action === 'init-keyring' || action === 'recover-lock');
  if (!paths) throw new Error('Select the managed vault directory and key provider first.');
  if (action === 'init-keyring' && argument === undefined) {
    initializeKeyring(paths);
    console.log('Created a native PQ identity in the system keyring. Save an independent encrypted recovery identity before relying on this vault.');
    return;
  }
  if (action === 'recover-lock' && argument === undefined) {
    console.log(recoverWriterLock(paths) ? 'Removed a dead legacy writer lock; vault and identity were not changed.' : 'No legacy writer lock exists.');
    return;
  }
  if (action === 'migrate-sqlite' && argument === undefined) {
    const opened = openVault(paths, undefined, true);
    try {
      if (!opened.initial) throw new Error('No existing legacy or SQLite vault.');
      console.log('SQLite vault verified. Original ciphertext and identity retained.');
    } finally { opened.store.close(); }
    return;
  }
  if (action === 'copy-to-repo' && argument === undefined) {
    const opened = openVault(paths);
    try {
      if (!opened.initial) throw new Error('No existing vault to copy.');
      opened.store.copyToRepository();
      console.log('Copied the vault to repository .vault; original retained. Unset BOOELUO_WEB_VAULT_DIR to select the copy, and verify before retiring the original.');
    } finally { opened.store.close(); }
    return;
  }
  if (!argument || extra.length) usage();
  if (action === 'export-identity' && newIdentity === undefined) {
    exportRecoveryIdentity(paths, argument);
    console.log('Created a separate passphrase-encrypted recovery identity. Protect the file and remember its passphrase.');
    return;
  }
  if (!['backup', 'restore', 'rotate', 'rotate-keyring', 'rotate-secret-file'].includes(action ?? '')) usage();
  if (action === 'rotate' || action === 'rotate-secret-file' ? !newIdentity : newIdentity !== undefined) usage();
  const opened = openVault(paths, action === 'restore' ? argument : undefined);
  try {
    if (!opened.initial) throw new Error('No existing vault or valid backup.');
    if (action === 'backup') opened.store.backup(argument);
    else if (action === 'restore') opened.store.save(opened.initial);
    else {
      const mode = action === 'rotate-keyring' ? 'secret-service' : action === 'rotate-secret-file' ? 'secret-file' : 'passphrase';
      const target = resolveVaultPaths(ROOT, {
        BOOELUO_WEB_VAULT_DIR: argument,
        BOOELUO_WEB_VAULT_KEY_PROVIDER: mode,
        ...(newIdentity === undefined ? {} : { BOOELUO_WEB_VAULT_IDENTITY_FILE: newIdentity }),
      });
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
