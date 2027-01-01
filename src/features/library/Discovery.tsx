import { useCallback, useEffect, useRef, useState } from 'react';
import { useRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { Loading, OfflineState } from '../../shared/ui/common.tsx';
import { safeError } from '../../core/errors.ts';
import { More } from './Organization.tsx';
import type {
  createBackendUxExtensionsAPI,
  DuplicateGroup,
  DuplicateResolution,
  CharacterSummary,
  DuplicateMember,
} from './extensions.ts';

type Tools = ReturnType<typeof createBackendUxExtensionsAPI>;
type Props = { tools: Tools };
type Reason = 'uncertain' | 'approval' | 'retryable';
const reasons: Record<string, string> = {
  uncertain: '結果待查證',
  approval: '等待核准',
  retryable: '可處理的失敗',
};
const asset = (i: DuplicateMember) => '/asset/' + i.assetId + '?revision=' + i.revision;

export function Attention({ tools }: Props) {
  const [cursor, move] = useState<string>();
  const [reason, filter] = useState<Reason>();
  const list = useRequest(
    useCallback(
      (signal: AbortSignal) =>
        tools.listJobAttention({ ...(cursor ? { cursor } : {}), ...(reason ? { reason } : {}) }, { signal }),
      [tools, cursor, reason],
    ),
  );
  return (
    <section className="panel panel-body ux-attention">
      <div className="toolbar">
        <h2>需要處理的圖片</h2>
        <select
          aria-label="待處理原因"
          value={reason ?? ''}
          onChange={(e) => {
            move(undefined);
            filter((e.target.value as Reason) || undefined);
          }}
        >
          <option value="">所有原因</option>
          {Object.entries(reasons).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button className="button" onClick={list.refresh}>
          重新查證
        </button>
      </div>
      {list.phase === 'loading' ? (
        <Loading />
      ) : list.phase === 'error' ? (
        <OfflineState error={list.error} retry={list.refresh} />
      ) : (
        <>
          <p>共 {list.data.totalImages} 張圖片，依圖片和版本彙整。</p>
          {list.data.items.map((i, n) => (
            <div key={i.assetId + ':' + i.revision} className="toolbar">
              <Link href={asset(i)}>{i.postId ? '#' + i.postId : '圖片 ' + (n + 1)}</Link>
              <span>
                {i.jobCount} 項任務 · {i.reasons.map((r) => reasons[r] ?? '需確認').join('、')}
              </span>
              <Link className="button" href={'/jobs/asset/' + i.assetId + '?revision=' + i.revision}>
                查證此圖的任務
              </Link>
            </div>
          ))}
          {(cursor || list.data.next) && <More next={list.data.next} move={move} />}
        </>
      )}
    </section>
  );
}

export function Duplicates({ tools, write }: Props & { write: boolean }) {
  const [cursor, move] = useState<string>();
  const page = useRequest(
    useCallback(
      (signal: AbortSignal) => tools.listDuplicateGroups(cursor ? { cursor } : {}, { signal }),
      [tools, cursor],
    ),
  );
  return (
    <section className="panel panel-body">
      <h2>重複與相似圖片</h2>
      <p>保留與版本標記只記錄這次判斷，不會刪除圖片。</p>
      {page.phase === 'loading' ? (
        <Loading />
      ) : page.phase === 'error' ? (
        <OfflineState error={page.error} retry={page.refresh} />
      ) : (
        <>
          {!page.data.items.length && <p>本頁沒有待確認的圖片群組。</p>}
          {page.data.items.map((group, i) => (
            <div key={group.id + ':' + group.version} className="toolbar">
              <strong>
                第 {i + 1} 組 · {group.reason === 'exact' ? '檔案完全相同' : '畫面相似，需確認'}
              </strong>
              {group.members.map((item, n) => (
                <Link href={asset(item)} key={item.assetId + ':' + item.revision}>
                  查看第 {n + 1} 張
                </Link>
              ))}
              {write && <Resolution tools={tools} group={group} reload={page.refresh} />}
            </div>
          ))}
          {(cursor || page.data.next) && <More next={page.data.next} move={move} />}
        </>
      )}
    </section>
  );
}
function Resolution({ tools, group, reload }: Props & { group: DuplicateGroup; reload: () => void }) {
  const [error, say] = useState('');
  const [value, choose] = useState<DuplicateResolution>('keep_all');
  const [busy, lock] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  async function submit() {
    if (task.current) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    lock(true);
    try {
      const result = await tools.resolveDuplicateGroup(group.id, group.version, value, { signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      if (result.id !== group.id || result.resolution !== value) throw new Error();
      reload();
    } catch (e) {
      if (!ctrl.signal.aborted) say(safeError(e).message + ' 請重新查證群組。');
    }
  }
  return error ? (
    <p role="alert">
      {error}
      <button className="button" onClick={reload}>
        重讀
      </button>
    </p>
  ) : (
    <>
      <select
        aria-label="群組處理方式"
        disabled={busy}
        value={value}
        onChange={(e) => choose(e.target.value as DuplicateResolution)}
      >
        <option value="keep_all">全部保留</option>
        <option value="versions">標為不同版本</option>
        <option value="dismiss">略過本組</option>
      </select>
      <button className="button" disabled={busy} onClick={() => void submit()}>
        儲存判斷
      </button>
    </>
  );
}
const characterName = (c: CharacterSummary) => c.name + ' · ' + (c.works.join('、') || '作品未註明');
export function Characters({ tools }: Props) {
  const [draft, edit] = useState(''),
    [q, query] = useState('');
  const [cursor, move] = useState<string>();
  const [id, choose] = useState('');
  const list = useRequest(
    useCallback(
      (signal: AbortSignal) =>
        tools.listCharacters({ ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) }, { signal }),
      [tools, cursor, q],
    ),
  );
  return (
    <section className="panel panel-body">
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          choose('');
          move(undefined);
          query(draft.trim());
          list.refresh();
        }}
      >
        <label>
          角色或別名 <input maxLength={100} value={draft} onChange={(e) => edit(e.target.value)} />
        </label>
        <button className="button">尋找角色</button>
      </form>
      {list.phase === 'loading' ? (
        <Loading />
      ) : list.phase === 'error' ? (
        <OfflineState error={list.error} retry={list.refresh} />
      ) : (
        <>
          <div className="button-row">
            {list.data.items.map((c) => (
              <button className="button" aria-pressed={c.id === id} key={c.id} onClick={() => choose(c.id)}>
                {characterName(c)} {c.aliases.join(' / ')}
              </button>
            ))}
          </div>
          {!list.data.items.length && <p>查無符合條件的可見角色。</p>}
          {(cursor || list.data.next) && (
            <More
              next={list.data.next}
              move={(c) => {
                choose('');
                move(c);
              }}
            />
          )}
          {id && <Images tools={tools} key={id} id={id} />}
        </>
      )}
    </section>
  );
}
function Images({ tools, id }: Props & { id: string }) {
  const [withId, choose] = useState('');
  const [cursor, move] = useState<string>();
  const detail = useRequest(
    useCallback(
      async (signal: AbortSignal) => {
        const item = await tools.getCharacter(
          id,
          { ...(cursor ? { cursor } : {}), ...(withId ? { withId } : {}) },
          { signal },
        );
        if (item.id !== id) throw new Error();
        return item;
      },
      [id, tools, cursor, withId],
    ),
  );
  if (detail.phase === 'loading') return <Loading />;
  if (detail.phase === 'error') return <OfflineState error={detail.error} retry={detail.refresh} />;
  const { related, images } = detail.data;
  return (
    <div>
      <h3>{characterName(detail.data)}</h3>
      <div className="toolbar">
        同框篩選
        <button
          className="button"
          aria-pressed={!withId}
          onClick={() => {
            choose('');
            move(undefined);
          }}
        >
          不限
        </button>
        {related.map((c) => (
          <button
            className="button"
            aria-pressed={c.id === withId}
            key={c.id}
            onClick={() => {
              choose(c.id);
              move(undefined);
            }}
          >
            {characterName(c)}
          </button>
        ))}
        <button className="button" onClick={detail.refresh}>
          重新查證
        </button>
      </div>
      <div className="toolbar">
        本頁 {images.items.length} 張
        {images.items.map((i, n) => (
          <Link key={i.assetId + ':' + i.revision} href={asset(i)}>
            開啟第 {n + 1} 張
          </Link>
        ))}
      </div>
      {(cursor || images.next) && <More next={images.next} move={move} />}
    </div>
  );
}
