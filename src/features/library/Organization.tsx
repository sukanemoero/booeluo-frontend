import { useCallback, useEffect, useRef, useState } from 'react';
import { useRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { t } from '../../shared/text.ts';
import { OfflineState, PageHeader, Loading } from '../../shared/ui/common.tsx';
import { createUuidV4 } from '../../core/uuid.ts';
import { safeError } from '../../core/errors.ts';
import { CheckedPreview } from './LibraryTools.tsx';
import { PostPreview } from './ContentRating.tsx';
import type { ContentRatingDisplay, LibraryAPI } from './contract.ts';
import type {
  createCoreLibraryExtensionsAPI,
  ManagedPool,
  SmartCollection,
  SmartCollectionFilters,
} from './extensions.ts';

type Tools = ReturnType<typeof createCoreLibraryExtensionsAPI>;
type Props = { tools: Tools; api: LibraryAPI; mode: ContentRatingDisplay; write: boolean };
type Options = Props & {
  features: Readonly<Record<string, boolean>>;
  checkAdmin: ((signal: AbortSignal) => Promise<{ admin: boolean }>) | undefined;
};
type Folder = ManagedPool | SmartCollection;

export function More({ next, move }: { next: string | null; move: (cursor: string | undefined) => void }) {
  return (
    <div className="button-row">
      <button type="button" className="button" onClick={() => move(undefined)}>
        回首頁
      </button>
      <button type="button" className="button" disabled={!next} onClick={() => next && move(next)}>
        下一頁
      </button>
    </div>
  );
}

export function Organization(props: Options) {
  const { features, checkAdmin } = props;
  const [tab, setTab] = useState(features.pools_v1 ? 'manual' : 'smart');
  const admin = useRequest(
    useCallback(
      async (signal: AbortSignal) =>
        features.trash_v1 && checkAdmin ? (await checkAdmin(signal)).admin : false,
      [features, checkAdmin],
    ),
  );
  return (
    <>
      <PageHeader
        title={t.pools}
        eyebrow="LIBRARY"
        description="手動圖集依照你指定的順序排列。智慧圖集會在開啟時，依條件查詢目前可讀取的圖片。"
      />
      <div className="toolbar ux-folders" role="group" aria-label="圖集分區">
        {features.pools_v1 && (
          <button className="button" aria-pressed={tab === 'manual'} onClick={() => setTab('manual')}>
            手動圖集
          </button>
        )}
        {features.smart_collections_v1 && (
          <button className="button" aria-pressed={tab === 'smart'} onClick={() => setTab('smart')}>
            智慧圖集
          </button>
        )}
        {admin.data && (
          <button className="button" aria-pressed={tab === 'trash'} onClick={() => setTab('trash')}>
            圖片回收桶
          </button>
        )}
      </div>
      {tab === 'trash' ? (
        admin.data && <Trash {...props} />
      ) : (
        <Folders key={tab} {...props} smart={tab === 'smart'} />
      )}
    </>
  );
}

function Folders(props: Props & { smart: boolean }) {
  const { tools, smart, write } = props;
  const [cursor, move] = useState<string>();
  const [selected, choose] = useState<number | null>(null);
  const list = useRequest(
    useCallback(
      async (signal: AbortSignal): Promise<{ items: readonly Folder[]; next: string | null }> => {
        const query = cursor ? { cursor } : {};
        return smart ? tools.listSmartCollections(query, { signal }) : tools.listPools(query, { signal });
      },
      [tools, smart, cursor],
    ),
  );
  const [notice, report] = useState('');
  if (list.phase === 'loading') return <Loading />;
  if (list.phase === 'error') return <OfflineState error={list.error} retry={list.refresh} />;
  const item = list.data.items.find((i) => i.id === selected);
  return (
    <div className="inspector-stack">
      <div className="button-row ux-folders">
        {write && (
          <button className="button" aria-pressed={selected === null} onClick={() => choose(null)}>
            新增圖集
          </button>
        )}
        {list.data.items.map((i) => (
          <button className="button" aria-pressed={selected === i.id} key={i.id} onClick={() => choose(i.id)}>
            {i.name} {'postCount' in i ? '· ' + i.postCount + ' 張' : ''}
          </button>
        ))}
      </div>
      {notice && <p role="status">{notice}</p>}
      {!list.data.items.length && <p>本頁尚無圖集。</p>}
      {(cursor || list.data.next) && (
        <More
          next={list.data.next}
          move={(c) => {
            move(c);
            choose(null);
          }}
        />
      )}
      {(write || item) && (
        <Editor
          key={item?.id ?? 'new'}
          {...props}
          item={item}
          done={(fresh) => {
            report('已儲存「' + fresh.name + '」，版本 ' + fresh.generation + '。');
            choose(fresh.id);
            list.refresh();
          }}
          reload={list.refresh}
        />
      )}
    </div>
  );
}

function PoolLibraryPicker({
  api,
  mode,
  selectedIds,
  disabled,
  onToggle,
}: {
  api: LibraryAPI;
  mode: ContentRatingDisplay;
  selectedIds: readonly number[];
  disabled: boolean;
  onToggle: (id: number) => void;
}) {
  const [draft, setDraft] = useState('');
  const [tags, setTags] = useState('');
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const page = useRequest(
    useCallback(
      (signal: AbortSignal) =>
        api.listPosts(
          { limit: 12, tags, sort: 'newest', ...(cursor ? { cursor } : {}) },
          { signal },
        ),
      [api, tags, cursor],
    ),
  );
  return (
    <div className="panel panel-body" aria-label="圖庫圖片選擇器">
      <div className="toolbar">
        <label>
          依標籤篩選{' '}
          <input
            value={draft}
            maxLength={256}
            placeholder="輸入標籤篩選圖片"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setTags(draft.trim());
                setCursors([undefined]);
              }
            }}
          />
        </label>
        <button
          type="button"
          className="button small-button"
          onClick={() => {
            setTags(draft.trim());
            setCursors([undefined]);
          }}
        >
          篩選
        </button>
        {tags && (
          <button
            type="button"
            className="button small-button"
            onClick={() => {
              setDraft('');
              setTags('');
              setCursors([undefined]);
            }}
          >
            清除
          </button>
        )}
      </div>
      {page.phase === 'loading' ? (
        <Loading />
      ) : page.phase === 'error' ? (
        <OfflineState compact error={page.error} retry={page.refresh} />
      ) : page.data.items.length === 0 ? (
        <div role="status">
          <p className="small">
            {tags ? '找不到符合此標籤條件的可讀圖片。' : '目前圖庫尚無可加入圖集的圖片。'}
          </p>
          <div className="button-row" style={{ marginTop: 6 }}>
            <Link className="button small-button" href="/upload">前往上傳中心</Link>
            <Link className="button small-button" href="/posts">瀏覽圖庫</Link>
          </div>
        </div>
      ) : (
        <>
          <div className="ux-actions">
            {page.data.items
              .filter((post) => post.status !== 'deleted')
              .map((post) => {
                const numId = Number(post.ref.postId);
                const included = selectedIds.includes(numId);
                return (
                  <button
                    key={post.ref.postId}
                    type="button"
                    className={`button small-button${included ? ' primary' : ''}`}
                    style={{ display: 'grid', justifyItems: 'center', gap: 4, padding: 6 }}
                    aria-pressed={included}
                    disabled={disabled || (!included && selectedIds.length >= 500) || !Number.isSafeInteger(numId)}
                    onClick={() => onToggle(numId)}
                  >
                    <PostPreview post={post} ratingDisplay={mode} />
                    <span>
                      #{post.ref.postId} · {included ? '已加入' : '加入'}
                    </span>
                  </button>
                );
              })}
          </div>
          {(cursors.length > 1 || page.data.nextCursor) && (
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
        </>
      )}
    </div>
  );
}

function Editor({
  tools,
  smart,
  item,
  write,
  api,
  mode,
  done,
  reload,
}: Props & { smart: boolean; item: Folder | undefined; done: (v: Folder) => void; reload: () => void }) {
  const initial = item && 'postIds' in item ? item : null;
  const query = item && 'filters' in item ? item.filters : null;
  const [name, setName] = useState(item?.name ?? '');
  const [ids, setIdsState] = useState<number[]>(() => [...(initial?.postIds ?? [])]);
  const [importRaw, setImportRaw] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [orderPage, setOrderPage] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cover, pick] = useState(initial?.coverPostId ?? null);
  const [tags, setTags] = useState(query?.tags ?? '');
  const [exclude, omit] = useState(query?.exclude ?? '');
  const [exact, toggle] = useState(query?.match === 'exact');
  const [error, report] = useState('');
  const [busy, lock] = useState(false);
  const [operation] = useState(() => createUuidV4());
  const task = useRef<AbortController | null>(null);
  const moveBtnRef = useRef<{ postId: number; dir: -1 | 1 } | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const setIds = (next: readonly number[]) => {
    setIdsState([...next]);
    if (cover != null && !next.includes(cover)) pick(null);
  };
  const togglePostId = (postId: number) => {
    if (ids.includes(postId)) {
      setIds(ids.filter((x) => x !== postId));
    } else if (ids.length < 500) {
      setIds([...ids, postId]);
    }
  };
  const PAGE_SIZE = 50;
  const pageCount = Math.max(1, Math.ceil(ids.length / PAGE_SIZE));
  const safeOrderPage = Math.min(orderPage, pageCount - 1);
  const pageStart = safeOrderPage * PAGE_SIZE;
  const movePostId = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const movedId = ids[index]!;
    const next = [...ids];
    [next[index], next[target]] = [next[target]!, next[index]!];
    setIds(next);
    const nextPage = Math.floor(target / PAGE_SIZE);
    if (nextPage !== safeOrderPage) setOrderPage(nextPage);
    moveBtnRef.current = { postId: movedId, dir: delta };
  };
  const parsedImport = (() => {
    const trimmed = importRaw.trim();
    if (!trimmed) return { valid: true as const, tokens: [] as number[], added: [] as number[], skippedDup: 0, invalid: [] as string[] };
    const rawTokens = trimmed.split(/[,，\s]+/).filter(Boolean);
    const invalid: string[] = [];
    const unique: number[] = [];
    let skippedDup = 0;
    const seen = new Set<number>();
    for (const tok of rawTokens) {
      if (!/^\d+$/.test(tok) || !Number.isSafeInteger(+tok) || +tok < 1 || +tok > 2147483647) {
        invalid.push(tok);
        continue;
      }
      const n = Number(tok);
      if (seen.has(n)) { skippedDup++; continue; }
      seen.add(n);
      unique.push(n);
    }
    const existing = new Set(ids);
    const added = unique.filter((n) => !existing.has(n));
    const skippedExisting = unique.length - added.length;
    const valid = invalid.length === 0 && ids.length + added.length <= 500 && !/[,，]\s*$/.test(trimmed);
    return { valid, tokens: unique, added, skippedDup: skippedDup + skippedExisting, invalid };
  })();
  const valid = !!name.trim() && (smart || (ids.length <= 500 && (cover == null || ids.includes(cover))));
  async function save() {
    if (!write || !valid || task.current) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    lock(true);
    const ctx = { signal: ctrl.signal };
    const { tags: _tags, exclude: _exclude, ...rest } = query ?? {};
    const filters: SmartCollectionFilters = {
      ...rest,
      match: exact ? 'exact' : 'contains',
      ...(tags.trim() ? { tags: tags.trim() } : {}),
      ...(exclude.trim() ? { exclude: exclude.trim() } : {}),
    };
    const manual = { name, postIds: ids, coverPostId: cover };
    try {
      const saved = smart
        ? item
          ? await tools.updateSmartCollection(item.id, { name, filters, generation: item.generation }, ctx)
          : await tools.createSmartCollection({ name, filters, idempotencyKey: operation }, ctx)
        : item
          ? await tools.updatePool(item.id, { ...manual, generation: item.generation }, ctx)
          : await tools.createPool({ ...manual, idempotencyKey: operation }, ctx);
      if (ctrl.signal.aborted) return;
      if (item && (item.id !== saved.id || saved.generation <= item.generation)) throw new Error();
      done(saved);
    } catch (e) {
      if (!ctrl.signal.aborted) report(safeError(e).message + ' 請先重讀圖集，確認版本與儲存結果。');
    }
  }
  return (
    <section className="panel panel-body">
      <h2>{item ? item.name + ' · 版本 ' + item.generation : '新圖集'}</h2>
      <fieldset className="ux-fields" disabled={busy || !write}>
        <label>
          圖集名稱 <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        {smart ? (
          <div className="toolbar">
            <label>
              標籤 <input value={tags} onChange={(e) => setTags(e.target.value)} maxLength={256} />
            </label>
            <label>
              排除 <input value={exclude} onChange={(e) => omit(e.target.value)} maxLength={256} />
            </label>
            <label>
              <input type="checkbox" checked={exact} onChange={(e) => toggle(e.target.checked)} />
              精準比對
            </label>
          </div>
        ) : (
          <>
            <div className="button-row">
              <button
                type="button"
                className="button"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((v) => !v)}
              >
                {pickerOpen ? '收合圖庫選擇器' : '從圖庫選擇圖片'}
              </button>
              <span className="small muted">已選 {ids.length} / 500 張</span>
            </div>
            {pickerOpen && (
              <PoolLibraryPicker
                api={api}
                mode={mode}
                selectedIds={ids}
                disabled={busy || !write}
                onToggle={togglePostId}
              />
            )}
            {ids.length > 0 && (
              <div className="panel panel-body" aria-label="已加入圖集的圖片順序">
                <p className="small muted">調整順序或指定封面（第 {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, ids.length)} / {ids.length} 張；變更後請按「儲存圖集」）：</p>
                <ol className="operations-list" start={pageStart + 1}>
                  {ids.slice(pageStart, pageStart + PAGE_SIZE).map((postId, localIdx) => {
                    const idx = pageStart + localIdx;
                    return (
                    <li key={postId} className="toolbar">
                      <strong>
                        #{postId}
                        {cover === postId ? '（封面）' : ''}
                      </strong>
                      <button
                        type="button"
                        className="button small-button"
                        disabled={idx === 0}
                        aria-label={`將 #${postId} 往前移`}
                        ref={el => {
                          if (el && moveBtnRef.current?.postId === postId && moveBtnRef.current.dir === -1) {
                            el.focus();
                            moveBtnRef.current = null;
                          }
                        }}
                        onClick={() => movePostId(idx, -1)}
                      >
                        上移
                      </button>
                      <button
                        type="button"
                        className="button small-button"
                        disabled={idx === ids.length - 1}
                        aria-label={`將 #${postId} 往後移`}
                        ref={el => {
                          if (el && moveBtnRef.current?.postId === postId && moveBtnRef.current.dir === 1) {
                            el.focus();
                            moveBtnRef.current = null;
                          }
                        }}
                        onClick={() => movePostId(idx, 1)}
                      >
                        下移
                      </button>
                      <button
                        type="button"
                        className="button small-button"
                        aria-pressed={cover === postId}
                        onClick={() => pick(cover === postId ? null : postId)}
                      >
                        {cover === postId ? '取消封面' : '設為封面'}
                      </button>
                      <button
                        type="button"
                        className="button small-button"
                        onClick={() => togglePostId(postId)}
                      >
                        移除
                      </button>
                    </li>
                    );
                  })}
                </ol>
                {pageCount > 1 && (
                  <div className="button-row" style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="button small-button"
                      disabled={safeOrderPage === 0}
                      onClick={() => setOrderPage(p => Math.max(0, p - 1))}
                    >
                      上一頁
                    </button>
                    <span className="small muted">第 {safeOrderPage + 1} / {pageCount} 頁</span>
                    <button
                      type="button"
                      className="button small-button"
                      disabled={safeOrderPage >= pageCount - 1}
                      onClick={() => setOrderPage(p => Math.min(pageCount - 1, p + 1))}
                    >
                      下一頁
                    </button>
                  </div>
                )}
              </div>
            )}
            <details>
              <summary className="small muted">進階：匯入圖片編號（不直接覆蓋已選草稿）</summary>
              <label>
                輸入要加入的圖片編號，最多 500 張{' '}
                <textarea rows={3} value={importRaw} onChange={(e) => { setImportRaw(e.target.value); setImportNotice(''); }} placeholder="8, 42, 16" />
              </label>
              {importRaw.trim() && (
                <div className="small" style={{ marginTop: 6 }}>
                  <p role={parsedImport.valid ? 'status' : 'alert'}>
                    預覽：將新增 {parsedImport.added.length} 張、略過重複／已存在 {parsedImport.skippedDup} 張
                    {parsedImport.invalid.length > 0 ? `、無效編號：${parsedImport.invalid.slice(0, 5).join(', ')}` : ''}
                    {/[,，]\s*$/.test(importRaw.trim()) ? '（末尾有未完成的逗號，請先修正後再匯入）' : ''}
                    {ids.length + parsedImport.added.length > 500 ? '（超過 500 張上限）' : ''}
                  </p>
                  <div className="button-row" style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="button small-button primary"
                      disabled={!parsedImport.valid || parsedImport.added.length === 0}
                      onClick={() => {
                        if (!parsedImport.valid) return;
                        setIds([...ids, ...parsedImport.added]);
                        setImportNotice(`已加入 ${parsedImport.added.length} 張至草稿（未自動儲存）。`);
                        setImportRaw('');
                      }}
                    >
                      確認加入草稿
                    </button>
                    <button type="button" className="button small-button" onClick={() => { setImportRaw(''); setImportNotice(''); }}>
                      清除輸入
                    </button>
                  </div>
                </div>
              )}
              {importNotice && <p role="status" className="small">{importNotice}</p>}
            </details>
            <label>
              封面{' '}
              <select value={cover ?? ''} onChange={(e) => pick(Number(e.target.value) || null)}>
                <option value="">未指定</option>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    #{id}
                  </option>
                ))}
              </select>
            </label>
            {cover != null && !ids.includes(cover) && <p role="alert">請重新選擇封面。</p>}
            <p className="small muted">從此處移除圖片只會更改圖集內容，原圖仍保留在圖庫。</p>
          </>
        )}
        {write && (
          <button className="button primary" disabled={!valid} onClick={() => void save()}>
            儲存圖集
          </button>
        )}
      </fieldset>
      {error && (
        <p role="alert">
          {error}{' '}
          <button className="button" onClick={reload}>
            重新讀取
          </button>
        </p>
      )}
      {query && <SmartResults filters={query} api={api} mode={mode} />}
      {!smart && ids.length > 0 && <ManualResults ids={ids} api={api} mode={mode} />}
    </section>
  );
}
function ManualResults({ ids, api, mode }: Pick<Props, 'api' | 'mode'> & { ids: readonly number[] }) {
  const [start, move] = useState(0);
  return (
    <>
      <div className="ux-actions">
        {ids.slice(start, start + 12).map((id) => (
          <CheckedPreview key={id} api={api} mode={mode} id={String(id)} />
        ))}
      </div>
      {ids.length > 12 && (
        <div className="toolbar">
          <button className="button" disabled={!start} onClick={() => move(start - 12)}>
            上一頁
          </button>
          <button className="button" disabled={start + 12 >= ids.length} onClick={() => move(start + 12)}>
            下一頁
          </button>
        </div>
      )}
    </>
  );
}
function SmartResults({
  api,
  mode,
  filters: f,
}: Pick<Props, 'api' | 'mode'> & { filters: SmartCollectionFilters }) {
  const [cursor, move] = useState<string>();
  const page = useRequest(
    useCallback(
      (signal: AbortSignal) =>
        api.listPosts(
          {
            tags: f.tags ?? '',
            sort: f.sort ?? 'newest',
            limit: 12,
            match: f.match ?? 'contains',
            ...(f.exclude ? { exclude: f.exclude } : {}),
            ...(f.rating ? { rating: f.rating } : {}),
            ...(cursor ? { cursor } : {}),
            ...(f.collection === 'favorites' ? { collection: 'favorites' } : {}),
            ...(f.min_width ? { minWidth: f.min_width } : {}),
            ...(f.min_height ? { minHeight: f.min_height } : {}),
          },
          { signal },
        ),
      [api, cursor, f],
    ),
  );
  if (page.phase === 'loading') return <Loading />;
  if (page.phase === 'error') return <OfflineState error={page.error} retry={page.refresh} />;
  return (
    <>
      <p>已儲存條件的即時結果 · 本頁 {page.data.items.length} 張</p>
      <div className="ux-actions">
        {page.data.items.map((post) => (
          <CheckedPreview key={post.ref.postId} api={api} mode={mode} id={post.ref.postId} />
        ))}
      </div>
      {(page.data.nextCursor || cursor) && <More next={page.data.nextCursor} move={move} />}
    </>
  );
}
function Trash({ api, tools, write, mode }: Props) {
  const [cursor, move] = useState<string>();
  const list = useRequest(
    useCallback(
      (signal: AbortSignal) => tools.listTrash(cursor ? { cursor } : {}, { signal }),
      [cursor, tools],
    ),
  );
  const [id, setId] = useState('');
  const [reason, describe] = useState('');
  const [msg, say] = useState('');
  const [verified, show] = useState('');
  const [locked, lock] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  async function change(postId: number, generation?: number) {
    if (
      !write ||
      current.current ||
      !window.confirm((generation ? '復原' : '移至回收桶') + ' #' + postId + '？')
    )
      return;
    const ctrl = new AbortController();
    current.current = ctrl;
    lock(true);
    show('');
    say('');
    try {
      if (generation) {
        const restored = await tools.restoreTrash(postId, generation, { signal: ctrl.signal });
        if (restored.postId !== postId || !restored.restored) throw new Error();
        const post = await api.getPost({ instanceId: 'core', postId: String(postId) }, { signal: ctrl.signal });
        if (ctrl.signal.aborted) return;
        if (post.ref.postId !== String(postId) || post.status === 'deleted') throw new Error();
        show(String(postId));
        say('原圖已復原。分析狀態待查證，請開啟圖片確認。');
      } else {
        const deleted = await tools.softDeletePost(postId, reason.trim(), createUuidV4(), {
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        if (deleted.postId !== postId) throw new Error();
        say('已移至回收桶。');
        setId('');
        describe('');
      }
      current.current = null;
      lock(false);
      list.refresh();
    } catch (e) {
      if (!ctrl.signal.aborted) say(safeError(e).message + ' 原圖或操作結果尚未確認，請重讀清單後查證。');
    }
  }
  return (
    <section className="panel panel-body">
      <h2>圖片回收桶</h2>
      <p>只列出你能復原的項目。操作可能需要重新登入進行雙因素驗證。</p>
      {write && (
        <fieldset className="ux-fields" disabled={locked}>
          <label>
            原圖編號 <input value={id} inputMode="numeric" onChange={(e) => setId(e.target.value)} />
          </label>
          <label>
            移除原因 <input value={reason} maxLength={256} onChange={(e) => describe(e.target.value)} />
          </label>
          <button
            className="button"
            disabled={!/^[1-9]\d{0,9}$/.test(id) || +id > 2147483647 || !reason.trim()}
            onClick={() => void change(+id)}
          >
            移至回收桶
          </button>
        </fieldset>
      )}
      {msg && (
        <p role="status">
          {msg}{' '}
          {locked && (
            <button
              className="button"
              onClick={() => {
                current.current = null;
                lock(false);
                say('');
                list.refresh();
              }}
            >
              重讀清單
            </button>
          )}
        </p>
      )}
      {verified && <CheckedPreview api={api} id={verified} mode={mode} />}
      {list.phase === 'error' ? (
        <OfflineState error={list.error} retry={list.refresh} />
      ) : list.phase === 'loading' ? (
        <Loading />
      ) : (
        <>
          {!list.data.items.length && <p>目前沒有可復原的圖片。</p>}
          {list.data.items.map((i) => (
            <div className="toolbar" key={i.postId}>
              #{i.postId} · {Number.isFinite(Date.parse(i.deletedAt)) ? new Date(i.deletedAt).toLocaleString('zh-TW', { hour12: false }) : i.deletedAt}
              {write && i.restorable && (
                <button
                  disabled={locked}
                  className="button"
                  onClick={() => void change(i.postId, i.generation)}
                >
                  復原
                </button>
              )}
            </div>
          ))}
          {(cursor || list.data.next) && <More next={list.data.next} move={move} />}
        </>
      )}
    </section>
  );
}
