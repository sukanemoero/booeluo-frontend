import type { LibraryAPI, Post } from './contract.ts';
import type { ViewerEntry, ViewerImage } from '../image-viewer/index.ts';
import { AppError } from '../../core/errors.ts';

export function postViewerKey(post: Post): string { return post.ref.instanceId+':'+post.ref.postId; }
export function postViewerEntry(api:LibraryAPI, post:Post):ViewerEntry {
  const key=postViewerKey(post), ref=post.ref;
  return {key,title:'#'+ref.postId,post:ref,assetId:post.asset?.assetId??null,href:'/posts/'+encodeURIComponent(ref.instanceId)+'/'+encodeURIComponent(ref.postId),
    async read(signal):Promise<ViewerImage>{
      const fresh=await api.getPost(ref,{signal});
      if(postViewerKey(fresh)!==key||fresh.status==='deleted')throw new AppError('not_found','圖片已刪除或無法讀取。');
      return {key,title:'#'+ref.postId,sample:fresh.media?.sample??null,preview:fresh.media?.preview??null,original:fresh.media?.original??null,
        rating:fresh.nsfw??null,nativeRating:fresh.rating,post:fresh.ref,asset:fresh.asset,status:fresh.status??null,
        details:[['Instance',ref.instanceId],['尺寸',(fresh.width??'—')+' × '+(fresh.height??'—')],['格式',fresh.format??'—'],['Booru Rating',fresh.rating],['來源',fresh.source??'—'],['日期',fresh.createdAt??'—']],tags:fresh.tags,caption:null};
    }};
}
