import { useCallback, useEffect, useState } from 'react';
import type { AccountPreferences } from './useAccountPreferences.ts';
import type { LibraryAPI } from '../features/library/index.ts';
import { apiPath } from '../infrastructure/http/client.ts';
import { Link } from '../shared/navigation.tsx';
import { useRequest } from '../shared/use-request.ts';
import { Loading, OfflineState } from '../shared/ui/common.tsx';

function AvatarLibraryPicker({
  library,
  selectedId,
  disabled,
  onSelect,
}: {
  library: LibraryAPI;
  selectedId: number | null;
  disabled: boolean;
  onSelect: (postId: number) => void;
}) {
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const page = useRequest(
    useCallback(
      (signal: AbortSignal) =>
        library.listPosts(
          { limit: 12, rating: 's', sort: 'newest', tags: '', ...(cursor ? { cursor } : {}) },
          { signal },
        ),
      [library, cursor],
    ),
  );
  if (page.phase === 'loading') return <Loading />;
  if (page.phase === 'error') return <OfflineState compact error={page.error} retry={page.refresh} />;
  const safePosts = page.data.items.filter((p) => p.status !== 'deleted' && p.rating === 'safe');
  const hasPager = cursors.length > 1 || Boolean(page.data.nextCursor);
  return (
    <div className="settings-avatar-picker" aria-label="安全圖片頭像選擇器">
      {safePosts.length === 0 ? (
        <div className="panel panel-body" role="status">
          <p className="small">
            {hasPager
              ? '本頁沒有可選為頭像的安全（S 級）圖片，請翻頁查看。'
              : '目前圖庫沒有可選為頭像的安全（S 級）圖片。'}
          </p>
          {!hasPager && (
            <div className="button-row" style={{ marginTop: 8 }}>
              <Link className="button small-button" href="/upload">前往上傳中心</Link>
              <Link className="button small-button" href="/posts">瀏覽圖庫</Link>
            </div>
          )}
        </div>
      ) : (
        <div className="settings-avatar-grid">
          {safePosts.map((post) => {
            const numId = Number(post.ref.postId);
            const isPicked = selectedId === numId;
            const src = post.media?.preview ?? apiPath('/core/v1/posts/' + encodeURIComponent(post.ref.postId) + '/preview');
            return (
              <button
                key={post.ref.postId}
                type="button"
                className={`settings-avatar-option${isPicked ? ' selected' : ''}`}
                aria-pressed={isPicked}
                disabled={disabled || !Number.isSafeInteger(numId)}
                onClick={() => onSelect(numId)}
              >
                <img width="56" height="56" alt={`圖片 #${post.ref.postId}`} referrerPolicy="no-referrer" src={src} />
                <span className="small">#{post.ref.postId}{isPicked ? ' · 已選' : ''}</span>
              </button>
            );
          })}
        </div>
      )}
      {hasPager && (
        <div className="button-row" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="button small-button"
            disabled={cursors.length <= 1}
            onClick={() => setCursors((c) => c.slice(0, -1))}
          >
            上一頁
          </button>
          <button
            type="button"
            className="button small-button"
            disabled={!page.data.nextCursor}
            onClick={() => {
              if (page.data.nextCursor) setCursors((c) => [...c, page.data.nextCursor!]);
            }}
          >
            下一頁
          </button>
        </div>
      )}
    </div>
  );
}

export function ProfileEditor({
  prefs,
  library = null,
}: {
  prefs: AccountPreferences;
  library?: LibraryAPI | null;
}) {
  const [name, setName] = useState(prefs.saved?.displayName ?? '');
  const [avatar, setAvatar] = useState(String(prefs.saved?.avatarPostId ?? ''));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [manualVerified, setManualVerified] = useState<{ id: number; ok: boolean; reason?: string } | null>(null);
  const id = avatar.trim() === '' ? null : Number(avatar);
  const valid = id === null || (/^[1-9]\d*$/.test(avatar) && Number.isSafeInteger(id) && id <= 2147483647);
  const saved = prefs.saved;

  // Verify manually entered avatar post ID is readable, safe (S), and not deleted before fetching preview.
  useEffect(() => {
    if (!library || !valid || id === null || id === saved?.avatarPostId) {
      setManualVerified(null);
      return;
    }
    const ac = new AbortController();
    let active = true;
    void library.getPost({ instanceId: 'core', postId: String(id) }, { signal: ac.signal }).then(post => {
      if (!active || ac.signal.aborted) return;
      if (post.status === 'deleted') {
        setManualVerified({ id, ok: false, reason: '此圖片已刪除，無法作為頭像。' });
      } else if (post.rating !== 'safe') {
        setManualVerified({ id, ok: false, reason: '頭像僅限分級為 S（安全）的圖片。' });
      } else {
        setManualVerified({ id, ok: true });
      }
    }).catch(() => {
      if (!active || ac.signal.aborted) return;
      setManualVerified({ id, ok: false, reason: '無法讀取此圖片或缺少權限，未載入預覽。' });
    });
    return () => { active = false; ac.abort(); };
  }, [library, valid, id, saved?.avatarPostId]);

  if (!saved) return null;
  const different = (name.trim() || null) !== saved.displayName || id !== saved.avatarPostId;
  const canPreviewManual = !library || id === saved.avatarPostId || (manualVerified?.id === id && manualVerified.ok);
  const previewId = valid && canPreviewManual ? id : saved.avatarPostId;
  return (
    <section className="panel settings-panel settings-profile">
      <h2>個人資料</h2>
      <p className="muted small">
        顯示名稱只用於介面，登入帳號不變。頭像僅限目前可讀、已通過安全檢查且分級為 S 的圖片。此區變更需按「儲存個人資料」才會套用。
      </p>
      <div className="settings-avatar-current">
        {previewId !== null ? (
          <img
            width="64"
            height="64"
            alt={id !== saved.avatarPostId ? '預覽中的新頭像' : '目前的頭像'}
            referrerPolicy="no-referrer"
            src={apiPath('/core/v1/posts/' + previewId + '/preview')}
          />
        ) : (
          <span className="workspace-avatar" aria-hidden="true">
            {(name.trim() || 'U').slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="small muted">
          {previewId !== null ? `目前頭像圖片 #${previewId}` : '尚未設定頭像'}
          {library && (
            <div className="button-row" style={{ marginTop: 6 }}>
              <button
                type="button"
                className="button small-button"
                disabled={prefs.status !== 'ready'}
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((v) => !v)}
              >
                {pickerOpen ? '收合圖庫挑選' : '從圖庫選擇頭像'}
              </button>
              <button
                className="button small-button"
                type="button"
                disabled={!avatar || prefs.status !== 'ready'}
                onClick={() => setAvatar('')}
              >
                移除頭像
              </button>
            </div>
          )}
        </div>
      </div>
      {pickerOpen && library && (
        <AvatarLibraryPicker
          library={library}
          selectedId={valid ? id : null}
          disabled={prefs.status !== 'ready'}
          onSelect={(postId) => setAvatar(String(postId))}
        />
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || !different || prefs.status !== 'ready') return;
          prefs.change({
            ...(id !== saved.avatarPostId ? { avatar_post_id: id } : {}),
            ...((name.trim() || null) !== saved.displayName ? { display_name: name.trim() || null } : {}),
          });
        }}
      >
        <fieldset disabled={prefs.status !== 'ready'}>
          <label>
            顯示名稱{' '}
            <input
              value={name}
              maxLength={64}
              placeholder="留空使用帳號名稱"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <details className="settings-advanced-id" open={!library || (!valid && Boolean(avatar))}>
            <summary>進階：手動輸入頭像圖片編號</summary>
            <label>
              頭像圖片編號{' '}
              <input
                value={avatar}
                inputMode="numeric"
                aria-invalid={!valid}
                placeholder="留空代表不設定頭像"
                onChange={(e) => setAvatar(e.target.value)}
              />
            </label>
          </details>
          {!valid && <p role="alert">請填寫正整數圖片編號，或留空移除頭像。</p>}
          {valid && id !== null && id !== saved.avatarPostId && manualVerified?.id === id && !manualVerified.ok && (
            <p role="alert" className="small">{manualVerified.reason}</p>
          )}
          {different && valid && (
            <p role="status" className="small settings-unsaved-notice">
              <strong>有未儲存的個人資料變更</strong>：請按「儲存個人資料」送出，離開或重整將不會自動儲存此區內容。
            </p>
          )}
          <div className="button-row">
            {!library && (
              <button className="button" type="button" disabled={!avatar} onClick={() => setAvatar('')}>
                移除頭像
              </button>
            )}
            {different && (
              <button
                className="button"
                type="button"
                onClick={() => {
                  setName(saved.displayName ?? '');
                  setAvatar(String(saved.avatarPostId ?? ''));
                }}
              >
                放棄變更
              </button>
            )}
            <button
              className="button primary"
              disabled={!valid || !different || (Boolean(library) && id !== null && id !== saved.avatarPostId && !(manualVerified?.id === id && manualVerified.ok))}
            >
              儲存個人資料
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
