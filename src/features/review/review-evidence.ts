import type { RequestContext } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
import type { GraphAPI, Neighborhood } from '../graph/index.ts';
import type { ReadAssetViewer, ViewerImage } from '../image-viewer/index.ts';
import type { ReviewItem } from './contract.ts';

export type CandidateRead=Readonly<{id:string;graph:Neighborhood|null;error:string|null}>;
export type ReviewEvidence=Readonly<{item:ReviewItem;candidates:readonly CandidateRead[];image:ViewerImage|null;imageError:string|null}>;
/** Only the explicit review reference has a revision. A graph node's asset ID
 * alone is not sufficient to derive a revision or a media URL. */
export async function readReviewEvidence(item:ReviewItem,graph:GraphAPI|null,assetViewer:ReadAssetViewer|null,ctx:RequestContext):Promise<ReviewEvidence>{
  const read=async(id:string):Promise<CandidateRead>=>{
    if(!id||!graph)return {id,graph:null,error:!id?'後端未提供節點':'Graph 讀取能力尚未提供'};
    try{
      const value=await graph.getNeighborhood(id,{hops:1,maxNodes:30,maxEdges:50},ctx);
      if(value.center!==id||!value.nodes.some(n=>n.id===id))return {id,graph:null,error:'節點識別不一致'};
      return {id,graph:value,error:null};
    }catch(e){return {id,graph:null,error:safeError(e).message};}
  };
  // At most two bounded graph requests, then one authorized image read.
  const candidates=await Promise.all([read(item.nodeA),read(item.nodeB)]);
  if(ctx.signal?.aborted)return {item,candidates,image:null,imageError:'讀取已取消'};
  if(!assetViewer||!item.assetId||!item.revision)return {item,candidates,image:null,imageError:'未提供可核對的 Asset Revision 或圖片讀取能力'};
  try{
    const key='review:'+item.id;
    const value=await assetViewer(item.assetId,item.revision,key,ctx.signal??new AbortController().signal);
    if(value.key!==key||value.asset?.assetId!==item.assetId||value.asset.contentRevision!==String(item.revision))return {item,candidates,image:null,imageError:'圖片識別不一致'};
    return {item,candidates,image:value,imageError:null};
  }catch(e){return {item,candidates,image:null,imageError:safeError(e).message};}
}
export function sameReviewItem(a:ReviewItem,b:ReviewItem):boolean {
  // Keep exact review target and evidence; do not treat a stale open item as a new intent.
  return a.id===b.id&&a.evidenceVersion===b.evidenceVersion&&a.kind===b.kind&&a.state===b.state&&a.nodeA===b.nodeA&&a.nodeB===b.nodeB&&a.assetId===b.assetId&&a.revision===b.revision&&a.createdAt===b.createdAt&&JSON.stringify(a.payload)===JSON.stringify(b.payload);
}
export function validReviewNote(value:string):boolean{
  const note=value.trim();
  return new TextEncoder().encode(note).length<=512&&!/[\u0000-\u001f\u007f]/.test(note);
}
