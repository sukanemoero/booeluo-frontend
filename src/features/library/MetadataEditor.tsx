import { useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import type { LibraryAPI, MetadataEdit, Post } from './contract.ts';

export function MetadataEditor({ api, post, reload }: {api: LibraryAPI; post: Post; reload: () => void}) {
  const [tags,setTags] = useState(post.tags.join(' '));
  const [source,setSource] = useState(post.source ?? '');
  const [rating,setRating] = useState(post.rating);
  const [busy,setBusy] = useState(false);
  const [locked,setLocked] = useState(false);
  const [message,setMessage] = useState('');
  const pending = useRef<AbortController|null>(null);
  useEffect(() => () => {pending.current?.abort(); pending.current=null;}, []);
  const can = (key:string) => post.change != null && post.edits?.[key]?.supported === true;
  const canTags=can('edit_tags'), canSource=can('edit_source'), canRating=can('edit_rating');
  if (!canTags && !canSource && !canRating) return <p className="muted small">Metadata 編輯未開放：{Object.values(post.edits ?? {}).map(op=>op.reason).filter(Boolean).join(' / ') || '未確認權限'}</p>;
  const desired = [...new Set(tags.trim().split(/\s+/).filter(Boolean))];
  const addTags = canTags ? desired.filter(t=>!post.tags.includes(t)) : [];
  const removeTags = canTags ? post.tags.filter(t=>!desired.includes(t)) : [];
  const changedSource = canSource && source !== (post.source ?? '');
  const changedRating = canRating && rating !== 'unknown' && rating !== post.rating;
  async function save() {
    if (pending.current || locked || post.change == null || !(addTags.length || removeTags.length || changedSource || changedRating)) return;
    const intent:MetadataEdit = {expectedChange:post.change,addTags,removeTags,...(changedSource?{source}:{}),...(changedRating?{rating}:{})};
    const ctrl=new AbortController(); pending.current=ctrl; setBusy(true);setMessage('');
    try {
      const result = await api.updateMetadata(post.ref,intent,{signal:ctrl.signal});
      if (pending.current!==ctrl) return;
      setLocked(true);
      setMessage(result.kind==='confirmed'?'後端已回讀修改結果。請重新載入。':'操作結果未知，請先重新讀取圖片，不能直接重送。');
    } catch(e) {if(pending.current===ctrl){const err=safeError(e);setMessage(err.message); if(['conflict','acceptance_unknown','unavailable'].includes(err.code))setLocked(true);}}
    finally {if(pending.current===ctrl){pending.current=null;setBusy(false);}}
  }
  return <details><summary>編輯 Metadata</summary><form className="search-workspace" onSubmit={e=>{e.preventDefault();void save();}}>
    <label>標籤（空白分隔）<textarea rows={3} value={tags} disabled={!canTags||busy||locked} onChange={e=>setTags(e.target.value)}/></label>
    <label>來源<input maxLength={1024} value={source} disabled={!canSource||busy||locked} onChange={e=>setSource(e.target.value)}/></label>
    <label>Rating<select value={rating} disabled={!canRating||busy||locked} onChange={e=>{const v=e.target.value;if(v==='safe'||v==='questionable'||v==='explicit')setRating(v);}}>{rating==='unknown'&&<option value="unknown">未知</option>}<option value="safe">safe</option><option value="questionable">questionable</option><option value="explicit">explicit</option></select></label>
    <p className="muted small">新增 {addTags.join(' ')||'—'}；移除 {removeTags.join(' ')||'—'}。標籤以 delta 送出；來源及 Rating 為最後寫入者優先。</p>
    <p className="muted small">Concurrency: {post.edits?.edit_tags?.concurrency ?? '依後端政策'} · Change {post.change}</p>
    <div className="button-row"><button className="button primary" disabled={locked||busy||!(addTags.length||removeTags.length||changedSource||changedRating)}>送出修改</button><button type="button" className="button" disabled={busy} onClick={reload}>重新讀取</button></div>
    {message&&<p role="status">{message}</p>}
  </form></details>;
}
