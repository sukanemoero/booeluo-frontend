import type { PostRef,RequestContext } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import { array,bool,integer,record,string,invalidResponse,type HttpClient } from '../../infrastructure/http/client.ts';
export type FavoritedBy=Readonly<{users:readonly string[];truncated:boolean}>;
export interface FavoritedByAPI { read(post:PostRef,ctx?:RequestContext):Promise<FavoritedBy>; }
export function createFavoritedByAPI(http:HttpClient):FavoritedByAPI {
  return {async read(post,ctx){
    if(!/^[1-9][0-9]{0,15}$/.test(post.postId)||!Number.isSafeInteger(Number(post.postId)))throw new AppError('validation','無效 Post ID。');
    const path='/v1/booru/posts/'+post.postId;
    const before=record(await http.get(path,undefined,ctx));
    if(String(integer(before.id))!==post.postId||string(before.instance_id)!==post.instanceId||before.status==='deleted')throw new AppError('not_found','目前 Post 不可讀取。');
    const r=record(await http.get(path+'/favorites',undefined,ctx)),users=array(r.users).map(string);
    if(String(integer(r.post_id))!==post.postId||users.length>200)return invalidResponse();
    return {users,truncated:bool(r.truncated)};
  }};
}
