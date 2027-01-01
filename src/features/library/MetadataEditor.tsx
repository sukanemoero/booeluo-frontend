import { useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import type { LibraryAPI, MetadataEdit, Post } from './contract.ts';

export function MetadataEditor({ api, post, reload }: {api: LibraryAPI; post: Post; reload: () => void}) {
  const additiveTagsOnly = post.change == null && post.edits?.edit_tags?.supported === true && post.edits.edit_tags.concurrency === 'additive';
  const [tags,setTags] = useState(additiveTagsOnly ? '' : post.tags.join(' '));
  const [source,setSource] = useState(post.source ?? '');
  const [rating,setRating] = useState(post.rating);
  const [busy,setBusy] = useState(false);
  const [locked,setLocked] = useState(false);
  const [message,setMessage] = useState('');
  const pending = useRef<AbortController|null>(null);
  const intentKeyRef = useRef<{ signature: string; key: string } | null>(null);
  useEffect(() => () => {pending.current?.abort(); pending.current=null;}, []);
  const can = (key:string) => post.change != null && post.edits?.[key]?.supported === true;
  const canTags=can('edit_tags') || additiveTagsOnly, canSource=can('edit_source'), canRating=can('edit_rating');
  if (!canTags && !canSource && !canRating) return <p className="muted small">Metadata 編輯未開放：{Object.values(post.edits ?? {}).map(op=>op.reason).filter(Boolean).join(' / ') || '未確認權限'}</p>;
  const desired = [...new Set(tags.trim().split(/\s+/).filter(Boolean))];
  const addTags = canTags ? desired.filter(t=>!post.tags.includes(t)) : [];
  const removeTags = !additiveTagsOnly && canTags ? post.tags.filter(t=>!desired.includes(t)) : [];
  const changedSource = canSource && source !== (post.source ?? '');
  const changedRating = canRating && rating !== 'unknown' && rating !== post.rating;
  const canSubmit = !locked && !busy && !!(addTags.length || removeTags.length || changedSource || changedRating);
  async function save() {
    if (pending.current || !canSubmit) return;
    const signature = JSON.stringify([post.ref.postId, post.tagDigest ?? null, addTags.slice().sort()]);
    if (!intentKeyRef.current || intentKeyRef.current.signature !== signature) {
      intentKeyRef.current = {
        signature,
        key: `ui-${post.ref.postId}-${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Date.now()}`,
      };
    }
    const intent:MetadataEdit = additiveTagsOnly
      ? { expectedTagDigest: post.tagDigest ?? null, idempotencyKey: intentKeyRef.current.key, addTags, removeTags: [] }
      : { expectedChange: post.change ?? 0, addTags, removeTags, ...(changedSource?{source}:{}), ...(changedRating?{rating}:{}) };
    const ctrl=new AbortController(); pending.current=ctrl; setBusy(true);setMessage('');
    try {
      const result = await api.updateMetadata(post.ref,intent,{signal:ctrl.signal});
      if (pending.current!==ctrl) return;
      if (result.kind==='confirmed') {
        intentKeyRef.current = null;
        if (additiveTagsOnly) setTags('');
        setLocked(true);
        setMessage('已送出並回讀修改結果。請重新載入以檢視最新狀態。');
      } else {
        setLocked(true);
        setMessage('操作結果未知，請先重新讀取圖片，不能直接重送。');
      }
    } catch(e) {
      if(pending.current===ctrl){
        const err=safeError(e);
        setMessage(err.message);
        if(['conflict','acceptance_unknown','unavailable'].includes(err.code))setLocked(true);
      }
    }
    finally {if(pending.current===ctrl){pending.current=null;setBusy(false);}}
  }
  return <details open={additiveTagsOnly}><summary>{additiveTagsOnly ? '新增標籤' : '編輯 Metadata'}</summary><form className="search-workspace" onSubmit={e=>{e.preventDefault();void save();}}>
    {additiveTagsOnly
      ? <label>要新增的標籤（空白分隔，保留既有標籤）<textarea rows={3} value={tags} disabled={busy||locked} placeholder="例如：sunset blue_sky" onChange={e=>setTags(e.target.value)}/></label>
      : <>
          <label>標籤（空白分隔）<textarea rows={3} value={tags} disabled={!canTags||busy||locked} onChange={e=>setTags(e.target.value)}/></label>
          <label>來源<input maxLength={1024} value={source} disabled={!canSource||busy||locked} onChange={e=>setSource(e.target.value)}/></label>
          <label>Rating<select value={rating} disabled={!canRating||busy||locked} onChange={e=>{const v=e.target.value;if(v==='safe'||v==='questionable'||v==='explicit')setRating(v);}}>{rating==='unknown'&&<option value="unknown">未知</option>}<option value="safe">safe</option><option value="questionable">questionable</option><option value="explicit">explicit</option></select></label>
        </>}
    <p className="muted small">
      {additiveTagsOnly
        ? <>將新增：{addTags.join(' ')||'—'}（重複輸入的既有標籤會自動略過，不會覆蓋或移除原有標籤）。</>
        : <>新增 {addTags.join(' ')||'—'}；移除 {removeTags.join(' ')||'—'}。標籤以 delta 送出；來源及 Rating 為最後寫入者優先。</>}
    </p>
    <p className="muted small">
      {additiveTagsOnly
        ? <>Concurrency: additive{post.tagDigest ? ` · Tag digest ${post.tagDigest.slice(0, 18)}…` : ''}</>
        : <>Concurrency: {post.edits?.edit_tags?.concurrency ?? '依後端政策'} · Change {post.change}</>}
    </p>
    <div className="button-row"><button className="button primary" disabled={!canSubmit}>{additiveTagsOnly ? '新增標籤' : '送出修改'}</button><button type="button" className="button" disabled={busy} onClick={reload}>重新讀取</button></div>
    {message&&<p role="status">{message}</p>}
  </form></details>;
}
