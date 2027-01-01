import { useState } from 'react';
import type { AccountPreferences } from './useAccountPreferences.ts';
import { apiPath } from '../infrastructure/http/client.ts';

export function ProfileEditor({ prefs }: { prefs: AccountPreferences }) {
  const [name, setName] = useState(prefs.saved?.displayName ?? '');
  const [avatar, setAvatar] = useState(String(prefs.saved?.avatarPostId ?? ''));
  const id = avatar.trim() === '' ? null : Number(avatar);
  const valid = id === null || (/^[1-9]\d*$/.test(avatar) && Number.isSafeInteger(id) && id <= 2147483647);
  const saved = prefs.saved;
  if (!saved) return null;
  const different = (name.trim() || null) !== saved.displayName || id !== saved.avatarPostId;
  return (
    <section className="panel settings-panel settings-profile">
      <h2>個人資料</h2>
      <p>顯示名稱只用於介面，登入帳號不變。頭像可選用已通過安全檢查、分級為 S 且目前可讀的原生圖片。</p>
      {saved.avatarPostId !== null && (
        <img
          width="64"
          height="64"
          alt="目前的頭像"
          referrerPolicy="no-referrer"
          src={apiPath('/core/v1/posts/' + saved.avatarPostId + '/preview')}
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
          <label>
            頭像圖片編號{' '}
            <input
              value={avatar}
              inputMode="numeric"
              aria-invalid={!valid}
              onChange={(e) => setAvatar(e.target.value)}
            />
          </label>
          {!valid && <p role="alert">請填寫正整數圖片編號，或留空移除頭像。</p>}
          <div className="button-row">
            <button className="button" type="button" disabled={!avatar} onClick={() => setAvatar('')}>
              移除頭像
            </button>
            <button className="button primary" disabled={!valid || !different}>
              儲存個人資料
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
