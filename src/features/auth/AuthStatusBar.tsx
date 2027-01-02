import { useEffect, useState, useSyncExternalStore } from 'react';
import { apiPath } from '../../infrastructure/http/client.ts';
import { Link } from '../../shared/navigation.tsx';
import { Badge } from '../../shared/ui/common.tsx';
import type { AuthController } from './contract.ts';

/** Sidebar account / session control rendered when OIDC BFF authentication is enabled. */
export function AuthStatusBar({ auth, returnTo, readName, nickname, avatarId }: { nickname?:string|null; avatarId?:number|null; auth: AuthController; returnTo: string; readName?: ((signal: AbortSignal) => Promise<string>) | null }) {
  const snap = useSyncExternalStore(auth.subscribe, auth.getSnapshot);
  const securityBlocked = !snap.checking && snap.securityState === 'unavailable';
  const [account, setAccount] = useState<{ sub: string; name: string } | null>(null);
  const [notice, setNotice] = useState('');
  const sub = snap.authenticated ? snap.user?.sub : undefined;
  const canRead = snap.audiences.core.available && snap.audiences.core.scopes.includes('core.library.read');
  useEffect(() => {
    setAccount(null);
    setNotice('');
    if (!readName || !sub || !canRead) return;
    const ctrl = new AbortController();
    void readName(ctrl.signal).then(name => {
      if (name && !ctrl.signal.aborted) setAccount({ sub, name });
    }).catch(() => { /* Keep the authorized OIDC display name when Core is unavailable. */ });
    return () => ctrl.abort();
  }, [readName, sub, canRead]);
  const displayName = (canRead ? nickname : null) ?? (canRead && account && account.sub === sub ? account.name : null)
    ?? snap.user?.name ?? snap.user?.preferredUsername ?? '已登入帳號';
  const initial = displayName.slice(0, 1).toUpperCase();
  return <div className="sidebar-bottom auth-sidebar-panel" data-testid="auth-status-bar">
    <span className="workspace-avatar" aria-hidden="true">{snap.authenticated && canRead && avatarId ? <img key={avatarId} width="32" height="32" alt="" referrerPolicy="no-referrer" src={apiPath('/core/v1/posts/'+avatarId+'/preview')}/> : snap.authenticated ? initial : '?'}</span>
    <div className="auth-sidebar-body">
      <div className="auth-sidebar-meta">
        <strong>{snap.authenticated ? displayName : snap.checking ? '確認工作階段中…' : '尚未登入'}</strong>
        <small>
          {snap.checking && !snap.authenticated ? '正在檢查 OIDC 工作階段…'
            : securityBlocked ? 'Security 無法連線（封鎖新登入）'
            : snap.authenticated
              ? `Core ${snap.audiences.core.available ? '已授權' : '未就緒'} · Backend ${snap.audiences.backend.available ? '已授權' : '待契約'}`
              : 'OIDC BFF 工作階段'}
        </small>
        {snap.user?.acr && <Badge tone="neutral">{snap.user.acr}</Badge>}
        {snap.checking && snap.authenticated && <small role="status">正在更新工作階段…</small>}
        {notice && snap.authenticated && !snap.checking && !snap.error && <small role="status">{notice}</small>}
        {snap.error && <small className="muted" role="status">{snap.error}</small>}
      </div>
      <div className="button-row auth-sidebar-actions">
        {snap.authenticated ? <>
          <button type="button" className="button small-button auth-full-only" disabled={snap.checking || securityBlocked} onClick={async () => {
            setNotice('');
            if (await auth.refresh() && auth.getSnapshot().user?.sub === sub) setNotice('已更新工作階段。');
          }}>更新工作階段</button>
          {readName && canRead && <Link href="/settings/account" className="button small-button" title="帳號管理">帳號管理</Link>}
          <button type="button" className="button small-button" disabled={snap.checking} title="登出" onClick={() => { setNotice(''); void auth.logout(); }}>登出</button>
        </> : snap.checking ? (
          <button type="button" className="button small-button" disabled aria-disabled="true">確認中…</button>
        ) : securityBlocked ? (
          <button type="button" className="button small-button" disabled aria-disabled="true">登入暫不可用</button>
        ) : (
          <a className="button primary small-button" href={auth.loginHref(returnTo)}>登入</a>
        )}
      </div>
    </div>
  </div>;
}
