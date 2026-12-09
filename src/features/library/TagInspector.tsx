import { useState } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { CollapsibleSection } from '../../shared/ui/Information.tsx';
import { groupTags, literalTag, selectedQuery, type TagGroup, type TagSelection } from './tag-presentation.ts';

const labels: Readonly<Record<string, string>> = { artist: '繪師', copyright: '作品', character: '角色', general: '一般', circle: '社團', faults: '問題', meta: '其他屬性', untyped: '未分類' };
const groupLabel = (type: string) => Object.hasOwn(labels, type) ? labels[type] ?? type : type;
function TagRows({ group, raw, expanded, selection, selecting, choose }: { group: TagGroup; raw: boolean; expanded: boolean; selection: TagSelection; selecting: boolean; choose: (tag: string) => void }) {
  const [all, setAll] = useState(false);
  const tags = all || expanded ? group.tags : group.tags.slice(0, 18);
  return <>
    <ul className="inspector-chips">{tags.map(tag => {
      const label = raw ? tag : tag.replace(/_/g, ' ');
      const mode = selection.get(tag);
      return <li key={tag}>{!literalTag(tag) ? <span className="inspector-chip" title={tag}>{label}</span> : selecting ? <button type="button" className="inspector-chip tag-choice" aria-pressed={mode !== undefined} aria-label={`${tag}：${mode === 'include' ? '包含' : mode === 'exclude' ? '排除' : '未選取'}（切換）`} data-choice={mode ?? 'none'} onClick={() => choose(tag)}>{mode === 'exclude' ? '− ' : mode === 'include' ? '+ ' : ''}{label}</button> : <Link className="inspector-chip tag-link" href={`/posts?tags=${encodeURIComponent(tag)}`} title={tag}>{label}</Link>}</li>;
    })}</ul>
    {group.tags.length > 18 && !expanded && <button type="button" className="button small-button" onClick={() => setAll(v => !v)}>{all ? '顯示較少' : `顯示其餘 ${group.tags.length - 18} 個`}</button>}
  </>;
}
export function TagInspector({ tags, types }: { tags: readonly string[]; types?: Readonly<Record<string, string>> | undefined }) {
  const [filter, setFilter] = useState('');
  const [raw, setRaw] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<TagSelection>(() => new Map());
  const [notice, setNotice] = useState('');
  const groups = groupTags(tags, types, filter);
  const query = selectedQuery(selection, tags);
  function choose(tag: string) {
    setNotice('');
    setSelection(old => {
      const next = new Map(old);
      if (next.get(tag) === 'include') next.set(tag, 'exclude');
      else if (next.get(tag) === 'exclude') next.delete(tag);
      else next.set(tag, 'include');
      return next;
    });
  }
  async function copy() {
    if (!query) return;
    try { await navigator.clipboard.writeText(query); setNotice('已複製原生搜尋條件。'); }
    catch { setNotice('無法使用剪貼簿；請從下方文字欄手動複製。'); }
  }
  return <section className="tag-inspector inspector-stack" aria-label="Booru 正式標籤">
    <div className="inspector-heading"><h2>正式標籤</h2><span className="muted small">{new Set(tags).size} 個</span></div>
    <p className="muted small">僅來自 Booru；分類未回報時標為未分類。此處搜尋與選取不會修改標籤。</p>
    <label>篩選標籤<input value={filter} onChange={event => setFilter(event.target.value)} placeholder="輸入標籤名稱…" maxLength={200} /></label>
    <div className="button-row"><button className="button small-button" type="button" aria-pressed={raw} onClick={() => setRaw(v => !v)}>{raw ? '原始名稱' : '易讀名稱'}</button><button className="button small-button" type="button" aria-pressed={selecting} onClick={() => setSelecting(v => !v)}>{selecting ? '結束多選' : '多選搜尋'}</button></div>
    {selecting && <p className="muted small">點選依序切換包含、排除、未選取；僅產生原生搜尋條件。</p>}
    {!groups.length && <p className="muted small">{tags.length ? '沒有符合篩選的標籤。' : '沒有回報正式標籤。'}</p>}
    {groups.map(group => filter.trim() ? <section key={`filtered:${group.type}`}><h3>{groupLabel(group.type)} · {group.tags.length}</h3><TagRows group={group} raw={raw} expanded selection={selection} selecting={selecting} choose={choose} /></section> : <CollapsibleSection key={group.type} title={groupLabel(group.type)} summary={`${group.tags.length} 個`} defaultOpen><TagRows group={group} raw={raw} expanded={false} selection={selection} selecting={selecting} choose={choose} /></CollapsibleSection>)}
    {selecting && <div className="inspector-selection"><label>原生搜尋條件<textarea readOnly rows={2} value={query ?? ''} /></label>{query === null && <p role="alert">最多 32 個詞、1024 bytes；請減少選取。</p>}<div className="button-row">{query && <Link className="button primary" href={`/posts?tags=${encodeURIComponent(query)}`}>搜尋選取標籤</Link>}<button className="button" type="button" disabled={!query} onClick={() => void copy()}>複製</button><button className="button" type="button" disabled={!selection.size} onClick={() => { setSelection(new Map()); setNotice(''); }}>清除</button></div>{notice && <p role="status" className="small">{notice}</p>}</div>}
  </section>;
}
