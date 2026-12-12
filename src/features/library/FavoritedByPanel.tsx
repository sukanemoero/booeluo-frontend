import type { PostRef } from '../../core/contracts.ts';
import type { FavoritedByAPI,FavoritedBy } from './favorited-by.ts';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
export function FavoritedByPanel({api,post}:{api:FavoritedByAPI|null;post:PostRef}) {
  const read=useExplicitRead<FavoritedBy>();
  const data=read.state.phase==='ready'?read.state.data:null;
  return <section className="panel panel-body"><h3>收藏者（唯讀）</h3><p>Booru 回傳的收藏帳號名稱；不是目前使用者的個人收藏，也不會修改收藏。</p>
    <button className="button" type="button" disabled={!api||read.state.phase==='loading'} onClick={()=>{if(api)void read.load(ctx=>api.read(post,ctx));}}>讀取收藏者</button>
    {!api&&<p>離線模式：不可用。</p>}{read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
    {data&&<><p>{data.truncated?'至少 '+data.users.length:data.users.length} 個收藏帳號{data.truncated?'（後端已截斷）':''}</p><ul>{data.users.map((name,i)=><li key={i}>{name}</li>)}</ul></>}
  </section>;
}
