import type { RequestContext } from '../../core/contracts.ts';
import type { KnowledgeSpace } from '../../core/knowledge-spaces.ts';
import { array,record,string,type HttpClient } from './client.ts';
export async function readKnowledgeSpaces(http:HttpClient,ctx?:RequestContext):Promise<readonly KnowledgeSpace[]> {
  const raw=record(await http.get('/v1/search/spaces',undefined,ctx));
  return array(raw.spaces).map(v=>{const s=record(v);
    const scopes=array(s.members).flatMap(m=>array(record(m).input_scopes).map(string)).filter((x):x is 'full'|'region'|'text'|'enriched'=>x==='full'||x==='region'||x==='text'||x==='enriched');
    return {id:string(s.id),scopes:[...new Set(scopes)]};
  }).filter(s=>s.scopes.length>0);
}
