import { MotionImage } from '../../shared/ui/MotionImage.tsx';
import { useRevealPending } from '../../shared/ui/coordinated-reveal.tsx';
import { useEffect,useMemo,useState } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { AppError } from '../../core/errors.ts';
import { relationshipScoreText } from '../../core/relationship-score.ts';
import { RelatedImages,type RelatedImageLink } from '../image-recovery/ui.ts';
import { FloatingImageViewer,useImageViewer,useViewerRoute } from '../image-viewer/ui.ts';
import { viewerConcealed,type ReadAssetViewer,type ViewerCollection,type ViewerEntry,type ViewerImage,type ViewerRatingMode } from '../image-viewer/index.ts';
import { useDeletionRecords } from './DeletionControls.tsx';
import { deletionVisibility,emptyDeletionRecords,type DeletionController } from './deletion.ts';

export type RelatedMediaOptions={readImage:ReadAssetViewer|null;ratingDisplay:ViewerRatingMode;deletion:DeletionController|null};
const href=(item:RelatedImageLink)=>'/asset/'+encodeURIComponent(item.assetId)+'?revision='+item.revision;
function verifiedImage(image:ViewerImage,item:RelatedImageLink){
  return image.key===item.key&&image.asset?.assetId===item.assetId&&image.asset.contentRevision===String(item.revision)&&image.status!=='deleted';
}
function Thumb({image,concealed,pending}:{image:ViewerImage|null;concealed:boolean;pending:boolean}){
  const src=!concealed?image?.preview??image?.sample??null:null;
  const [failed,setFailed]=useState<string|null>(null);
  return <div className="related-thumb thumbnail-frame">
    {src&&src!==failed?<MotionImage src={src} alt={image?.title??'關聯圖片'} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(src)}/>:<><Icon name="image"/><span className="small muted">{concealed?'已遮蔽':pending?'讀取中…':'縮圖未確認'}</span></>}
  </div>;
}
/** A bounded page of revision-checked media. The recovery feature never imports
 * viewer UI (the viewer itself imports the processing indicator). */
export function RelatedImageStrip({items,readImage,ratingDisplay,deletion,label='關聯圖片'}:RelatedMediaOptions&{items:readonly RelatedImageLink[];label?:string}){
  const records=useDeletionRecords(deletion),route=useViewerRoute(),viewer=useImageViewer();
  const [observed,setObserved]=useState<{items:readonly RelatedImageLink[];values:ReadonlyMap<string,ViewerImage|null>}|null>(null);
  const values=observed?.items===items?observed.values:null;
  useRevealPending(route.active&&!!readImage&&items.some(item=>!values?.has(item.key)));
  useEffect(()=>{
    if(!route.active||!readImage)return;
    const ctrl=new AbortController();let index=0;
    setObserved({items,values:new Map()});
    async function worker(){
      while(!ctrl.signal.aborted&&index<items.length){
        const item=items[index++]!;
        let image:ViewerImage|null=null;
        if(deletionVisibility(records,null,item.assetId)==='visible'){
          const child=new AbortController(),abort=()=>child.abort();
          ctrl.signal.addEventListener('abort',abort,{once:true});
          const timer=setTimeout(abort,10000);
          try{const fresh=await readImage!(item.assetId,item.revision,item.key,child.signal);if(!child.signal.aborted&&verifiedImage(fresh,item)&&deletionVisibility(deletion?.getSnapshot()??emptyDeletionRecords,fresh.post,item.assetId)==='visible')image=fresh;}catch{/* unavailable is not an authorization grant */}
          finally{clearTimeout(timer);ctrl.signal.removeEventListener('abort',abort);}
        }
        if(!ctrl.signal.aborted)setObserved(old=>{const next=new Map(old?.items===items?old.values:[]);next.set(item.key,image);return {items,values:next};});
      }
    }
    void Promise.all(Array.from({length:Math.min(3,items.length)},()=>worker()));
    return ()=>ctrl.abort();
  },[items,readImage,deletion,records,route.active]);
  const collection:ViewerCollection=useMemo(()=>({label,previous:null,next:null,items:items.filter(i=>{
    const image=values?.get(i.key);return !!image&&deletionVisibility(records,image.post,i.assetId)==='visible';
  }).map(item=>{
    const image=values?.get(item.key)!;
    return {key:item.key,title:image.title,href:href(item),post:image.post,assetId:item.assetId,async read(signal){
      if(!readImage||deletionVisibility(deletion?.getSnapshot()??emptyDeletionRecords,image.post,item.assetId)!=='visible')throw new AppError('not_found','關聯圖片目前不可讀取。');
      const fresh=await readImage(item.assetId,item.revision,item.key,signal);
      if(!verifiedImage(fresh,item)||deletionVisibility(deletion?.getSnapshot()??emptyDeletionRecords,fresh.post,item.assetId)!=='visible')throw new AppError('not_found','關聯圖片版本已變更或不可讀取。');
      return fresh;
    }} satisfies ViewerEntry;
  })}),[items,values,records,readImage,deletion,label]);
  return <><div className="related-image-strip" data-thumbnail-navigation="nested" data-testid="related-image-strip">{items.map(item=>{
    const image=values?.get(item.key)??null;
    const blocked=deletionVisibility(records,image?.post,item.assetId)!=='visible';
    const concealed=blocked||!!image&&viewerConcealed(image,ratingDisplay);
    const canOpen=collection.items.some(i=>i.key===item.key);
    const content=<><Thumb image={image} concealed={concealed} pending={!!readImage&&!values?.has(item.key)}/><span className="related-thumb-label">{item.label}</span>{item.score&&<><span className="small muted related-score" data-testid="relationship-score" title={item.score.kind==='distance'?'Raw: '+item.score.distance+(item.score.maxDistance===null?'':' · 顯示門檻 '+item.score.maxDistance):relationshipScoreText(item.score)}>{relationshipScoreText(item.score)}</span>{item.score.kind==='distance'&&<span className="small muted related-score-space" title={item.score.space}>{item.score.space}{item.score.metric?' · '+item.score.metric:''}</span>}</>}{image&&<span className="small muted">{image.title.startsWith('#')?image.title:'Revision '+item.revision}</span>}</>;
    return blocked?<div key={item.key} className="related-thumb-card">{content}</div>:<Link key={item.key} className="related-thumb-card" data-thumbnail-target="" href={href(item)} onClick={e=>{if(canOpen)viewer.open(e,collection,item.key);}}>{content}</Link>;
  })}</div>{viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={entry=>deletionVisibility(records,entry.post,entry.assetId)}/>}</>;
}
export function RelatedImageGallery({assetId,revision,...options}:RelatedMediaOptions&{assetId:string;revision:number}){
  return <RelatedImages assetId={assetId} revision={revision} renderItems={items=><RelatedImageStrip items={items} {...options}/>}/>;
}
