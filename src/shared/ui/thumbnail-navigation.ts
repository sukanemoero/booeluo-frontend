/** Spatial focus within an explicit thumbnail collection. The real native
 * link/button owns activation; no selected state, viewer read, or navigation
 * is created by moving focus. Geometry is read on each arrow so responsive
 * rows, list view, and variable-size related strips remain correct. */
export type ThumbnailArrow='ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown';
export type ThumbnailPosition=Readonly<{top:number;left:number;width:number}>;

function isArrow(key:string):key is ThumbnailArrow {
  return key==='ArrowLeft'||key==='ArrowRight'||key==='ArrowUp'||key==='ArrowDown';
}
export function adjacentThumbnailIndex(positions:readonly ThumbnailPosition[],index:number,key:ThumbnailArrow):number|null {
  if(!positions.length)return null;
  if(index<0)return 0;
  const current=positions[index];
  if(!current)return null;
  if(key==='ArrowLeft'||key==='ArrowRight'){
    const next=index+(key==='ArrowLeft'?-1:1);
    return next>=0&&next<positions.length?next:null;
  }
  const direction=key==='ArrowUp'?-1:1;
  const rowTolerance=2;
  const center=(p:ThumbnailPosition)=>p.left+p.width/2;
  let best:number|null=null,rowDistance=Infinity,horizontalDistance=Infinity;
  positions.forEach((p,i)=>{
    const distance=(p.top-current.top)*direction;
    if(distance<=rowTolerance)return;
    const horizontal=Math.abs(center(p)-center(current));
    if(distance<rowDistance-rowTolerance||Math.abs(distance-rowDistance)<=rowTolerance&&horizontal<horizontalDistance){
      best=i;rowDistance=distance;horizontalDistance=horizontal;
    }
  });
  return best;
}
const collectionSelector='[data-thumbnail-navigation]';
const targetSelector='[data-thumbnail-target]';
function visible(element:HTMLElement):boolean {
  return element.isConnected&&!element.closest('[hidden],[inert]')&&
    element.getClientRects().length>0&&getComputedStyle(element).visibility==='visible';
}
function targets(collection:HTMLElement):HTMLElement[]{
  return Array.from(collection.querySelectorAll<HTMLElement>(targetSelector)).filter(element=>
    element.closest(collectionSelector)===collection&&
    !element.matches(':disabled,[aria-disabled="true"],[tabindex="-1"]')&&visible(element)
  );
}

/** Only one document listener, installed with the application. It ignores
 * modal, editor and unrelated control input. A primary collection can receive
 * its first focus from the neutral page; nested strips require explicit focus. */
export function bindThumbnailKeyboard(doc:Document):()=>void{
  function onKey(event:KeyboardEvent){
    if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||doc.querySelector('dialog[open]'))return;
    const target=event.target;
    if(!(target instanceof Element))return;
    const focused=target.closest<HTMLElement>(targetSelector);
    if(event.key==='Enter'){
      if(event.repeat&&focused)event.preventDefault();
      return;
    }
    if(!isArrow(event.key))return;
    let collection=focused?.closest<HTMLElement>(collectionSelector)??null;
    if(!collection){
      if(target!==doc.body&&target!==doc.documentElement&&!target.matches('main'))return;
      const primary=Array.from(doc.querySelectorAll<HTMLElement>('[data-thumbnail-navigation="primary"]')).filter(visible);
      if(primary.length!==1)return;
      collection=primary[0]!;
    }
    if(!visible(collection))return;
    const items=targets(collection);
    if(!items.length)return;
    const index=focused?items.indexOf(focused):-1;
    if(focused&&index<0)return;
    const next=adjacentThumbnailIndex(items.map(item=>item.getBoundingClientRect()),index,event.key);
    event.preventDefault();
    if(next===null)return;
    const item=items[next]!;
    item.focus({preventScroll:true});
    item.scrollIntoView({block:'nearest',inline:'nearest',behavior:'auto'});
  }
  doc.addEventListener('keydown',onKey);
  return ()=>doc.removeEventListener('keydown',onKey);
}
