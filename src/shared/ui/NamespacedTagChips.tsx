import { groupNamespacedTags,qualifiedTag,readableTag,tagCategory,type NamespacedTag } from '../../core/tag-display.ts';

/** Read-only grouped AI tags, with the canonical qualified spelling in the tooltip. */
export function NamespacedTagChips({tags,empty='沒有紀錄'}:{tags:readonly NamespacedTag[];empty?:string}){
  if(!tags.length)return <span className="muted small">{empty}</span>;
  return <div className="namespaced-tag-groups">{groupNamespacedTags(tags).map(group=>{
    const category=tagCategory(group.namespace);
    return <section key={group.namespace} className="namespaced-tag-group" data-namespace={group.namespace} data-tag-tone={category.tone}>
      <div className="namespaced-tag-heading"><span className="tag-category-dot" aria-hidden="true"/><h4 title={group.namespace||'未分類'}>{category.label}</h4><span className="small muted">{group.tags.length}</span></div>
      <ul className="inspector-chips">{group.tags.map(tag=><li key={tag} className="inspector-chip" title={qualifiedTag({namespace:group.namespace,tag})}>{readableTag(tag)}</li>)}</ul>
    </section>;
  })}</div>;
}
